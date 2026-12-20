import { PanelRightIcon, XIcon } from "lucide-react";
import {
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useGT } from "gt-react";

import type { BrowserViewportResizeDirection } from "~/browser/browserViewportLayout";
import { Button } from "~/components/ui/button";
import type { FloatingFrame } from "~/rightPanelStore";

import {
  clampFloatingFrame,
  moveFloatingFrame,
  resizeFloatingFrame,
} from "./floatingWindowGeometry";

// Below popovers, menus and dialogs (z-50) so menus opened inside a window still show above it.
const FLOATING_WINDOW_BASE_Z_INDEX = 30;
const FLOATING_WINDOW_MAX_Z_INDEX = 47;

const RESIZE_HANDLES: ReadonlyArray<{
  readonly direction: BrowserViewportResizeDirection;
  readonly className: string;
}> = [
  { direction: "north", className: "inset-x-0 -top-1 h-2 cursor-ns-resize" },
  { direction: "south", className: "inset-x-0 -bottom-1 h-2 cursor-ns-resize" },
  { direction: "west", className: "inset-y-0 -left-1 w-2 cursor-ew-resize" },
  { direction: "east", className: "inset-y-0 -right-1 w-2 cursor-ew-resize" },
  { direction: "northwest", className: "-left-2 -top-2 size-4 cursor-nwse-resize" },
  { direction: "northeast", className: "-right-2 -top-2 size-4 cursor-nesw-resize" },
  { direction: "southwest", className: "-bottom-2 -left-2 size-4 cursor-nesw-resize" },
  { direction: "southeast", className: "-bottom-2 -right-2 size-4 cursor-nwse-resize" },
];

interface Gesture {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly start: FloatingFrame;
  readonly direction: BrowserViewportResizeDirection | null;
}

const subscribeViewport = (onChange: () => void) => {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
};
const viewportKey = () => `${window.innerWidth}x${window.innerHeight}`;
const readViewport = () => ({ width: window.innerWidth, height: window.innerHeight });
const parseViewport = (key: string) => {
  const [width = 0, height = 0] = key.split("x").map(Number);
  return { width, height };
};

/** The floating id of the window holding focus, so panel shortcuts act on it. */
export function focusedFloatingWindowId(): string | null {
  const frame = document.activeElement?.closest<HTMLElement>("[data-floating-window]");
  return frame?.dataset.floatingWindow || null;
}

export function FloatingWindowFrame(props: {
  /** The surface id, or the thread details id. */
  readonly id: string;
  readonly frame: FloatingFrame;
  /** Position in the stack of floating windows, 0 at the back. */
  readonly layer: number;
  readonly title: string;
  readonly icon: ReactNode;
  readonly onFocus: () => void;
  /** Called once per gesture, on release. */
  readonly onFrameChange: (frame: FloatingFrame) => void;
  readonly onReattach?: () => void;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  // Read through the snapshot so the compiler re-clamps when the window resizes.
  const viewport = parseViewport(useSyncExternalStore(subscribeViewport, viewportKey, viewportKey));
  const gestureRef = useRef<Gesture | null>(null);
  const captureRef = useRef<HTMLElement | null>(null);
  const [draft, setDraft] = useState<FloatingFrame | null>(null);
  const shown = clampFloatingFrame(draft ?? props.frame, viewport);

  const finishGesture = (commit: boolean) => {
    const gesture = gestureRef.current;
    if (!gesture) return;
    gestureRef.current = null;
    const handle = captureRef.current;
    captureRef.current = null;
    if (handle?.hasPointerCapture(gesture.pointerId))
      handle.releasePointerCapture(gesture.pointerId);
    if (commit && draft) props.onFrameChange(draft);
    setDraft(null);
  };
  const endInterruptedGesture = useEffectEvent(() => finishGesture(true));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window blur ends a gesture whose release went to another window
  useEffect(() => {
    window.addEventListener("blur", endInterruptedGesture);
    return () => window.removeEventListener("blur", endInterruptedGesture);
  }, []);

  const beginGesture = (
    event: ReactPointerEvent<HTMLElement>,
    direction: BrowserViewportResizeDirection | null,
  ) => {
    if (event.button !== 0) return;
    gestureRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      start: shown,
      direction,
    };
    captureRef.current = event.currentTarget;
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  const moveGesture = (event: ReactPointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    if (event.buttons === 0) {
      finishGesture(true);
      return;
    }
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    const viewport = readViewport();
    setDraft(
      gesture.direction === null
        ? moveFloatingFrame(gesture.start, dx, dy, viewport)
        : resizeFloatingFrame(gesture.start, gesture.direction, dx, dy, viewport),
    );
  };

  const endGesture = (event: ReactPointerEvent<HTMLElement>) => {
    if (gestureRef.current?.pointerId === event.pointerId) finishGesture(true);
  };

  const gestureHandlers = {
    onPointerMove: moveGesture,
    onPointerUp: endGesture,
    onPointerCancel: endGesture,
    onLostPointerCapture: endGesture,
  };

  return (
    <section
      role="dialog"
      aria-label={props.title}
      data-floating-window={props.id}
      // Focusable so a press anywhere inside makes it the target of panel shortcuts.
      tabIndex={-1}
      className="dropdown-glass fixed isolate flex flex-col overflow-visible rounded-xl border border-border/60 shadow-xl outline-none [-webkit-app-region:no-drag]"
      style={{
        left: shown.x,
        top: shown.y,
        width: shown.width,
        height: shown.height,
        zIndex: Math.min(FLOATING_WINDOW_BASE_Z_INDEX + props.layer, FLOATING_WINDOW_MAX_Z_INDEX),
      }}
      onPointerDownCapture={(event) => {
        // Content may cancel the press (drag handles), which would skip the browser's own focus.
        if (!event.currentTarget.contains(document.activeElement))
          event.currentTarget.focus({ preventScroll: true });
        props.onFocus();
      }}
    >
      <header
        data-floating-window-drag
        className="flex h-9 shrink-0 cursor-grab touch-none select-none items-center gap-2 border-b border-border/60 px-2 active:cursor-grabbing"
        onPointerDown={(event) => {
          if ((event.target as Element).closest("button")) return;
          beginGesture(event, null);
        }}
        {...gestureHandlers}
      >
        <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground">
          {props.icon}
        </span>
        <span className="min-w-0 flex-1 truncate text-xs font-medium">{props.title}</span>
        {props.onReattach ? (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={gt`Dock to panel`}
            title={gt`Dock to panel`}
            onClick={props.onReattach}
          >
            <PanelRightIcon />
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={gt`Close`}
          title={gt`Close`}
          onClick={props.onClose}
        >
          <XIcon />
        </Button>
      </header>
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-b-xl">
        {props.children}
      </div>
      {RESIZE_HANDLES.map((handle) => (
        <div
          key={handle.direction}
          aria-hidden
          data-floating-window-resize={handle.direction}
          className={`absolute touch-none ${handle.className}`}
          onPointerDown={(event) => beginGesture(event, handle.direction)}
          {...gestureHandlers}
        />
      ))}
    </section>
  );
}
