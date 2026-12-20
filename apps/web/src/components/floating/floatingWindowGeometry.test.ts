import { describe, expect, it } from "vite-plus/test";

import {
  FLOATING_DEFAULT_SIZE,
  clampFloatingFrame,
  moveFloatingFrame,
  nextFloatingFrame,
  resizeFloatingFrame,
} from "./floatingWindowGeometry";

const viewport = { width: 1200, height: 800 };
const frame = { x: 100, y: 100, width: 480, height: 560 };

describe("floatingWindowGeometry", () => {
  it("clamps an oversized frame into the viewport", () => {
    expect(clampFloatingFrame({ x: -50, y: 300, width: 2000, height: 2000 }, viewport)).toEqual({
      x: 0,
      y: 0,
      width: 1200,
      height: 800,
    });
  });

  it("pulls a frame left outside a shrunken viewport back in", () => {
    expect(clampFloatingFrame({ x: 1000, y: 700, width: 480, height: 560 }, viewport)).toEqual({
      x: 720,
      y: 240,
      width: 480,
      height: 560,
    });
  });

  it("moves within the viewport and stops at its edges", () => {
    expect(moveFloatingFrame(frame, 50, 30, viewport)).toEqual({ ...frame, x: 150, y: 130 });
    expect(moveFloatingFrame(frame, -500, 5000, viewport)).toEqual({ ...frame, x: 0, y: 240 });
  });

  it("resizes from the west edge by moving x and stops at the minimum width", () => {
    expect(resizeFloatingFrame(frame, "west", 100, 0, viewport)).toEqual({
      ...frame,
      x: 200,
      width: 380,
    });
    expect(resizeFloatingFrame(frame, "west", 400, 0, viewport)).toEqual({
      ...frame,
      x: 300,
      width: 280,
    });
  });

  it("resizes from the southeast corner on both axes within the viewport", () => {
    expect(resizeFloatingFrame(frame, "southeast", 40, 60, viewport)).toEqual({
      ...frame,
      width: 520,
      height: 620,
    });
    expect(resizeFloatingFrame(frame, "southeast", 5000, 5000, viewport)).toEqual({
      ...frame,
      width: 1100,
      height: 700,
    });
  });

  it("resizes from the north edge down to the minimum height", () => {
    expect(resizeFloatingFrame(frame, "north", 0, 1000, viewport)).toEqual({
      ...frame,
      y: 460,
      height: 200,
    });
  });

  it("centers the first window and cascades the next ones", () => {
    const first = nextFloatingFrame([], viewport);
    expect(first).toEqual({ x: 360, y: 120, ...FLOATING_DEFAULT_SIZE });
    expect(nextFloatingFrame([first], viewport)).toEqual({ ...first, x: 384, y: 144 });
  });

  it("wraps the cascade to the top left when it would leave the viewport", () => {
    expect(nextFloatingFrame([{ x: 700, y: 230, width: 480, height: 560 }], viewport)).toEqual({
      x: 24,
      y: 24,
      ...FLOATING_DEFAULT_SIZE,
    });
  });
});
