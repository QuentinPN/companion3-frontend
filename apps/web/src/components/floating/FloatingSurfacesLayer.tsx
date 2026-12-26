import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { InfoIcon } from "lucide-react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useGT } from "gt-react";

import {
  type FloatingEntry,
  type RightPanelSurface,
  THREAD_DETAILS_FLOATING_ID,
  floatingSurfaces,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "~/rightPanelStore";

import { useFloatingSurfaceChrome } from "../RightPanelTabs";
import { FloatingWindowFrame } from "./FloatingWindowFrame";

function FloatingSurfaceWindow(props: {
  readonly threadRef: ScopedThreadRef;
  readonly surface: RightPanelSurface;
  readonly entry: FloatingEntry;
  readonly layer: number;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const { threadRef, surface } = props;
  const chrome = useFloatingSurfaceChrome(surface, threadRef.environmentId);
  const store = useRightPanelStore.getState;
  return (
    <FloatingWindowFrame
      id={surface.id}
      frame={props.entry}
      layer={props.layer}
      title={chrome.title}
      icon={chrome.icon}
      onFocus={() => store().focusFloating(threadRef, surface.id)}
      onFrameChange={(frame) => store().setFloatingFrame(threadRef, surface.id, frame)}
      onReattach={() => store().reattachSurface(threadRef, surface.id)}
      onClose={props.onClose}
    >
      {props.children}
    </FloatingWindowFrame>
  );
}

export function FloatingSurfacesLayer(props: {
  readonly threadRef: ScopedThreadRef;
  readonly renderSurface: (surface: RightPanelSurface) => ReactNode;
  readonly renderThreadDetails: () => ReactNode;
  /** The panel's own close, so a window releases what its tab would (an unused side chat). */
  readonly onCloseSurface: (surface: RightPanelSurface) => void;
}) {
  const gt = useGT();
  const { threadRef } = props;
  const panel = useRightPanelStore((state) =>
    selectThreadRightPanelState(state.byThreadKey, threadRef),
  );
  const detailsEntry = panel.floating?.[THREAD_DETAILS_FLOATING_ID];
  const surfaces = floatingSurfaces(panel);
  if (surfaces.length === 0 && detailsEntry === undefined) return null;
  const zOrder = [
    ...surfaces.map(({ entry }) => entry.z),
    ...(detailsEntry ? [detailsEntry.z] : []),
  ].toSorted((left, right) => left - right);
  const store = useRightPanelStore.getState;
  // On the body, so chat overlays must stay under FLOATING_WINDOW_BASE_Z_INDEX (30).
  return createPortal(
    <>
      {surfaces.map(({ surface, entry }) => (
        <FloatingSurfaceWindow
          key={surface.id}
          threadRef={threadRef}
          surface={surface}
          entry={entry}
          layer={zOrder.indexOf(entry.z)}
          onClose={() => props.onCloseSurface(surface)}
        >
          {props.renderSurface(surface)}
        </FloatingSurfaceWindow>
      ))}
      {detailsEntry ? (
        <FloatingWindowFrame
          id={THREAD_DETAILS_FLOATING_ID}
          frame={detailsEntry}
          layer={zOrder.indexOf(detailsEntry.z)}
          title={gt`Thread details`}
          icon={<InfoIcon className="size-3.5" />}
          onFocus={() => store().focusFloating(threadRef, THREAD_DETAILS_FLOATING_ID)}
          onFrameChange={(frame) =>
            store().setFloatingFrame(threadRef, THREAD_DETAILS_FLOATING_ID, frame)
          }
          onClose={() => store().closeFloatingThreadDetails(threadRef)}
        >
          {props.renderThreadDetails()}
        </FloatingWindowFrame>
      ) : null}
    </>,
    document.body,
  );
}
