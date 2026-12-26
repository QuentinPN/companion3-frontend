import { formatWorkingDurationLabel } from "@t3tools/client-runtime/state/models";
import { CpuIcon, FolderGit2Icon, FolderIcon } from "lucide-react";
import { useGT, useMessages } from "gt-react";

import { ProjectFavicon } from "../../components/ProjectFavicon";
import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import { cn } from "~/lib/utils";
import type { BoardCard as Card } from "./boardModel";
import {
  BranchChip,
  COLUMN_TONES,
  PullRequestChipView,
  SubagentCountText,
  threadStatusLabel,
} from "./threadChips";

function ProjectGlyph({ group }: { readonly group: SidebarProjectSnapshot | undefined }) {
  return group ? (
    <ProjectFavicon
      project={group}
      fallbackProjects={groupIconFallbacks(group.memberProjects, group)}
      className="size-3.5 shrink-0"
    />
  ) : (
    <FolderIcon className="size-3.5 shrink-0" aria-hidden />
  );
}

/** The project header above a group of cards in a grouped column. */
export function BoardGroupHeader({
  name,
  group,
}: {
  readonly name: string | null;
  readonly group: SidebarProjectSnapshot | undefined;
}) {
  const gt = useGT();
  return (
    <h3 className="mx-1 mt-1.5 flex flex-none items-center gap-1.5 text-xs font-semibold text-muted-foreground first:mt-0">
      <ProjectGlyph group={group} />
      <span className="truncate">{name ?? gt`No project`}</span>
    </h3>
  );
}

export function BoardCardView({
  card,
  group,
  showProject,
  now,
  onOpen,
}: {
  readonly card: Card;
  /** The card's project, drawn on the card when the column is not already grouped by project. */
  readonly group: SidebarProjectSnapshot | undefined;
  readonly showProject: boolean;
  readonly now: number;
  readonly onOpen: (card: Card) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const statusLabel = m(threadStatusLabel(card.column, card.status));
  const duration = (since: number) => formatWorkingDurationLabel(Math.max(0, now - since), m);
  const statusText =
    card.waitingSince === null ? statusLabel : `${statusLabel} · ${duration(card.waitingSince)}`;
  const timeText =
    card.since !== null
      ? card.column === "needs-you"
        ? gt`waiting ${{ duration: duration(card.since) }}`
        : gt`running ${{ duration: duration(card.since) }}`
      : formatRelativeTimeLabel(new Date(card.updatedAt).toISOString(), m, now);
  const hasMeta =
    (showProject && card.project !== null) ||
    card.branch !== null ||
    card.worktreePath !== null ||
    card.model !== null ||
    card.pullRequests.length > 0 ||
    card.subagents > 0;
  return (
    <button
      type="button"
      onClick={() => onOpen(card)}
      // Offscreen cards in a long column skip layout and paint.
      className="flex flex-none cursor-pointer flex-col gap-2 rounded-lg border border-border/80 bg-card p-2.5 text-left text-card-foreground shadow-2xs transition-colors [contain-intrinsic-size:auto_5.5rem] [content-visibility:auto] hover:border-border hover:bg-accent/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
    >
      <span className="line-clamp-2 text-sm leading-snug font-medium">
        {card.unread ? (
          <SharedTooltipTrigger
            render={
              <span
                role="img"
                aria-label={gt`Unread`}
                className="me-1.5 mb-px inline-block size-1.5 rounded-full bg-success-foreground align-middle"
              />
            }
            label={gt`Unread`}
          />
        ) : null}
        {card.title || gt`Untitled thread`}
      </span>
      {hasMeta ? (
        <span className="flex flex-wrap gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
          {showProject && card.project !== null ? (
            <SharedTooltipTrigger
              render={<span className="inline-flex min-w-0 items-center gap-1 text-foreground" />}
              label={card.project.name}
            >
              <ProjectGlyph group={group} />
              <span className="max-w-44 truncate">{card.project.name}</span>
            </SharedTooltipTrigger>
          ) : null}
          {card.branch ? <BranchChip branch={card.branch} /> : null}
          {card.worktreePath ? (
            <SharedTooltipTrigger
              render={<span className="inline-flex items-center" />}
              label={gt`Own worktree: ${{ path: card.worktreePath }}`}
            >
              <FolderGit2Icon className="size-3.5" aria-hidden />
            </SharedTooltipTrigger>
          ) : null}
          {card.model ? (
            <SharedTooltipTrigger
              render={<span className="inline-flex min-w-0 items-center gap-1 text-2xs" />}
              label={card.model}
            >
              <CpuIcon className="size-3.5 shrink-0" aria-hidden />
              <span className="max-w-44 truncate">{card.model}</span>
            </SharedTooltipTrigger>
          ) : null}
          {card.pullRequests.map((chip) => (
            <PullRequestChipView key={chip.number} chip={chip} />
          ))}
          {card.subagents > 0 ? (
            <span className="text-info-foreground">
              <SubagentCountText count={card.subagents} />
            </span>
          ) : null}
        </span>
      ) : null}
      <span className="flex justify-between gap-2 text-xs">
        <span className={cn("font-medium", COLUMN_TONES[card.column].text)}>{statusText}</span>
        <span className="text-muted-foreground">{timeText}</span>
      </span>
    </button>
  );
}
