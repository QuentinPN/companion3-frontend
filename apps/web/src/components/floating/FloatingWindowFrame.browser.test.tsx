import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import stylesheet from "~/index.css?inline";
import { act, render } from "../../../test/render";
import { FloatingWindowFrame } from "./FloatingWindowFrame";

const frame = { x: 100, y: 80, width: 480, height: 400 };

function pointer(target: Element, type: string, x: number, y: number) {
  return act(() =>
    target.dispatchEvent(
      new PointerEvent(type, {
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
        button: type === "pointermove" ? -1 : 0,
        buttons: type === "pointerup" ? 0 : 1,
        clientX: x,
        clientY: y,
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
}

function renderFrame() {
  const handlers = {
    onFocus: vi.fn(),
    onFrameChange: vi.fn(),
    onReattach: vi.fn(),
    onClose: vi.fn(),
  };
  return {
    handlers,
    element: (
      <FloatingWindowFrame id="diff" frame={frame} layer={0} title="Diff" icon={null} {...handlers}>
        <button type="button">Inside</button>
      </FloatingWindowFrame>
    ),
  };
}

describe("FloatingWindowFrame", () => {
  it("commits a title bar drag once, on release", async () => {
    const { handlers, element } = renderFrame();
    await page.viewport(1200, 800);
    await using screen = await render(element);
    const bar = screen.container.querySelector("[data-floating-window-drag]")!;
    await pointer(bar, "pointerdown", 200, 90);
    await pointer(bar, "pointermove", 230, 110);
    await pointer(bar, "pointermove", 250, 120);
    expect(handlers.onFrameChange).not.toHaveBeenCalled();
    await pointer(bar, "pointerup", 250, 120);
    expect(handlers.onFrameChange).toHaveBeenCalledExactlyOnceWith({ ...frame, x: 150, y: 110 });
  });

  it("resizes from a corner handle", async () => {
    const { handlers, element } = renderFrame();
    await page.viewport(1200, 800);
    await using screen = await render(element);
    const handle = screen.container.querySelector('[data-floating-window-resize="southeast"]')!;
    await pointer(handle, "pointerdown", 580, 480);
    await pointer(handle, "pointermove", 620, 500);
    await pointer(handle, "pointerup", 620, 500);
    expect(handlers.onFrameChange).toHaveBeenCalledExactlyOnceWith({
      ...frame,
      width: 520,
      height: 420,
    });
  });

  it("pulls the window back inside when the viewport shrinks", async () => {
    const { element } = renderFrame();
    await page.viewport(1200, 800);
    await using screen = await render(element);
    await page.viewport(400, 300);
    await expect
      .poll(() => {
        const rect = screen.getByRole("dialog", { name: "Diff" }).element().getBoundingClientRect();
        return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
      })
      .toEqual({ left: 0, top: 0, width: 400, height: 300 });
  });

  it("stays clickable under the desktop title bar's drag strip", async () => {
    const sheet = document.createElement("style");
    sheet.textContent = stylesheet;
    document.head.append(sheet);
    using _sheet = { [Symbol.dispose]: () => sheet.remove() };
    const { element } = renderFrame();
    await using screen = await render(element);
    const style = getComputedStyle(screen.getByRole("dialog", { name: "Diff" }).element());
    expect(
      style.getPropertyValue("app-region") || style.getPropertyValue("-webkit-app-region"),
    ).toBe("no-drag");
  });

  it("raises on a press inside and wires dock and close", async () => {
    const { handlers, element } = renderFrame();
    await page.viewport(1200, 800);
    await using screen = await render(element);
    await userEvent.click(screen.getByRole("button", { name: "Inside" }));
    expect(handlers.onFocus).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Dock to panel" }));
    expect(handlers.onReattach).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(handlers.onClose).toHaveBeenCalledOnce();
    await expect.element(screen.getByRole("dialog", { name: "Diff" })).toBeVisible();
  });
});
