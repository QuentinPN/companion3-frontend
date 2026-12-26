import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { useRightPanelStore } from "~/rightPanelStore";

import { render } from "../../../test/render";
import { FloatingSurfacesLayer } from "./FloatingSurfacesLayer";

describe("FloatingSurfacesLayer", () => {
  it("closes a window through the panel's own close, which releases the surface", async () => {
    await page.viewport(1200, 800);
    const ref = scopeThreadRef(EnvironmentId.make("env-layer"), ThreadId.make("layer-close"));
    const store = useRightPanelStore.getState();
    store.open(ref, "diff");
    store.detachSurface(ref, "diff", { x: 20, y: 20, width: 400, height: 300 });
    const onCloseSurface = vi.fn();
    await using _screen = await render(
      <FloatingSurfacesLayer
        threadRef={ref}
        renderSurface={() => <p>diff body</p>}
        renderThreadDetails={() => null}
        onCloseSurface={onCloseSurface}
      />,
    );
    await userEvent.click(
      // Portaled to the body, outside the render container.
      page.getByRole("dialog", { name: "Diff" }).getByRole("button", { name: "Close" }),
    );
    expect(onCloseSurface).toHaveBeenCalledExactlyOnceWith({ id: "diff", kind: "diff" });
  });

  it("raising a window keeps every window's scroll position", async () => {
    await page.viewport(1200, 800);
    const ref = scopeThreadRef(EnvironmentId.make("env-layer"), ThreadId.make("layer-raise"));
    const store = useRightPanelStore.getState();
    store.open(ref, "diff");
    store.open(ref, "files");
    store.detachSurface(ref, "diff", { x: 20, y: 20, width: 400, height: 300 });
    store.detachSurface(ref, "files", { x: 500, y: 20, width: 400, height: 300 });
    await using _screen = await render(
      <FloatingSurfacesLayer
        threadRef={ref}
        renderSurface={(surface) => (
          <div data-testid={`scroll-${surface.id}`} style={{ height: 200, overflow: "auto" }}>
            <div style={{ height: 2000 }}>{surface.id} body</div>
          </div>
        )}
        renderThreadDetails={() => null}
        onCloseSurface={() => {}}
      />,
    );
    const diff = page.getByTestId("scroll-diff").element();
    const files = page.getByTestId("scroll-files").element();
    diff.scrollTop = 500;
    files.scrollTop = 700;
    diff.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    await expect.element(page.getByRole("dialog", { name: "Diff" })).toHaveStyle({ zIndex: "31" });
    expect(diff.scrollTop).toBe(500);
    expect(files.scrollTop).toBe(700);
  });
});
