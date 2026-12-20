import { scopedProjectKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { KanbanIcon } from "lucide-react";
import { useGT, useMessages } from "gt-react";

import { resolveThreadLastVisitedAt } from "../../components/Sidebar.logic";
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

export function Board() {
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
    (openedOn === null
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
    setBoardOpen(false);
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(card.environmentId, card.threadId)),
    });
  };

  return (
    <div ref={setBoardRoot} data-fork-board="" className="relative flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b py-3.5 ps-5 pe-14">
        <div className="flex items-center gap-2">
          <KanbanIcon className="size-5" aria-hidden />
          <DialogTitle>{gt`Board`}</DialogTitle>
        </div>
        <BoardUsageRings now={now} />
        <div className="flex flex-wrap items-center gap-3">
          <Select
            value={projectKey ?? ALL_PROJECTS}
            onValueChange={(value) => {
              openBoardOn(null);
              save({ project: value === ALL_PROJECTS ? null : value });
            }}
          >
            <SelectTrigger size="sm" className="w-48" aria-label={gt`Project`}>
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
        </div>
      </header>
      <div className="flex min-h-0 flex-1 gap-3.5 overflow-x-auto p-4">
        {BOARD_COLUMNS.filter((column) => column.always || board[column.id].length > 0).map(
          (column) => (
            <section
              key={column.id}
              aria-label={m(column.title)}
              className="flex min-h-0 min-w-65 flex-1 flex-col"
            >
              <header className="flex items-center gap-2 px-1 pb-2.5 text-sm font-semibold">
                <span className={cn("size-2 rounded-full", COLUMN_TONES[column.id].dot)} />
                <span>{m(column.title)}</span>
                <span className="font-normal text-muted-foreground">{board[column.id].length}</span>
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
          ),
        )}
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
      <p className="flex-none rounded-lg border border-dashed p-2.5 text-center text-xs text-muted-foreground">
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
