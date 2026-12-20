import { useSyncExternalStore } from "react";

let open = false;
/** The project the board was opened on (a scoped project key), until it closes. */
let openedOn: string | null = null;
let root: HTMLElement | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit() {
  for (const listener of listeners) listener();
}

export function setBoardOpen(next: boolean) {
  if (open === next) return;
  open = next;
  if (!next) openedOn = null;
  emit();
}

/** Opens the board on one project, over its saved filter, until it closes or another is picked. */
export function openBoardOn(projectKey: string | null) {
  if (openedOn === projectKey && open) return;
  openedOn = projectKey;
  open = true;
  emit();
}

export function useBoardOpenedOn(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => openedOn,
    () => null,
  );
}

export const toggleBoard = () => setBoardOpen(!open);

/** Whether the board is on screen; re-renders its reader on open and close. */
export function useBoardOpen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => open,
    () => false,
  );
}

export function setBoardRoot(element: HTMLElement | null) {
  if (root === element) return;
  root = element;
  emit();
}

/**
 * The open board's root element, or null while closed: `position: relative`, filling the dialog,
 * and carrying `data-fork-board`. An overlay can portal into it; the board only rebuilds its
 * header and columns inside, never the root.
 * @public
 */
export function useBoardRoot(): HTMLElement | null {
  return useSyncExternalStore(
    subscribe,
    () => root,
    () => null,
  );
}
