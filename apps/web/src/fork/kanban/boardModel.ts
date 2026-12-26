import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  type EnvironmentThreadShell,
  resolveThreadWorkingStartedAt,
} from "@t3tools/client-runtime/state/models";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import { visibleThreadPullRequests } from "@t3tools/shared/threadPullRequests";
import * as DateTime from "effect/DateTime";
import { msg } from "gt-react";

import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import {
  hasUnseenCompletion,
  type ThreadListStatus as SidebarThreadStatus,
} from "@t3tools/client-runtime/state/thread-status";
import { resolveForkThreadStatus } from "../threadStatus";

export type BoardColumnId = "needs-you" | "working" | "review" | "ready" | "failed";

export const BOARD_COLUMNS: ReadonlyArray<{
  readonly id: BoardColumnId;
  /** A `msg()` string; resolve it with `useMessages()`. */
  readonly title: string;
  /** Hidden while empty when false. */
  readonly always: boolean;
}> = [
  { id: "needs-you", title: msg("Needs you"), always: true },
  { id: "working", title: msg("Working"), always: true },
  { id: "review", title: msg("In review"), always: true },
  { id: "ready", title: msg("Ready"), always: true },
  { id: "failed", title: msg("Failed"), always: false },
];

export function columnOf(status: SidebarThreadStatus, hasOpenPullRequest: boolean): BoardColumnId {
  switch (status) {
    case "approval":
    case "input":
    case "action":
    case "request":
      return "needs-you";
    case "failed":
    case "limited":
      return "failed";
    case "ready":
      return hasOpenPullRequest ? "review" : "ready";
    case "connecting":
    case "reconnecting":
    case "offline":
      return "ready";
    default:
      return "working";
  }
}

const CHECKS = ["passing", "failing", "pending"] as const;
const REVIEWS = ["approved", "changes-requested"] as const;

export interface PullRequestChip {
  readonly number: number;
  readonly draft: boolean;
  readonly checks: (typeof CHECKS)[number] | null;
  readonly conflicts: boolean;
  /** Needs a rebase; never set together with conflicts. */
  readonly behind: boolean;
  readonly review: (typeof REVIEWS)[number] | null;
  readonly additions: number | null;
  readonly deletions: number | null;
  readonly changedFiles: number | null;
}

/** One chip per open pull request; the other states are no work for the board. */
export function openPullRequestChips(
  links: ReadonlyArray<ThreadPullRequestLink>,
): PullRequestChip[] {
  return visibleThreadPullRequests(links).flatMap(({ number, snapshot }) => {
    if (snapshot?.state !== "open") return [];
    const conflicts = snapshot.mergeability === "conflicting";
    return {
      number,
      draft: snapshot.isDraft,
      checks: CHECKS.find((checks) => checks === snapshot.checksState) ?? null,
      conflicts,
      behind: snapshot.rebaseRequired === true && !conflicts,
      review: REVIEWS.find((review) => review === snapshot.reviewDecision) ?? null,
      additions: snapshot.additions ?? null,
      deletions: snapshot.deletions ?? null,
      changedFiles: snapshot.changedFiles ?? null,
    };
  });
}

export interface BoardProject {
  readonly key: string;
  readonly name: string;
}

export interface BoardCard {
  readonly key: string;
  readonly environmentId: EnvironmentThreadShell["environmentId"];
  readonly threadId: EnvironmentThreadShell["id"];
  readonly title: string;
  readonly column: BoardColumnId;
  readonly status: SidebarThreadStatus;
  readonly project: BoardProject | null;
  readonly branch: string | null;
  readonly worktreePath: string | null;
  readonly model: string | null;
  readonly pullRequests: ReadonlyArray<PullRequestChip>;
  readonly subagents: number;
  readonly unread: boolean;
  readonly updatedAt: number;
  /** When the thread entered Needs you or Working, when the shell says. */
  readonly since: number | null;
  /** How long a Waiting thread has waited from, when known. */
  readonly waitingSince: number | null;
}

export type WaitRecords = Readonly<
  Record<string, { readonly runKey: string; readonly since: number }>
>;

export interface BoardContext {
  readonly now: number;
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly waits: WaitRecords;
  readonly projectOf: (shell: EnvironmentThreadShell) => BoardProject | null;
  /** The visit time to judge unread by: the server's, else this device's. */
  readonly lastVisitedAt: (shell: EnvironmentThreadShell) => string | undefined;
}

export interface BoardOptions {
  readonly projectKey: string | null;
  readonly showParked: boolean;
}

export const shellKey = (shell: Pick<EnvironmentThreadShell, "environmentId" | "id">) =>
  scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id));

function ownerKey(
  shell: EnvironmentThreadShell,
  byKey: ReadonlyMap<string, EnvironmentThreadShell>,
): string {
  let current = shell;
  for (let hops = 0; hops < 20 && current.lineage.relationshipToParent === "subagent"; hops += 1) {
    const parentId = current.lineage.parentThreadId;
    const parent =
      parentId === null
        ? undefined
        : byKey.get(scopedThreadKey(scopeThreadRef(current.environmentId, parentId)));
    if (!parent) break;
    current = parent;
  }
  return shellKey(current);
}

/**
 * Running subagents per top-level thread: working subagent threads, plus the subagent tasks a
 * shell lists. Claude Code's own subagents have no thread, only such a task; a task naming a child
 * thread counts with that thread, once.
 */
export function subagentCounts(
  shells: ReadonlyArray<EnvironmentThreadShell>,
): ReadonlyMap<string, number> {
  const byKey = new Map(shells.map((shell) => [shellKey(shell), shell] as const));
  const running = new Map<string, Set<string>>();
  const add = (owner: string, id: string) => {
    const ids = running.get(owner);
    if (ids) ids.add(id);
    else running.set(owner, new Set([id]));
  };
  for (const shell of shells) {
    const isSubagent = shell.lineage.relationshipToParent === "subagent";
    const hasTasks = shell.pendingBackgroundTasks.length > 0;
    if (!hasTasks && !(isSubagent && isThreadWorking(shell))) continue;
    const owner = ownerKey(shell, byKey);
    if (isSubagent && isThreadWorking(shell)) add(owner, shellKey(shell));
    for (const task of shell.pendingBackgroundTasks) {
      if (task.kind !== "subagent") continue;
      add(
        owner,
        task.childThreadId
          ? scopedThreadKey(scopeThreadRef(shell.environmentId, task.childThreadId))
          : `task:${task.taskId}`,
      );
    }
  }
  return new Map([...running].map(([owner, ids]) => [owner, ids.size] as const));
}

const toMillis = (value: string | null | undefined) => {
  const ms = Date.parse(value ?? "");
  return Number.isFinite(ms) ? ms : null;
};

/** The wait a Waiting thread is in, named by its latest run; null when it is not waiting. */
export const waitKeyOf = (status: SidebarThreadStatus, shell: EnvironmentThreadShell) =>
  status === "waiting" ? String(shell.latestRun?.runId ?? "") : null;

function sinceOf(
  column: BoardColumnId,
  status: SidebarThreadStatus,
  shell: EnvironmentThreadShell,
): number | null {
  if (column === "needs-you") {
    const request = shell.source.pendingRuntimeRequest;
    return request ? DateTime.toEpochMillis(request.createdAt) : toMillis(shell.pendingUserInputAt);
  }
  // A thread waiting on its subagents or another thread has no run of its own to time.
  if (column === "working" && status !== "waiting") {
    return toMillis(resolveThreadWorkingStartedAt(shell));
  }
  return null;
}

function waitingSinceOf(
  key: string,
  status: SidebarThreadStatus,
  shell: EnvironmentThreadShell,
  waits: WaitRecords,
): number | null {
  const runKey = waitKeyOf(status, shell);
  if (runKey === null) return null;
  const record = waits[key];
  return (
    toMillis(shell.latestRun?.completedAt) ??
    (record?.runKey === runKey && Number.isFinite(record.since) ? record.since : null)
  );
}

const byUpdatedDesc = (a: BoardCard, b: BoardCard) => b.updatedAt - a.updatedAt;

/** The board's cards by column, newest update first. Subagent and archived threads are not cards. */
export function buildBoard(
  shells: ReadonlyArray<EnvironmentThreadShell>,
  context: BoardContext,
  options: BoardOptions,
): Record<BoardColumnId, BoardCard[]> {
  const board: Record<BoardColumnId, BoardCard[]> = {
    "needs-you": [],
    working: [],
    review: [],
    ready: [],
    failed: [],
  };
  const nowIso = new Date(context.now).toISOString();
  const subagents = subagentCounts(shells);
  for (const shell of filterVisibleThreadListThreads(shells, {
    delegatedUnderParent: context.delegatedUnderParent,
  })) {
    const parked = shell.settledOverride === "settled" || effectiveSnoozed(shell, { now: nowIso });
    if (parked && !options.showParked) continue;
    const project = context.projectOf(shell);
    if (options.projectKey !== null && project?.key !== options.projectKey) continue;

    const lastVisitedAt = context.lastVisitedAt(shell);
    const seen = lastVisitedAt === shell.lastVisitedAt ? shell : { ...shell, lastVisitedAt };
    const status = resolveForkThreadStatus(seen);
    const pullRequests = openPullRequestChips(shell.pullRequests);
    const column = columnOf(status, pullRequests.length > 0);
    const key = shellKey(shell);
    board[column].push({
      key,
      environmentId: shell.environmentId,
      threadId: shell.id,
      title: shell.title,
      column,
      status,
      project,
      branch: shell.branch,
      worktreePath: shell.worktreePath,
      model: shell.modelSelection.model || null,
      pullRequests,
      subagents: subagents.get(key) ?? 0,
      unread: status === "ready" && hasUnseenCompletion(seen),
      updatedAt: Math.max(toMillis(shell.updatedAt) ?? 0, toMillis(shell.createdAt) ?? 0),
      since: sinceOf(column, status, shell),
      waitingSince: waitingSinceOf(key, status, shell, context.waits),
    });
  }
  for (const cards of Object.values(board)) cards.sort(byUpdatedDesc);
  return board;
}

/** Cards split by project, projects A to Z with the project-less group last; each keeps its order. */
export function groupCardsByProject(
  cards: ReadonlyArray<BoardCard>,
): Array<{ readonly project: BoardProject | null; readonly cards: BoardCard[] }> {
  const groups = new Map<string, { project: BoardProject | null; cards: BoardCard[] }>();
  for (const card of cards) {
    const key = card.project?.key ?? "";
    const group = groups.get(key);
    if (group) group.cards.push(card);
    else groups.set(key, { project: card.project, cards: [card] });
  }
  return [...groups.values()].toSorted(
    (a, b) =>
      Number(a.project === null) - Number(b.project === null) ||
      (a.project?.name ?? "").localeCompare(b.project?.name ?? "") ||
      (a.project?.key ?? "").localeCompare(b.project?.key ?? ""),
  );
}

// T3 sends no start time for a wait on another thread or on background work, so the board notes
// when it sees a thread start waiting. A wait already under way when first seen began at an
// unknown time and gets no record; a record goes once its thread is seen not waiting.
const WAIT_MAX_AGE_MS = 30 * 24 * 60 * 60_000;
const WAIT_MAX_RECORDS = 200;

export interface WaitObservation {
  readonly key: string;
  /** The wait's run key, or null when the thread is not waiting. */
  readonly wait: string | null;
}

/**
 * `seen` maps each thread listed so far to its last wait key. Threads not listed keep their
 * record, since T3 lists them bit by bit after a reload; records older than 30 days go, and only
 * the 200 newest stay, so deleted threads do not pile up.
 */
export function trackWaits(
  records: WaitRecords,
  seen: ReadonlyMap<string, string | null>,
  observations: ReadonlyArray<WaitObservation>,
  now: number,
): { records: WaitRecords; seen: Map<string, string | null> } {
  const next = { ...records };
  const nextSeen = new Map(seen);
  for (const { key, wait } of observations) {
    const changed = nextSeen.has(key) && nextSeen.get(key) !== wait;
    nextSeen.set(key, wait);
    if (wait === null || (next[key] && next[key].runKey !== wait)) delete next[key];
    if (wait !== null && !next[key] && changed) next[key] = { runKey: wait, since: now };
  }
  const kept = Object.entries(next)
    .filter(([, record]) => now - record.since <= WAIT_MAX_AGE_MS)
    .toSorted((a, b) => b[1].since - a[1].since)
    .slice(0, WAIT_MAX_RECORDS);
  return { records: Object.fromEntries(kept), seen: nextSeen };
}

export type UsageLevel = "calm" | "rising" | "high";

/** Calm below 70 percent spent, rising below 90, high from 90. */
export const usageLevel = (used: number): UsageLevel =>
  used >= 90 ? "high" : used >= 70 ? "rising" : "calm";
