import type { ProjectIconColor } from "@t3tools/contracts/project";
import { create } from "zustand";

import { PROJECT_ICON_COLORS } from "../../projectIconColors";

/**
 * Discord-style folders in the project rail: a named, colored set of project keys.
 * Stored per browser like sidebar profiles. Membership is never pruned by visibility,
 * because a profile hides projects without removing them.
 */
export interface RailFolder {
  readonly id: string;
  readonly name: string;
  readonly color: ProjectIconColor;
  readonly projectKeys: readonly string[];
  readonly expanded: boolean;
}

interface RailFoldersStore {
  readonly folders: readonly RailFolder[];
  /** Moves a project into a folder, or out of every folder with `null`. */
  readonly moveProject: (projectKey: string, folderId: string | null) => void;
  /** Creates a folder holding these projects, taken from any folder they were in. */
  readonly createFolder: (projectKeys: readonly string[]) => RailFolder;
  readonly updateFolder: (id: string, patch: Partial<Pick<RailFolder, "name" | "color">>) => void;
  readonly toggleFolder: (id: string) => void;
  readonly deleteFolder: (id: string) => void;
}

const STORAGE_KEY = "t3code:project-rail-folders:v1";
const COLOR_VALUES = new Set<string>(PROJECT_ICON_COLORS.map((entry) => entry.value));
const NEW_FOLDER_COLORS = PROJECT_ICON_COLORS.map((entry) => entry.value).filter(
  (color) => color !== "gray",
);

export function parseRailFolders(raw: string | null): RailFolder[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { folders?: unknown };
    if (!Array.isArray(parsed.folders)) return [];
    const claimed = new Set<string>();
    return parsed.folders.flatMap((entry: unknown) => {
      if (!entry || typeof entry !== "object") return [];
      const { id, name, color, projectKeys, expanded } = entry as Record<string, unknown>;
      if (typeof id !== "string") return [];
      const keys = (Array.isArray(projectKeys) ? projectKeys : []).filter(
        (key): key is string => typeof key === "string" && !claimed.has(key),
      );
      for (const key of keys) claimed.add(key);
      if (keys.length === 0) return [];
      return [
        {
          id,
          name: typeof name === "string" ? name : "",
          color:
            typeof color === "string" && COLOR_VALUES.has(color)
              ? (color as ProjectIconColor)
              : "blue",
          projectKeys: keys,
          expanded: expanded === true,
        } satisfies RailFolder,
      ];
    });
  } catch {
    return [];
  }
}

function readPersisted(): RailFolder[] {
  try {
    return parseRailFolders(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
}

function writePersisted(folders: readonly RailFolder[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ folders }));
  } catch {
    // Storage can be unavailable (private mode, quota); folders then last for the session.
  }
}

/** Removes keys from every folder and drops folders left empty. */
function withoutKeys(folders: readonly RailFolder[], keys: readonly string[]) {
  return folders.flatMap((folder) => {
    if (!folder.projectKeys.some((key) => keys.includes(key))) return [folder];
    const projectKeys = folder.projectKeys.filter((key) => !keys.includes(key));
    return projectKeys.length === 0 ? [] : [{ ...folder, projectKeys }];
  });
}

export const useRailFoldersStore = create<RailFoldersStore>((set, get) => {
  const commit = (folders: readonly RailFolder[]) => {
    set({ folders });
    writePersisted(folders);
  };
  return {
    folders: typeof window === "undefined" ? [] : readPersisted(),
    moveProject: (projectKey, folderId) => {
      const { folders } = get();
      const current = folders.find((folder) => folder.projectKeys.includes(projectKey));
      if (current?.id === folderId) return;
      if (folderId !== null && !folders.some((folder) => folder.id === folderId)) return;
      commit(
        withoutKeys(folders, [projectKey]).map((folder) =>
          folder.id === folderId
            ? { ...folder, projectKeys: [...folder.projectKeys, projectKey] }
            : folder,
        ),
      );
    },
    createFolder: (projectKeys) => {
      const { folders } = get();
      const folder: RailFolder = {
        id: `rail-folder-${Date.now().toString(36)}-${folders.length}`,
        name: "",
        color: NEW_FOLDER_COLORS[folders.length % NEW_FOLDER_COLORS.length] ?? "blue",
        projectKeys: [...new Set(projectKeys)],
        expanded: true,
      };
      commit([...withoutKeys(folders, projectKeys), folder]);
      return folder;
    },
    updateFolder: (id, patch) => {
      commit(get().folders.map((folder) => (folder.id === id ? { ...folder, ...patch } : folder)));
    },
    toggleFolder: (id) => {
      commit(
        get().folders.map((folder) =>
          folder.id === id ? { ...folder, expanded: !folder.expanded } : folder,
        ),
      );
    },
    deleteFolder: (id) => {
      commit(get().folders.filter((folder) => folder.id !== id));
    },
  };
});

export type RailEntry<Group extends { readonly projectKey: string }> =
  | { readonly kind: "project"; readonly group: Group }
  | { readonly kind: "folder"; readonly folder: RailFolder; readonly groups: readonly Group[] };

/**
 * Lays the rail out: a folder sits where its first visible project would, and lists its
 * visible projects in rail order. A folder with no visible project is left out.
 */
export function layoutRailEntries<Group extends { readonly projectKey: string }>(
  groups: readonly Group[],
  folders: readonly RailFolder[],
): RailEntry<Group>[] {
  const folderByKey = new Map<string, RailFolder>();
  for (const folder of folders) {
    for (const key of folder.projectKeys) folderByKey.set(key, folder);
  }
  const membersByFolder = new Map<string, Group[]>();
  const entries: RailEntry<Group>[] = [];
  for (const group of groups) {
    const folder = folderByKey.get(group.projectKey);
    if (!folder) {
      entries.push({ kind: "project", group });
      continue;
    }
    const members = membersByFolder.get(folder.id);
    if (members) {
      members.push(group);
      continue;
    }
    const created = [group];
    membersByFolder.set(folder.id, created);
    entries.push({ kind: "folder", folder, groups: created });
  }
  return entries;
}
