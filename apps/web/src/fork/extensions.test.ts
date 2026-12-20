import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

function createStorage() {
  const store = new Map<string, string>();
  return {
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
    removeItem: (key: string) => void store.delete(key),
    setItem: (key: string, value: string) => void store.set(key, value),
  } satisfies Storage;
}

const STORAGE_KEY = "t3code:fork-extensions:v1";

describe("fork extensions store", () => {
  let storage: ReturnType<typeof createStorage>;
  let target: EventTarget;

  beforeEach(() => {
    vi.resetModules();
    storage = createStorage();
    target = new EventTarget();
    vi.stubGlobal("window", {
      localStorage: storage,
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("enables every extension until it is turned off", async () => {
    const { isForkExtensionEnabled, setForkExtensionEnabled } = await import("./extensions");

    expect(isForkExtensionEnabled("open-folder")).toBe(true);
    setForkExtensionEnabled("open-folder", false);

    expect(isForkExtensionEnabled("open-folder")).toBe(false);
    expect(isForkExtensionEnabled("confirm-stop")).toBe(true);
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!)).toEqual({
      enabled: { "open-folder": false },
      config: {},
    });
  });

  it("picks up a change another window stored", async () => {
    const { isForkExtensionEnabled } = await import("./extensions");
    expect(isForkExtensionEnabled("cache-timer")).toBe(true);

    storage.setItem(STORAGE_KEY, JSON.stringify({ enabled: { "cache-timer": false }, config: {} }));
    target.dispatchEvent(Object.assign(new Event("storage"), { key: STORAGE_KEY }));

    expect(isForkExtensionEnabled("cache-timer")).toBe(false);
  });

  it("falls back to enabled when the stored value is corrupt", async () => {
    storage.setItem(STORAGE_KEY, "not json");
    const { isForkExtensionEnabled } = await import("./extensions");

    expect(isForkExtensionEnabled("hide-image-chip")).toBe(true);
  });

  it("keeps opt-in extensions disabled until turned on and after corrupt storage", async () => {
    const { isForkExtensionEnabled, setForkExtensionEnabled } = await import("./extensions");

    expect(isForkExtensionEnabled("project-rail-sidebar")).toBe(false);
    setForkExtensionEnabled("project-rail-sidebar", true);
    expect(isForkExtensionEnabled("project-rail-sidebar")).toBe(true);

    storage.setItem(STORAGE_KEY, "not json");
    target.dispatchEvent(Object.assign(new Event("storage"), { key: STORAGE_KEY }));
    expect(isForkExtensionEnabled("project-rail-sidebar")).toBe(false);
  });
});
