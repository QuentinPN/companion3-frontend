import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";

import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  writeLocalStorageValue,
} from "../../hooks/useLocalStorage";

const STORAGE_KEY = "t3code:fork-inbox:notifications:v1";

const InboxNotificationsPrefSchema = Schema.Struct({
  completed: Schema.Boolean,
  errors: Schema.Boolean,
  pullRequests: Schema.Boolean,
  guestMessages: Schema.Boolean,
  completionToasts: Schema.Boolean,
});
export type InboxNotificationsPref = typeof InboxNotificationsPrefSchema.Type;

export const DEFAULT_INBOX_NOTIFICATIONS_PREF: InboxNotificationsPref = {
  completed: true,
  errors: true,
  pullRequests: true,
  guestMessages: true,
  completionToasts: false,
};

let snapshot: InboxNotificationsPref | null = null;
let watching = false;

function subscribe(onChange: () => void) {
  return subscribeLocalStorageKey(STORAGE_KEY, () => {
    snapshot = null;
    onChange();
  });
}

export function readInboxNotificationsPref(): InboxNotificationsPref {
  if (!watching && typeof window !== "undefined") {
    watching = true;
    subscribe(() => undefined);
  }
  snapshot ??= readLocalStorageValue(
    STORAGE_KEY,
    DEFAULT_INBOX_NOTIFICATIONS_PREF,
    InboxNotificationsPrefSchema,
  );
  return snapshot;
}

export function updateInboxNotificationsPref(patch: Partial<InboxNotificationsPref>): void {
  writeLocalStorageValue(
    STORAGE_KEY,
    (current) => ({ ...current, ...patch }),
    DEFAULT_INBOX_NOTIFICATIONS_PREF,
    InboxNotificationsPrefSchema,
  );
  snapshot = null;
}

export function useInboxNotificationsPref(): InboxNotificationsPref {
  return useSyncExternalStore(subscribe, readInboxNotificationsPref, readInboxNotificationsPref);
}
