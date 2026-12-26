import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { usePreviewMiniPlayerStore } from "~/previewMiniPlayerStore";
import {
  type RightPanelSurface,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "~/rightPanelStore";

import { panelSurfaceMiniPlayerSource } from "../preview/agentOpenedPreviews";
import { nextFloatingFrame } from "./floatingWindowGeometry";

const usesMiniPlayer = (surface: RightPanelSurface) =>
  surface.kind === "preview" || surface.kind === "device";

/**
 * Browser and device tabs float in the mini player: on desktop their native view draws over the
 * DOM, so a floating window could never sit in front of one.
 */
export function canDetachSurface(surface: RightPanelSurface): boolean {
  if (surface.kind === "terminal") return false;
  return !usesMiniPlayer(surface) || panelSurfaceMiniPlayerSource(surface) !== null;
}

export function detachPanelSurface(
  threadRef: ScopedThreadRef,
  surface: RightPanelSurface,
  viewport: { width: number; height: number } = {
    width: window.innerWidth,
    height: window.innerHeight,
  },
): void {
  if (!canDetachSurface(surface)) return;
  const panels = useRightPanelStore.getState();
  if (usesMiniPlayer(surface)) {
    const source = panelSurfaceMiniPlayerSource(surface);
    if (!source) return;
    usePreviewMiniPlayerStore.getState().open(threadRef, source);
    panels.close(threadRef);
    return;
  }
  const open = Object.values(
    selectThreadRightPanelState(panels.byThreadKey, threadRef).floating ?? {},
  ).toSorted((left, right) => left.z - right.z);
  panels.detachSurface(threadRef, surface.id, nextFloatingFrame(open, viewport));
}
