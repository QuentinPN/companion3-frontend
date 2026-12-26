import { threadKey } from "@t3tools/client-runtime/state/entities";
import { EnvironmentId, ProjectId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { makeThreadFixture, type ThreadFixtureOverrides } from "../../test-fixtures";

function createStorage() {
  const store = new Map<string, string>();
  return {
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
    removeItem: (key: string) => void store.delete(key),
    setItem: (key: string, value: string) => void store.set(key, value),
  } satisfies Storage;
}

const STORAGE_KEY = "t3code:sidebar-profiles:v1";
const environmentId = EnvironmentId.make("environment-test");
const projectAId = ProjectId.make("project-a");
const projectBId = ProjectId.make("project-b");
const NOW = "2026-12-03T12:00:00.000Z";

const runningRuntime = {
  status: "running",
  activeRunId: RunId.make("run-1"),
  providerInstanceId: ProviderInstanceId.make("codex"),
  providerName: null,
  lastError: null,
  updatedAt: "2026-12-03T11:00:00.000Z",
} as const;

const completedRuntime = {
  ...runningRuntime,
  status: "completed",
  activeRunId: null,
} as const;

function makeProjectGroup(projectKey: string, projectId: ProjectId): SidebarProjectSnapshot {
  const project = {
    environmentId,
    id: projectId,
    title: projectKey,
    workspaceRoot: `/workspace/${projectKey}`,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-12-03T10:00:00.000Z",
    updatedAt: "2026-12-03T10:00:00.000Z",
  };
  return {
    ...project,
    projectKey,
    displayName: projectKey,
    groupedProjectCount: 1,
    environmentPresence: "local-only",
    allRemoteMembersAreDesktopLocal: false,
    allRemoteMembersAreWsl: false,
    memberProjects: [
      {
        ...project,
        physicalProjectKey: projectKey,
        environmentLabel: null,
      },
    ],
    memberProjectRefs: [{ environmentId, projectId }],
    remoteEnvironmentLabels: [],
    pinned: false,
    archived: false,
  };
}

function makeThread(id: string, projectId: ProjectId, overrides: ThreadFixtureOverrides = {}) {
  return makeThreadFixture({
    environmentId,
    projectId,
    id: ThreadId.make(id),
    title: id,
    ...overrides,
  });
}

describe("useSidebarProfilesStore", () => {
  let storage: ReturnType<typeof createStorage>;

  beforeEach(() => {
    vi.resetModules();
    storage = createStorage();
    vi.stubGlobal("window", { localStorage: storage });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("creates, persists, cycles non-gray colors, and increments duplicate default names", async () => {
    const { useSidebarProfilesStore } = await import("./sidebarProfilesStore");

    const first = useSidebarProfilesStore.getState().createProfile(["group-a"]);
    expect(first.name).toBe("Profile 1");
    expect(first.color).not.toBe("gray");
    expect(useSidebarProfilesStore.getState().activeProfileId).toBe(first.id);

    useSidebarProfilesStore.getState().updateProfile(first.id, { name: "Profile 2" });
    const second = useSidebarProfilesStore.getState().createProfile(["group-b"]);
    expect(second.name).toBe("Profile 3");
    expect(second.color).not.toBe("gray");
    expect(second.color).not.toBe(first.color);
    expect(useSidebarProfilesStore.getState().activeProfileId).toBe(second.id);

    const persisted = JSON.parse(storage.getItem(STORAGE_KEY) ?? "null") as {
      profiles: ReadonlyArray<{ id: string; name: string }>;
      activeProfileId: string | null;
    };
    expect(persisted.activeProfileId).toBe(second.id);
    expect(persisted.profiles.map((entry) => entry.name)).toEqual(["Profile 2", "Profile 3"]);
  });

  it("updates profiles and skips persistence on no-op patches", async () => {
    const { useSidebarProfilesStore } = await import("./sidebarProfilesStore");
    const profile = useSidebarProfilesStore.getState().createProfile(["group-a"]);
    const setItem = vi.spyOn(storage, "setItem");

    useSidebarProfilesStore.getState().updateProfile(profile.id, {
      name: profile.name,
      color: profile.color,
      projectKeys: ["group-a"],
    });
    expect(setItem).not.toHaveBeenCalled();

    useSidebarProfilesStore.getState().updateProfile(profile.id, {
      name: "Work",
      color: "emerald",
      projectKeys: ["group-a", "group-b"],
    });
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(useSidebarProfilesStore.getState().profiles[0]).toMatchObject({
      id: profile.id,
      name: "Work",
      color: "emerald",
      projectKeys: ["group-a", "group-b"],
    });
  });

  it("deletes profiles and clears activeProfileId only when deleting the active profile", async () => {
    const { useSidebarProfilesStore } = await import("./sidebarProfilesStore");
    const first = useSidebarProfilesStore.getState().createProfile(["group-a"]);
    const second = useSidebarProfilesStore.getState().createProfile(["group-b"]);

    expect(useSidebarProfilesStore.getState().activeProfileId).toBe(second.id);
    useSidebarProfilesStore.getState().deleteProfile(first.id);
    expect(useSidebarProfilesStore.getState().activeProfileId).toBe(second.id);

    useSidebarProfilesStore.getState().deleteProfile(second.id);
    expect(useSidebarProfilesStore.getState().profiles).toEqual([]);
    expect(useSidebarProfilesStore.getState().activeProfileId).toBeNull();
  });

  it("falls back to an empty store when persisted data is corrupt", async () => {
    storage.setItem(STORAGE_KEY, "{not valid json");
    const { useSidebarProfilesStore } = await import("./sidebarProfilesStore");

    expect(useSidebarProfilesStore.getState().profiles).toEqual([]);
    expect(useSidebarProfilesStore.getState().activeProfileId).toBeNull();
  });

  it("persists and rehydrates lucide, emoji, and monogram icons, syncs colors, skips no-op updates, and ignores corrupt icons", async () => {
    const { useSidebarProfilesStore } = await import("./sidebarProfilesStore");
    const profile = useSidebarProfilesStore.getState().createProfile(["group-a"]);
    const setItem = vi.spyOn(storage, "setItem");

    const briefcase = { kind: "lucide", name: "briefcase", color: "emerald" } as const;
    useSidebarProfilesStore.getState().updateProfile(profile.id, { icon: briefcase });
    expect(useSidebarProfilesStore.getState().profiles[0]).toMatchObject({
      color: "emerald",
      icon: briefcase,
    });
    expect(setItem).toHaveBeenCalledTimes(1);

    useSidebarProfilesStore.getState().updateProfile(profile.id, {
      icon: { kind: "lucide", name: "briefcase", color: "emerald" },
    });
    expect(setItem).toHaveBeenCalledTimes(1);

    useSidebarProfilesStore.getState().updateProfile(profile.id, { color: "rose" });
    expect(useSidebarProfilesStore.getState().profiles[0]).toMatchObject({
      color: "rose",
      icon: { kind: "lucide", name: "briefcase", color: "rose" },
    });

    useSidebarProfilesStore.getState().updateProfile(profile.id, {
      icon: { kind: "monogram", text: "WK", color: "amber" },
      color: "sky",
    });
    expect(useSidebarProfilesStore.getState().profiles[0]).toMatchObject({
      color: "sky",
      icon: { kind: "monogram", text: "WK", color: "sky" },
    });

    useSidebarProfilesStore.getState().updateProfile(profile.id, {
      icon: { kind: "emoji", emoji: "🚀" },
    });
    expect(useSidebarProfilesStore.getState().profiles[0]).toMatchObject({
      color: "sky",
      icon: { kind: "emoji", emoji: "🚀" },
    });
    useSidebarProfilesStore.getState().updateProfile(profile.id, { color: "indigo" });
    expect(useSidebarProfilesStore.getState().profiles[0]).toMatchObject({
      color: "indigo",
      icon: { kind: "emoji", emoji: "🚀" },
    });

    useSidebarProfilesStore.getState().updateProfile(profile.id, { icon: undefined });
    const cleared = useSidebarProfilesStore.getState().profiles[0];
    expect(cleared?.color).toBe("indigo");
    expect(cleared && "icon" in cleared).toBe(false);

    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        activeProfileId: "p-lucide",
        profiles: [
          {
            id: "p-lucide",
            name: "Lucide",
            color: "gray",
            icon: { kind: "lucide", name: "rocket", color: "teal" },
            projectKeys: [],
          },
          {
            id: "p-emoji",
            name: "Emoji",
            color: "purple",
            icon: { kind: "emoji", emoji: "🎯" },
            projectKeys: [],
          },
          {
            id: "p-monogram",
            name: "Monogram",
            color: "red",
            icon: { kind: "monogram", text: "AB", color: "orange" },
            projectKeys: [],
          },
          {
            id: "p-bad-kind",
            name: "Bad kind",
            color: "blue",
            icon: { kind: "svg", url: "bad" },
            projectKeys: [],
          },
          {
            id: "p-too-long",
            name: "Too long",
            color: "lime",
            icon: { kind: "monogram", text: "ABC", color: "pink" },
            projectKeys: [],
          },
        ],
      }),
    );

    vi.resetModules();
    const rehydrated = (await import("./sidebarProfilesStore")).useSidebarProfilesStore.getState();
    expect(rehydrated.activeProfileId).toBe("p-lucide");
    expect(rehydrated.profiles).toEqual([
      {
        id: "p-lucide",
        name: "Lucide",
        color: "teal",
        icon: { kind: "lucide", name: "rocket", color: "teal" },
        projectKeys: [],
      },
      {
        id: "p-emoji",
        name: "Emoji",
        color: "purple",
        icon: { kind: "emoji", emoji: "🎯" },
        projectKeys: [],
      },
      {
        id: "p-monogram",
        name: "Monogram",
        color: "orange",
        icon: { kind: "monogram", text: "AB", color: "orange" },
        projectKeys: [],
      },
      { id: "p-bad-kind", name: "Bad kind", color: "blue", projectKeys: [] },
      { id: "p-too-long", name: "Too long", color: "lime", projectKeys: [] },
    ]);
  });
});

describe("resolveProfileBadges", () => {
  it("rolls up status urgency including Needs you and excludes archived, settled, snoozed, and hidden threads", async () => {
    const { resolveProfileBadges } = await import("./SidebarProfileBar");

    const projectGroups = [
      makeProjectGroup("group-a", projectAId),
      makeProjectGroup("group-b", projectBId),
    ];
    const profiles = [
      { id: "p-a", name: "A", color: "blue", projectKeys: ["group-a"] },
      { id: "p-b", name: "B", color: "green", projectKeys: ["group-b"] },
      { id: "p-all", name: "Both", color: "amber", projectKeys: ["group-a", "group-b"] },
    ] as const;

    const unseenCompleted = {
      latestRun: {
        runId: RunId.make("run-done"),
        status: "completed" as const,
        requestedAt: null,
        startedAt: "2026-12-03T10:00:00.000Z",
        completedAt: "2026-12-03T10:05:00.000Z",
        assistantMessageId: null,
      },
      lastVisitedAt: "2026-12-03T09:00:00.000Z",
    };

    const doneThread = makeThread("done", projectBId, {
      runtime: completedRuntime,
      ...unseenCompleted,
    });
    const delegated = makeThread("delegated", projectAId, {
      hasPendingApprovals: true,
    });

    const threads = [
      makeThread("needs-you", projectAId, {
        hasPendingUserInput: true,
        pendingBackgroundTasks: [
          {
            kind: "command",
            taskId: "task-1",
            awaited: true,
            needsUserAction: true,
          },
        ],
      }),
      makeThread("approval", projectBId, {
        hasPendingApprovals: true,
        runtime: runningRuntime,
      }),
      makeThread("failed", projectBId, {
        runtime: { ...runningRuntime, status: "failed" },
        latestRun: {
          runId: RunId.make("run-failed"),
          status: "failed",
          requestedAt: null,
          startedAt: "2026-12-03T10:00:00.000Z",
          completedAt: "2026-12-03T10:05:00.000Z",
          assistantMessageId: null,
        },
        lastVisitedAt: "2026-12-03T09:00:00.000Z",
      }),
      doneThread,
      makeThread("working", projectBId, {
        runtime: runningRuntime,
      }),
      makeThread("archived", projectAId, {
        archivedAt: "2026-12-03T10:00:00.000Z",
        hasPendingApprovals: true,
      }),
      makeThread("settled", projectAId, {
        settledOverride: "settled",
        ...unseenCompleted,
      }),
      makeThread("snoozed", projectAId, {
        snoozedUntil: "2999-01-01T00:00:00.000Z",
        runtime: runningRuntime,
      }),
      makeThread("subagent", projectAId, {
        lineage: {
          parentThreadId: doneThread.id,
          relationshipToParent: "subagent",
          rootThreadId: doneThread.id,
        },
        ...unseenCompleted,
      }),
      makeThread("side-chat", projectAId, {
        lineage: {
          parentThreadId: doneThread.id,
          relationshipToParent: "fork",
          rootThreadId: doneThread.id,
          sideChat: true,
        },
        ...unseenCompleted,
      }),
      delegated,
      makeThread("departed-handoff", projectAId, {
        handoff: {
          handoffId: "h-1",
          state: "departed",
          environmentId,
          label: "Local",
          threadId: doneThread.id,
        },
        ...unseenCompleted,
      }),
    ];

    const badges = resolveProfileBadges({
      profiles,
      projectGroups,
      threads,
      delegatedUnderParent: new Set([threadKey({ environmentId, threadId: delegated.id })]),
      lastVisitedAt: (thread) => thread.lastVisitedAt,
      now: NOW,
    });

    expect(badges.get(null)).toMatchObject({
      attention: 2,
      failed: 1,
      done: 1,
      working: 1,
      pulse: false,
    });
    expect(badges.get("p-a")).toMatchObject({
      attention: 1,
      failed: 0,
      done: 0,
      working: 0,
      pulse: false,
    });
    expect(badges.get("p-b")).toMatchObject({
      attention: 1,
      failed: 1,
      done: 1,
      working: 1,
      pulse: false,
    });
    expect(badges.get("p-all")).toMatchObject({
      attention: 2,
      failed: 1,
      done: 1,
      working: 1,
      pulse: false,
    });
  });

  it("uses failed over done over working when no thread needs attention", async () => {
    const { resolveProfileBadges } = await import("./SidebarProfileBar");

    const projectGroups = [makeProjectGroup("group-a", projectAId)];
    const profiles = [{ id: "p-a", name: "A", color: "blue", projectKeys: ["group-a"] }] as const;

    const failedOnly = resolveProfileBadges({
      profiles,
      projectGroups,
      threads: [
        makeThread("failed", projectAId, {
          runtime: { ...runningRuntime, status: "failed" },
          latestRun: {
            runId: RunId.make("run-failed"),
            status: "failed",
            requestedAt: null,
            startedAt: "2026-12-03T10:00:00.000Z",
            completedAt: "2026-12-03T10:05:00.000Z",
            assistantMessageId: null,
          },
          lastVisitedAt: "2026-12-03T09:00:00.000Z",
        }),
        makeThread("working", projectAId, { runtime: runningRuntime }),
      ],
      delegatedUnderParent: new Set(),
      lastVisitedAt: (thread) => thread.lastVisitedAt,
      now: NOW,
    });
    expect(failedOnly.get("p-a")).toMatchObject({
      attention: 0,
      failed: 1,
      done: 0,
      working: 1,
      pulse: false,
      dotClass: expect.stringContaining("red"),
    });

    const workingOnly = resolveProfileBadges({
      profiles,
      projectGroups,
      threads: [makeThread("working", projectAId, { runtime: runningRuntime })],
      delegatedUnderParent: new Set(),
      lastVisitedAt: (thread) => thread.lastVisitedAt,
      now: NOW,
    });
    expect(workingOnly.get("p-a")).toMatchObject({
      attention: 0,
      failed: 0,
      done: 0,
      working: 1,
      pulse: true,
      dotClass: expect.stringContaining("sky"),
    });
  });
});

describe("placeCreatedProjects", () => {
  const projectRef = { environmentId, projectId: projectBId };
  const groups = [makeProjectGroup("a", projectAId), makeProjectGroup("b", projectBId)];

  it("adds a created project to its profile and to the active scope, so it is not hidden", async () => {
    const { placeCreatedProjects } = await import("./createdProjectProfile");
    const placed = placeCreatedProjects({
      entries: [{ profileId: "work", projectRef, projectKey: null }],
      groups,
      profiles: [{ id: "work", projectKeys: ["a"] }],
      activeProfileId: "work",
      scopeKeys: ["a"],
    });
    expect(placed?.profileKeys.get("work")).toEqual(["a", "b"]);
    expect(placed?.scopeKeys).toEqual(["a", "b"]);
    expect(placed?.entries).toEqual([{ profileId: "work", projectRef, projectKey: "b" }]);
  });

  it("waits for the project to sync, then follows a key change unless the user removed it", async () => {
    const { placeCreatedProjects } = await import("./createdProjectProfile");
    const entries = [{ profileId: "work", projectRef, projectKey: "b" }];
    const base = { activeProfileId: null, scopeKeys: [] };
    expect(
      placeCreatedProjects({
        ...base,
        entries: [{ ...entries[0]!, projectKey: null }],
        groups: [groups[0]!],
        profiles: [{ id: "work", projectKeys: ["a"] }],
      }),
    ).toBeNull();

    const published = [groups[0]!, { ...groups[1]!, projectKey: "github.com/me/b" }];
    expect(
      placeCreatedProjects({
        ...base,
        entries,
        groups: published,
        profiles: [{ id: "work", projectKeys: ["a", "b"] }],
      })?.profileKeys.get("work"),
    ).toEqual(["a", "github.com/me/b"]);
    const removed = placeCreatedProjects({
      ...base,
      entries,
      groups: published,
      profiles: [{ id: "work", projectKeys: ["a"] }],
    });
    expect(removed?.profileKeys.size).toBe(0);
    expect(removed?.entries[0]?.projectKey).toBe("github.com/me/b");
  });
});
