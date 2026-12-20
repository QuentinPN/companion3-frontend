import { scopedProjectKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { KanbanIcon, Maximize2Icon } from "lucide-react";
import { useGT, useMessages } from "gt-react";

import { resolveThreadLastVisitedAt } from "../../components/Sidebar.logic";
import { Button } from "../../components/ui/button";
import { Checkbox } from "../../components/ui/checkbox";
import { DialogTitle } from "../../components/ui/dialog";
import { Label } from "../../components/ui/label";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select";
import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useSidebarProjectGroups } from "../../hooks/useSidebarProjectGroups";
import { useDelegatedUnderParent, useQuietThreadShells } from "../../state/entities";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import { setForkExtensionConfig, useForkExtensionConfig } from "../extensions";
import { BoardCardView, BoardGroupHeader } from "./BoardCard";
import { COLUMN_TONES } from "./threadChips";
import { BoardUsageRings } from "./BoardUsageRings";
import {
  BOARD_COLUMNS,
  buildBoard,
  groupCardsByProject,
  shellKey,
  type BoardCard,
  type BoardProject,
} from "./boardModel";
import { openBoardOn, setBoardOpen, setBoardRoot, useBoardOpenedOn } from "./boardStore";
import { useWaitRecords } from "./waitTracker";
import { cn } from "~/lib/utils";

const BoardConfig = Schema.Struct({
  project: Schema.NullOr(Schema.String),
  showParked: Schema.Boolean,
  groupByProject: Schema.Boolean,
});
type BoardConfig = typeof BoardConfig.Type;

const DEFAULT_CONFIG: BoardConfig = { project: null, showParked: false, groupByProject: false };
const ALL_PROJECTS = "__all__";

/**
 * The board of threads. "dialog" needs a dialog around it and owns the shared board root;
 * "embedded" is a pane of a page and leaves the dialog's state alone.
 */
export function Board({
  mode = "dialog",
  showTitle,
  onFocusBoard,
}: {
  readonly mode?: "dialog" | "embedded";
  readonly showTitle?: boolean;
  readonly onFocusBoard?: () => void;
} = {}) {
  const embedded = mode === "embedded";
  // Not a parameter default: React Compiler skips a component whose default reads another prop.
  const titled = showTitle ?? !embedded;
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const config = useForkExtensionConfig("kanban", BoardConfig, DEFAULT_CONFIG);
  const shells = useQuietThreadShells();
  const delegatedUnderParent = useDelegatedUnderParent();
  const groups = useSidebarProjectGroups();
  const localVisits = useUiStateStore((state) => state.threadLastVisitedAtById);
  const waits = useWaitRecords();
  // The minute clock is UTC without a zone; the board shows durations, so a minute is fine.
  const minute = useNowMinute();
  const now = Date.parse(`${minute}Z`);

  const projects = new Map<string, BoardProject>(
    groups.map((group) => [group.projectKey, { key: group.projectKey, name: group.displayName }]),
  );
  const projectByRef = new Map(
    groups.flatMap((group) =>
      group.memberProjectRefs.map(
        (ref) => [`${ref.environmentId}:${ref.projectId}`, projects.get(group.projectKey)] as const,
      ),
    ),
  );
  const groupByKey = new Map(groups.map((group) => [group.projectKey, group]));
  const pickable = groups.filter((group) => !group.archived);
  const openedOn = useBoardOpenedOn();
  const selected =
    (embedded || openedOn === null
      ? undefined
      : pickable.find((group) =>
          group.memberProjectRefs.some((ref) => scopedProjectKey(ref) === openedOn),
        )) ??
    pickable.find((group) => group.projectKey === config.project) ??
    null;
  const projectKey = selected?.projectKey ?? null;
  const grouped = config.groupByProject && projectKey === null;

  const board = buildBoard(
    shells,
    {
      now,
      delegatedUnderParent,
      waits,
      projectOf: (shell) => projectByRef.get(`${shell.environmentId}:${shell.projectId}`) ?? null,
      lastVisitedAt: (shell) =>
        resolveThreadLastVisitedAt(shell.lastVisitedAt, localVisits[shellKey(shell)]),
    },
    { projectKey, showParked: config.showParked },
  );

  const save = (change: Partial<BoardConfig>) =>
    setForkExtensionConfig("kanban", { ...config, ...change });
  const open = (card: BoardCard) => {
    if (!embedded) setBoardOpen(false);
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(card.environmentId, card.threadId)),
    });
  };

  const visibleColumns = BOARD_COLUMNS.filter(
    (column) => column.always || board[column.id].length > 0,
  );
  const totalCards = visibleColumns.reduce((sum, column) => sum + board[column.id].length, 0);

  const controls = (
    <>
      <Select
        value={projectKey ?? ALL_PROJECTS}
        onValueChange={(value) => {
          // Clears the dialog's one-off project; it also opens the dialog, so never from Inbox.
          if (!embedded) openBoardOn(null);
          save({ project: value === ALL_PROJECTS ? null : value });
        }}
      >
        <SelectTrigger size="sm" className={embedded ? "w-44" : "w-48"} aria-label={gt`Project`}>
          <SelectValue>{selected?.displayName ?? gt`All projects`}</SelectValue>
        </SelectTrigger>
        <SelectPopup align="end" alignItemWithTrigger={false}>
          <SelectItem hideIndicator value={ALL_PROJECTS}>
            {gt`All projects`}
          </SelectItem>
          {pickable.map((group) => (
            <SelectItem hideIndicator key={group.projectKey} value={group.projectKey}>
              {group.displayName}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
      <Label className="cursor-pointer">
        <Checkbox
          checked={config.showParked}
          onCheckedChange={(checked) => save({ showParked: checked })}
        />
        {gt`Show snoozed/settled`}
      </Label>
      {projectKey === null ? (
        <Label className="cursor-pointer">
          <Checkbox
            checked={config.groupByProject}
            onCheckedChange={(checked) => save({ groupByProject: checked })}
          />
          {gt`Group by project`}
        </Label>
      ) : null}
    </>
  );

  return (
    <div
      ref={embedded ? undefined : setBoardRoot}
      data-fork-board={embedded ? undefined : ""}
      data-fork-inbox-board={embedded ? "" : undefined}
      className="relative flex min-h-0 flex-1 flex-col"
    >
      {embedded ? (
        <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border/70 bg-background/60 px-4 py-2">
          {titled ? (
            <div className="flex items-center gap-2">
              <KanbanIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <h2 className="text-xs font-semibold text-foreground">{gt`Board`}</h2>
              <span className="rounded-full bg-muted px-1.5 py-0.5 text-2xs leading-none font-medium text-muted-foreground tabular-nums">
                {totalCards}
              </span>
            </div>
          ) : null}
          <BoardUsageRings now={now} compact={onFocusBoard !== undefined} />
          <div className="ms-auto flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {controls}
            {onFocusBoard ? (
              <SharedTooltipTrigger
                render={
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label={gt`Focus board`}
                    onClick={onFocusBoard}
                  />
                }
                label={gt`Focus board`}
              >
                <Maximize2Icon aria-hidden />
              </SharedTooltipTrigger>
            ) : null}
          </div>
        </header>
      ) : (
        <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b py-3.5 ps-5 pe-14">
          {titled ? (
            <div className="flex items-center gap-2">
              <KanbanIcon className="size-5" aria-hidden />
              <DialogTitle>{gt`Board`}</DialogTitle>
            </div>
          ) : null}
          <BoardUsageRings now={now} />
          <div className="flex flex-wrap items-center gap-3">{controls}</div>
        </header>
      )}
      <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto p-3 sm:p-4">
        {visibleColumns.map((column) => (
          <section
            key={column.id}
            aria-label={m(column.title)}
            className="flex min-h-0 min-w-60 flex-1 flex-col rounded-xl border border-border/60 bg-muted/25 p-2.5"
          >
            <header className="flex items-center gap-2 px-1 pb-2 text-xs font-semibold">
              <span className={cn("size-2 shrink-0 rounded-full", COLUMN_TONES[column.id].dot)} />
              <span className="truncate text-foreground">{m(column.title)}</span>
              <span className="ms-auto rounded-full bg-background/80 px-1.5 py-0.5 text-2xs leading-none font-medium text-muted-foreground tabular-nums">
                {board[column.id].length}
              </span>
            </header>
            <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
              <ColumnCards
                cards={board[column.id]}
                grouped={grouped}
                groupByKey={groupByKey}
                now={now}
                onOpen={open}
              />
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

function ColumnCards({
  cards,
  grouped,
  groupByKey,
  now,
  onOpen,
}: {
  readonly cards: ReadonlyArray<BoardCard>;
  readonly grouped: boolean;
  readonly groupByKey: ReadonlyMap<string, SidebarProjectSnapshot>;
  readonly now: number;
  readonly onOpen: (card: BoardCard) => void;
}) {
  const gt = useGT();
  if (cards.length === 0) {
    return (
      <p className="flex-none rounded-lg border border-dashed border-border/70 p-3 text-center text-xs text-muted-foreground">
        {gt`Nothing here`}
      </p>
    );
  }
  if (!grouped) {
    return cards.map((card) => (
      <BoardCardView
        key={card.key}
        card={card}
        group={card.project ? groupByKey.get(card.project.key) : undefined}
        showProject
        now={now}
        onOpen={onOpen}
      />
    ));
  }
  return groupCardsByProject(cards).map((group) => {
    const projectGroup = group.project ? groupByKey.get(group.project.key) : undefined;
    return (
      <div key={group.project?.key ?? ""} className="flex flex-col gap-2">
        <BoardGroupHeader name={group.project?.name ?? null} group={projectGroup} />
        {group.cards.map((card) => (
          <BoardCardView
            key={card.key}
            card={card}
            group={projectGroup}
            showProject={false}
            now={now}
            onOpen={onOpen}
          />
        ))}
      </div>
    );
  });
}
