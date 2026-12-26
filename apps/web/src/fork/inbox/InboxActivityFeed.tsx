import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { Link } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import {
  AlertCircleIcon,
  ArchiveIcon,
  ArrowUpRightIcon,
  CheckCheckIcon,
  CheckCircle2Icon,
  CheckIcon,
  ClockIcon,
  ExternalLinkIcon,
  HistoryIcon,
  MessageSquareIcon,
  Trash2Icon,
} from "lucide-react";
import { useState } from "react";

import { PullRequestGlyph } from "../../components/pullRequest/pullRequestIcons";
import { Button } from "../../components/ui/button";
import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";
import { Toggle, ToggleGroup } from "../../components/ui/toggle-group";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useMarkThreadVisited, useThreadActions } from "../../hooks/useThreadActions";
import { useOpenPrLink } from "../../lib/openPullRequestLink";
import { cn } from "../../lib/utils";
import { useProjects } from "../../state/entities";
import { useEnvironmentScope } from "../../state/session";
import { buildThreadRouteParams } from "../../threadRoutes";
import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import {
  clearInboxHistory,
  dismissAllInboxNotifications,
  dismissInboxNotification,
  type InboxNotification,
} from "./inboxNotifications";
import { useInboxNotifications } from "./useInboxNotifications";

type ActivityFilter = "all" | "completed" | "alerts" | "history";

function isActivityFilter(value: unknown): value is ActivityFilter {
  return value === "all" || value === "completed" || value === "alerts" || value === "history";
}

export function InboxActivityFeed({
  environmentLabelById,
  compact = false,
}: {
  readonly environmentLabelById?: ReadonlyMap<EnvironmentId, string>;
  readonly compact?: boolean;
}) {
  const gt = useGT();
  const projects = useProjects();
  const { notifications, history } = useInboxNotifications();
  const markThreadVisited = useMarkThreadVisited();
  const { archiveThread } = useThreadActions();
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const minute = useNowMinute();
  const now = Date.parse(`${minute}Z`);

  const showEnvBadge = (environmentLabelById?.size ?? 0) > 1;
  const completedCount = notifications.filter((item) => item.category === "completed").length;
  const alertsCount = notifications.filter((item) => item.category !== "completed").length;

  const visibleItems =
    filter === "history"
      ? history
      : filter === "completed"
        ? notifications.filter((item) => item.category === "completed")
        : filter === "alerts"
          ? notifications.filter((item) => item.category !== "completed")
          : notifications;

  const scopeLabelOf = (item: InboxNotification) => {
    const project = projects.find(
      (entry) => entry.id === item.projectId && entry.environmentId === item.environmentId,
    );
    const envLabel = showEnvBadge ? environmentLabelById?.get(item.environmentId) : undefined;
    return [envLabel, project?.title].filter(Boolean).join(" · ") || undefined;
  };

  const acknowledgeItem = (item: InboxNotification) => {
    if (item.category === "completed" || item.category === "error") {
      markThreadVisited(
        scopeThreadRef(item.environmentId, item.threadId),
        new Date(Math.max(Date.now(), item.timestamp)).toISOString(),
      );
    }
    dismissInboxNotification(item);
  };

  const handleMarkAllRead = () => {
    const nowMs = Date.now();
    for (const item of visibleItems) {
      if (item.category === "completed" || item.category === "error") {
        markThreadVisited(
          scopeThreadRef(item.environmentId, item.threadId),
          new Date(Math.max(nowMs, item.timestamp)).toISOString(),
        );
      }
    }
    dismissAllInboxNotifications(visibleItems, nowMs);
  };

  return (
    <section aria-label={gt`Activity`} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ToggleGroup
          aria-label={gt`Filter activity`}
          variant="segmented"
          size="segmented"
          value={[filter]}
          onValueChange={(next) => {
            const picked = next[0];
            if (isActivityFilter(picked)) setFilter(picked);
          }}
        >
          <Toggle value="all">
            <span>{gt`All`}</span>
            {notifications.length > 0 ? (
              <span className="rounded-full bg-muted px-1.5 py-px text-2xs leading-tight font-medium text-muted-foreground tabular-nums">
                {notifications.length}
              </span>
            ) : null}
          </Toggle>
          <Toggle value="completed">
            <span>{gt`Done`}</span>
            {completedCount > 0 ? (
              <span className="rounded-full bg-muted px-1.5 py-px text-2xs leading-tight font-medium text-muted-foreground tabular-nums">
                {completedCount}
              </span>
            ) : null}
          </Toggle>
          <Toggle value="alerts">
            <span>{gt`Alerts & PR`}</span>
            {alertsCount > 0 ? (
              <span className="rounded-full bg-muted px-1.5 py-px text-2xs leading-tight font-medium text-muted-foreground tabular-nums">
                {alertsCount}
              </span>
            ) : null}
          </Toggle>
          <Toggle value="history">
            <HistoryIcon aria-hidden className="size-3 max-sm:hidden" />
            <span>{gt`History`}</span>
          </Toggle>
        </ToggleGroup>

        {filter === "history" ? (
          history.length > 0 ? (
            <Button type="button" size="xs" variant="ghost" onClick={clearInboxHistory}>
              <Trash2Icon aria-hidden className="size-3.5" />
              <span>{gt`Clear`}</span>
            </Button>
          ) : null
        ) : visibleItems.length > 0 ? (
          <Button type="button" size="xs" variant="ghost" onClick={handleMarkAllRead}>
            <CheckCheckIcon aria-hidden className="size-3.5" />
            <span>{gt`Mark all read`}</span>
          </Button>
        ) : null}
      </div>

      {visibleItems.length > 0 ? (
        <div className="flex flex-col gap-2">
          {visibleItems.map((item) => (
            <InboxNotificationCard
              key={item.key}
              item={item}
              scopeLabel={scopeLabelOf(item)}
              now={now}
              compact={compact}
              isHistory={filter === "history"}
              onAcknowledge={() => acknowledgeItem(item)}
              onArchive={() => {
                void archiveThread(scopeThreadRef(item.environmentId, item.threadId));
                dismissInboxNotification(item);
              }}
            />
          ))}
        </div>
      ) : (
        <p className="rounded-xl border border-dashed border-border/70 px-4 py-6 text-center text-xs text-muted-foreground">
          {filter === "history"
            ? gt`No recent activity in the last 24 hours.`
            : gt`No unread thread updates.`}
        </p>
      )}
    </section>
  );
}

function InboxNotificationCard({
  item,
  scopeLabel,
  now,
  compact,
  isHistory,
  onAcknowledge,
  onArchive,
}: {
  readonly item: InboxNotification;
  readonly scopeLabel: string | undefined;
  readonly now: number;
  readonly compact: boolean;
  readonly isHistory: boolean;
  readonly onAcknowledge: () => void;
  readonly onArchive: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const threadRef = scopeThreadRef(item.environmentId, item.threadId);
  const openPr = useOpenPrLink(threadRef);
  const canOperate = useEnvironmentScope(item.environmentId, AuthOrchestrationOperateScope);
  const timeText = formatRelativeTimeLabel(new Date(item.timestamp).toISOString(), m, now);

  const badge = notificationPresentation(item, gt);
  const prUrl = item.pr && /^https?:\/\//i.test(item.pr.url) ? item.pr.url : null;

  return (
    <article
      className={cn(
        "group flex items-start gap-2.5 rounded-xl border border-border/80 bg-card transition-colors hover:border-border",
        compact ? "p-2.5" : "p-3 sm:p-3.5",
        isHistory && "opacity-75",
      )}
    >
      <div
        className={cn(
          "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full",
          badge.iconWrapClass,
        )}
      >
        {badge.icon}
      </div>

      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-start justify-between gap-2">
          <Link
            to="/$environmentId/$threadId"
            params={buildThreadRouteParams(threadRef)}
            onClick={() => {
              if (!isHistory) onAcknowledge();
            }}
            className="inline-flex min-w-0 items-center gap-1 text-sm leading-snug font-medium text-foreground hover:underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
          >
            <span className="line-clamp-2">{item.threadTitle || gt`Untitled thread`}</span>
            <ArrowUpRightIcon
              aria-hidden
              className="size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
            />
          </Link>
          <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">{timeText}</span>
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
          <span className={cn("font-medium", badge.labelClass)}>{badge.label}</span>
          {scopeLabel ? (
            <>
              <span aria-hidden className="text-muted-foreground/60">
                ·
              </span>
              <span className="truncate text-muted-foreground">{scopeLabel}</span>
            </>
          ) : null}
          {item.pr ? (
            <>
              <span aria-hidden className="text-muted-foreground/60">
                ·
              </span>
              <span className="truncate text-muted-foreground">
                {`${item.pr.repository}#${item.pr.number}`}
              </span>
            </>
          ) : null}
        </div>

        {item.detail ? (
          <p className="line-clamp-2 text-xs text-muted-foreground">{item.detail}</p>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        {prUrl ? (
          <SharedTooltipTrigger
            render={
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={gt`Open pull request`}
                onClick={(event) => openPr(event, prUrl)}
              />
            }
            label={gt`Open pull request`}
          >
            <ExternalLinkIcon aria-hidden className="size-3.5" />
          </SharedTooltipTrigger>
        ) : null}
        {!isHistory && item.kind === "completed" ? (
          <SharedTooltipTrigger
            render={
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                disabled={!canOperate}
                aria-label={gt`Archive thread`}
                onClick={onArchive}
              />
            }
            label={gt`Archive thread`}
          >
            <ArchiveIcon aria-hidden className="size-3.5" />
          </SharedTooltipTrigger>
        ) : null}
        {!isHistory ? (
          <SharedTooltipTrigger
            render={
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={gt`Mark as read`}
                onClick={onAcknowledge}
              />
            }
            label={gt`Mark as read`}
          >
            <CheckIcon aria-hidden className="size-3.5" />
          </SharedTooltipTrigger>
        ) : null}
      </div>
    </article>
  );
}

function notificationPresentation(item: InboxNotification, gt: ReturnType<typeof useGT>) {
  switch (item.kind) {
    case "completed":
      return {
        label: gt`Thread finished`,
        labelClass: "text-success-foreground",
        iconWrapClass: "bg-success/15 text-success-foreground",
        icon: <CheckCircle2Icon aria-hidden className="size-3.5" />,
      };
    case "failed":
      return {
        label: gt`Run failed`,
        labelClass: "text-destructive-foreground",
        iconWrapClass: "bg-destructive/15 text-destructive-foreground",
        icon: <AlertCircleIcon aria-hidden className="size-3.5" />,
      };
    case "limited":
      return {
        label: gt`Usage limit reached`,
        labelClass: "text-warning-foreground",
        iconWrapClass: "bg-warning/15 text-warning-foreground",
        icon: <ClockIcon aria-hidden className="size-3.5" />,
      };
    case "pr-checks-failed":
      return {
        label: gt`PR checks failing`,
        labelClass: "text-destructive-foreground",
        iconWrapClass: "bg-destructive/15 text-destructive-foreground",
        icon: <PullRequestGlyph.pullRequest aria-hidden className="size-3.5" />,
      };
    case "pr-checks-passed":
      return {
        label: gt`PR checks passing`,
        labelClass: "text-success-foreground",
        iconWrapClass: "bg-success/15 text-success-foreground",
        icon: <PullRequestGlyph.pullRequest aria-hidden className="size-3.5" />,
      };
    case "pr-changes-requested":
      return {
        label: gt`PR changes requested`,
        labelClass: "text-warning-foreground",
        iconWrapClass: "bg-warning/15 text-warning-foreground",
        icon: <PullRequestGlyph.pullRequest aria-hidden className="size-3.5" />,
      };
    case "pr-approved":
      return {
        label: gt`PR approved`,
        labelClass: "text-success-foreground",
        iconWrapClass: "bg-success/15 text-success-foreground",
        icon: <PullRequestGlyph.pullRequest aria-hidden className="size-3.5" />,
      };
    case "pr-conflict":
      return {
        label: gt`PR has merge conflicts`,
        labelClass: "text-destructive-foreground",
        iconWrapClass: "bg-destructive/15 text-destructive-foreground",
        icon: <PullRequestGlyph.conflicting aria-hidden className="size-3.5" />,
      };
    case "guest":
      return {
        label: gt`Guest message waiting`,
        labelClass: "text-info-foreground",
        iconWrapClass: "bg-info/15 text-info-foreground",
        icon: <MessageSquareIcon aria-hidden className="size-3.5" />,
      };
  }
}
