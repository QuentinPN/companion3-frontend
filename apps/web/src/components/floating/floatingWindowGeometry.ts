import type { BrowserViewportResizeDirection } from "~/browser/browserViewportLayout";
import type { FloatingFrame } from "~/rightPanelStore";

interface Viewport {
  readonly width: number;
  readonly height: number;
}

export const FLOATING_DEFAULT_SIZE = { width: 480, height: 560 };
const FLOATING_MIN_SIZE = { width: 280, height: 200 };
const CASCADE_STEP = 24;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

export function clampFloatingFrame(frame: FloatingFrame, viewport: Viewport): FloatingFrame {
  const width = clamp(
    frame.width,
    Math.min(FLOATING_MIN_SIZE.width, viewport.width),
    viewport.width,
  );
  const height = clamp(
    frame.height,
    Math.min(FLOATING_MIN_SIZE.height, viewport.height),
    viewport.height,
  );
  return {
    x: clamp(frame.x, 0, viewport.width - width),
    y: clamp(frame.y, 0, viewport.height - height),
    width,
    height,
  };
}

export function moveFloatingFrame(
  start: FloatingFrame,
  dx: number,
  dy: number,
  viewport: Viewport,
): FloatingFrame {
  return clampFloatingFrame({ ...start, x: start.x + dx, y: start.y + dy }, viewport);
}

export function resizeFloatingFrame(
  start: FloatingFrame,
  direction: BrowserViewportResizeDirection,
  dx: number,
  dy: number,
  viewport: Viewport,
): FloatingFrame {
  let { x, y, width, height } = start;
  if (direction.includes("east")) {
    width = clamp(start.width + dx, FLOATING_MIN_SIZE.width, viewport.width - start.x);
  }
  if (direction.includes("west")) {
    const right = start.x + start.width;
    x = clamp(start.x + dx, 0, right - FLOATING_MIN_SIZE.width);
    width = right - x;
  }
  if (direction.includes("south")) {
    height = clamp(start.height + dy, FLOATING_MIN_SIZE.height, viewport.height - start.y);
  }
  if (direction.includes("north")) {
    const bottom = start.y + start.height;
    y = clamp(start.y + dy, 0, bottom - FLOATING_MIN_SIZE.height);
    height = bottom - y;
  }
  return { x, y, width, height };
}

/** Centers the first window; each next one steps down-right from the last, wrapping at the edge. */
export function nextFloatingFrame(
  existing: readonly FloatingFrame[],
  viewport: Viewport,
): FloatingFrame {
  const width = Math.min(FLOATING_DEFAULT_SIZE.width, viewport.width);
  const height = Math.min(FLOATING_DEFAULT_SIZE.height, viewport.height);
  const last = existing.at(-1);
  if (!last) {
    return {
      x: Math.round((viewport.width - width) / 2),
      y: Math.round((viewport.height - height) / 2),
      width,
      height,
    };
  }
  const x = last.x + CASCADE_STEP;
  const y = last.y + CASCADE_STEP;
  return x + width > viewport.width || y + height > viewport.height
    ? { x: CASCADE_STEP, y: CASCADE_STEP, width, height }
    : { x, y, width, height };
}
