import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { runAtomCommand, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { terminalOutputText } from "@t3tools/client-runtime/state/terminal";
import type { EnvironmentId } from "@t3tools/contracts";
import { projectScriptTerminalInput } from "@t3tools/shared/projectScripts";
import { AsyncResult } from "effect/reactivity";
import { msg } from "gt-react";
import { useSyncExternalStore } from "react";

import { toastManager } from "../components/ui/toast";
import type { MessageResolver } from "../i18n/messages";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { terminalEnvironment } from "../state/terminal";
import { vcsEnvironment } from "../state/vcs";

const MARKER_PREFIX = "__T3_CUSTOM_FRONTEND_REBUILD__";
const REBUILD_COMMAND = "vp node apps/web/scripts/rebuild-custom-frontend.mjs";
const REBUILD_THREAD_ID = "fork-custom-frontend-rebuild";
const REBUILD_TIMEOUT_MS = 5 * 60_000;
const ERROR_TAIL_LINES = 6;
const ERROR_TAIL_MAX_CHARS = 500;

const ANSI_OSC_PATTERN = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const ANSI_CSI_PATTERN = /\x1b\[[0-?]*[ -/]*[@-~]/g;
const PHASE_MARKER_PATTERN = /__T3_CUSTOM_FRONTEND_REBUILD__:(INSTALLING|BUILDING)/g;
const EXIT_MARKER_PATTERN = /__T3_CUSTOM_FRONTEND_REBUILD__:EXIT:(\d+)/g;

type RebuildStatus = "idle" | "pulling" | "installing" | "building" | "succeeded" | "failed";

interface RebuildState {
  readonly status: RebuildStatus;
  readonly projectId: string | null;
  readonly branch: string | null;
  readonly pullStatus: "pulled" | "skipped_up_to_date" | null;
  readonly error: string | null;
  readonly errorDetail: string | null;
}

const INITIAL_STATE: RebuildState = {
  status: "idle",
  projectId: null,
  branch: null,
  pullStatus: null,
  error: null,
  errorDetail: null,
};

let state: RebuildState = INITIAL_STATE;
const listeners = new Set<() => void>();

function setState(next: RebuildState): void {
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function stripAnsi(raw: string): string {
  return raw.replace(ANSI_OSC_PATTERN, "").replace(ANSI_CSI_PATTERN, "").replaceAll("\r", "");
}

export function parseRebuildOutput(raw: string): {
  readonly phase: "installing" | "building" | null;
  readonly exitCode: number | null;
} {
  const clean = stripAnsi(raw);
  let phase: "installing" | "building" | null = null;
  for (const match of clean.matchAll(PHASE_MARKER_PATTERN)) {
    phase = match[1] === "INSTALLING" ? "installing" : "building";
  }
  let exitCode: number | null = null;
  for (const match of clean.matchAll(EXIT_MARKER_PATTERN)) {
    const parsed = Number.parseInt(match[1] ?? "", 10);
    if (Number.isInteger(parsed)) exitCode = parsed;
  }
  return { phase, exitCode };
}

export function extractRebuildErrorTail(raw: string): string | null {
  const lines = stripAnsi(raw)
    .split("\n")
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0 &&
        !line.includes(`${MARKER_PREFIX}:`) &&
        !line.includes(REBUILD_COMMAND) &&
        line !== "exit",
    );
  if (lines.length === 0) return null;
  const tail = lines.slice(-ERROR_TAIL_LINES).join("\n").trim();
  if (tail.length === 0) return null;
  return tail.length > ERROR_TAIL_MAX_CHARS ? tail.slice(-ERROR_TAIL_MAX_CHARS).trimStart() : tail;
}

export function isFrontendRebuilding(status: RebuildStatus): boolean {
  return status === "pulling" || status === "installing" || status === "building";
}

export function useFrontendRebuildState(): RebuildState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => INITIAL_STATE,
  );
}

interface RebuildOutcome {
  readonly exitCode: number | null;
  readonly text: string;
  readonly bufferError: string | null;
  readonly timedOut: boolean;
}

function failRefresh(
  projectId: string,
  branch: string | null,
  pullStatus: "pulled" | "skipped_up_to_date" | null,
  error: string,
  errorDetail: string | null,
  messages: MessageResolver,
): void {
  setState({
    status: "failed",
    projectId,
    branch,
    pullStatus,
    error,
    errorDetail,
  });
  toastManager.add({
    type: "error",
    title: messages(msg("Custom frontend refresh failed")),
    description: error,
  });
}

export async function rebuildCustomFrontend(
  project: {
    readonly id: string;
    readonly environmentId: EnvironmentId;
    readonly workspaceRoot: string;
  },
  messages: MessageResolver,
): Promise<void> {
  if (isFrontendRebuilding(state.status)) return;

  setState({
    status: "pulling",
    projectId: project.id,
    branch: null,
    pullStatus: null,
    error: null,
    errorDetail: null,
  });

  const pullResult = await runAtomCommand(appAtomRegistry, vcsEnvironment.pull, {
    environmentId: project.environmentId,
    input: { cwd: project.workspaceRoot },
  });
  if (pullResult._tag !== "Success") {
    const error =
      thrownErrorMessage(squashAtomCommandFailure(pullResult), messages) ??
      messages(msg("Failed to pull latest commits."));
    failRefresh(project.id, null, null, error, null, messages);
    return;
  }

  const pullStatus = pullResult.value.status;
  const branch = pullResult.value.refName;

  setState({
    status: "building",
    projectId: project.id,
    branch,
    pullStatus,
    error: null,
    errorDetail: null,
  });

  const terminalId = `rebuild-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const openResult = await runAtomCommand(appAtomRegistry, terminalEnvironment.open, {
    environmentId: project.environmentId,
    input: {
      threadId: REBUILD_THREAD_ID,
      terminalId,
      cwd: project.workspaceRoot,
      cols: 120,
      rows: 30,
    },
  });
  if (openResult._tag !== "Success") {
    const error =
      thrownErrorMessage(squashAtomCommandFailure(openResult), messages) ??
      messages(msg("Failed to open a rebuild terminal."));
    failRefresh(project.id, branch, pullStatus, error, null, messages);
    return;
  }

  let latestText = "";
  let settled = false;
  let unsubscribe = () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;

  const outcomePromise = new Promise<RebuildOutcome>((resolve) => {
    const settle = (outcome: RebuildOutcome) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      unsubscribe();
      resolve(outcome);
    };

    timer = setTimeout(() => {
      settle({ exitCode: null, text: latestText, bufferError: null, timedOut: true });
    }, REBUILD_TIMEOUT_MS);

    unsubscribe = appAtomRegistry.subscribe(
      terminalEnvironment.observe({
        environmentId: project.environmentId,
        input: { threadId: REBUILD_THREAD_ID, terminalId },
      }),
      (result) => {
        if (AsyncResult.isFailure(result)) {
          settle({ exitCode: null, text: latestText, bufferError: null, timedOut: false });
          return;
        }
        const buffer = AsyncResult.getOrElse(result, () => null);
        // `terminal.observe` emits an empty seed snapshot with `status: "closed"` before the server replies.
        if (buffer === null || buffer.version === 0) return;
        const text = terminalOutputText(buffer.output);
        latestText = text;
        const parsed = parseRebuildOutput(text);
        if (parsed.phase !== null && state.status !== parsed.phase && !settled) {
          setState({ ...state, status: parsed.phase });
        }
        if (parsed.exitCode !== null) {
          settle({ exitCode: parsed.exitCode, text, bufferError: null, timedOut: false });
        } else if (
          buffer.status === "exited" ||
          buffer.status === "closed" ||
          buffer.status === "error"
        ) {
          settle({
            exitCode: null,
            text,
            bufferError: buffer.error,
            timedOut: false,
          });
        }
      },
      { immediate: true },
    );
    if (settled) unsubscribe();
  });

  const writeResult = await runAtomCommand(appAtomRegistry, terminalEnvironment.write, {
    environmentId: project.environmentId,
    input: {
      threadId: REBUILD_THREAD_ID,
      terminalId,
      data: projectScriptTerminalInput(`${REBUILD_COMMAND}\nexit`),
    },
  });
  if (writeResult._tag !== "Success") {
    settled = true;
    if (timer !== undefined) clearTimeout(timer);
    unsubscribe();
    void runAtomCommand(appAtomRegistry, terminalEnvironment.close, {
      environmentId: project.environmentId,
      input: { threadId: REBUILD_THREAD_ID, terminalId, deleteHistory: true },
    });
    const error =
      thrownErrorMessage(squashAtomCommandFailure(writeResult), messages) ??
      messages(msg("Failed to start the rebuild command."));
    failRefresh(project.id, branch, pullStatus, error, null, messages);
    return;
  }

  const outcome = await outcomePromise;
  void runAtomCommand(appAtomRegistry, terminalEnvironment.close, {
    environmentId: project.environmentId,
    input: { threadId: REBUILD_THREAD_ID, terminalId, deleteHistory: true },
  });

  if (outcome.exitCode === 0) {
    setState({
      status: "succeeded",
      projectId: project.id,
      branch,
      pullStatus,
      error: null,
      errorDetail: null,
    });
    toastManager.add({
      type: "success",
      title: messages(msg("Custom frontend rebuilt")),
      description: messages(msg("Desktop reloads automatically when watching this build folder.")),
    });
    return;
  }

  const error = outcome.timedOut
    ? messages(msg("Rebuild timed out after 5 minutes."))
    : outcome.bufferError
      ? outcome.bufferError
      : outcome.exitCode !== null
        ? messages(msg`Rebuild exited with code ${{ code: outcome.exitCode }}.`)
        : messages(msg("Failed to rebuild apps/web/dist."));
  failRefresh(
    project.id,
    branch,
    pullStatus,
    error,
    extractRebuildErrorTail(outcome.text),
    messages,
  );
}
