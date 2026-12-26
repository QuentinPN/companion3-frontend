import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { isListedThreadLineage } from "@t3tools/contracts/orchestrationV2";
import { visibleThreadPullRequests } from "@t3tools/shared/threadPullRequests";
import * as Schema from "effect/Schema";
import { getMessages, msg } from "gt-react";
import { useSyncExternalStore } from "react";

import { toastManager } from "../../components/ui/toast";
import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  writeLocalStorageValue,
} from "../../hooks/useLocalStorage";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { environmentThreadShells } from "../../state/threads";
import { resolveForkThreadStatus } from "../threadStatus";
import { isInboxThread } from "./inboxHelpers";
import { readInboxNotificationsPref, type InboxNotificationsPref } from "./inboxNotificationsPref";

const ACTIVITY_STORAGE_KEY = "t3code:fork-inbox:activity:v1";
const MAX_HISTORY_ITEMS = 40;
const HISTORY_TTL_MS = 24 * 60 * 60 * 1000;
const DISMISSED_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const INBOX_NOTIFICATION_KINDS = [
  "completed",
  "failed",
  "limited",
  "pr-checks-failed",
  "pr-checks-passed",
  "pr-changes-requested",
  "pr-approved",
  "pr-conflict",
  "guest",
] as const;
export type InboxNotificationKind = (typeof INBOX_NOTIFICATION_KINDS)[number];
export type InboxNotificationCategory = "completed" | "error" | "pr" | "guest";

const PersistedPrRefSchema = Schema.Struct({
  number: Schema.Number,
  repository: Schema.String,
  url: Schema.String,
});

const PersistedInboxEventSchema = Schema.Struct({
  key: Schema.String,
  kind: Schema.Literals(INBOX_NOTIFICATION_KINDS),
  environmentId: Schema.String,
  threadId: Schema.String,
  projectId: Schema.String,
  threadTitle: Schema.String,
  timestamp: Schema.Number,
  detail: Schema.optionalKey(Schema.String),
  usageLimitResetAt: Schema.optionalKey(Schema.String),
  pr: Schema.optionalKey(PersistedPrRefSchema),
  guestCount: Schema.optionalKey(Schema.Number),
  liveUntilDismissed: Schema.optionalKey(Schema.Boolean),
});
export type PersistedInboxEvent = typeof PersistedInboxEventSchema.Type;

const InboxActivityStateSchema = Schema.Struct({
  dismissed: Schema.Record(Schema.String, Schema.Number),
  history: Schema.Array(PersistedInboxEventSchema),
});
export type InboxActivityState = typeof InboxActivityStateSchema.Type;

const DEFAULT_ACTIVITY_STATE: InboxActivityState = {
  dismissed: {},
  history: [],
};

export interface InboxNotification {
  readonly key: string;
  readonly kind: InboxNotificationKind;
  readonly category: InboxNotificationCategory;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly projectId: ProjectId;
  readonly threadTitle: string;
  readonly timestamp: number;
  readonly detail?: string | undefined;
  readonly usageLimitResetAt?: string | undefined;
  readonly pr?:
    | {
        readonly number: number;
        readonly repository: string;
        readonly url: string;
      }
    | undefined;
  readonly guestCount?: number | undefined;
}

function notificationCategoryOf(kind: InboxNotificationKind): InboxNotificationCategory {
  switch (kind) {
    case "completed":
      return "completed";
    case "failed":
    case "limited":
      return "error";
    case "guest":
      return "guest";
    default:
      return "pr";
  }
}

function isCategoryEnabled(
  category: InboxNotificationCategory,
  pref: InboxNotificationsPref,
): boolean {
  switch (category) {
    case "completed":
      return pref.completed;
    case "error":
      return pref.errors;
    case "pr":
      return pref.pullRequests;
    case "guest":
      return pref.guestMessages;
  }
}

function parseTimestampMs(iso: string | null | undefined, fallback: number): number {
  if (!iso) return fallback;
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? fallback : parsed;
}

function isEligibleThread(shell: EnvironmentThreadShell): boolean {
  return (
    shell.archivedAt == null &&
    shell.deletedAt == null &&
    isListedThreadLineage(shell.lineage) &&
    shell.delegatedFrom == null
  );
}

function toNotification(event: PersistedInboxEvent): InboxNotification {
  return {
    key: event.key,
    kind: event.kind,
    category: notificationCategoryOf(event.kind),
    environmentId: EnvironmentId.make(event.environmentId),
    threadId: ThreadId.make(event.threadId),
    projectId: ProjectId.make(event.projectId),
    threadTitle: event.threadTitle,
    timestamp: event.timestamp,
    detail: event.detail,
    usageLimitResetAt: event.usageLimitResetAt,
    pr: event.pr,
    guestCount: event.guestCount,
  };
}

function toPersistedEvent(
  item: InboxNotification,
  liveUntilDismissed?: boolean,
): PersistedInboxEvent {
  return {
    key: item.key,
    kind: item.kind,
    environmentId: item.environmentId,
    threadId: item.threadId,
    projectId: item.projectId,
    threadTitle: item.threadTitle,
    timestamp: item.timestamp,
    ...(item.detail !== undefined ? { detail: item.detail } : {}),
    ...(item.usageLimitResetAt !== undefined ? { usageLimitResetAt: item.usageLimitResetAt } : {}),
    ...(item.pr !== undefined ? { pr: item.pr } : {}),
    ...(item.guestCount !== undefined ? { guestCount: item.guestCount } : {}),
    ...(liveUntilDismissed ? { liveUntilDismissed: true } : {}),
  };
}

export function deriveLiveInboxNotifications({
  shells,
  lastVisitedAtOf,
  activity,
  pref,
  now,
}: {
  readonly shells: ReadonlyArray<EnvironmentThreadShell>;
  readonly lastVisitedAtOf: (shell: EnvironmentThreadShell) => string | undefined;
  readonly activity: InboxActivityState;
  readonly pref: InboxNotificationsPref;
  readonly now: number;
}): InboxNotification[] {
  const items: InboxNotification[] = [];
  const seenKeys = new Set<string>();
  const activeThreadKeys = new Set<string>();

  const pushIfVisible = (item: InboxNotification) => {
    if (seenKeys.has(item.key)) return;
    if (activity.dismissed[item.key] !== undefined) return;
    if (!isCategoryEnabled(item.category, pref)) return;
    seenKeys.add(item.key);
    items.push(item);
  };

  for (const shell of shells) {
    if (!isEligibleThread(shell)) continue;
    const threadKey = scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id));
    activeThreadKeys.add(threadKey);
    const status = resolveForkThreadStatus(shell);
    const updatedMs = parseTimestampMs(shell.updatedAt, now);

    // 1. Failed or rate-limited threads
    if (status === "failed" || status === "limited") {
      const errorDiscriminator =
        shell.runtime?.lastErrorSource ??
        shell.latestRun?.runId ??
        shell.runtime?.updatedAt ??
        "err";
      const timestamp = parseTimestampMs(
        shell.latestRun?.completedAt ?? shell.runtime?.updatedAt,
        updatedMs,
      );
      pushIfVisible({
        key: `error:${threadKey}:${status}:${errorDiscriminator}`,
        kind: status,
        category: "error",
        environmentId: shell.environmentId,
        threadId: shell.id,
        projectId: shell.projectId,
        threadTitle: shell.title,
        timestamp,
        detail: shell.runtime?.lastError?.trim() || undefined,
        usageLimitResetAt: shell.runtime?.usageLimitResetAt ?? undefined,
      });
    } else if (
      // 2. Unseen completed runs (skip threads already waiting on a decision or still running)
      status === "ready" &&
      !isInboxThread(shell) &&
      shell.latestRun?.completedAt &&
      hasUnseenCompletion({
        latestRun: shell.latestRun,
        lastVisitedAt: lastVisitedAtOf(shell),
        source: shell.source,
      })
    ) {
      const timestamp = parseTimestampMs(shell.latestRun.completedAt, updatedMs);
      pushIfVisible({
        key: `done:${threadKey}:${shell.latestRun.runId}:${shell.latestRun.completedAt}`,
        kind: "completed",
        category: "completed",
        environmentId: shell.environmentId,
        threadId: shell.id,
        projectId: shell.projectId,
        threadTitle: shell.title,
        timestamp,
      });
    }

    // 3. Actionable PR issues on open pull requests
    for (const link of visibleThreadPullRequests(shell.pullRequests)) {
      const snapshot = link.snapshot;
      if (snapshot?.state !== "open") continue;
      const prRef = {
        number: link.number,
        repository: link.repository,
        url: link.url,
      };
      const prTimestamp = parseTimestampMs(snapshot.updatedAt, updatedMs);
      if (snapshot.mergeability === "conflicting") {
        pushIfVisible({
          key: `pr:${threadKey}:${link.number}:pr-conflict`,
          kind: "pr-conflict",
          category: "pr",
          environmentId: shell.environmentId,
          threadId: shell.id,
          projectId: shell.projectId,
          threadTitle: shell.title,
          timestamp: prTimestamp,
          pr: prRef,
        });
      }
      if (snapshot.checksState === "failing") {
        pushIfVisible({
          key: `pr:${threadKey}:${link.number}:pr-checks-failed`,
          kind: "pr-checks-failed",
          category: "pr",
          environmentId: shell.environmentId,
          threadId: shell.id,
          projectId: shell.projectId,
          threadTitle: shell.title,
          timestamp: prTimestamp,
          pr: prRef,
        });
      }
      if (snapshot.reviewDecision === "changes-requested") {
        pushIfVisible({
          key: `pr:${threadKey}:${link.number}:pr-changes-requested`,
          kind: "pr-changes-requested",
          category: "pr",
          environmentId: shell.environmentId,
          threadId: shell.id,
          projectId: shell.projectId,
          threadTitle: shell.title,
          timestamp: prTimestamp,
          pr: prRef,
        });
      }
    }

    // 4. Waiting guest messages
    const guestCount = shell.pendingGuestMessageCount ?? 0;
    if (guestCount > 0) {
      pushIfVisible({
        key: `guest:${threadKey}:${guestCount}`,
        kind: "guest",
        category: "guest",
        environmentId: shell.environmentId,
        threadId: shell.id,
        projectId: shell.projectId,
        threadTitle: shell.title,
        timestamp: updatedMs,
        guestCount,
      });
    }
  }

  // 5. Observed positive PR transitions (e.g. approved, checks turned green) until dismissed
  for (const event of activity.history) {
    if (!event.liveUntilDismissed) continue;
    if (now - event.timestamp > HISTORY_TTL_MS) continue;
    const threadKey = scopedThreadKey(
      scopeThreadRef(EnvironmentId.make(event.environmentId), ThreadId.make(event.threadId)),
    );
    if (!activeThreadKeys.has(threadKey)) continue;
    pushIfVisible(toNotification(event));
  }

  return items.toSorted((left, right) => right.timestamp - left.timestamp);
}

export function deriveInboxHistory({
  activity,
  liveKeys,
  now,
}: {
  readonly activity: InboxActivityState;
  readonly liveKeys: ReadonlySet<string>;
  readonly now: number;
}): InboxNotification[] {
  return activity.history
    .filter((event) => now - event.timestamp <= HISTORY_TTL_MS && !liveKeys.has(event.key))
    .map(toNotification)
    .toSorted((left, right) => right.timestamp - left.timestamp);
}

export interface ThreadTransitionSnapshot {
  readonly completedRunKey: string | null;
  readonly status: ReturnType<typeof resolveForkThreadStatus>;
  readonly prStates: ReadonlyMap<
    number,
    {
      readonly checksState: string | null;
      readonly reviewDecision: string | null;
      readonly conflicting: boolean;
    }
  >;
}

export function captureThreadTransitionSnapshot(
  shell: EnvironmentThreadShell,
): ThreadTransitionSnapshot {
  const prStates = new Map<
    number,
    {
      readonly checksState: string | null;
      readonly reviewDecision: string | null;
      readonly conflicting: boolean;
    }
  >();
  for (const link of visibleThreadPullRequests(shell.pullRequests)) {
    if (link.snapshot?.state !== "open") continue;
    prStates.set(link.number, {
      checksState: link.snapshot.checksState ?? null,
      reviewDecision: link.snapshot.reviewDecision ?? null,
      conflicting: link.snapshot.mergeability === "conflicting",
    });
  }
  const completedRunKey =
    shell.latestRun?.status === "completed" && shell.latestRun.completedAt
      ? `${shell.latestRun.runId}:${shell.latestRun.completedAt}`
      : null;
  return {
    completedRunKey,
    status: resolveForkThreadStatus(shell),
    prStates,
  };
}

export function detectThreadTransitionEvents(
  previous: ThreadTransitionSnapshot,
  shell: EnvironmentThreadShell,
  now: number,
): PersistedInboxEvent[] {
  if (!isEligibleThread(shell)) return [];
  const events: PersistedInboxEvent[] = [];
  const threadKey = scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id));
  const next = captureThreadTransitionSnapshot(shell);

  if (
    next.completedRunKey !== null &&
    next.completedRunKey !== previous.completedRunKey &&
    next.status === "ready" &&
    shell.source?.latestRunQuiet !== true
  ) {
    events.push({
      key: `done:${threadKey}:${next.completedRunKey}`,
      kind: "completed",
      environmentId: shell.environmentId,
      threadId: shell.id,
      projectId: shell.projectId,
      threadTitle: shell.title,
      timestamp: parseTimestampMs(shell.latestRun?.completedAt, now),
    });
  }

  if ((next.status === "failed" || next.status === "limited") && previous.status !== next.status) {
    const discriminator =
      shell.runtime?.lastErrorSource ?? shell.latestRun?.runId ?? shell.runtime?.updatedAt ?? "err";
    events.push({
      key: `error:${threadKey}:${next.status}:${discriminator}`,
      kind: next.status,
      environmentId: shell.environmentId,
      threadId: shell.id,
      projectId: shell.projectId,
      threadTitle: shell.title,
      timestamp: parseTimestampMs(shell.latestRun?.completedAt ?? shell.runtime?.updatedAt, now),
      ...(shell.runtime?.lastError?.trim() ? { detail: shell.runtime.lastError.trim() } : {}),
      ...(shell.runtime?.usageLimitResetAt
        ? { usageLimitResetAt: shell.runtime.usageLimitResetAt }
        : {}),
    });
  }

  for (const link of visibleThreadPullRequests(shell.pullRequests)) {
    const snapshot = link.snapshot;
    if (snapshot?.state !== "open") continue;
    const prevPr = previous.prStates.get(link.number);
    const prRef = {
      number: link.number,
      repository: link.repository,
      url: link.url,
    };
    const prTs = parseTimestampMs(snapshot.updatedAt, now);

    if (snapshot.checksState === "passing" && prevPr && prevPr.checksState !== "passing") {
      events.push({
        key: `pr:${threadKey}:${link.number}:pr-checks-passed:${prTs}`,
        kind: "pr-checks-passed",
        environmentId: shell.environmentId,
        threadId: shell.id,
        projectId: shell.projectId,
        threadTitle: shell.title,
        timestamp: prTs,
        pr: prRef,
        liveUntilDismissed: true,
      });
    } else if (snapshot.checksState === "failing" && prevPr?.checksState !== "failing") {
      events.push({
        key: `pr:${threadKey}:${link.number}:pr-checks-failed`,
        kind: "pr-checks-failed",
        environmentId: shell.environmentId,
        threadId: shell.id,
        projectId: shell.projectId,
        threadTitle: shell.title,
        timestamp: prTs,
        pr: prRef,
      });
    }

    if (snapshot.reviewDecision === "approved" && prevPr && prevPr.reviewDecision !== "approved") {
      events.push({
        key: `pr:${threadKey}:${link.number}:pr-approved:${prTs}`,
        kind: "pr-approved",
        environmentId: shell.environmentId,
        threadId: shell.id,
        projectId: shell.projectId,
        threadTitle: shell.title,
        timestamp: prTs,
        pr: prRef,
        liveUntilDismissed: true,
      });
    } else if (
      snapshot.reviewDecision === "changes-requested" &&
      prevPr?.reviewDecision !== "changes-requested"
    ) {
      events.push({
        key: `pr:${threadKey}:${link.number}:pr-changes-requested`,
        kind: "pr-changes-requested",
        environmentId: shell.environmentId,
        threadId: shell.id,
        projectId: shell.projectId,
        threadTitle: shell.title,
        timestamp: prTs,
        pr: prRef,
      });
    }

    if (snapshot.mergeability === "conflicting" && prevPr?.conflicting !== true) {
      events.push({
        key: `pr:${threadKey}:${link.number}:pr-conflict`,
        kind: "pr-conflict",
        environmentId: shell.environmentId,
        threadId: shell.id,
        projectId: shell.projectId,
        threadTitle: shell.title,
        timestamp: prTs,
        pr: prRef,
      });
    }
  }

  return events;
}

function pruneActivityState(state: InboxActivityState, now: number): InboxActivityState {
  const dismissed: Record<string, number> = {};
  for (const [key, at] of Object.entries(state.dismissed)) {
    if (now - at <= DISMISSED_TTL_MS) dismissed[key] = at;
  }
  const history = state.history
    .filter((entry) => now - entry.timestamp <= HISTORY_TTL_MS)
    .slice(0, MAX_HISTORY_ITEMS);
  return { dismissed, history };
}

export function appendHistoryEvents(
  state: InboxActivityState,
  events: ReadonlyArray<PersistedInboxEvent>,
  now: number,
): InboxActivityState {
  if (events.length === 0) return state;
  const byKey = new Map<string, PersistedInboxEvent>();
  for (const event of events) {
    byKey.set(event.key, event);
  }
  for (const existing of state.history) {
    if (!byKey.has(existing.key)) byKey.set(existing.key, existing);
  }
  const merged = Array.from(byKey.values())
    .toSorted((left, right) => right.timestamp - left.timestamp)
    .slice(0, MAX_HISTORY_ITEMS);
  return pruneActivityState({ dismissed: state.dismissed, history: merged }, now);
}

let activitySnapshot: InboxActivityState | null = null;
let activityWatching = false;

function subscribeActivity(onChange: () => void) {
  return subscribeLocalStorageKey(ACTIVITY_STORAGE_KEY, () => {
    activitySnapshot = null;
    onChange();
  });
}

function readInboxActivityState(): InboxActivityState {
  if (!activityWatching && typeof window !== "undefined") {
    activityWatching = true;
    subscribeActivity(() => undefined);
  }
  activitySnapshot ??= readLocalStorageValue(
    ACTIVITY_STORAGE_KEY,
    DEFAULT_ACTIVITY_STATE,
    InboxActivityStateSchema,
  );
  return activitySnapshot;
}

function updateActivityState(updater: (current: InboxActivityState) => InboxActivityState): void {
  writeLocalStorageValue(
    ACTIVITY_STORAGE_KEY,
    updater,
    DEFAULT_ACTIVITY_STATE,
    InboxActivityStateSchema,
  );
  activitySnapshot = null;
}

export function useInboxActivityState(): InboxActivityState {
  return useSyncExternalStore(subscribeActivity, readInboxActivityState, readInboxActivityState);
}

export function dismissInboxNotification(item: InboxNotification, now = Date.now()): void {
  updateActivityState((current) => {
    const withHistory = appendHistoryEvents(current, [toPersistedEvent(item)], now);
    return pruneActivityState(
      {
        dismissed: { ...withHistory.dismissed, [item.key]: now },
        history: withHistory.history,
      },
      now,
    );
  });
}

export function dismissAllInboxNotifications(
  items: ReadonlyArray<InboxNotification>,
  now = Date.now(),
): void {
  if (items.length === 0) return;
  updateActivityState((current) => {
    const withHistory = appendHistoryEvents(
      current,
      items.map((item) => toPersistedEvent(item)),
      now,
    );
    const dismissed = { ...withHistory.dismissed };
    for (const item of items) dismissed[item.key] = now;
    return pruneActivityState({ dismissed, history: withHistory.history }, now);
  });
}

export function clearInboxHistory(): void {
  updateActivityState((current) => ({
    dismissed: current.dismissed,
    history: [],
  }));
}

async function maybeNotifyCompletionToast(event: PersistedInboxEvent): Promise<void> {
  if (event.kind !== "completed") return;
  const pref = readInboxNotificationsPref();
  if (!pref.completionToasts || !pref.completed) return;
  if (typeof window !== "undefined" && window.location.pathname.includes(event.threadId)) {
    return;
  }
  const m = await getMessages();
  toastManager.add({
    title: m(msg("Thread finished")),
    description: event.threadTitle || m(msg("Untitled thread")),
    type: "info",
  });
}

/**
 * Watches quiet thread shells across connected environments to record transitions (completions,
 * failures, PR changes) into the inbox activity history and fire optional completion toasts.
 */
export function startInboxActivityTracking(): () => void {
  const seen = new Map<string, ThreadTransitionSnapshot>();
  let queued: ReturnType<typeof setTimeout> | undefined;

  const update = () => {
    queued = undefined;
    const shells = appAtomRegistry.get(environmentThreadShells.quietThreadShellsAtom);
    const now = Date.now();
    const newEvents: PersistedInboxEvent[] = [];
    const activeKeys = new Set<string>();

    for (const shell of shells) {
      const key = scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id));
      activeKeys.add(key);
      const previous = seen.get(key);
      if (previous !== undefined) {
        newEvents.push(...detectThreadTransitionEvents(previous, shell, now));
      }
      seen.set(key, captureThreadTransitionSnapshot(shell));
    }

    for (const key of seen.keys()) {
      if (!activeKeys.has(key)) seen.delete(key);
    }

    if (newEvents.length === 0) return;
    updateActivityState((current) => appendHistoryEvents(current, newEvents, now));
    for (const event of newEvents) {
      void maybeNotifyCompletionToast(event);
    }
  };

  const unsubscribe = appAtomRegistry.subscribe(
    environmentThreadShells.quietThreadShellsAtom,
    () => {
      queued ??= setTimeout(update);
    },
    { immediate: true },
  );

  return () => {
    unsubscribe();
    clearTimeout(queued);
    seen.clear();
  };
}
