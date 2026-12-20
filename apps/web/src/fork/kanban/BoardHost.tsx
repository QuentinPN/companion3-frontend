import { useEffect } from "react";

import { Dialog, DialogPopup } from "../../components/ui/dialog";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { registerCommands } from "../../shortcuts/dispatcher";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { useForkExtensionEnabled } from "../extensions";
import { Board } from "./Board";
import { isBoardShortcut } from "./boardShortcut";
import { setBoardOpen, toggleBoard, useBoardOpen } from "./boardStore";
import { startWaitTracking } from "./waitTracker";

// The dispatcher runs it in the capture phase, so it also works from a focused terminal or
// editor, and it closes the board it opened.
function handleBoardShortcut(event: KeyboardEvent): boolean | void {
  if (event.isComposing) return false;
  if (!isBoardShortcut(event, appAtomRegistry.get(primaryServerKeybindingsAtom))) return false;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat) toggleBoard();
}

/** Mounted once in the app shell. Closed, it holds the shortcut and nothing else. */
export function BoardHost() {
  const enabled = useForkExtensionEnabled("kanban");
  const open = useBoardOpen();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the shortcut and the wait tracker, both outside React, while the extension is on
  useEffect(() => {
    if (!enabled) return;
    const stopTracking = startWaitTracking();
    const unregister = registerCommands({}, { capture: true, onKeyDown: handleBoardShortcut });
    return () => {
      stopTracking();
      unregister();
      setBoardOpen(false);
    };
  }, [enabled]);

  if (!enabled) return null;
  return (
    <Dialog open={open} onOpenChange={(next) => setBoardOpen(next)}>
      <DialogPopup
        bottomStickOnMobile={false}
        className="mt-(--native-titlebar-height) h-[calc(100dvh-2rem-var(--native-titlebar-height))] max-h-none max-w-none"
      >
        <Board />
      </DialogPopup>
    </Dialog>
  );
}
