import { useGT } from "gt-react";
import { SlidersHorizontalIcon } from "lucide-react";

import { Button } from "../../components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../../components/ui/popover";
import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";
import { Switch } from "../../components/ui/switch";
import {
  updateInboxNotificationsPref,
  useInboxNotificationsPref,
  type InboxNotificationsPref,
} from "./inboxNotificationsPref";

export function InboxNotificationsPopover() {
  const gt = useGT();
  const pref = useInboxNotificationsPref();

  const toggle = (key: keyof InboxNotificationsPref, checked: boolean) => {
    updateInboxNotificationsPref({ [key]: checked });
  };

  return (
    <Popover>
      <SharedTooltipTrigger
        render={
          <PopoverTrigger
            render={
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={gt`Notification settings`}
              />
            }
          />
        }
        label={gt`Notification settings`}
      >
        <SlidersHorizontalIcon aria-hidden className="size-3.5" />
      </SharedTooltipTrigger>
      <PopoverPopup align="end" width="sm" padding="compact">
        <div className="space-y-3 py-1">
          <p className="text-xs font-semibold text-foreground">{gt`Inbox notifications`}</p>
          <div className="space-y-2.5">
            <PrefRow
              label={gt`Thread finished`}
              description={gt`Unseen completed runs`}
              checked={pref.completed}
              onCheckedChange={(checked) => toggle("completed", checked)}
            />
            <PrefRow
              label={gt`Errors & limits`}
              description={gt`Failed runs and rate limits`}
              checked={pref.errors}
              onCheckedChange={(checked) => toggle("errors", checked)}
            />
            <PrefRow
              label={gt`Pull request updates`}
              description={gt`Checks, reviews, and conflicts`}
              checked={pref.pullRequests}
              onCheckedChange={(checked) => toggle("pullRequests", checked)}
            />
            <PrefRow
              label={gt`Guest messages`}
              description={gt`Replies waiting on shared threads`}
              checked={pref.guestMessages}
              onCheckedChange={(checked) => toggle("guestMessages", checked)}
            />
            <div className="border-t border-border/70 pt-2.5">
              <PrefRow
                label={gt`Completion toasts`}
                description={gt`Show a toast when another thread finishes`}
                checked={pref.completionToasts}
                onCheckedChange={(checked) => toggle("completionToasts", checked)}
              />
            </div>
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}

function PrefRow({
  label,
  description,
  checked,
  onCheckedChange,
}: {
  readonly label: string;
  readonly description: string;
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-medium text-foreground">{label}</p>
        <p className="text-2xs text-muted-foreground">{description}</p>
      </div>
      <Switch
        checked={checked}
        aria-label={label}
        onCheckedChange={(next) => onCheckedChange(Boolean(next))}
      />
    </div>
  );
}
