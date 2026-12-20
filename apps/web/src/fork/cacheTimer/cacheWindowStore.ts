import { useSyncExternalStore } from "react";

import { sameCacheWindow, type CacheWindow } from "./cacheWindow";

// Thread details load only while a thread is open, so the sidebar dots read what the open thread
// last reported, keyed by thread. Threads that ran while closed keep their last known window.
const windows = new Map<string, CacheWindow>();
const listeners = new Map<string, Set<() => void>>();

export function recordCacheWindow(threadKey: string, cache: CacheWindow | null) {
  if (sameCacheWindow(windows.get(threadKey) ?? null, cache)) return;
  if (cache === null) windows.delete(threadKey);
  else windows.set(threadKey, cache);
  for (const listener of listeners.get(threadKey) ?? []) listener();
}

function subscribe(threadKey: string, listener: () => void) {
  const set = listeners.get(threadKey) ?? new Set();
  set.add(listener);
  listeners.set(threadKey, set);
  return () => {
    set.delete(listener);
    if (set.size === 0) listeners.delete(threadKey);
  };
}

export function useCacheWindow(threadKey: string): CacheWindow | null {
  const read = () => windows.get(threadKey) ?? null;
  return useSyncExternalStore((listener) => subscribe(threadKey, listener), read, read);
}
