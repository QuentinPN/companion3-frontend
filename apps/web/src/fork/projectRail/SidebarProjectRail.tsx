import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type { ContextMenuSource } from "@t3tools/contracts";
import { CircleDashedIcon, LayersIcon, PlusIcon } from "lucide-react";
import { msg, part, plural, useGT, useMessages } from "gt-react";
import { memo, type MouseEvent as ReactMouseEvent } from "react";

import { cn } from "~/lib/utils";
import { contextMenuSourceOf } from "../../contextMenuSource";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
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
import { type ProjectRailBadgeKind, resolveProjectRailBadges } from "./projectRailStatus";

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

type RailItemProps = {
  group: SidebarProjectSnapshot;
  selected: boolean;
  /** This project is the whole filter, so clicking it again shows every project. */
  onlySelected: boolean;
  badgeKind: ProjectRailBadgeKind | null;
  attentionCount: number;
  failedCount: number;
  doneCount: number;
  wokeCount: number;
  workingCount: number;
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
  const { group, selected, badgeKind } = props;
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
        {badgeKind ? <RailBadgeIcon kind={badgeKind} /> : null}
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
  delegatedUnderParent: ReadonlySet<string>;
  snoozeNow: string;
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
  const badges = resolveProjectRailBadges({
    groups: props.groups,
    threads: props.threads,
    delegatedUnderParent: props.delegatedUnderParent,
    localLastVisitedAtById,
    now: props.snoozeNow,
  });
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
          const badge = badges.get(group.projectKey);
          return (
            <SidebarProjectRailItem
              key={group.projectKey}
              group={group}
              selected={selected}
              onlySelected={selected && props.scopeKeys.length === 1}
              badgeKind={badge?.kind ?? null}
              attentionCount={badge?.attention ?? 0}
              failedCount={badge?.failed ?? 0}
              doneCount={badge?.done ?? 0}
              wokeCount={badge?.woke ?? 0}
              workingCount={badge?.working ?? 0}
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
