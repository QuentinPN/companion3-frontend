import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";

import { resolveForkThreadStatus } from "../threadStatus";
import { readLocalStorageValue, writeLocalStorageValue } from "../../hooks/useLocalStorage";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { environmentThreadShells } from "../../state/threads";
import { shellKey, trackWaits, waitKeyOf, type WaitRecords } from "./boardModel";

const STORAGE_KEY = "t3code:fork-kanban:waits:v1";

const WaitRecordsSchema = Schema.Record(
  Schema.String,
  Schema.Struct({ runKey: Schema.String, since: Schema.Number }),
);

let records: WaitRecords | null = null;
let seen = new Map<string, string | null>();
const listeners = new Set<() => void>();

const read = () => (records ??= readLocalStorageValue(STORAGE_KEY, {}, WaitRecordsSchema));

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The starts of the waits T3 sent no time for, noted while the board extension was on. */
export function useWaitRecords(): WaitRecords {
  return useSyncExternalStore(subscribe, read, read);
}

/**
 * Notes when a thread starts waiting, board open or not, since the start can only be seen as it
 * happens. It follows the quiet shell list, which holds through streaming ticks, so it runs on
 * real changes only.
 */
export function startWaitTracking(): () => void {
  let queued: ReturnType<typeof setTimeout> | undefined;
  const update = () => {
    queued = undefined;
    const shells = appAtomRegistry.get(environmentThreadShells.quietThreadShellsAtom);
    const next = trackWaits(
      read(),
      seen,
      shells.map((shell) => ({
        key: shellKey(shell),
        wait: waitKeyOf(resolveForkThreadStatus(shell), shell),
      })),
      Date.now(),
    );
    seen = next.seen;
    if (JSON.stringify(next.records) === JSON.stringify(read())) return;
    records = next.records;
    writeLocalStorageValue(STORAGE_KEY, next.records, {}, WaitRecordsSchema);
    for (const listener of listeners) listener();
  };
  const unsubscribe = appAtomRegistry.subscribe(
    environmentThreadShells.quietThreadShellsAtom,
    () => {
      queued ??= setTimeout(update);
    },
    { immediate: true },
  );
  return () => {
    unsubscribe();
    clearTimeout(queued);
    seen = new Map();
  };
}
