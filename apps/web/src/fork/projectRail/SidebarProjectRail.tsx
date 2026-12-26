import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type { ContextMenuSource } from "@t3tools/contracts/ipc";
import { CircleDashedIcon, FolderIcon, LayersIcon, PlusIcon } from "lucide-react";
import { msg, part, plural, useGT, useMessages } from "gt-react";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import { memo, useState, type DragEvent, type MouseEvent as ReactMouseEvent } from "react";

import { cn } from "~/lib/utils";
import { contextMenuSourceOf } from "../../contextMenuSource";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useStableCallback } from "../../hooks/useStableCallback";
import { useMarkThreadVisited } from "../../hooks/useThreadActions";
import { readLocalApi } from "../../localApi";
import { projectIconColorClassName } from "../../projectIconColors";
import { useUiStateStore } from "../../uiStateStore";
import {
  AlarmClockFilledIcon,
  CircleAlertFilledIcon,
  CircleCheckFilledIcon,
  CircleHelpFilledIcon,
  ShieldAlertFilledIcon,
  UserAlertFilledIcon,
  UserFilledIcon,
} from "../../components/Icons";
import { ProjectFavicon } from "../../components/ProjectFavicon";
import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";
import { SidebarRailUtilityMenu } from "../../components/sidebar/SidebarChrome";
import {
  collectUnreadProjectThreads,
  combineProjectRailBadges,
  type ProjectRailBadge,
  type ProjectRailBadgeKind,
  resolveProjectRailBadges,
} from "./projectRailStatus";
import { RailFolderSettingsDialog } from "./RailFolderSettingsDialog";
import { layoutRailEntries, type RailFolder, useRailFoldersStore } from "./railFoldersStore";

const RAIL_TILE_CLASS_NAME =
  "relative flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-sidebar-muted-foreground outline-none transition-[background-color,color,transform] duration-150 ease-out-strong hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100";

const RAIL_BADGE_LABEL = {
  approval: msg({ context: "project rail status, read after the project name" })`, needs approval`,
  input: msg({ context: "project rail status, read after the project name" })`, needs input`,
  action: msg({ context: "project rail status, read after the project name" })`, needs you`,
  request: msg({ context: "project rail status, read after the project name" })`, needs you`,
  limited: msg({ context: "project rail status, read after the project name" })`, usage limited`,
  failed: msg({ context: "project rail status, read after the project name" })`, failed`,
  done: msg({ context: "project rail status, read after the project name" })`, done`,
  woke: msg({ context: "project rail status, read after the project name" })`, woke`,
  working: msg({ context: "project rail status, read after the project name" })`, working`,
} as const satisfies Record<ProjectRailBadgeKind, unknown>;

const RAIL_BADGE_ICON = {
  approval: ShieldAlertFilledIcon,
  input: CircleHelpFilledIcon,
  action: UserAlertFilledIcon,
  request: UserFilledIcon,
  limited: CircleAlertFilledIcon,
  failed: CircleAlertFilledIcon,
  done: CircleCheckFilledIcon,
  woke: AlarmClockFilledIcon,
  working: CircleDashedIcon,
} as const;

const RAIL_BADGE_COLOR_CLASS: Readonly<Record<ProjectRailBadgeKind, string>> = {
  approval: "text-warning-foreground",
  input: "text-indigo-600 dark:text-indigo-300",
  action: "text-indigo-600 dark:text-indigo-300",
  request: "text-guest-foreground",
  limited: "text-warning-foreground",
  failed: "text-error-foreground",
  done: "text-success-foreground",
  woke: "text-info-foreground",
  working: "text-info-foreground",
};

/** The selection bar on the rail's edge: it grows from the middle instead of fading in. */
function RailSelectionBar(props: { selected: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute -start-2 top-1/2 h-6 w-1 -translate-y-1/2 rounded-e-full bg-sidebar-foreground transition-transform duration-200 ease-out-strong motion-reduce:transition-none",
        props.selected ? "scale-y-100" : "scale-y-0",
      )}
    />
  );
}

function RailBadgeIcon(props: { kind: ProjectRailBadgeKind }) {
  const Icon = RAIL_BADGE_ICON[props.kind];
  return (
    <span
      aria-hidden
      data-project-rail-badge={props.kind}
      className={cn(
        "pointer-events-none absolute end-0.5 top-0.5 flex size-4 items-center justify-center rounded-full bg-sidebar ring-1 ring-sidebar",
        RAIL_BADGE_COLOR_CLASS[props.kind],
      )}
    >
      <Icon
        className={props.kind === "working" ? "size-3" : "size-3.5"}
        strokeWidth={props.kind === "working" ? 2.5 : undefined}
      />
    </span>
  );
}

function RailBadgeSummary(props: {
  attentionCount: number;
  failedCount: number;
  doneCount: number;
  wokeCount: number;
  workingCount: number;
}) {
  const gt = useGT();
  const parts = [
    props.attentionCount > 0
      ? gt`${plural(
          { count: props.attentionCount },
          {
            one: part`${{ count: props.attentionCount }} needs you`,
            other: part`${{ count: props.attentionCount }} need you`,
          },
        )}`
      : null,
    props.failedCount > 0 ? gt`${{ count: props.failedCount }} failed` : null,
    props.doneCount > 0 ? gt`${{ count: props.doneCount }} done` : null,
    props.wokeCount > 0 ? gt`${{ count: props.wokeCount }} woke` : null,
    props.workingCount > 0 ? gt`${{ count: props.workingCount }} working` : null,
  ].filter((entry) => entry !== null);
  if (parts.length === 0) return null;
  return <span className="text-muted-foreground">{parts.join(" · ")}</span>;
}

const isToggleClick = (event: ReactMouseEvent) => event.metaKey || event.ctrlKey || event.shiftKey;

const RAIL_PROJECT_DRAG_TYPE = "application/x-t3-rail-project";
const isRailProjectDrag = (event: DragEvent) =>
  event.dataTransfer.types.includes(RAIL_PROJECT_DRAG_TYPE);

/** The tint behind a folder, in its color. */
const folderTintStyle = { backgroundColor: "color-mix(in srgb, currentColor 18%, transparent)" };

type RailItemProps = {
  group: SidebarProjectSnapshot;
  selected: boolean;
  badgeKind: ProjectRailBadgeKind | null;
  attentionCount: number;
  failedCount: number;
  doneCount: number;
  wokeCount: number;
  workingCount: number;
  /** Whether another rail project is being dragged, so this tile can take it. */
  dropEnabled: boolean;
  onSelectProject: (group: SidebarProjectSnapshot) => void;
  onToggleScopeKey: (key: string) => void;
  onDragProject: (key: string | null) => void;
  onDropOnProject: (targetKey: string) => void;
  onContextMenu: (
    group: SidebarProjectSnapshot,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
};

// Memoized: a scope change re-renders only the tiles it selects or clears, so the rail's
// favicons are not looked up again for every other project.
const SidebarProjectRailItem = memo(function SidebarProjectRailItem(props: RailItemProps) {
  const m = useMessages();
  const { group, selected, badgeKind } = props;
  const [dragOver, setDragOver] = useState(false);
  if (dragOver && !props.dropEnabled) setDragOver(false);
  const tooltipLabel =
    badgeKind === null ? (
      group.displayName
    ) : (
      <span className="flex flex-col gap-0.5">
        <span>{group.displayName}</span>
        <RailBadgeSummary
          attentionCount={props.attentionCount}
          failedCount={props.failedCount}
          doneCount={props.doneCount}
          wokeCount={props.wokeCount}
          workingCount={props.workingCount}
        />
      </span>
    );
  return (
    <li className="relative list-none">
      <RailSelectionBar selected={selected} />
      <SharedTooltipTrigger
        side="right"
        label={tooltipLabel}
        render={
          <button
            type="button"
            draggable
            data-project-rail-item={group.projectKey}
            aria-pressed={selected}
            aria-label={
              badgeKind
                ? `${group.displayName}${m(RAIL_BADGE_LABEL[badgeKind])}`
                : group.displayName
            }
            onClick={(event) => {
              if (isToggleClick(event)) {
                props.onToggleScopeKey(group.projectKey);
                return;
              }
              props.onSelectProject(group);
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              props.onContextMenu(
                group,
                { x: event.clientX, y: event.clientY },
                contextMenuSourceOf(event),
              );
            }}
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData(RAIL_PROJECT_DRAG_TYPE, group.projectKey);
              props.onDragProject(group.projectKey);
            }}
            onDragEnd={() => props.onDragProject(null)}
            onDragOver={(event) => {
              if (!props.dropEnabled || !isRailProjectDrag(event)) return;
              event.preventDefault();
              event.stopPropagation();
              event.dataTransfer.dropEffect = "move";
              if (!dragOver) setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(event) => {
              if (!props.dropEnabled || !isRailProjectDrag(event)) return;
              event.preventDefault();
              event.stopPropagation();
              setDragOver(false);
              props.onDropOnProject(group.projectKey);
            }}
            // The favicon <img> would otherwise start its own image drag instead of the tile's.
            className={cn(
              RAIL_TILE_CLASS_NAME,
              "[&_img]:pointer-events-none",
              dragOver && "bg-sidebar-row-hover ring-2 ring-ring",
            )}
          />
        }
      >
        <ProjectFavicon
          defer
          project={group}
          fallbackProjects={groupIconFallbacks(group.memberProjects, group)}
          className="size-7"
        />
        {badgeKind ? <RailBadgeIcon kind={badgeKind} /> : null}
      </SharedTooltipTrigger>
    </li>
  );
});

function RailFolderTile(props: {
  folder: RailFolder;
  groups: readonly SidebarProjectSnapshot[];
  badge: ProjectRailBadge | null;
  dropEnabled: boolean;
  onDrop: () => void;
  onContextMenu: (event: ReactMouseEvent) => void;
  onToggle: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [dragOver, setDragOver] = useState(false);
  if (dragOver && !props.dropEnabled) setDragOver(false);
  const { folder, badge } = props;
  const name = folder.name.trim() || gt`Folder`;
  const label = folder.expanded
    ? gt`Collapse ${{ name }}`
    : badge
      ? `${name}${m(RAIL_BADGE_LABEL[badge.kind])}`
      : name;
  return (
    <SharedTooltipTrigger
      side="right"
      label={
        badge && !folder.expanded ? (
          <span className="flex flex-col gap-0.5">
            <span>{name}</span>
            <RailBadgeSummary
              attentionCount={badge.attention}
              failedCount={badge.failed}
              doneCount={badge.done}
              wokeCount={badge.woke}
              workingCount={badge.working}
            />
          </span>
        ) : (
          name
        )
      }
      render={
        <button
          type="button"
          data-rail-folder={folder.id}
          aria-expanded={folder.expanded}
          aria-label={label}
          onClick={props.onToggle}
          onContextMenu={(event) => {
            event.preventDefault();
            props.onContextMenu(event);
          }}
          onDragOver={(event) => {
            if (!props.dropEnabled || !isRailProjectDrag(event)) return;
            event.preventDefault();
            event.stopPropagation();
            event.dataTransfer.dropEffect = "move";
            if (!dragOver) setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(event) => {
            if (!props.dropEnabled || !isRailProjectDrag(event)) return;
            event.preventDefault();
            event.stopPropagation();
            setDragOver(false);
            props.onDrop();
          }}
          className={cn(RAIL_TILE_CLASS_NAME, dragOver && "ring-2 ring-ring")}
        />
      }
    >
      {folder.expanded ? (
        <FolderIcon
          aria-hidden
          className={cn("size-5", projectIconColorClassName(folder.color))}
          fill="currentColor"
          fillOpacity={0.35}
        />
      ) : (
        <span aria-hidden className="relative isolate grid size-7 grid-cols-2 grid-rows-2 gap-0.5">
          <span
            className={cn(
              "absolute -inset-1.5 -z-10 rounded-lg",
              projectIconColorClassName(folder.color),
            )}
            style={folderTintStyle}
          />
          {props.groups.slice(0, 4).map((group) => (
            <ProjectFavicon
              key={group.projectKey}
              defer
              project={group}
              fallbackProjects={groupIconFallbacks(group.memberProjects, group)}
              className="size-3.5"
            />
          ))}
        </span>
      )}
      {badge && !folder.expanded ? <RailBadgeIcon kind={badge.kind} /> : null}
    </SharedTooltipTrigger>
  );
}

/**
 * A narrow column of project monograms beside the thread list. A project filters the list to its
 * threads and opens a new thread there; a modifier click toggles it in the filter, and All clears it.
 * Dragging a project onto another groups them in a folder, Discord-style.
 */
export function SidebarProjectRail(props: {
  className?: string | undefined;
  /** The desktop window drags from the empty room around the utility icons. */
  isElectron: boolean;
  groups: readonly SidebarProjectSnapshot[];
  scopeKeys: readonly string[];
  allLabel?: string | undefined;
  threads: readonly EnvironmentThreadShell[];
  delegatedUnderParent: ReadonlySet<string>;
  snoozeNow: string;
  onSetScopeKeys: (keys: readonly string[]) => void;
  onSelectProject: (group: SidebarProjectSnapshot) => void;
  onToggleScopeKey: (key: string) => void;
  onAddProject: () => void;
  onContextMenu: (
    group: SidebarProjectSnapshot,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
}) {
  const gt = useGT();
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const markThreadVisited = useMarkThreadVisited();
  const folders = useRailFoldersStore((store) => store.folders);
  const moveProject = useRailFoldersStore((store) => store.moveProject);
  const createFolder = useRailFoldersStore((store) => store.createFolder);
  const toggleFolder = useRailFoldersStore((store) => store.toggleFolder);
  const deleteFolder = useRailFoldersStore((store) => store.deleteFolder);
  const [draggedKey, setDraggedKey] = useState<string | null>(null);
  const [settingsFolderId, setSettingsFolderId] = useState<string | null>(null);
  const badges = resolveProjectRailBadges({
    groups: props.groups,
    threads: props.threads,
    delegatedUnderParent: props.delegatedUnderParent,
    localLastVisitedAtById,
    now: props.snoozeNow,
  });
  const entries = layoutRailEntries(props.groups, folders);
  const showsAll = props.scopeKeys.length === 0;
  const allLabel = props.allLabel ?? gt`All projects`;
  const draggedFolderId =
    draggedKey === null
      ? null
      : (folders.find((folder) => folder.projectKeys.includes(draggedKey))?.id ?? null);

  const dropOnProject = useStableCallback((targetKey: string) => {
    if (draggedKey === null || draggedKey === targetKey) return;
    const targetFolder = folders.find((folder) => folder.projectKeys.includes(targetKey));
    if (targetFolder) moveProject(draggedKey, targetFolder.id);
    else createFolder([targetKey, draggedKey]);
    setDraggedKey(null);
  });
  const dropOnFolder = (folderId: string) => {
    if (draggedKey !== null) moveProject(draggedKey, folderId);
    setDraggedKey(null);
  };

  const showFolderMenu = (
    folder: RailFolder,
    groups: readonly SidebarProjectSnapshot[],
    event: ReactMouseEvent,
  ) => {
    const api = readLocalApi();
    if (!api) return;
    const now = new Date().toISOString();
    const unread = groups.flatMap((group) =>
      collectUnreadProjectThreads({
        group,
        threads: props.threads,
        delegatedUnderParent: props.delegatedUnderParent,
        localLastVisitedAtById,
        now,
      }),
    );
    const source = contextMenuSourceOf(event);
    const position = { x: event.clientX, y: event.clientY };
    void (async () => {
      const clicked = await settlePromise(() =>
        api.contextMenu.show(
          [
            {
              id: "mark-read",
              label: gt`Mark folder as read`,
              icon: "check",
              disabled: unread.length === 0,
            },
            { id: "settings", label: gt`Folder settings`, icon: "settings" },
            {
              id: "ungroup",
              label: gt`Ungroup folder`,
              icon: "ungroup",
              destructive: true,
              separatorBefore: true,
            },
          ],
          position,
          source,
        ),
      );
      if (clicked._tag === "Failure") return;
      switch (clicked.value) {
        case "mark-read":
          for (const entry of unread) markThreadVisited(entry.ref, entry.visitedAt);
          return;
        case "settings":
          setSettingsFolderId(folder.id);
          return;
        case "ungroup":
          deleteFolder(folder.id);
          return;
      }
    })();
  };

  const renderProject = (group: SidebarProjectSnapshot) => {
    const badge = badges.get(group.projectKey);
    return (
      <SidebarProjectRailItem
        key={group.projectKey}
        group={group}
        selected={props.scopeKeys.includes(group.projectKey)}
        badgeKind={badge?.kind ?? null}
        attentionCount={badge?.attention ?? 0}
        failedCount={badge?.failed ?? 0}
        doneCount={badge?.done ?? 0}
        wokeCount={badge?.woke ?? 0}
        workingCount={badge?.working ?? 0}
        dropEnabled={draggedKey !== null && draggedKey !== group.projectKey}
        onSelectProject={props.onSelectProject}
        onToggleScopeKey={props.onToggleScopeKey}
        onDragProject={setDraggedKey}
        onDropOnProject={dropOnProject}
        onContextMenu={props.onContextMenu}
      />
    );
  };

  return (
    <nav
      aria-label={gt`Projects`}
      data-testid="sidebar-project-rail"
      className={cn(
        "flex min-h-0 w-14 shrink-0 flex-col border-e border-sidebar-border",
        props.className,
      )}
    >
      <ul
        className="flex min-h-0 flex-1 flex-col items-center gap-1.5 overflow-y-auto overflow-x-hidden px-2 pt-1 pb-2 [scrollbar-width:none]"
        // Dropping a folder's project on the rail itself takes it out of the folder.
        onDragOver={(event) => {
          if (draggedFolderId === null || !isRailProjectDrag(event)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
        }}
        onDrop={(event) => {
          if (draggedKey === null || draggedFolderId === null || !isRailProjectDrag(event)) return;
          event.preventDefault();
          moveProject(draggedKey, null);
          setDraggedKey(null);
        }}
      >
        <li className="relative list-none">
          <RailSelectionBar selected={showsAll} />
          <SharedTooltipTrigger
            side="right"
            label={allLabel}
            render={
              <button
                type="button"
                aria-label={allLabel}
                aria-pressed={showsAll}
                onClick={() => props.onSetScopeKeys([])}
                className={RAIL_TILE_CLASS_NAME}
              />
            }
          >
            <LayersIcon aria-hidden className="size-5" />
          </SharedTooltipTrigger>
        </li>
        <li className="list-none">
          <SharedTooltipTrigger
            side="right"
            label={gt`Add project`}
            render={
              <button
                type="button"
                aria-label={gt`Add project`}
                onClick={props.onAddProject}
                className={cn(RAIL_TILE_CLASS_NAME, "border border-dashed border-sidebar-border")}
              />
            }
          >
            <PlusIcon aria-hidden className="size-4" />
          </SharedTooltipTrigger>
        </li>
        <li aria-hidden className="h-px w-6 shrink-0 list-none bg-sidebar-border" />
        {entries.map((entry) => {
          if (entry.kind === "project") return renderProject(entry.group);
          const { folder, groups } = entry;
          const tile = (
            <RailFolderTile
              folder={folder}
              groups={groups}
              badge={combineProjectRailBadges(groups.map((group) => badges.get(group.projectKey)))}
              dropEnabled={draggedKey !== null && draggedFolderId !== folder.id}
              onDrop={() => dropOnFolder(folder.id)}
              onContextMenu={(event) => showFolderMenu(folder, groups, event)}
              onToggle={() => toggleFolder(folder.id)}
            />
          );
          if (!folder.expanded) {
            return (
              <li key={folder.id} className="relative list-none">
                <RailSelectionBar
                  selected={groups.some((group) => props.scopeKeys.includes(group.projectKey))}
                />
                {tile}
              </li>
            );
          }
          return (
            <li
              key={folder.id}
              className={cn("list-none rounded-xl", projectIconColorClassName(folder.color))}
              style={folderTintStyle}
              // A drop anywhere in an open folder joins it, and is a no-op for its own members.
              onDragOver={(event) => {
                if (draggedKey === null || !isRailProjectDrag(event)) return;
                event.stopPropagation();
                if (draggedFolderId === folder.id) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
              }}
              onDrop={(event) => {
                if (draggedKey === null || !isRailProjectDrag(event)) return;
                event.stopPropagation();
                if (draggedFolderId === folder.id) return;
                event.preventDefault();
                dropOnFolder(folder.id);
              }}
            >
              <ul
                aria-label={folder.name.trim() || gt`Folder`}
                className="flex flex-col items-center gap-1.5 pb-1.5"
              >
                <li className="list-none">{tile}</li>
                {groups.map(renderProject)}
              </ul>
            </li>
          );
        })}
      </ul>
      <div
        className={cn(
          "flex shrink-0 justify-center border-t border-sidebar-border px-2 py-2",
          props.isElectron && "drag-region",
        )}
      >
        <SidebarRailUtilityMenu />
      </div>
      <RailFolderSettingsDialog
        folder={folders.find((folder) => folder.id === settingsFolderId) ?? null}
        onClose={() => setSettingsFolderId(null)}
      />
    </nav>
  );
}
