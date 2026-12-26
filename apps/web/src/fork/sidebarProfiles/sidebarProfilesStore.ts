import { ProjectIconOverride, type ProjectIconColor } from "@t3tools/contracts/project";
import { countProjectMonogramGraphemes } from "@t3tools/shared/projectMonogram";
import * as Schema from "effect/Schema";
import { create } from "zustand";

import { PROJECT_ICON_COLORS } from "../../projectIconColors";

/**
 * Browser-style sidebar profiles. A profile is a named, colored set of project scope keys;
 * switching profiles sets the sidebar's project scope. Stored per browser like the scope itself.
 */
export interface SidebarProfile {
  readonly id: string;
  readonly name: string;
  readonly color: ProjectIconColor;
  readonly icon?: ProjectIconOverride | undefined;
  readonly projectKeys: readonly string[];
}

interface PersistedProfiles {
  readonly profiles: readonly SidebarProfile[];
  readonly activeProfileId: string | null;
}

interface SidebarProfilesStore extends PersistedProfiles {
  readonly createProfile: (
    projectKeys: readonly string[],
    formatName?: (number: number) => string,
  ) => SidebarProfile;
  readonly updateProfile: (
    id: string,
    patch: Partial<Pick<SidebarProfile, "name" | "color" | "icon" | "projectKeys">>,
  ) => void;
  readonly deleteProfile: (id: string) => void;
  readonly setActiveProfileId: (id: string | null) => void;
}

const STORAGE_KEY = "t3code:sidebar-profiles:v1";
const COLOR_VALUES = new Set<string>(PROJECT_ICON_COLORS.map((entry) => entry.value));
// Skip gray so new profiles get a visible color first.
const NEW_PROFILE_COLORS = PROJECT_ICON_COLORS.map((entry) => entry.value).filter(
  (color) => color !== "gray",
);
const isProjectIconOverride = Schema.is(ProjectIconOverride);
const monogramSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function parsePersistedIcon(value: unknown): ProjectIconOverride | undefined {
  if (!isProjectIconOverride(value)) return undefined;
  if (
    value.kind === "monogram" &&
    countProjectMonogramGraphemes(value.text, monogramSegmenter) > 2
  ) {
    return undefined;
  }
  return value;
}

function sameIcon(a: ProjectIconOverride | undefined, b: ProjectIconOverride | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === "emoji" && b.kind === "emoji") return a.emoji === b.emoji;
  if (a.kind === "lucide" && b.kind === "lucide") {
    return a.name === b.name && a.color === b.color;
  }
  if (a.kind === "monogram" && b.kind === "monogram") {
    return a.text === b.text && a.color === b.color;
  }
  return false;
}

function readPersisted(): PersistedProfiles {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { profiles: [], activeProfileId: null };
    const parsed = JSON.parse(raw) as Partial<PersistedProfiles>;
    const profiles = (Array.isArray(parsed.profiles) ? parsed.profiles : []).flatMap((entry) => {
      if (!entry || typeof entry.id !== "string" || typeof entry.name !== "string") return [];
      const icon = parsePersistedIcon((entry as { icon?: unknown }).icon);
      const color =
        icon && icon.kind !== "emoji"
          ? icon.color
          : COLOR_VALUES.has(entry.color)
            ? entry.color
            : "gray";
      return [
        {
          id: entry.id,
          name: entry.name,
          color,
          ...(icon ? { icon } : {}),
          projectKeys: Array.isArray(entry.projectKeys)
            ? entry.projectKeys.filter((key: unknown): key is string => typeof key === "string")
            : [],
        } satisfies SidebarProfile,
      ];
    });
    const activeProfileId = profiles.some((profile) => profile.id === parsed.activeProfileId)
      ? (parsed.activeProfileId ?? null)
      : null;
    return { profiles, activeProfileId };
  } catch {
    return { profiles: [], activeProfileId: null };
  }
}

function writePersisted(state: PersistedProfiles) {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ profiles: state.profiles, activeProfileId: state.activeProfileId }),
    );
  } catch {
    // Storage can be unavailable (private mode, quota); profiles then last for the session.
  }
}

function sameKeys(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((key, index) => key === b[index]);
}

const defaultFormatProfileName = (number: number) => `Profile ${number}`;

export const useSidebarProfilesStore = create<SidebarProfilesStore>((set, get) => {
  const commit = (next: PersistedProfiles) => {
    set(next);
    writePersisted(next);
  };
  return {
    ...(typeof window === "undefined" ? { profiles: [], activeProfileId: null } : readPersisted()),
    createProfile: (projectKeys, formatName = defaultFormatProfileName) => {
      const { profiles } = get();
      let number = profiles.length + 1;
      while (profiles.some((profile) => profile.name === formatName(number))) number += 1;
      const profile: SidebarProfile = {
        id: `profile-${Date.now().toString(36)}-${profiles.length}`,
        name: formatName(number),
        color: NEW_PROFILE_COLORS[profiles.length % NEW_PROFILE_COLORS.length] ?? "blue",
        projectKeys: [...projectKeys],
      };
      commit({ profiles: [...profiles, profile], activeProfileId: profile.id });
      return profile;
    },
    updateProfile: (id, patch) => {
      const { profiles, activeProfileId } = get();
      let changed = false;
      const next = profiles.map((profile) => {
        if (profile.id !== id) return profile;
        const hasIconPatch = "icon" in patch;
        let icon = hasIconPatch ? patch.icon : profile.icon;
        let color = patch.color ?? profile.color;
        if (hasIconPatch) {
          if (icon && icon.kind !== "emoji") {
            color = patch.color ?? icon.color;
            if (icon.color !== color) icon = { ...icon, color };
          }
        } else if (patch.color !== undefined && icon && icon.kind !== "emoji") {
          icon = { ...icon, color };
        }
        const nextName = patch.name ?? profile.name;
        const nextProjectKeys = patch.projectKeys ?? profile.projectKeys;
        if (
          nextName === profile.name &&
          color === profile.color &&
          sameIcon(icon, profile.icon) &&
          sameKeys(nextProjectKeys, profile.projectKeys)
        ) {
          return profile;
        }
        changed = true;
        return {
          id: profile.id,
          name: nextName,
          color,
          projectKeys: nextProjectKeys,
          ...(icon ? { icon } : {}),
        };
      });
      if (changed) commit({ profiles: next, activeProfileId });
    },
    deleteProfile: (id) => {
      const { profiles, activeProfileId } = get();
      commit({
        profiles: profiles.filter((profile) => profile.id !== id),
        activeProfileId: activeProfileId === id ? null : activeProfileId,
      });
    },
    setActiveProfileId: (id) => {
      const { profiles, activeProfileId } = get();
      if (id === activeProfileId) return;
      commit({ profiles, activeProfileId: id });
    },
  };
});
