import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";

import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  writeLocalStorageValue,
} from "../hooks/useLocalStorage";

const STORAGE_KEY = "t3code:custom-frontend:side-thread-floating:v1";

/**
 * Kept out of desktop `client-settings.json` because official T3 Code Desktop rejects
 * `sideThreadOpenTarget: "floating"` when decoding client settings.
 */
export function getOpenSideThreadsFloating(): boolean {
  return readLocalStorageValue(STORAGE_KEY, false, Schema.Boolean);
}

export function setOpenSideThreadsFloating(enabled: boolean): void {
  writeLocalStorageValue(STORAGE_KEY, () => enabled, false, Schema.Boolean);
}

export function useOpenSideThreadsFloating(): boolean {
  return useSyncExternalStore(
    (onChange) => subscribeLocalStorageKey(STORAGE_KEY, onChange),
    getOpenSideThreadsFloating,
    () => false,
  );
}
