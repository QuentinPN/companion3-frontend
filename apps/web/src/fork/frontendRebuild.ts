import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { runAtomCommand, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { terminalOutputText } from "@t3tools/client-runtime/state/terminal";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { projectScriptTerminalInput } from "@t3tools/shared/projectScripts";
import * as AsyncResult from "effect/reactivity/AsyncResult";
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
const ANSI_CURSOR_POSITION_PATTERN = /\x1b\[(\d*)(?:;(\d*))?[Hf]/g;
const ANSI_NEXT_LINE_PATTERN = /\x1b\[\d*E/g;
const ANSI_CURSOR_FORWARD_PATTERN = /\x1b\[(\d*)C/g;
const ANSI_CSI_PATTERN = /\x1b\[[0-?]*[ -/]*[@-~]/g;
const ANSI_INCOMPLETE_ESCAPE_PATTERN = /\x1b(?:\[[0-?]*[ -/]*|\][^\x07\x1b]*\x1b?|[ -/]*)$/;
const ANSI_OTHER_ESCAPE_PATTERN = /\x1b[ -/]*[0-~]/g;
const CONTROL_CHAR_PATTERN = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;
const SHELL_PROMPT_OR_EXIT_PATTERN = /^(?:(?:PS\s+[^>]+>|[A-Za-z]:\\[^>]*>)\s*(?:exit)?|exit)$/i;
const PHASE_MARKER_PATTERN = /__T3_CUSTOM_FRONTEND_REBUILD__:(INSTALLING|BUILDING)/g;
const SYNC_MARKER_PATTERN = /__T3_CUSTOM_FRONTEND_REBUILD__:SYNC:([A-Z_]+)/;
const EXIT_MARKER_PATTERN = /__T3_CUSTOM_FRONTEND_REBUILD__:EXIT:(\d+)/g;

type RebuildStatus = "idle" | "pulling" | "installing" | "building" | "succeeded" | "failed";

export interface RebuildProjectCandidate {
  readonly id: string;
  readonly environmentId: EnvironmentId;
  readonly title: string;
  readonly workspaceRoot: string;
  readonly archivedAt?: string | null | undefined;
  readonly isScratch?: true | undefined;
  readonly repositoryIdentity?:
    | {
        readonly canonicalKey: string;
        readonly origin?: { readonly canonicalKey: string } | undefined;
      }
    | null
    | undefined;
}

function repoKeys(project: RebuildProjectCandidate): ReadonlyArray<string> {
  const keys: string[] = [];
  const canonical = project.repositoryIdentity?.canonicalKey.trim().toLowerCase();
  const origin = project.repositoryIdentity?.origin?.canonicalKey.trim().toLowerCase();
  if (canonical) keys.push(canonical);
  if (origin && origin !== canonical) keys.push(origin);
  return keys;
}

/**
 * Picks the checkout that Pull & rebuild operates on. Desktop watches a local build folder, so
 * when the update-agent project lives on a remote server we resolve a matching active checkout on
 * `localEnvironmentId` instead of pulling on the remote host.
 */
export function resolveRebuildProject<T extends RebuildProjectCandidate>(input: {
  readonly projects: ReadonlyArray<T>;
  readonly selectedUpdateProject: T | undefined;
  readonly configuredRebuild: {
    readonly environmentId?: string;
    readonly projectId?: string;
  };
  readonly localEnvironmentId: EnvironmentId | null;
}): T | undefined {
  const { projects, selectedUpdateProject, configuredRebuild, localEnvironmentId } = input;

  if (configuredRebuild.environmentId && configuredRebuild.projectId) {
    const matched = projects.find(
      (project) =>
        project.environmentId === configuredRebuild.environmentId &&
        project.id === configuredRebuild.projectId,
    );
    if (matched && (localEnvironmentId === null || matched.environmentId === localEnvironmentId)) {
      return matched;
    }
  }

  if (selectedUpdateProject === undefined) return undefined;
  if (localEnvironmentId === null || selectedUpdateProject.environmentId === localEnvironmentId) {
    return selectedUpdateProject;
  }

  const localCandidates = projects.filter(
    (candidate) =>
      candidate.environmentId === localEnvironmentId &&
      candidate.archivedAt == null &&
      candidate.isScratch !== true,
  );
  const selectedOrigin = selectedUpdateProject.repositoryIdentity?.origin?.canonicalKey
    .trim()
    .toLowerCase();
  if (selectedOrigin) {
    const byOrigin = localCandidates.find((candidate) =>
      repoKeys(candidate).includes(selectedOrigin),
    );
    if (byOrigin) return byOrigin;
  }

  const selectedCanonical = selectedUpdateProject.repositoryIdentity?.canonicalKey
    .trim()
    .toLowerCase();
  if (selectedCanonical) {
    const byCanonical = localCandidates.find((candidate) =>
      repoKeys(candidate).includes(selectedCanonical),
    );
    if (byCanonical) return byCanonical;
  }

  const selectedTitle = selectedUpdateProject.title.trim().toLowerCase();
  if (selectedTitle) {
    const byTitle = localCandidates.find(
      (candidate) => candidate.title.trim().toLowerCase() === selectedTitle,
    );
    if (byTitle) return byTitle;
  }

  return undefined;
}

type PullStatus = "pulled" | "skipped_up_to_date" | "reset";

interface RebuildState {
  readonly status: RebuildStatus;
  readonly environmentId: EnvironmentId | null;
  readonly projectId: string | null;
  readonly branch: string | null;
  readonly pullStatus: PullStatus | null;
  readonly error: string | null;
  readonly errorDetail: string | null;
}

const INITIAL_STATE: RebuildState = {
  status: "idle",
  environmentId: null,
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
  let lastRow: number | null = null;
  return raw
    .replace(ANSI_OSC_PATTERN, "")
    .replace(ANSI_CURSOR_POSITION_PATTERN, (_match, rowStr: string) => {
      if (!rowStr) {
        lastRow = null;
        return "\n";
      }
      const row = Number.parseInt(rowStr, 10);
      if (row !== lastRow) {
        lastRow = row;
        return "\n";
      }
      return " ";
    })
    .replace(ANSI_NEXT_LINE_PATTERN, "\n")
    .replace(ANSI_CURSOR_FORWARD_PATTERN, (_match, countStr: string) =>
      " ".repeat(Math.min(Math.max(1, Number.parseInt(countStr || "1", 10)), 8)),
    )
    .replace(ANSI_CSI_PATTERN, "")
    .replace(ANSI_INCOMPLETE_ESCAPE_PATTERN, "")
    .replace(ANSI_OTHER_ESCAPE_PATTERN, "")
    .replaceAll("\r", "")
    .replace(CONTROL_CHAR_PATTERN, "");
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

/** What `rebuild-custom-frontend.mjs --follow-rewrite` did, or null if it never got to decide. */
function parseSyncOutcome(raw: string): string | null {
  return SYNC_MARKER_PATTERN.exec(stripAnsi(raw))?.[1] ?? null;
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
        !SHELL_PROMPT_OR_EXIT_PATTERN.test(line),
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
  environmentId: EnvironmentId,
  projectId: string,
  branch: string | null,
  pullStatus: PullStatus | null,
  error: string,
  errorDetail: string | null,
  messages: MessageResolver,
): void {
  setState({
    status: "failed",
    environmentId,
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
    environmentId: project.environmentId,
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
  // A pull only fast-forwards, so it also fails when the branch was rebased. The rebuild script
  // tells the two apart and follows the rebase.
  const pullError =
    pullResult._tag === "Success"
      ? null
      : (thrownErrorMessage(squashAtomCommandFailure(pullResult), messages) ??
        messages(msg("Failed to pull latest commits.")));
  const branch = pullResult._tag === "Success" ? pullResult.value.refName : null;
  let pullStatus: PullStatus | null =
    pullResult._tag === "Success" ? pullResult.value.status : null;

  if (pullError === null) {
    setState({
      status: "building",
      environmentId: project.environmentId,
      projectId: project.id,
      branch,
      pullStatus,
      error: null,
      errorDetail: null,
    });
  }

  const terminalId = `rebuild-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const openResult = await runAtomCommand(appAtomRegistry, terminalEnvironment.open, {
    environmentId: project.environmentId,
    input: {
      threadId: REBUILD_THREAD_ID,
      terminalId,
      cwd: project.workspaceRoot,
      cols: 200,
      rows: 30,
      env: { COLORTERM: "", NO_COLOR: "1", FORCE_COLOR: "0" },
    },
  });
  if (openResult._tag !== "Success") {
    const error =
      pullError ??
      thrownErrorMessage(squashAtomCommandFailure(openResult), messages) ??
      messages(msg("Failed to open a rebuild terminal."));
    failRefresh(project.environmentId, project.id, branch, pullStatus, error, null, messages);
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
      data: projectScriptTerminalInput(
        `${REBUILD_COMMAND}${pullError === null ? "" : " --follow-rewrite"}\nexit`,
      ),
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
      pullError ??
      thrownErrorMessage(squashAtomCommandFailure(writeResult), messages) ??
      messages(msg("Failed to start the rebuild command."));
    failRefresh(project.environmentId, project.id, branch, pullStatus, error, null, messages);
    return;
  }

  const outcome = await outcomePromise;
  void runAtomCommand(appAtomRegistry, terminalEnvironment.close, {
    environmentId: project.environmentId,
    input: { threadId: REBUILD_THREAD_ID, terminalId, deleteHistory: true },
  });

  if (pullError !== null) {
    const sync = parseSyncOutcome(outcome.text);
    if (sync !== "RESET") {
      const [error, detail] =
        sync === "LOCAL_COMMITS"
          ? [
              messages(
                msg(
                  "This copy has commits that the remote branch doesn't, so it wasn't updated. Save them on another branch, then reset this one to the remote.",
                ),
              ),
              extractRebuildErrorTail(outcome.text),
            ]
          : sync === "LOCAL_CHANGES"
            ? [
                messages(
                  msg(
                    "The branch was rebased, but uncommitted changes in this copy are in the way. Stash or discard them, then try again.",
                  ),
                ),
                extractRebuildErrorTail(outcome.text),
              ]
            : [pullError, null];
      failRefresh(project.environmentId, project.id, branch, pullStatus, error, detail, messages);
      return;
    }
    pullStatus = "reset";
  }

  if (outcome.exitCode === 0) {
    setState({
      status: "succeeded",
      environmentId: project.environmentId,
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
    project.environmentId,
    project.id,
    branch,
    pullStatus,
    error,
    extractRebuildErrorTail(outcome.text),
    messages,
  );
}
