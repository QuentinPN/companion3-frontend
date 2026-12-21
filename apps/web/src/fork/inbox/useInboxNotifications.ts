import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";

import { resolveThreadLastVisitedAt } from "../../components/Sidebar.logic";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useQuietThreadShells } from "../../state/entities";
import { useUiStateStore } from "../../uiStateStore";
import {
  deriveInboxHistory,
  deriveLiveInboxNotifications,
  useInboxActivityState,
  type InboxNotification,
} from "./inboxNotifications";
import { useInboxNotificationsPref } from "./inboxNotificationsPref";

export function useInboxNotifications(): {
  readonly notifications: ReadonlyArray<InboxNotification>;
  readonly history: ReadonlyArray<InboxNotification>;
  readonly count: number;
} {
  const shells = useQuietThreadShells();
  const localVisits = useUiStateStore((state) => state.threadLastVisitedAtById);
  const activity = useInboxActivityState();
  const pref = useInboxNotificationsPref();
  const minute = useNowMinute();
  const now = Date.parse(`${minute}Z`);

  const notifications = deriveLiveInboxNotifications({
    shells,
    lastVisitedAtOf: (shell) =>
      resolveThreadLastVisitedAt(
        shell.lastVisitedAt,
        localVisits[scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id))],
      ),
    activity,
    pref,
    now,
  });
  const liveKeys = new Set(notifications.map((item) => item.key));
  const history = deriveInboxHistory({ activity, liveKeys, now });

  return {
    notifications,
    history,
    count: notifications.length,
  };
}
