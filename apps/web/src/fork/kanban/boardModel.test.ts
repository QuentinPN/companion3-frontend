import { EnvironmentId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import { describe, expect, it } from "vite-plus/test";

import { makeThreadFixture, type ThreadFixtureOverrides } from "../../test-fixtures";
import {
  buildBoard,
  columnOf,
  groupCardsByProject,
  openPullRequestChips,
  subagentCounts,
  trackWaits,
  usageLevel,
  type BoardCard,
  type BoardContext,
  type BoardProject,
} from "./boardModel";

const NOW = Date.parse("2026-12-03T12:00:00.000Z");
const environmentId = EnvironmentId.make("environment-test");

const running = {
  status: "running",
  activeRunId: RunId.make("run-1"),
  providerInstanceId: ProviderInstanceId.make("codex"),
  providerName: null,
  lastError: null,
  updatedAt: "2026-12-03T11:00:00.000Z",
} as const;

const settled = { ...running, status: "completed", activeRunId: null } as const;

function thread(id: string, overrides: ThreadFixtureOverrides = {}) {
  return makeThreadFixture({ environmentId, id: ThreadId.make(id), title: id, ...overrides });
}

function subagentOf(parent: string, id: string, overrides: ThreadFixtureOverrides = {}) {
  return thread(id, {
    lineage: {
      rootThreadId: ThreadId.make(parent),
      parentThreadId: ThreadId.make(parent),
      relationshipToParent: "subagent",
    },
    ...overrides,
  });
}

const context = (overrides: Partial<BoardContext> = {}): BoardContext => ({
  now: NOW,
  delegatedUnderParent: new Set(),
  waits: {},
  projectOf: () => null,
  lastVisitedAt: (shell) => shell.lastVisitedAt ?? undefined,
  ...overrides,
});

const titles = (cards: ReadonlyArray<BoardCard>) => cards.map((card) => card.title);

function link(
  snapshot: Partial<NonNullable<ThreadPullRequestLink["snapshot"]>> | null,
  number = 7,
) {
  return {
    number,
    source: "agent",
    snapshot: snapshot && { state: "open", isDraft: false, ...snapshot },
  } as ThreadPullRequestLink;
}

describe("columnOf", () => {
  it.each([
    ["approval", false, "needs-you"],
    ["input", false, "needs-you"],
    ["request", false, "needs-you"],
    ["preparing", false, "working"],
    ["working", true, "working"],
    ["waiting", false, "working"],
    ["offline", false, "ready"],
    ["failed", false, "failed"],
    ["limited", false, "failed"],
    ["ready", false, "ready"],
    ["ready", true, "review"],
  ] as const)("%s with open pull request %s goes to %s", (status, hasPullRequest, column) => {
    expect(columnOf(status, hasPullRequest)).toBe(column);
  });
});

describe("buildBoard", () => {
  it("files each thread under the column its sidebar status maps to", () => {
    const board = buildBoard(
      [
        thread("asks", { hasPendingApprovals: true }),
        thread("busy", { runtime: running }),
        thread("done"),
        thread("reviewed", { pullRequests: [link({})] }),
      ],
      context(),
      { projectKey: null, showParked: false },
    );
    expect(titles(board["needs-you"])).toEqual(["asks"]);
    expect(titles(board.working)).toEqual(["busy"]);
    expect(titles(board.ready)).toEqual(["done"]);
    expect(titles(board.review)).toEqual(["reviewed"]);
  });

  it("files an idle runtime under Ready, not Working", () => {
    const board = buildBoard(
      [thread("idle", { runtime: { ...running, status: "idle", activeRunId: null } })],
      context(),
      { projectKey: null, showParked: false },
    );
    expect(titles(board.working)).toEqual([]);
    expect(titles(board.ready)).toEqual(["idle"]);
  });

  it("hides subagent, archived, settled and snoozed threads unless parked ones are shown", () => {
    const shells = [
      thread("kept"),
      subagentOf("kept", "child"),
      thread("archived", { archivedAt: "2026-12-01T00:00:00.000Z" }),
      thread("settled", { settledOverride: "settled" }),
      thread("snoozed", { snoozedUntil: "2026-12-04T00:00:00.000Z" }),
    ];
    const hidden = buildBoard(shells, context(), { projectKey: null, showParked: false });
    const shown = buildBoard(shells, context(), { projectKey: null, showParked: true });
    expect(titles(hidden.ready)).toEqual(["kept"]);
    expect(titles(shown.ready).toSorted()).toEqual(["kept", "settled", "snoozed"]);
  });

  it("keeps only the chosen project's threads", () => {
    const api: BoardProject = { key: "api", name: "API" };
    const projectOf: BoardContext["projectOf"] = (shell) => (shell.title === "mine" ? api : null);
    const board = buildBoard([thread("mine"), thread("other")], context({ projectOf }), {
      projectKey: "api",
      showParked: false,
    });
    expect(titles(board.ready)).toEqual(["mine"]);
  });

  it("marks only a ready thread whose run settled after the last visit as unread", () => {
    const latestRun = {
      runId: RunId.make("run-1"),
      status: "completed",
      requestedAt: null,
      startedAt: null,
      completedAt: "2026-12-03T10:00:00.000Z",
      assistantMessageId: null,
    } as const;
    const board = buildBoard(
      [
        thread("new", { latestRun, runtime: settled, lastVisitedAt: "2026-12-03T09:00:00.000Z" }),
        thread("seen", { latestRun, runtime: settled, lastVisitedAt: "2026-12-03T11:00:00.000Z" }),
        thread("never-opened", { latestRun, runtime: settled, lastVisitedAt: null }),
      ],
      context(),
      { projectKey: null, showParked: false },
    );
    expect(board.ready.filter((card) => card.unread).map((card) => card.title)).toEqual(["new"]);
  });

  it("sorts each column by last update, newest first", () => {
    const old = thread("old");
    const fresh = { ...thread("fresh"), updatedAt: "2026-12-03T11:00:00.000Z" };
    const board = buildBoard([old, fresh], context(), { projectKey: null, showParked: false });
    expect(titles(board.ready)).toEqual(["fresh", "old"]);
  });

  it("dates a Waiting thread from its settled run, else from the tracked wait of that run", () => {
    const waiting = (id: string, completedAt: string | null) =>
      thread(id, {
        pendingBackgroundTasks: [{ kind: "subagent", taskId: "t", awaited: true } as never],
        latestRun: {
          runId: RunId.make("run-2"),
          status: "completed",
          requestedAt: null,
          startedAt: null,
          completedAt,
          assistantMessageId: null,
        },
        runtime: { ...running, status: "idle", activeRunId: null },
      });
    const board = buildBoard(
      [waiting("settled", "2026-12-03T10:00:00.000Z"), waiting("tracked", null)],
      context({
        waits: {
          [`${environmentId}:tracked`]: { runKey: "run-2", since: NOW - 5 * 60_000 },
          [`${environmentId}:settled`]: { runKey: "run-2", since: NOW - 1 },
        },
      }),
      { projectKey: null, showParked: false },
    );
    const since = (title: string) =>
      board.working.find((card) => card.title === title)?.waitingSince;
    expect(since("settled")).toBe(Date.parse("2026-12-03T10:00:00.000Z"));
    expect(since("tracked")).toBe(NOW - 5 * 60_000);
  });
});

describe("subagentCounts", () => {
  it("counts a child thread once whether its own row or its parent's task names it", () => {
    const parent = thread("parent", {
      pendingBackgroundTasks: [
        { kind: "subagent", taskId: "a", childThreadId: ThreadId.make("child") },
        { kind: "subagent", taskId: "b" },
        { kind: "command", taskId: "c" },
      ] as never,
    });
    const counts = subagentCounts([
      parent,
      subagentOf("parent", "child", { runtime: running }),
      subagentOf("parent", "idle-child"),
    ]);
    expect(counts.get(`${environmentId}:parent`)).toBe(2);
  });

  it("credits a nested subagent to the first thread above that is not one", () => {
    const counts = subagentCounts([
      thread("top"),
      subagentOf("top", "mid"),
      subagentOf("mid", "leaf", { runtime: running }),
    ]);
    expect(counts.get(`${environmentId}:top`)).toBe(1);
  });
});

describe("openPullRequestChips", () => {
  it("skips pull requests that are not open and links without a snapshot", () => {
    const chips = openPullRequestChips([
      link({ state: "merged" }, 1),
      link(null, 2),
      link({ state: "open" }, 3),
    ]);
    expect(chips.map((chip) => chip.number)).toEqual([3]);
  });

  it("shows behind only without conflicts, since a conflict needs more than a rebase", () => {
    const [conflicting, behind] = openPullRequestChips([
      link({ mergeability: "conflicting", rebaseRequired: true }, 1),
      link({ mergeability: "mergeable", rebaseRequired: true }, 2),
    ]);
    expect([conflicting?.conflicts, conflicting?.behind]).toEqual([true, false]);
    expect([behind?.conflicts, behind?.behind]).toEqual([false, true]);
  });

  it("leaves out a review decision that asks for nothing", () => {
    const [chip] = openPullRequestChips([link({ reviewDecision: "review-required" })]);
    expect(chip?.review).toBeNull();
  });
});

describe("groupCardsByProject", () => {
  const card = (title: string, project: BoardProject | null) =>
    ({ title, project }) as unknown as BoardCard;

  it("orders projects A to Z with the project-less group last, keeping each group's order", () => {
    const beta: BoardProject = { key: "b", name: "beta" };
    const alpha: BoardProject = { key: "a", name: "Alpha" };
    const groups = groupCardsByProject([
      card("1", null),
      card("2", beta),
      card("3", alpha),
      card("4", beta),
    ]);
    expect(groups.map((group) => [group.project?.name ?? null, titles(group.cards)])).toEqual([
      ["Alpha", ["3"]],
      ["beta", ["2", "4"]],
      [null, ["1"]],
    ]);
  });
});

describe("trackWaits", () => {
  const MINUTE = 60_000;
  const none = new Map<string, string | null>();

  it("starts a wait only for a thread first seen in another state", () => {
    const first = trackWaits({}, none, [{ key: "a", wait: "run-1" }], NOW);
    expect(first.records).toEqual({});
    const later = trackWaits(first.records, first.seen, [{ key: "a", wait: null }], NOW);
    const waiting = trackWaits(
      later.records,
      later.seen,
      [{ key: "a", wait: "run-1" }],
      NOW + MINUTE,
    );
    expect(waiting.records).toEqual({ a: { runKey: "run-1", since: NOW + MINUTE } });
  });

  it("drops the record once the thread is seen not waiting, and keeps those of unlisted threads", () => {
    const records = {
      a: { runKey: "run-1", since: NOW },
      b: { runKey: "run-1", since: NOW },
    };
    const seen = new Map([["a", "run-1"]]);
    const next = trackWaits(records, seen, [{ key: "a", wait: null }], NOW);
    expect(Object.keys(next.records)).toEqual(["b"]);
  });

  it("restarts the wait when the thread waits on a new run", () => {
    const records = { a: { runKey: "run-1", since: NOW } };
    const next = trackWaits(
      records,
      new Map([["a", "run-1"]]),
      [{ key: "a", wait: "run-2" }],
      NOW + MINUTE,
    );
    expect(next.records).toEqual({ a: { runKey: "run-2", since: NOW + MINUTE } });
  });

  it("forgets waits older than 30 days and keeps only the 200 newest", () => {
    const day = 24 * 60 * MINUTE;
    const records = Object.fromEntries([
      ["ancient", { runKey: "r", since: NOW - 31 * day }],
      ...Array.from(
        { length: 201 },
        (_, index) => [`t${index}`, { runKey: "r", since: NOW - index }] as const,
      ),
    ]);
    const kept = Object.keys(trackWaits(records, none, [], NOW).records);
    expect(kept).toHaveLength(200);
    expect(kept).not.toContain("ancient");
    expect(kept).not.toContain("t200");
  });
});

describe("usageLevel", () => {
  it.each([
    [0, "calm"],
    [69, "calm"],
    [70, "rising"],
    [89, "rising"],
    [90, "high"],
    [100, "high"],
  ] as const)("reads %s percent spent as %s", (used, level) => {
    expect(usageLevel(used)).toBe(level);
  });
});
