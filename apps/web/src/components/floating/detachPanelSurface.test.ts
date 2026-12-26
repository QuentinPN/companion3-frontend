import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import { selectThreadPreviewMiniPlayer, usePreviewMiniPlayerStore } from "~/previewMiniPlayerStore";
import {
  type RightPanelSurface,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "~/rightPanelStore";

import { canDetachSurface, detachPanelSurface } from "./detachPanelSurface";

const viewport = { width: 1200, height: 800 };

function freshThread(name: string) {
  return scopeThreadRef(EnvironmentId.make("env-detach"), ThreadId.make(name));
}

describe("detachPanelSurface", () => {
  it("floats a diff tab, cascading from the windows already open", () => {
    const ref = freshThread("detach-diff");
    const store = useRightPanelStore.getState();
    store.open(ref, "diff");
    store.open(ref, "files");
    const panel = () => selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref);
    detachPanelSurface(ref, { id: "diff", kind: "diff" }, viewport);
    detachPanelSurface(ref, { id: "files", kind: "files" }, viewport);
    expect(panel().floating?.diff).toMatchObject({ x: 360, y: 120, width: 480, height: 560 });
    expect(panel().floating?.files).toMatchObject({ x: 384, y: 144 });
    expect(panel().isOpen).toBe(false);
  });

  it("sends a browser tab to the mini player and closes the panel", () => {
    const ref = freshThread("detach-browser");
    const store = useRightPanelStore.getState();
    store.openBrowser(ref, "tab-1");
    detachPanelSurface(
      ref,
      { id: "browser:tab-1", kind: "preview", resourceId: "tab-1" },
      viewport,
    );
    expect(
      selectThreadPreviewMiniPlayer(usePreviewMiniPlayerStore.getState().byThreadKey, ref)?.source,
    ).toEqual({ kind: "browser", tabId: "tab-1" });
    expect(selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref).isOpen).toBe(
      false,
    );
  });

  it("only detaches surfaces that can float", () => {
    const terminal: RightPanelSurface = {
      id: "terminal:1",
      kind: "terminal",
      resourceId: "1",
      terminalIds: ["1"],
      activeTerminalId: "1",
    };
    expect(canDetachSurface(terminal)).toBe(false);
    expect(canDetachSurface({ id: "browser:new", kind: "preview", resourceId: null })).toBe(false);
    expect(canDetachSurface({ id: "device", kind: "device" })).toBe(false);
    expect(canDetachSurface({ id: "diff", kind: "diff" })).toBe(true);
  });
});
