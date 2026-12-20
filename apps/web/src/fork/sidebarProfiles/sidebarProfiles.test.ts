import { EnvironmentId, ProjectId, ProviderInstanceId, RunId, ThreadId } from "@t3tools/contracts";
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
});

describe("resolveProfileBadges", () => {
  it("rolls up status urgency including Needs you and excludes archived, snoozed, and unlisted threads", async () => {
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
      makeThread("done", projectBId, {
        runtime: completedRuntime,
        latestRun: {
          runId: RunId.make("run-done"),
          status: "completed",
          requestedAt: null,
          startedAt: "2026-12-03T10:00:00.000Z",
          completedAt: "2026-12-03T10:05:00.000Z",
          assistantMessageId: null,
        },
        lastVisitedAt: "2026-12-03T09:00:00.000Z",
      }),
      makeThread("working", projectBId, {
        runtime: runningRuntime,
      }),
      makeThread("archived", projectAId, {
        archivedAt: "2026-12-03T10:00:00.000Z",
        hasPendingApprovals: true,
      }),
      makeThread("snoozed", projectAId, {
        snoozedUntil: "2999-01-01T00:00:00.000Z",
        runtime: runningRuntime,
      }),
      makeThread("unlisted", projectAId, {
        hasPendingApprovals: true,
      }),
    ];

    const badges = resolveProfileBadges({
      profiles,
      projectGroups,
      threads,
      isListed: (thread) => thread.id !== ThreadId.make("unlisted"),
      lastVisitedAt: (thread) => thread.lastVisitedAt,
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
      isListed: () => true,
      lastVisitedAt: (thread) => thread.lastVisitedAt,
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
      isListed: () => true,
      lastVisitedAt: (thread) => thread.lastVisitedAt,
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
