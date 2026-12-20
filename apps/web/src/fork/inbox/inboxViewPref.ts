import * as Schema from "effect/Schema";

import { useLocalStorage } from "../../hooks/useLocalStorage";

const INBOX_VIEW_MODES = ["both", "decisions", "board"] as const;
export type InboxViewMode = (typeof INBOX_VIEW_MODES)[number];

const InboxViewModeSchema = Schema.Literals(INBOX_VIEW_MODES);
const STORAGE_KEY = "t3code:fork-inbox:view:v1";

export const isInboxViewMode: (value: unknown) => value is InboxViewMode =
  Schema.is(InboxViewModeSchema);

export function useInboxViewMode() {
  return useLocalStorage(STORAGE_KEY, "both", InboxViewModeSchema);
}
