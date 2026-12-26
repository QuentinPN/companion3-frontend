import { EnvironmentId, ProjectId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import { describe, expect, it } from "vite-plus/test";

import { makeThreadFixture } from "../../test-fixtures";
import {
  collectUnreadProjectThreads,
  resolveProjectRailBadges,
  type ProjectRailGroupRef,
} from "./projectRailStatus";

const environmentId = EnvironmentId.make("local");
const projectAId = ProjectId.make("project-a");
const projectBId = ProjectId.make("project-b");
const NOW = "2026-12-20T20:30:00.000Z";

const groupA: ProjectRailGroupRef = {
  projectKey: "local:/projects/a",
  memberProjectRefs: [{ environmentId, projectId: projectAId }],
};

const groupB: ProjectRailGroupRef = {
  projectKey: "local:/projects/b",
  memberProjectRefs: [{ environmentId, projectId: projectBId }],
};

const runningRuntime: NonNullable<EnvironmentThreadShell["runtime"]> = {
  status: "running",
  activeRunId: null,
  providerInstanceId: ProviderInstanceId.make("codex"),
  providerName: null,
  lastError: null,
  lastErrorClass: null,
  lastErrorCode: null,
  usageLimitResetAt: null,
  updatedAt: "2026-12-20T20:20:00.000Z",
};

const completedRun = (completedAt: string): NonNullable<EnvironmentThreadShell["latestRun"]> => ({
  runId: RunId.make(`run-${completedAt}`),
  status: "completed",
  requestedAt: "2026-12-20T20:00:00.000Z",
  startedAt: "2026-12-20T20:00:05.000Z",
  completedAt,
  assistantMessageId: null,
});

function makeThread(
  id: string,
  projectId: ProjectId,
  overrides: Partial<EnvironmentThreadShell> = {},
): EnvironmentThreadShell {
  return {
    ...makeThreadFixture({ id: ThreadId.make(id), projectId, environmentId }),
    updatedAt: "2026-12-20T20:00:00.000Z",
    lastVisitedAt: "2026-12-20T20:00:00.000Z",
    ...overrides,
  };
}

describe("resolveProjectRailBadges", () => {
  it("ignores archived, settled, snoozed, subagent, side-chat, delegated, and idle threads", () => {
    const parent = makeThread("parent", projectAId);
    const archived = makeThread("archived", projectAId, {
      archivedAt: "2026-12-20T20:01:00.000Z",
      latestRun: completedRun("2026-12-20T20:10:00.000Z"),
    });
    const settled = makeThread("settled", projectAId, {
      settledOverride: "settled",
      latestRun: completedRun("2026-12-20T20:10:00.000Z"),
    });
    const snoozed = makeThread("snoozed", projectAId, {
      snoozedAt: "2026-12-20T20:00:00.000Z",
      snoozedUntil: "2026-12-20T21:00:00.000Z",
      latestRun: completedRun("2026-12-20T20:10:00.000Z"),
    });
    const subagent = makeThread("subagent", projectAId, {
      lineage: {
        parentThreadId: parent.id,
        relationshipToParent: "subagent",
        rootThreadId: parent.id,
      },
      latestRun: completedRun("2026-12-20T20:10:00.000Z"),
    });
    const sideChat = makeThread("side-chat", projectAId, {
      lineage: {
        parentThreadId: parent.id,
        relationshipToParent: "fork",
        rootThreadId: parent.id,
        sideChat: true,
      },
      latestRun: completedRun("2026-12-20T20:10:00.000Z"),
    });
    const delegated = makeThread("delegated", projectAId, {
      latestRun: completedRun("2026-12-20T20:10:00.000Z"),
    });
    const idle = makeThread("idle", projectAId, {
      runtime: { ...runningRuntime, status: "idle" },
      latestRun: completedRun("2026-12-20T19:50:00.000Z"),
    });

    const badges = resolveProjectRailBadges({
      groups: [groupA],
      threads: [parent, archived, settled, snoozed, subagent, sideChat, delegated, idle],
      delegatedUnderParent: new Set([threadKey({ environmentId, threadId: delegated.id })]),
      localLastVisitedAtById: {},
      now: NOW,
    });

    expect(badges.size).toBe(0);
  });

  it("maps each status kind and orders priority from approval down to working", () => {
    const cases: Array<[string, Partial<EnvironmentThreadShell>]> = [
      ["working", { runtime: runningRuntime }],
      [
        "woke",
        {
          snoozedAt: "2026-12-20T19:00:00.000Z",
          snoozedUntil: "2026-12-20T20:15:00.000Z",
        },
      ],
      ["done", { latestRun: completedRun("2026-12-20T20:10:00.000Z") }],
      [
        "failed",
        {
          runtime: { ...runningRuntime, status: "failed" },
          latestRun: {
            runId: RunId.make("run-failed"),
            status: "failed",
            requestedAt: "2026-12-20T20:00:00.000Z",
            startedAt: "2026-12-20T20:00:05.000Z",
            completedAt: "2026-12-20T20:10:00.000Z",
            assistantMessageId: null,
          },
        },
      ],
      [
        "limited",
        {
          runtime: { ...runningRuntime, status: "failed", lastErrorClass: "usage_limit" },
        },
      ],
      ["request", { pendingGuestMessageCount: 1 }],
      [
        "action",
        {
          hasPendingUserInput: true,
          pendingBackgroundTasks: [
            {
              taskId: "task-1",
              kind: "shell",
              label: "Verify",
              needsUserAction: true,
            } as unknown as EnvironmentThreadShell["pendingBackgroundTasks"][number],
          ],
        },
      ],
      ["input", { hasPendingUserInput: true }],
      ["approval", { hasPendingApprovals: true }],
    ];

    const active: EnvironmentThreadShell[] = [];
    for (const [expectedKind, overrides] of cases) {
      active.push(makeThread(expectedKind, projectAId, overrides));
      const badges = resolveProjectRailBadges({
        groups: [groupA],
        threads: active,
        delegatedUnderParent: new Set(),
        localLastVisitedAtById: {},
        now: NOW,
      });
      expect(badges.get(groupA.projectKey)?.kind).toBe(expectedKind);
    }

    const finalBadge = resolveProjectRailBadges({
      groups: [groupA],
      threads: active,
      delegatedUnderParent: new Set(),
      localLastVisitedAtById: {},
      now: NOW,
    }).get(groupA.projectKey);
    expect(finalBadge).toEqual({
      kind: "approval",
      attention: 5,
      failed: 1,
      done: 1,
      woke: 1,
      working: 1,
    });
  });

  it("collects only unread visible active threads for mark-as-read and clears until next event", () => {
    const done = makeThread("done", projectAId, {
      updatedAt: "2026-12-20T20:12:00.000Z",
      latestRun: completedRun("2026-12-20T20:10:00.000Z"),
    });
    const failed = makeThread("failed", projectAId, {
      updatedAt: "2026-12-20T20:11:00.000Z",
      runtime: { ...runningRuntime, status: "failed" },
      latestRun: {
        runId: RunId.make("run-fail"),
        status: "failed",
        requestedAt: "2026-12-20T20:00:00.000Z",
        startedAt: "2026-12-20T20:00:05.000Z",
        completedAt: "2026-12-20T20:15:00.000Z",
        assistantMessageId: null,
      },
    });
    const woke = makeThread("woke", projectAId, {
      updatedAt: "2026-12-20T19:00:00.000Z",
      snoozedAt: "2026-12-20T19:00:00.000Z",
      snoozedUntil: "2026-12-20T20:20:00.000Z",
    });
    const working = makeThread("working", projectAId, { runtime: runningRuntime });
    const alreadyRead = makeThread("read", projectAId, {
      lastVisitedAt: "2026-12-20T20:25:00.000Z",
      latestRun: completedRun("2026-12-20T20:10:00.000Z"),
    });
    const settled = makeThread("settled", projectAId, {
      settledOverride: "settled",
      latestRun: completedRun("2026-12-20T20:10:00.000Z"),
    });
    const snoozed = makeThread("snoozed", projectAId, {
      snoozedAt: "2026-12-20T20:00:00.000Z",
      snoozedUntil: "2026-12-20T21:00:00.000Z",
      latestRun: completedRun("2026-12-20T20:10:00.000Z"),
    });
    const delegated = makeThread("delegated", projectAId, {
      latestRun: completedRun("2026-12-20T20:10:00.000Z"),
    });
    const otherProject = makeThread("other", projectBId, {
      latestRun: completedRun("2026-12-20T20:10:00.000Z"),
    });

    const threads = [
      done,
      failed,
      woke,
      working,
      alreadyRead,
      settled,
      snoozed,
      delegated,
      otherProject,
    ];
    const delegatedUnderParent = new Set([threadKey({ environmentId, threadId: delegated.id })]);

    const unread = collectUnreadProjectThreads({
      group: groupA,
      threads,
      delegatedUnderParent,
      localLastVisitedAtById: {},
      now: NOW,
    });
    expect(unread).toEqual([
      { ref: { environmentId, threadId: done.id }, visitedAt: "2026-12-20T20:12:00.000Z" },
      { ref: { environmentId, threadId: failed.id }, visitedAt: "2026-12-20T20:15:00.000Z" },
      { ref: { environmentId, threadId: woke.id }, visitedAt: "2026-12-20T20:20:00.000Z" },
    ]);

    const visitedById = new Map(unread.map((entry) => [entry.ref.threadId, entry.visitedAt]));
    const afterRead = threads.map((thread) =>
      visitedById.has(thread.id)
        ? { ...thread, lastVisitedAt: visitedById.get(thread.id)! }
        : thread,
    );
    expect(
      collectUnreadProjectThreads({
        group: groupA,
        threads: afterRead,
        delegatedUnderParent,
        localLastVisitedAtById: {},
        now: NOW,
      }),
    ).toEqual([]);
    expect(
      resolveProjectRailBadges({
        groups: [groupA],
        threads: afterRead,
        delegatedUnderParent,
        localLastVisitedAtById: {},
        now: NOW,
      }).get(groupA.projectKey)?.kind,
    ).toBe("working");

    const afterNextDone = afterRead.map((thread) =>
      thread.id === done.id
        ? { ...thread, latestRun: completedRun("2026-12-20T20:25:00.000Z") }
        : thread,
    );
    expect(
      resolveProjectRailBadges({
        groups: [groupA],
        threads: afterNextDone,
        delegatedUnderParent,
        localLastVisitedAtById: {},
        now: NOW,
      }).get(groupA.projectKey)?.kind,
    ).toBe("done");

    const afterNextInput = afterRead.map((thread) =>
      thread.id === done.id ? { ...thread, hasPendingUserInput: true } : thread,
    );
    expect(
      resolveProjectRailBadges({
        groups: [groupA],
        threads: afterNextInput,
        delegatedUnderParent,
        localLastVisitedAtById: {},
        now: NOW,
      }).get(groupA.projectKey)?.kind,
    ).toBe("input");

    expect(
      resolveProjectRailBadges({
        groups: [groupB],
        threads: afterRead,
        delegatedUnderParent,
        localLastVisitedAtById: {},
        now: NOW,
      }).get(groupB.projectKey)?.kind,
    ).toBe("done");
  });
});
