import { useMatchRoute, useNavigate } from "@tanstack/react-router";
import { InboxIcon } from "lucide-react";
import { useGT } from "gt-react";

import { SidebarMenuButton } from "../../components/ui/sidebar";
import { useInboxDecisionCount } from "./ForkDecisionInbox";
import { useInboxNotifications } from "./useInboxNotifications";

export function InboxSidebarRow() {
  const gt = useGT();
  const navigate = useNavigate();
  const matchRoute = useMatchRoute();
  const active = Boolean(matchRoute({ to: "/inbox" }));
  const decisionCount = useInboxDecisionCount();
  const { count: updateCount } = useInboxNotifications();
  return (
    <SidebarMenuButton
      type="button"
      isActive={active}
      className="mt-1"
      onClick={() => void navigate({ to: "/inbox" })}
    >
      <InboxIcon aria-hidden className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{gt`Inbox`}</span>
      <span className="ms-auto flex shrink-0 items-center gap-1">
        {decisionCount > 0 && (
          <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-2xs leading-none font-medium text-primary tabular-nums">
            {decisionCount}
          </span>
        )}
        {updateCount > 0 && (
          <span className="rounded-full bg-muted px-1.5 py-0.5 text-2xs leading-none font-medium text-muted-foreground tabular-nums">
            {updateCount}
          </span>
        )}
      </span>
    </SidebarMenuButton>
  );
}
