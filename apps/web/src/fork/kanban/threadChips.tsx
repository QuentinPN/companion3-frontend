import { GitBranchIcon } from "lucide-react";
import { msg, part, plural, useGT } from "gt-react";

import { PullRequestGlyph } from "../../components/pullRequest/pullRequestIcons";
import type { ThreadListStatus as SidebarThreadStatus } from "@t3tools/client-runtime/state/thread-status";
import { Badge } from "../../components/ui/badge";
import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";
import type { BoardColumnId, PullRequestChip } from "./boardModel";

const STATUS_LABELS: Record<SidebarThreadStatus, string> = {
  connecting: msg("Connecting"),
  reconnecting: msg("Reconnecting"),
  offline: msg("Offline"),
  approval: msg("Needs approval"),
  input: msg("Needs input"),
  action: msg("Needs you"),
  request: msg("Guest request"),
  preparing: msg("Preparing"),
  working: msg("Working"),
  waiting: msg("Waiting"),
  failed: msg("Failed"),
  limited: msg("Usage limit"),
  ready: msg("Ready"),
};

/** A `msg()` string naming a thread's state; a ready thread with an open pull request is in review. */
export const threadStatusLabel = (column: BoardColumnId, status: SidebarThreadStatus) =>
  column === "review" ? msg("In review") : STATUS_LABELS[status];

/** The status text and the dot of a column share its tone. */
export const COLUMN_TONES: Record<BoardColumnId, { dot: string; text: string }> = {
  "needs-you": { dot: "bg-warning", text: "text-warning-foreground" },
  working: { dot: "bg-info", text: "text-info-foreground" },
  review: { dot: "bg-violet-500", text: "text-violet-600 dark:text-violet-300/90" },
  ready: { dot: "bg-success", text: "text-success-foreground" },
  failed: { dot: "bg-destructive", text: "text-destructive-foreground" },
};

export function BranchChip({ branch }: { readonly branch: string }) {
  return (
    <SharedTooltipTrigger
      render={<span className="inline-flex min-w-0 items-center gap-1" />}
      label={branch}
    >
      <GitBranchIcon className="size-3.5 shrink-0" aria-hidden />
      <span className="max-w-44 truncate">{branch}</span>
    </SharedTooltipTrigger>
  );
}

export function SubagentCountText({ count }: { readonly count: number }) {
  const gt = useGT();
  return gt`${plural(
    { count },
    {
      one: part`${{ count }} subagent`,
      other: part`${{ count }} subagents`,
    },
  )}`;
}

export function PullRequestChipView({ chip }: { readonly chip: PullRequestChip }) {
  const gt = useGT();
  const hasDiff = chip.additions !== null || chip.deletions !== null;
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5">
      <PullRequestGlyph.pullRequest className="size-3.5 shrink-0" aria-hidden />
      <span>#{chip.number}</span>
      {chip.draft ? (
        <SharedTooltipTrigger
          render={<Badge size="sm" variant="secondary" />}
          label={gt`Draft pull request`}
        >
          {gt`draft`}
        </SharedTooltipTrigger>
      ) : null}
      {chip.checks === "passing" ? (
        <SharedTooltipTrigger
          render={<Badge size="sm" variant="success" />}
          label={gt`Checks passing`}
        >
          {gt`CI ✓`}
        </SharedTooltipTrigger>
      ) : null}
      {chip.checks === "failing" ? (
        <SharedTooltipTrigger
          render={<Badge size="sm" variant="error" />}
          label={gt`Checks failing`}
        >
          {gt`CI ✗`}
        </SharedTooltipTrigger>
      ) : null}
      {chip.checks === "pending" ? (
        <SharedTooltipTrigger
          render={<Badge size="sm" variant="warning" />}
          label={gt`Checks pending`}
        >
          {gt`CI …`}
        </SharedTooltipTrigger>
      ) : null}
      {chip.conflicts ? (
        <SharedTooltipTrigger
          render={<Badge size="sm" variant="error" />}
          label={gt`Merge conflicts with the base branch`}
        >
          {gt`conflicts`}
        </SharedTooltipTrigger>
      ) : null}
      {chip.behind ? (
        <SharedTooltipTrigger
          render={<Badge size="sm" variant="warning" />}
          label={gt`Needs a rebase on the base branch`}
        >
          {gt`behind`}
        </SharedTooltipTrigger>
      ) : null}
      {chip.review === "approved" ? (
        <SharedTooltipTrigger
          render={<Badge size="sm" variant="success" />}
          label={gt`Review approved`}
        >
          {gt`approved`}
        </SharedTooltipTrigger>
      ) : null}
      {chip.review === "changes-requested" ? (
        <SharedTooltipTrigger
          render={<Badge size="sm" variant="error" />}
          label={gt`Changes requested`}
        >
          {gt`changes requested`}
        </SharedTooltipTrigger>
      ) : null}
      {hasDiff ? (
        <SharedTooltipTrigger
          render={<span className="inline-flex gap-1 text-xs" />}
          disabled={chip.changedFiles === null}
          label={
            chip.changedFiles === null
              ? null
              : gt`${plural(
                  { count: chip.changedFiles },
                  {
                    one: part`${{ count: chip.changedFiles }} file changed`,
                    other: part`${{ count: chip.changedFiles }} files changed`,
                  },
                )}`
          }
        >
          {chip.additions === null ? null : (
            <span className="text-success-foreground">+{chip.additions}</span>
          )}
          {chip.deletions === null ? null : (
            <span className="text-destructive-foreground">−{chip.deletions}</span>
          )}
        </SharedTooltipTrigger>
      ) : null}
    </span>
  );
}
