import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import { useEffect } from "react";
import { create } from "zustand";

import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { useUiStateStore } from "~/uiStateStore";
import { isForkExtensionEnabled } from "../extensions";
import { type SidebarProfile, useSidebarProfilesStore } from "./sidebarProfilesStore";

/** A project created from this client while `profileId` was active, and its last placed key. */
export interface CreatedProject {
  readonly profileId: string;
  readonly projectRef: ScopedProjectRef;
  readonly projectKey: string | null;
}

// Kept for the session: a key can change after creation (publish or clone adds a remote).
const useCreatedProjectsStore = create<{ readonly entries: readonly CreatedProject[] }>(() => ({
  entries: [],
}));

/** Read the active profile at submit, so switching profiles mid-create keeps the original. */
export function captureProfileForCreatedProject(): (projectRef: ScopedProjectRef) => void {
  const profileId = isForkExtensionEnabled("sidebar-profiles")
    ? useSidebarProfilesStore.getState().activeProfileId
    : null;
  return (projectRef) => {
    if (profileId === null) return;
    useCreatedProjectsStore.setState(({ entries }) => ({
      entries: [...entries, { profileId, projectRef, projectKey: null }],
    }));
  };
}

function withKey(keys: readonly string[], previous: string | null, next: string) {
  if (previous === null) return keys.includes(next) ? keys : [...keys, next];
  if (!keys.includes(previous)) return null;
  return [...new Set(keys.map((key) => (key === previous ? next : key)))];
}

/**
 * Adds each created project's group key to its profile, and to the sidebar scope when that
 * profile is active so it does not become a sub-filter that hides the project. A key that
 * changes later replaces the old one, unless the user already removed it.
 */
export function placeCreatedProjects(input: {
  readonly entries: readonly CreatedProject[];
  readonly groups: ReadonlyArray<Pick<SidebarProjectSnapshot, "projectKey" | "memberProjectRefs">>;
  readonly profiles: ReadonlyArray<Pick<SidebarProfile, "id" | "projectKeys">>;
  readonly activeProfileId: string | null;
  readonly scopeKeys: readonly string[];
}) {
  const profileKeys = new Map<string, readonly string[]>();
  let scopeKeys: readonly string[] | null = null;
  let changed = false;
  const entries = input.entries.flatMap((entry): CreatedProject[] => {
    const profile = input.profiles.find((candidate) => candidate.id === entry.profileId);
    if (!profile) {
      changed = true;
      return [];
    }
    const group = input.groups.find((candidate) =>
      candidate.memberProjectRefs.some(
        (ref) =>
          ref.environmentId === entry.projectRef.environmentId &&
          ref.projectId === entry.projectRef.projectId,
      ),
    );
    if (!group || group.projectKey === entry.projectKey) return [entry];
    changed = true;
    const nextProfileKeys = withKey(
      profileKeys.get(profile.id) ?? profile.projectKeys,
      entry.projectKey,
      group.projectKey,
    );
    if (nextProfileKeys !== null) {
      profileKeys.set(profile.id, nextProfileKeys);
      const currentScopeKeys = scopeKeys ?? input.scopeKeys;
      // An empty scope already shows the whole active profile.
      if (profile.id === input.activeProfileId && currentScopeKeys.length > 0) {
        scopeKeys = withKey(currentScopeKeys, entry.projectKey, group.projectKey) ?? scopeKeys;
      }
    }
    return [{ ...entry, projectKey: group.projectKey }];
  });
  if (!changed) return null;
  return { entries, profileKeys, scopeKeys };
}

export function useCreatedProjectsInProfiles(groups: ReadonlyArray<SidebarProjectSnapshot>) {
  const entries = useCreatedProjectsStore((store) => store.entries);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a created project's group appears only once the server snapshot syncs; the profile store is persisted outside React
  useEffect(() => {
    if (entries.length === 0) return;
    const { profiles, activeProfileId, updateProfile } = useSidebarProfilesStore.getState();
    const ui = useUiStateStore.getState();
    const placed = placeCreatedProjects({
      entries,
      groups,
      profiles,
      activeProfileId,
      scopeKeys: ui.sidebarProjectScopeKeys,
    });
    if (placed === null) return;
    for (const [id, projectKeys] of placed.profileKeys) updateProfile(id, { projectKeys });
    if (placed.scopeKeys !== null) ui.setSidebarProjectScopeKeys(placed.scopeKeys);
    useCreatedProjectsStore.setState({ entries: placed.entries });
  }, [entries, groups]);
}
