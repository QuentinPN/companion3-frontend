import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type { ProjectFolderDot } from "@t3tools/client-runtime/state/thread-list";
import type { ContextMenuSource } from "@t3tools/contracts";
import { LayersIcon, PlusIcon } from "lucide-react";
import { msg, useGT, useMessages } from "gt-react";
import { memo, type MouseEvent as ReactMouseEvent } from "react";

import { cn } from "~/lib/utils";
import { contextMenuSourceOf } from "../../contextMenuSource";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useUiStateStore } from "../../uiStateStore";
import {
  resolveSidebarFolderDot,
  resolveThreadLastVisitedAt,
} from "../../components/Sidebar.logic";
import { ProjectFavicon } from "../../components/ProjectFavicon";
import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";
import { SidebarRailUtilityMenu } from "../../components/sidebar/SidebarChrome";

const RAIL_TILE_CLASS_NAME =
  "relative flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-sidebar-muted-foreground outline-none transition-[background-color,color,transform] duration-150 ease-out-strong hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100";

const RAIL_DOT_LABEL = {
  attention: msg({ context: "project rail status, read after the project name" })`, needs you`,
  failed: msg({ context: "project rail status, read after the project name" })`, failed`,
  unread: msg({ context: "project rail status, read after the project name" })`, done`,
  working: msg({ context: "project rail status, read after the project name" })`, working`,
} as const;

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

function threadProjectKey(thread: Pick<EnvironmentThreadShell, "environmentId" | "projectId">) {
  return `${thread.environmentId}:${thread.projectId}`;
}

const isToggleClick = (event: ReactMouseEvent) => event.metaKey || event.ctrlKey || event.shiftKey;

type RailItemProps = {
  group: SidebarProjectSnapshot;
  selected: boolean;
  /** This project is the whole filter, so clicking it again shows every project. */
  onlySelected: boolean;
  dot: ProjectFolderDot | null;
  onSetScopeKeys: (keys: readonly string[]) => void;
  onToggleScopeKey: (key: string) => void;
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
  const { group, selected, dot } = props;
  return (
    <li className="relative list-none">
      <RailSelectionBar selected={selected} />
      <SharedTooltipTrigger
        side="right"
        label={group.displayName}
        render={
          <button
            type="button"
            data-project-rail-item={group.projectKey}
            aria-pressed={selected}
            aria-label={dot ? `${group.displayName}${m(RAIL_DOT_LABEL[dot])}` : group.displayName}
            onClick={(event) => {
              if (isToggleClick(event)) {
                props.onToggleScopeKey(group.projectKey);
                return;
              }
              props.onSetScopeKeys(props.onlySelected ? [] : [group.projectKey]);
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              props.onContextMenu(
                group,
                { x: event.clientX, y: event.clientY },
                contextMenuSourceOf(event),
              );
            }}
            className={RAIL_TILE_CLASS_NAME}
          />
        }
      >
        <ProjectFavicon
          defer
          project={group}
          fallbackProjects={groupIconFallbacks(group.memberProjects, group)}
          className="size-7"
        />
        {dot ? (
          <span
            aria-hidden
            className="absolute end-1 top-1 size-2 rounded-full bg-sidebar-foreground ring-2 ring-sidebar"
          />
        ) : null}
      </SharedTooltipTrigger>
    </li>
  );
});

/**
 * A narrow column of project monograms beside the thread list. A project filters the list to its
 * threads; a modifier click adds it to the filter, and All clears it.
 */
export function SidebarProjectRail(props: {
  className?: string | undefined;
  /** The desktop window drags from the empty room around the utility icons. */
  isElectron: boolean;
  groups: readonly SidebarProjectSnapshot[];
  scopeKeys: readonly string[];
  allLabel?: string | undefined;
  threads: readonly EnvironmentThreadShell[];
  onSetScopeKeys: (keys: readonly string[]) => void;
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
  const projectKeyByMember = new Map<string, string>();
  for (const group of props.groups) {
    for (const ref of group.memberProjectRefs) {
      projectKeyByMember.set(threadProjectKey(ref), group.projectKey);
    }
  }
  const threadsByProjectKey = new Map<string, EnvironmentThreadShell[]>();
  for (const thread of props.threads) {
    if (thread.archivedAt !== null) continue;
    const projectKey = projectKeyByMember.get(threadProjectKey(thread));
    if (projectKey === undefined) continue;
    const list = threadsByProjectKey.get(projectKey) ?? [];
    list.push(thread);
    threadsByProjectKey.set(projectKey, list);
  }
  const dotFor = (projectKey: string) => {
    const threads = threadsByProjectKey.get(projectKey);
    if (!threads) return null;
    return resolveSidebarFolderDot(
      threads.map((thread) => ({
        ...thread,
        lastVisitedAt: resolveThreadLastVisitedAt(
          thread.lastVisitedAt,
          localLastVisitedAtById[scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))],
        ),
      })),
    );
  };
  const showsAll = props.scopeKeys.length === 0;
  const allLabel = props.allLabel ?? gt`All projects`;

  return (
    <nav
      aria-label={gt`Projects`}
      data-testid="sidebar-project-rail"
      className={cn(
        "flex min-h-0 w-14 shrink-0 flex-col border-e border-sidebar-border",
        props.className,
      )}
    >
      <ul className="flex min-h-0 flex-1 flex-col items-center gap-1.5 overflow-y-auto overflow-x-hidden px-2 pt-1 pb-2 [scrollbar-width:none]">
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
        <li aria-hidden className="h-px w-6 shrink-0 list-none bg-sidebar-border" />
        {props.groups.map((group) => {
          const selected = props.scopeKeys.includes(group.projectKey);
          return (
            <SidebarProjectRailItem
              key={group.projectKey}
              group={group}
              selected={selected}
              onlySelected={selected && props.scopeKeys.length === 1}
              dot={dotFor(group.projectKey)}
              onSetScopeKeys={props.onSetScopeKeys}
              onToggleScopeKey={props.onToggleScopeKey}
              onContextMenu={props.onContextMenu}
            />
          );
        })}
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
      </ul>
      <div
        className={cn(
          "flex shrink-0 justify-center border-t border-sidebar-border px-2 py-2",
          props.isElectron && "drag-region",
        )}
      >
        <SidebarRailUtilityMenu />
      </div>
    </nav>
  );
}
