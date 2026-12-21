import * as Schema from "effect/Schema";
import { msg } from "gt-react";
import { useSyncExternalStore } from "react";

import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  writeLocalStorageValue,
} from "../hooks/useLocalStorage";

export const FORK_EXTENSIONS = [
  {
    id: "hide-image-chip",
    name: msg("Hide image chip"),
    description: msg(
      "Hide the image attachment chip in messages and the composer. The thumbnail stays.",
    ),
  },
  {
    id: "confirm-stop",
    name: msg("Confirm before stopping"),
    description: msg("Ask for confirmation before stopping all background work."),
  },
  {
    id: "cache-timer",
    name: msg("Prompt cache timer"),
    description: msg(
      "Show the prompt cache countdown above the composer for Claude, Codex, and Antigravity (estimated for the last two), and a dot on sidebar threads whose cache expired.",
    ),
  },
  {
    id: "open-folder",
    name: msg("Open folder"),
    description: msg(
      "Add buttons that open a project's folder, or its thread's worktree, in the file manager.",
    ),
  },
  {
    id: "kanban",
    name: msg("Board"),
    description: msg(
      "A full-window board of your threads in columns: needs you, working, in review, ready, failed. Opens with Ctrl+Shift+Y, the button beside the sidebar's project filter, or inside Inbox.",
    ),
  },
  {
    id: "sidebar-profiles",
    name: msg("Sidebar profiles"),
    description: msg(
      "Browser-style profile bar at the bottom of the sidebar to group and switch project scopes.",
    ),
  },
  {
    id: "usage-rings",
    name: msg("Usage rings"),
    description: msg("Show every provider's usage limit rings under the thread title."),
  },
  {
    id: "frontend-updates",
    name: msg("Custom frontend update notice"),
    description: msg(
      "Show a notice when official T3 Code updates past this custom frontend build, with a button to rebase and rebuild it.",
    ),
  },
  {
    id: "project-rail-sidebar",
    name: msg("Project rail sidebar"),
    description: msg(
      "The sidebar split in two: a rail of large project monograms filters the thread column beside it, whose rows keep only the title and the time or status. The footer icons move to the foot of the rail. Monochrome, so any theme colors it.",
    ),
    defaultEnabled: false,
  },
] as const;

export type ForkExtensionId = (typeof FORK_EXTENSIONS)[number]["id"];

const DEFAULT_ENABLED_BY_ID: Readonly<Record<ForkExtensionId, boolean>> = Object.fromEntries(
  FORK_EXTENSIONS.map((ext) => [ext.id, "defaultEnabled" in ext ? ext.defaultEnabled : true]),
) as Record<ForkExtensionId, boolean>;

const STORAGE_KEY = "t3code:fork-extensions:v1";

const ForkExtensionsState = Schema.Struct({
  enabled: Schema.Record(Schema.String, Schema.Boolean),
  config: Schema.Record(Schema.String, Schema.Unknown),
});
type ForkExtensionsState = typeof ForkExtensionsState.Type;

const DEFAULT_STATE: ForkExtensionsState = { enabled: {}, config: {} };

let snapshot: ForkExtensionsState | null = null;
let watching = false;

function subscribe(onChange: () => void) {
  return subscribeLocalStorageKey(STORAGE_KEY, () => {
    snapshot = null;
    onChange();
  });
}

// Parsed once per change so hot paths stay cheap.
function readState() {
  if (!watching && typeof window !== "undefined") {
    watching = true;
    subscribe(() => undefined);
  }
  snapshot ??= readLocalStorageValue(STORAGE_KEY, DEFAULT_STATE, ForkExtensionsState);
  return snapshot;
}

export function isForkExtensionEnabled(id: ForkExtensionId) {
  return readState().enabled[id] ?? DEFAULT_ENABLED_BY_ID[id];
}

export function setForkExtensionEnabled(id: ForkExtensionId, enabled: boolean) {
  writeLocalStorageValue(
    STORAGE_KEY,
    (state) => ({ ...state, enabled: { ...state.enabled, [id]: enabled } }),
    DEFAULT_STATE,
    ForkExtensionsState,
  );
}

export function useForkExtensionEnabled(id: ForkExtensionId) {
  const read = () => isForkExtensionEnabled(id);
  return useSyncExternalStore(subscribe, read, read);
}

/**
 * An extension's options, validated against its schema; anything stored that no longer
 * matches (an older shape, a hand edit) reads as `fallback`.
 */
export function useForkExtensionConfig<S extends Schema.Top>(
  id: ForkExtensionId,
  schema: S,
  fallback: S["Type"],
): S["Type"] {
  const read = () => readState().config[id];
  const stored = useSyncExternalStore(subscribe, read, read);
  return Schema.is(schema)(stored) ? stored : fallback;
}

export function setForkExtensionConfig(id: ForkExtensionId, config: unknown) {
  writeLocalStorageValue(
    STORAGE_KEY,
    (state) => ({ ...state, config: { ...state.config, [id]: config } }),
    DEFAULT_STATE,
    ForkExtensionsState,
  );
}

const FrontendUpdatesConfig = Schema.Struct({
  environmentId: Schema.optionalKey(Schema.String),
  projectId: Schema.optionalKey(Schema.String),
  rebuildEnvironmentId: Schema.optionalKey(Schema.String),
  rebuildProjectId: Schema.optionalKey(Schema.String),
});
export type FrontendUpdatesConfig = typeof FrontendUpdatesConfig.Type;

export function useFrontendUpdatesConfig(): FrontendUpdatesConfig {
  return useForkExtensionConfig("frontend-updates", FrontendUpdatesConfig, {});
}

export function setFrontendUpdatesConfig(config: FrontendUpdatesConfig) {
  setForkExtensionConfig("frontend-updates", config);
}
