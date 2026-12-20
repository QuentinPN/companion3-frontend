import { useGT } from "gt-react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useForkExtensionEnabled } from "../extensions";
import { useLimitRingGroups, UsageRings } from "../kanban/BoardUsageRings";

function ChatUsageRingsBarContent() {
  const gt = useGT();
  const minute = useNowMinute();
  const now = Date.parse(`${minute}Z`);
  const groups = useLimitRingGroups(now);
  if (groups.length === 0) return null;

  return (
    <div
      role="region"
      aria-label={gt`Usage limits`}
      data-chat-usage-rings=""
      className="flex shrink-0 items-center bg-background pt-0.5 pb-2 pl-(--workspace-gutter-start) pr-(--workspace-gutter-end)"
    >
      <UsageRings
        groups={groups}
        now={now}
        compact
        linkToUsage
        tooltipSide="bottom"
        className="px-0"
      />
    </div>
  );
}

/** Provider-grouped usage limit rings pinned below the chat header title. */
export function ChatUsageRingsBar() {
  return useForkExtensionEnabled("usage-rings") ? <ChatUsageRingsBarContent /> : null;
}
