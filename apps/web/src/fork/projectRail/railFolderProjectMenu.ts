import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import type { useGT } from "gt-react";

import { useRailFoldersStore } from "./railFoldersStore";

const MOVE_PREFIX = "rail-folder:move:";
const NEW_FOLDER_ID = "rail-folder:new";
const REMOVE_ID = "rail-folder:remove";

/** The rail's "Move to" and "Remove from folder" items for a project's context menu. */
export function railFolderProjectMenuItems(
  projectKey: string,
  gt: ReturnType<typeof useGT>,
): ContextMenuItem[] {
  const { folders } = useRailFoldersStore.getState();
  const current = folders.find((folder) => folder.projectKeys.includes(projectKey));
  return [
    {
      id: "rail-folder:menu",
      label: gt`Move to folder`,
      icon: "folder",
      separatorBefore: true,
      children: [
        ...folders
          .filter((folder) => folder !== current)
          .map((folder) => ({
            id: `${MOVE_PREFIX}${folder.id}`,
            label: folder.name.trim() || gt`Folder`,
          })),
        {
          id: NEW_FOLDER_ID,
          label: gt`New folder`,
          icon: "folder-plus",
          separatorBefore: folders.some((folder) => folder !== current),
        },
      ],
    },
    ...(current ? [{ id: REMOVE_ID, label: gt`Remove from folder`, icon: "ungroup" }] : []),
  ];
}

/** Applies a choice from `railFolderProjectMenuItems`; returns false for any other item. */
export function applyRailFolderProjectMenuChoice(id: string, projectKey: string): boolean {
  const store = useRailFoldersStore.getState();
  if (id === NEW_FOLDER_ID) {
    store.createFolder([projectKey]);
    return true;
  }
  if (id === REMOVE_ID) {
    store.moveProject(projectKey, null);
    return true;
  }
  if (id.startsWith(MOVE_PREFIX)) {
    store.moveProject(projectKey, id.slice(MOVE_PREFIX.length));
    return true;
  }
  return false;
}
