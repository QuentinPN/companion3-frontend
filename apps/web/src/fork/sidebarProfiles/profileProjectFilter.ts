import { useAtomValue } from "@effect/atom-react";
import {
  selectProjectGroupingSettings,
  type ProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { create } from "zustand";

import { useSidebarProjectGroups } from "~/hooks/useSidebarProjectGroups";
import { useClientSettings } from "~/hooks/useSettings";
import { resolveSidebarProjectScope, type SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { useAllEnvironmentProjectSnapshotsReady } from "~/state/entities";
import { environmentProjects } from "~/state/projects";
import { useForkExtensionEnabled } from "../extensions";
import { type SidebarProfile, useSidebarProfilesStore } from "./sidebarProfilesStore";

/**
 * A profile's projects as the sidebar scopes them. `empty` is the sidebar's "no projects in this
 * profile": no keys, or none left once every snapshot has loaded.
 */
export function resolveProfileProjectScope(input: {
  readonly profile: Pick<SidebarProfile, "projectKeys">;
  readonly groups: ReadonlyArray<SidebarProjectSnapshot>;
  readonly settings: ProjectGroupingSettings;
  readonly canClearMissingScope: boolean;
}) {
  const scope = resolveSidebarProjectScope({
    groups: input.groups,
    keys: input.profile.projectKeys,
    settings: input.settings,
    canClearMissingScope: input.canClearMissingScope,
  });
  const empty =
    input.profile.projectKeys.length === 0 ||
    (input.canClearMissingScope && scope.projectGroups.length === 0);
  return { ...scope, empty };
}

/** Keyed like `pullRequestProjectKey`, so list pages can match their own project keys. */
const profileProjectKey = (environmentId: EnvironmentId, projectId: ProjectId) =>
  JSON.stringify([environmentId, projectId]);

/** Every environment's copy of the profile's projects, as `profileProjectKey`s. */
function profileProjectKeys(
  groups: ReadonlyArray<Pick<SidebarProjectSnapshot, "memberProjectRefs">>,
): ReadonlySet<string> {
  return new Set(
    groups.flatMap((group) =>
      group.memberProjectRefs.map((ref) => profileProjectKey(ref.environmentId, ref.projectId)),
    ),
  );
}

export interface ProfileProjectFilter {
  readonly profile: SidebarProfile;
  /** The profile's projects; empty until they load, so nothing outside the profile flashes in. */
  readonly projectKeys: ReadonlySet<string>;
  readonly empty: boolean;
  /** The list pages show every project for now; the sidebar keeps the profile. */
  readonly showingAll: boolean;
}

// Not persisted, and dropped on any profile switch, so a profile chosen again filters the pages.
const useShowAllProjectsStore = create<{ readonly profileId: string | null }>(() => ({
  profileId: null,
}));
useSidebarProfilesStore.subscribe((state, previous) => {
  if (state.activeProfileId !== previous.activeProfileId) {
    useShowAllProjectsStore.setState({ profileId: null });
  }
});

export function setProfileFilterShowingAll(profileId: string, showingAll: boolean) {
  useShowAllProjectsStore.setState({ profileId: showingAll ? profileId : null });
}

/** The active sidebar profile's projects for the Issues and Pull requests pages, or null. */
export function useProfileProjectFilter(): ProfileProjectFilter | null {
  const enabled = useForkExtensionEnabled("sidebar-profiles");
  const storedProfile = useSidebarProfilesStore(
    (store) => store.profiles.find((profile) => profile.id === store.activeProfileId) ?? null,
  );
  const showAllProfileId = useShowAllProjectsStore((store) => store.profileId);
  const groups = useSidebarProjectGroups();
  const settings = useClientSettings(selectProjectGroupingSettings);
  const allProjectSnapshotsReady = useAllEnvironmentProjectSnapshotsReady();
  const allProjectConfigsReady = useAtomValue(environmentProjects.projectConfigsReadyAtom);
  const profile = enabled ? storedProfile : null;
  if (profile === null) return null;
  const scope = resolveProfileProjectScope({
    profile,
    groups,
    settings,
    canClearMissingScope: allProjectSnapshotsReady && allProjectConfigsReady,
  });
  return {
    profile,
    projectKeys: scope.empty ? new Set() : profileProjectKeys(scope.projectGroups),
    empty: scope.empty,
    showingAll: showAllProfileId === profile.id,
  };
}

/** The filter the pages apply: none when no profile is active or the user shows every project. */
export function appliedProfileProjectFilter(filter: ProfileProjectFilter | null) {
  return filter === null || filter.showingAll ? null : filter;
}
