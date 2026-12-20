import { createFileRoute } from "@tanstack/react-router";
import { InboxIcon } from "lucide-react";
import { T, useGT } from "gt-react";
import { useLayoutEffect, useRef } from "react";

import { SidebarInset } from "../components/ui/sidebar";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { isElectron } from "../env";
import { ForkDecisionInbox } from "../fork/inbox/ForkDecisionInbox";
import { workspaceAreaProps } from "../lib/workspaceFocus";
import { useEnvironmentIdentities } from "../state/environments";

function InboxPage() {
  const gt = useGT();
  const heading = useRef<HTMLHeadingElement>(null);
  const environments = useEnvironmentIdentities();
  const environmentLabelById = new Map(environments.map((env) => [env.environmentId, env.label]));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focus the destination on navigation without disturbing restored scroll
  useLayoutEffect(() => heading.current?.focus({ preventScroll: true }), []);

  return (
    <SidebarInset
      {...workspaceAreaProps("inbox", 1)}
      role="main"
      className="h-dvh min-h-0 overflow-hidden"
    >
      <WorkspacePageHeader electron={isElectron} className="border-b">
        <h1 ref={heading} tabIndex={-1} className="text-sm font-semibold outline-none">
          {gt`Inbox`}
        </h1>
      </WorkspacePageHeader>
      <div
        data-scroll-restoration-id="fork-inbox"
        className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto [overflow-anchor:none]"
      >
        <div className="mx-auto w-full max-w-3xl px-3 py-5 sm:px-6 sm:py-8">
          <ForkDecisionInbox
            environmentLabelById={environmentLabelById}
            emptyState={<InboxEmptyState />}
          />
        </div>
      </div>
    </SidebarInset>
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
        <T>No decisions need your attention.</T>
      </p>
    </div>
  );
}

export const Route = createFileRoute("/_chat/inbox")({ component: InboxPage });
