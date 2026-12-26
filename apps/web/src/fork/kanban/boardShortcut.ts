import type { KeybindingShortcut, ResolvedKeybindingsConfig } from "@t3tools/contracts/keybindings";

import {
  formatShortcutLabel,
  resolveShortcutCommand,
  type ShortcutEventLike,
} from "../../keybindings";

// A fork shortcut, so it is not a keybinding command: adding one would reach into the contracts
// and the server's defaults. A key the user bound wins over it.
const BOARD_SHORTCUT: KeybindingShortcut = {
  key: "y",
  ctrlKey: true,
  shiftKey: true,
  altKey: false,
  metaKey: false,
  modKey: false,
};

/** Whether the keys are the board's, with no binding of the user's taking them first. */
export function isBoardShortcut(
  event: ShortcutEventLike,
  keybindings: ResolvedKeybindingsConfig,
): boolean {
  return (
    event.ctrlKey &&
    event.shiftKey &&
    !event.altKey &&
    !event.metaKey &&
    event.key.toLowerCase() === BOARD_SHORTCUT.key &&
    resolveShortcutCommand(event, keybindings) === null
  );
}

/** The board shortcut as this platform writes it, or null while a user binding takes its keys. */
export function boardShortcutLabel(keybindings: ResolvedKeybindingsConfig): string | null {
  return isBoardShortcut(BOARD_SHORTCUT, keybindings) ? formatShortcutLabel(BOARD_SHORTCUT) : null;
}
