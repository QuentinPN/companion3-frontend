import { useAtomValue } from "@effect/atom-react";
import {
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  type LimitPoolWindow,
} from "@t3tools/shared/usageLimits";
import { formatDuration } from "@t3tools/shared/usageLimitsCopy";
import { useGT, useMessages } from "gt-react";

import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";

import { cn } from "~/lib/utils";
import { environmentPresentations } from "../../state/presentation";
import { usageLevel, type UsageLevel } from "./boardModel";

const LEVEL_CLASS: Record<UsageLevel, string> = {
  calm: "stroke-success",
  rising: "stroke-warning",
  high: "stroke-destructive",
};

/** The usage windows of every connected account, pooled per provider as the Usage page shows them. */
export function useLimitWindows(now: number): readonly LimitPoolWindow[] {
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  return collectLimitPools(collectLimitAccounts(presentations), now).flatMap(displayLimitWindows);
}

/** One small ring per usage window with the percent spent in the middle. Nothing without limits. */
export function BoardUsageRings({
  now,
  compact = false,
}: {
  readonly now: number;
  readonly compact?: boolean;
}) {
  const windows = useLimitWindows(now);
  return windows.length > 0 ? <UsageRings windows={windows} now={now} compact={compact} /> : null;
}

/** Where on a ring, from its top and clockwise, even spending would be by now. */
function paceTick(elapsedPercent: number) {
  // The ring is drawn turned a quarter back, so its start is at angle 0 here.
  const angle = (elapsedPercent / 100) * 2 * Math.PI;
  const at = (radius: number) => ({
    x: 18 + radius * Math.cos(angle),
    y: 18 + radius * Math.sin(angle),
  });
  const [inner, outer] = [at(12.5), at(18)];
  return { x1: inner.x, y1: inner.y, x2: outer.x, y2: outer.y };
}

/**
 * The rings of `windows`; a tick on a ring marks even pace, as the line does on the Usage page's
 * bars. Compact, the window names show in the tooltips only.
 */
export function UsageRings({
  windows,
  now,
  compact = false,
}: {
  readonly windows: readonly LimitPoolWindow[];
  readonly now: number;
  readonly compact?: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  return (
    <div
      className={cn(
        "flex min-w-0 items-center",
        compact ? "gap-1.5 px-1" : "flex-1 justify-center gap-3.5",
      )}
    >
      {windows.map((window) => {
        const used = Math.round(window.usedPercent);
        const left = 100 - used;
        const resetsAt = window.resets[0]?.at;
        const label = window.label;
        const timeLeft = window.paceRemainingPercent;
        const duration = resetsAt === undefined ? null : formatDuration(resetsAt - now, m);
        const title =
          duration === null
            ? gt`${{ label }}: ${{ used }}% used · ${{ left }}% left`
            : gt`${{ label }}: ${{ used }}% used · ${{ left }}% left · resets in ${{ duration }}`;
        return (
          <SharedTooltipTrigger
            key={`${window.kind}:${window.id}`}
            render={
              <span
                className="inline-flex min-w-0 items-center gap-1.5"
                {...(compact ? { role: "img", "aria-label": title } : {})}
              />
            }
            label={
              timeLeft === null ? (
                title
              ) : (
                <span className="flex flex-col gap-0.5">
                  <span>{title}</span>
                  <span className="text-muted-foreground">{gt`The tick is where even spending would be.`}</span>
                </span>
              )
            }
          >
            <span className="relative grid size-7 flex-none place-items-center">
              <svg viewBox="0 0 36 36" aria-hidden fill="none" className="size-full -rotate-90">
                <circle
                  cx="18"
                  cy="18"
                  r="15.5"
                  pathLength="100"
                  strokeWidth="3.5"
                  className="stroke-muted-foreground/25"
                />
                <circle
                  cx="18"
                  cy="18"
                  r="15.5"
                  pathLength="100"
                  strokeWidth="3.5"
                  strokeLinecap={used > 0 ? "round" : "butt"}
                  strokeDasharray={`${used} 100`}
                  className={cn(LEVEL_CLASS[usageLevel(used)], "transition-[stroke-dasharray]")}
                />
                {timeLeft === null ? null : (
                  <line
                    data-pace-tick=""
                    {...paceTick(100 - timeLeft)}
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    className="stroke-foreground"
                  />
                )}
              </svg>
              <span className="absolute text-3xs leading-none font-bold tabular-nums">{used}</span>
            </span>
            {compact ? null : (
              <span className="max-w-24 truncate text-xs text-muted-foreground">{label}</span>
            )}
          </SharedTooltipTrigger>
        );
      })}
    </div>
  );
}
