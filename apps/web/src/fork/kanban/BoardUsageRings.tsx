import { useAtomValue } from "@effect/atom-react";
import { PROVIDER_DISPLAY_NAMES } from "@t3tools/contracts/model";
import {
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  type LimitPool,
  type LimitPoolWindow,
} from "@t3tools/shared/usageLimits";
import { formatDuration } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";

import { ProviderInstanceIcon } from "../../components/chat/ProviderInstanceIcon";
import { providerClients } from "../../components/settings/providerDriverMeta";
import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";
import {
  readUsagePagePreferences,
  saveUsagePagePreferences,
} from "../../components/usage/usagePagePreferences";

import { cn } from "~/lib/utils";
import { environmentPresentations } from "../../state/presentation";
import { usageLevel, type UsageLevel } from "./boardModel";

const LEVEL_CLASS: Record<UsageLevel, string> = {
  calm: "stroke-success",
  rising: "stroke-warning",
  high: "stroke-destructive",
};

interface UsageRingGroup {
  readonly driver: LimitPool["driver"];
  readonly label: string;
  readonly windows: readonly LimitPoolWindow[];
}

function providerLabel(driver: LimitPool["driver"]): string {
  return providerClients.get(driver)?.label ?? PROVIDER_DISPLAY_NAMES[driver] ?? String(driver);
}

function windowTooltipLabel(provider: string, windowLabel: string): string {
  const lower = windowLabel.toLowerCase();
  const prefix = provider.toLowerCase();
  return lower === prefix ||
    lower.startsWith(`${prefix} `) ||
    lower.startsWith(`${prefix} ·`) ||
    lower.startsWith(`${prefix}:`)
    ? windowLabel
    : `${provider} · ${windowLabel}`;
}

function openUsageLimits() {
  saveUsagePagePreferences({ ...readUsagePagePreferences(), metric: "limits" });
}

/** The usage windows of every connected account, pooled and grouped per provider. */
export function useLimitRingGroups(now: number): readonly UsageRingGroup[] {
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  return collectLimitPools(collectLimitAccounts(presentations), now)
    .map((pool) => ({
      driver: pool.driver,
      label: providerLabel(pool.driver),
      windows: displayLimitWindows(pool),
    }))
    .filter((group) => group.windows.length > 0);
}

/** One small ring per usage window with the percent spent in the middle. Nothing without limits. */
export function BoardUsageRings({
  now,
  compact = false,
  linkToUsage = false,
  tooltipSide = "top",
  className,
}: {
  readonly now: number;
  readonly compact?: boolean;
  readonly linkToUsage?: boolean;
  readonly tooltipSide?: "top" | "bottom";
  readonly className?: string | undefined;
}) {
  const groups = useLimitRingGroups(now);
  return groups.length > 0 ? (
    <UsageRings
      groups={groups}
      now={now}
      compact={compact}
      linkToUsage={linkToUsage}
      tooltipSide={tooltipSide}
      className={className}
    />
  ) : null;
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
 * The rings of `groups`; a tick on a ring marks even pace, as the line does on the Usage page's
 * bars. Compact, the window names show in the tooltips only.
 */
export function UsageRings({
  groups,
  now,
  compact = false,
  linkToUsage = false,
  tooltipSide = "top",
  className,
}: {
  readonly groups: readonly UsageRingGroup[];
  readonly now: number;
  readonly compact?: boolean;
  readonly linkToUsage?: boolean;
  readonly tooltipSide?: "top" | "bottom";
  readonly className?: string | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  return (
    <div
      className={cn(
        "flex min-w-0 flex-wrap items-center",
        compact ? "gap-x-2 gap-y-1.5 px-1" : "flex-1 justify-center gap-x-3 gap-y-2",
        className,
      )}
    >
      {groups.map((group, groupIndex) => (
        <div
          key={group.driver}
          className={cn("inline-flex min-w-0 items-center", compact ? "gap-2" : "gap-3")}
        >
          {groupIndex > 0 ? (
            <span
              aria-hidden
              data-provider-separator=""
              className="h-4 w-px shrink-0 bg-border/70"
            />
          ) : null}
          <div
            role="group"
            aria-label={group.label}
            className={cn(
              "inline-flex min-w-0 flex-wrap items-center",
              compact ? "gap-1.5" : "gap-2.5",
            )}
          >
            <SharedTooltipTrigger
              render={<span className="inline-flex size-4 shrink-0 items-center justify-center" />}
              label={group.label}
              side={tooltipSide}
            >
              <ProviderInstanceIcon
                driverKind={group.driver}
                displayName={group.label}
                size={compact ? "compact" : "default"}
                indicatorBackground="var(--background)"
                className="z-auto size-4"
                iconClassName={
                  compact ? "size-3.5 text-foreground/80" : "size-4 text-foreground/80"
                }
              />
            </SharedTooltipTrigger>
            {group.windows.map((window) => {
              const used = Math.round(window.usedPercent);
              const left = 100 - used;
              const resetsAt = window.resets[0]?.at;
              const label = window.label;
              const tooltipLabel = windowTooltipLabel(group.label, label);
              const timeLeft = window.paceRemainingPercent;
              const duration = resetsAt === undefined ? null : formatDuration(resetsAt - now, m);
              const title =
                duration === null
                  ? gt`${{ label: tooltipLabel }}: ${{ used }}% used · ${{ left }}% left`
                  : gt`${{ label: tooltipLabel }}: ${{ used }}% used · ${{ left }}% left · resets in ${{ duration }}`;
              return (
                <SharedTooltipTrigger
                  key={`${group.driver}:${window.kind}:${window.id}`}
                  side={tooltipSide}
                  render={
                    linkToUsage ? (
                      <Link
                        to="/usage"
                        onClick={openUsageLimits}
                        aria-label={title}
                        className={cn(
                          "inline-flex min-w-0 items-center gap-1.5 outline-none transition-opacity hover:opacity-80 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                          compact ? "rounded-full" : "rounded-md",
                        )}
                      />
                    ) : (
                      <span
                        className="inline-flex min-w-0 items-center gap-1.5"
                        {...(compact ? { role: "img", "aria-label": title } : {})}
                      />
                    )
                  }
                  label={
                    timeLeft === null && !linkToUsage ? (
                      title
                    ) : (
                      <span className="flex flex-col gap-0.5">
                        <span>{title}</span>
                        {timeLeft === null ? null : (
                          <span className="text-muted-foreground">{gt`The tick is where even spending would be.`}</span>
                        )}
                        {linkToUsage ? (
                          <span className="text-muted-foreground">{gt`Open usage`}</span>
                        ) : null}
                      </span>
                    )
                  }
                >
                  <span className="relative grid size-7 flex-none place-items-center">
                    <svg
                      viewBox="0 0 36 36"
                      aria-hidden
                      fill="none"
                      className="size-full -rotate-90"
                    >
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
                        className={cn(
                          LEVEL_CLASS[usageLevel(used)],
                          "transition-[stroke-dasharray]",
                        )}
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
                    <span className="absolute text-3xs leading-none font-bold tabular-nums">
                      {used}
                    </span>
                  </span>
                  {compact ? null : (
                    <span className="max-w-24 truncate text-xs text-muted-foreground">{label}</span>
                  )}
                </SharedTooltipTrigger>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
