import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import {
  effectiveSnoozed,
  hasUnseenRunFailure,
  isThreadWokeUnseen,
  threadWokeAt,
} from "@t3tools/client-runtime/state/thread-settled";
import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { resolveThreadLastVisitedAt } from "../../components/Sidebar.logic";
import { resolveForkThreadStatus } from "../threadStatus";

export type ProjectRailBadgeKind =
  | "approval"
  | "input"
  | "action"
  | "request"
  | "limited"
  | "failed"
  | "done"
  | "woke"
  | "working";

export interface ProjectRailBadge {
  readonly kind: ProjectRailBadgeKind;
  readonly attention: number;
  readonly failed: number;
  readonly done: number;
  readonly woke: number;
  readonly working: number;
}

export interface ProjectRailGroupRef {
  readonly projectKey: string;
  readonly memberProjectRefs: ReadonlyArray<{
    readonly environmentId: EnvironmentThreadShell["environmentId"];
    readonly projectId: EnvironmentThreadShell["projectId"];
  }>;
}

const BADGE_RANK: Readonly<Record<ProjectRailBadgeKind, number>> = {
  approval: 9,
  input: 8,
  action: 7,
  request: 6,
  limited: 5,
  failed: 4,
  done: 3,
  woke: 2,
  working: 1,
};

function threadProjectKey(thread: Pick<EnvironmentThreadShell, "environmentId" | "projectId">) {
  return `${thread.environmentId}:${thread.projectId}`;
}

function activeVisibleThreads(
  threads: readonly EnvironmentThreadShell[],
  delegatedUnderParent: ReadonlySet<string>,
  now: string,
) {
  return filterVisibleThreadListThreads(threads, { delegatedUnderParent }).filter(
    (thread) => thread.settledOverride !== "settled" && !effectiveSnoozed(thread, { now }),
  );
}

function resolveThreadRailKind(
  thread: EnvironmentThreadShell,
  lastVisitedAt: string | undefined,
  now: string,
): ProjectRailBadgeKind | null {
  const seen = lastVisitedAt === thread.lastVisitedAt ? thread : { ...thread, lastVisitedAt };
  const status = resolveForkThreadStatus(seen);
  switch (status) {
    case "approval":
    case "input":
    case "action":
    case "request":
    case "limited":
    case "failed":
      return status;
    case "preparing":
    case "working":
    case "waiting":
      return "working";
    case "ready":
      if (hasUnseenCompletion(seen)) return "done";
      if (
        isThreadWokeUnseen({
          wokeAt: threadWokeAt(thread, { now }),
          settled: false,
          lastVisitedAt,
          latestRunCompletedAt: thread.latestRun?.completedAt ?? null,
        })
      ) {
        return "woke";
      }
      return null;
    case "connecting":
    case "reconnecting":
    case "offline":
      return null;
  }
}

export function resolveProjectRailBadges(input: {
  readonly groups: readonly ProjectRailGroupRef[];
  readonly threads: readonly EnvironmentThreadShell[];
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly localLastVisitedAtById: Readonly<Record<string, string>>;
  readonly now: string;
}): ReadonlyMap<string, ProjectRailBadge> {
  const projectKeyByMember = new Map<string, string>();
  for (const group of input.groups) {
    for (const ref of group.memberProjectRefs) {
      projectKeyByMember.set(threadProjectKey(ref), group.projectKey);
    }
  }
  const tallies = new Map<
    string,
    {
      kind: ProjectRailBadgeKind;
      attention: number;
      failed: number;
      done: number;
      woke: number;
      working: number;
    }
  >();
  for (const thread of activeVisibleThreads(input.threads, input.delegatedUnderParent, input.now)) {
    const projectKey = projectKeyByMember.get(threadProjectKey(thread));
    if (projectKey === undefined) continue;
    const threadKey = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    const lastVisitedAt = resolveThreadLastVisitedAt(
      thread.lastVisitedAt,
      input.localLastVisitedAtById[threadKey],
    );
    const kind = resolveThreadRailKind(thread, lastVisitedAt, input.now);
    if (kind === null) continue;
    let tally = tallies.get(projectKey);
    if (!tally) {
      tally = { kind, attention: 0, failed: 0, done: 0, woke: 0, working: 0 };
      tallies.set(projectKey, tally);
    } else if (BADGE_RANK[kind] > BADGE_RANK[tally.kind]) {
      tally.kind = kind;
    }
    if (
      kind === "approval" ||
      kind === "input" ||
      kind === "action" ||
      kind === "request" ||
      kind === "limited"
    ) {
      tally.attention += 1;
    } else {
      tally[kind] += 1;
    }
  }
  return tallies;
}

/** One badge for a rail folder: its members' most urgent kind, with their counts summed. */
export function combineProjectRailBadges(
  badges: ReadonlyArray<ProjectRailBadge | undefined>,
): ProjectRailBadge | null {
  let combined: ProjectRailBadge | null = null;
  for (const badge of badges) {
    if (!badge) continue;
    combined = combined
      ? {
          kind: BADGE_RANK[badge.kind] > BADGE_RANK[combined.kind] ? badge.kind : combined.kind,
          attention: combined.attention + badge.attention,
          failed: combined.failed + badge.failed,
          done: combined.done + badge.done,
          woke: combined.woke + badge.woke,
          working: combined.working + badge.working,
        }
      : badge;
  }
  return combined;
}

function latestTimestamp(
  candidates: ReadonlyArray<string | null | undefined>,
  fallback: string,
): string {
  let best: string | null = null;
  let bestMs = Number.NEGATIVE_INFINITY;
  for (const candidate of candidates) {
    if (!candidate) continue;
    const ms = Date.parse(candidate);
    if (Number.isNaN(ms)) continue;
    if (ms > bestMs) {
      bestMs = ms;
      best = candidate;
    }
  }
  return best ?? fallback;
}

export function collectUnreadProjectThreads(input: {
  readonly group: ProjectRailGroupRef;
  readonly threads: readonly EnvironmentThreadShell[];
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly localLastVisitedAtById: Readonly<Record<string, string>>;
  readonly now: string;
}): Array<{ readonly ref: ScopedThreadRef; readonly visitedAt: string }> {
  const memberKeys = new Set(input.group.memberProjectRefs.map(threadProjectKey));
  const unread: Array<{ readonly ref: ScopedThreadRef; readonly visitedAt: string }> = [];
  for (const thread of activeVisibleThreads(input.threads, input.delegatedUnderParent, input.now)) {
    if (!memberKeys.has(threadProjectKey(thread))) continue;
    const ref = scopeThreadRef(thread.environmentId, thread.id);
    const lastVisitedAt = resolveThreadLastVisitedAt(
      thread.lastVisitedAt,
      input.localLastVisitedAtById[scopedThreadKey(ref)],
    );
    const seen = lastVisitedAt === thread.lastVisitedAt ? thread : { ...thread, lastVisitedAt };
    const wokeAt = threadWokeAt(thread, { now: input.now });
    const isUnread =
      hasUnseenCompletion(seen) ||
      hasUnseenRunFailure(seen) ||
      isThreadWokeUnseen({
        wokeAt,
        settled: false,
        lastVisitedAt,
        latestRunCompletedAt: thread.latestRun?.completedAt ?? null,
      });
    if (!isUnread) continue;
    // Prefer server-origin timestamps so client clock skew cannot swallow future completions.
    const visitedAt = latestTimestamp(
      [
        thread.updatedAt,
        thread.latestRun?.completedAt,
        thread.latestRun?.startedAt,
        thread.latestRun?.requestedAt,
        wokeAt,
      ],
      input.now,
    );
    unread.push({ ref, visitedAt });
  }
  return unread;
}
