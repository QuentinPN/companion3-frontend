import { createFileRoute } from "@tanstack/react-router";
import { CheckCircle2Icon, Columns2Icon, InboxIcon, KanbanIcon, Maximize2Icon } from "lucide-react";
import { T, useGT } from "gt-react";
import { useLayoutEffect, useRef } from "react";

import { Button } from "../components/ui/button";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { SidebarInset } from "../components/ui/sidebar";
import { Toggle, ToggleGroup } from "../components/ui/toggle-group";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { isElectron } from "../env";
import { useForkExtensionEnabled } from "../fork/extensions";
import { ForkDecisionInbox, useInboxDecisionCount } from "../fork/inbox/ForkDecisionInbox";
import { InboxActivityFeed } from "../fork/inbox/InboxActivityFeed";
import { InboxNotificationsPopover } from "../fork/inbox/InboxNotificationsPopover";
import { isInboxViewMode, useInboxViewMode, type InboxViewMode } from "../fork/inbox/inboxViewPref";
import { useInboxNotifications } from "../fork/inbox/useInboxNotifications";
import { Board } from "../fork/kanban/Board";
import { cn } from "../lib/utils";
import { workspaceAreaProps } from "../lib/workspaceFocus";
import { useEnvironmentIdentities } from "../state/environments";

function InboxPage() {
  const gt = useGT();
  const heading = useRef<HTMLHeadingElement>(null);
  const environments = useEnvironmentIdentities();
  const environmentLabelById = new Map(environments.map((env) => [env.environmentId, env.label]));
  const kanbanEnabled = useForkExtensionEnabled("kanban");
  const [view, setView] = useInboxViewMode();
  const decisionCount = useInboxDecisionCount();
  const { count: updateCount, history } = useInboxNotifications();
  const effectiveView: InboxViewMode = kanbanEnabled ? view : "decisions";
  const hasDecisions = decisionCount > 0;
  const hasUpdates = updateCount > 0;
  const hasInboxItems = hasDecisions || hasUpdates;
  const hasAnyInboxContent = hasInboxItems || history.length > 0;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focus the destination on navigation without disturbing restored scroll
  useLayoutEffect(() => heading.current?.focus({ preventScroll: true }), []);

  // The pane's focus button leaves with its pane, so keyboard focus moves to the page heading.
  const focusPane = (next: InboxViewMode) => {
    setView(next);
    heading.current?.focus({ preventScroll: true });
  };

  return (
    <SidebarInset
      {...workspaceAreaProps("inbox", 1)}
      role="main"
      className="h-dvh min-h-0 overflow-hidden"
    >
      <WorkspacePageHeader electron={isElectron} className="border-b">
        <div className="flex min-w-0 items-center gap-2">
          <InboxIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <h1
            ref={heading}
            tabIndex={-1}
            className="truncate text-sm font-semibold outline-none"
          >{gt`Inbox`}</h1>
        </div>
        <div className="ms-auto flex shrink-0 items-center gap-2">
          <InboxNotificationsPopover />
          {kanbanEnabled ? (
            <ToggleGroup
              aria-label={gt`Inbox view`}
              variant="segmented"
              size="segmented"
              value={[effectiveView]}
              onValueChange={(next) => {
                const picked = next[0];
                if (isInboxViewMode(picked)) setView(picked);
              }}
            >
              <Toggle value="both">
                <Columns2Icon className="size-3.5 max-sm:hidden" aria-hidden />
                <span>{gt({ context: "combined inbox and board view" })`Both`}</span>
              </Toggle>
              <Toggle value="decisions">
                <InboxIcon className="size-3.5 max-sm:hidden" aria-hidden />
                <span>{gt`Inbox`}</span>
                {hasDecisions ? (
                  <span className="rounded-full bg-primary/15 px-1.5 py-px text-2xs leading-tight font-semibold text-primary tabular-nums">
                    {decisionCount}
                  </span>
                ) : hasUpdates ? (
                  <span className="rounded-full bg-muted px-1.5 py-px text-2xs leading-tight font-semibold text-muted-foreground tabular-nums">
                    {updateCount}
                  </span>
                ) : null}
              </Toggle>
              <Toggle value="board">
                <KanbanIcon className="size-3.5 max-sm:hidden" aria-hidden />
                <span>{gt`Board`}</span>
              </Toggle>
            </ToggleGroup>
          ) : null}
        </div>
      </WorkspacePageHeader>
      {effectiveView === "decisions" ? (
        <div
          data-scroll-restoration-id="fork-inbox"
          className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto [overflow-anchor:none]"
        >
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-3 py-5 sm:px-6 sm:py-8">
            {hasAnyInboxContent ? (
              <>
                {hasDecisions ? (
                  <section aria-label={gt`Decisions`} className="space-y-3">
                    <div className="flex items-center gap-2">
                      <span aria-hidden className="size-2 shrink-0 rounded-full bg-warning" />
                      <h2 className="text-xs font-semibold text-foreground">{gt`Decisions`}</h2>
                      <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-2xs leading-none font-medium text-primary tabular-nums">
                        {decisionCount}
                      </span>
                    </div>
                    <ForkDecisionInbox environmentLabelById={environmentLabelById} />
                  </section>
                ) : (
                  // Keep ForkDecisionInbox mounted so undoing the last queued decision restores focus cleanly.
                  <div className="sr-only">
                    <ForkDecisionInbox
                      environmentLabelById={environmentLabelById}
                      emptyState={null}
                    />
                  </div>
                )}
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <h2 className="text-xs font-semibold text-foreground">{gt`Updates`}</h2>
                    {hasUpdates ? (
                      <span className="rounded-full bg-muted px-1.5 py-0.5 text-2xs leading-none font-medium text-muted-foreground tabular-nums">
                        {updateCount}
                      </span>
                    ) : null}
                  </div>
                  <InboxActivityFeed environmentLabelById={environmentLabelById} />
                </div>
              </>
            ) : (
              <ForkDecisionInbox
                environmentLabelById={environmentLabelById}
                emptyState={<InboxEmptyState />}
              />
            )}
          </div>
        </div>
      ) : effectiveView === "board" ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <Board mode="embedded" />
        </div>
      ) : (
        // A container cannot query itself, so the panes sit in a child of it.
        <div className="@container/inbox flex min-h-0 flex-1 flex-col overflow-hidden">
          <div
            className={cn(
              "flex min-h-0 flex-1 flex-col overflow-hidden",
              hasInboxItems && "@[58rem]/inbox:flex-row",
            )}
          >
            <section
              aria-label={gt`Inbox`}
              className={cn(
                "flex shrink-0 flex-col border-b",
                hasInboxItems
                  ? "max-h-[45%] border-border bg-muted/15 @[58rem]/inbox:max-h-none @[58rem]/inbox:w-[25rem] @[58rem]/inbox:border-e @[58rem]/inbox:border-b-0 @[78rem]/inbox:w-[28rem]"
                  : "border-border/70 bg-muted/20",
              )}
            >
              {hasInboxItems ? (
                <div className="flex shrink-0 items-center gap-2 border-b border-border/70 bg-background/60 px-3.5 py-2">
                  {hasDecisions ? (
                    <span aria-hidden className="size-2 shrink-0 rounded-full bg-warning" />
                  ) : (
                    <span
                      aria-hidden
                      className="size-2 shrink-0 rounded-full bg-success-foreground"
                    />
                  )}
                  <h2 className="text-xs font-semibold text-foreground">
                    {hasDecisions ? gt`Decisions & updates` : gt`Updates`}
                  </h2>
                  {hasDecisions ? (
                    <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-2xs leading-none font-medium text-primary tabular-nums">
                      {decisionCount}
                    </span>
                  ) : null}
                  {hasUpdates ? (
                    <span className="rounded-full bg-muted px-1.5 py-0.5 text-2xs leading-none font-medium text-muted-foreground tabular-nums">
                      {updateCount}
                    </span>
                  ) : null}
                  <SharedTooltipTrigger
                    render={
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        className="ms-auto"
                        aria-label={gt`Focus inbox`}
                        onClick={() => focusPane("decisions")}
                      />
                    }
                    label={gt`Focus inbox`}
                  >
                    <Maximize2Icon aria-hidden />
                  </SharedTooltipTrigger>
                </div>
              ) : null}
              {/* Same element with or without decisions: undoing the last one restores focus into a card that must stay mounted. */}
              <div
                className={
                  hasInboxItems
                    ? "scrollbar-gutter-both min-h-0 flex-1 space-y-4 overflow-y-auto p-3 [overflow-anchor:none] sm:p-4"
                    : "flex items-center justify-between gap-2 px-4 py-2"
                }
              >
                <ForkDecisionInbox
                  environmentLabelById={environmentLabelById}
                  emptyState={hasUpdates ? null : <CompactInboxEmptyState />}
                />
                {hasUpdates ? (
                  <InboxActivityFeed environmentLabelById={environmentLabelById} compact />
                ) : history.length > 0 ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => focusPane("decisions")}
                  >
                    {gt`History`}
                  </Button>
                ) : null}
              </div>
            </section>
            <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
              <Board mode="embedded" showTitle onFocusBoard={() => focusPane("board")} />
            </div>
          </div>
        </div>
      )}
    </SidebarInset>
  );
}

function CompactInboxEmptyState() {
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      <CheckCircle2Icon aria-hidden className="size-3.5 shrink-0 text-success-foreground" />
      <span className="font-medium text-foreground">
        <T>All caught up.</T>
      </span>
      <span aria-hidden>·</span>
      <span>
        <T>No decisions or updates need your attention.</T>
      </span>
    </div>
  );
}

function InboxEmptyState() {
  return (
    <div className="flex flex-col items-center rounded-xl border border-border bg-card px-4 py-12 text-center sm:py-16">
      <div className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <InboxIcon aria-hidden className="size-6" />
      </div>
      <h2 className="mt-4 text-lg font-semibold tracking-tight">
        <T>All caught up.</T>
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        <T>No decisions or updates need your attention.</T>
      </p>
    </div>
  );
}

export const Route = createFileRoute("/_chat/inbox")({ component: InboxPage });
