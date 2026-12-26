import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { compareSemverVersions, parseSemver } from "@t3tools/shared/semver";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { useRef } from "react";

import { APP_VERSION } from "../branding";
import { toastManager } from "../components/ui/toast";
import {
  finalizePromotedDraftThreadByRef,
  markPromotedDraftThreadByRef,
  readComposerDraftPrompt,
  restoreFailedDraftThread,
  useComposerDraftStore,
} from "../composerDraftStore";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { newMessageId } from "../lib/utils";
import { useProjects } from "../state/entities";
import { usePrimaryEnvironment } from "../state/environments";
import { threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { buildThreadRouteParams } from "../threadRoutes";
import { useFrontendUpdatesConfig } from "./extensions";

function normalizeVersion(version: string | null | undefined): string | null {
  const trimmed = version?.trim();
  return trimmed && trimmed.length > 0 ? trimmed.replace(/^v/i, "") : null;
}

function versionCore(version: string): string {
  return version.replace(/[-+].*$/, "");
}

/** Returns the server version when it is strictly newer than the built custom frontend. */
export function resolveNewerServerVersion(
  serverVersion: string | null | undefined,
  clientVersion: string = APP_VERSION,
): string | null {
  const normalizedServer = normalizeVersion(serverVersion);
  const normalizedClient = normalizeVersion(clientVersion);
  if (!normalizedServer || !normalizedClient) return null;

  const serverCore = versionCore(normalizedServer);
  const clientCore = versionCore(normalizedClient);
  const bothNightly =
    parseSemver(normalizedServer)?.prerelease[0] === "nightly" &&
    parseSemver(normalizedClient)?.prerelease[0] === "nightly";
  if (parseSemver(serverCore) && parseSemver(clientCore)) {
    const cmp = compareSemverVersions(
      bothNightly ? normalizedServer : serverCore,
      bothNightly ? normalizedClient : clientCore,
    );
    return cmp > 0 ? normalizedServer : null;
  }
  return normalizedServer !== normalizedClient ? normalizedServer : null;
}

export function buildCustomFrontendUpdatePrompt(targetVersion: string): string {
  const tag = `v${normalizeVersion(targetVersion) ?? targetVersion}`;
  return [
    `Update this custom frontend branch to match official T3 Code ${tag}, following "Keep your fork up to date" in docs/user/custom-frontends.md.`,
    "",
    "1. Add `https://github.com/pingdotgg/t3code.git` as `upstream` if missing, then run `git fetch upstream --tags`.",
    `2. Verify tag \`${tag}\` exists. Stop and tell me if it does not.`,
    `3. Rebase this branch onto \`${tag}\` (\`git rebase ${tag}\`). Keep our changes strictly in \`apps/web/\` (7 extensions, internal floating windows with localStorage preference, Decision Inbox, Companion3 UI). Never push to \`upstream\`. Then set \`BASE_VERSION\` in \`apps/web/vite/customFrontendVersion.ts\` to \`${tag.slice(1)}\`: it is the version Settings shows on every machine.`,
    "4. Run `vp i`, `cd apps/web && vp run i18n:generate`, `vp fmt apps/web`, `vp run i18n:check`, `vp run check apps/web`, and `cd apps/web && vp build`.",
    "5. Verify compatibility with the separate `QuentinPN/companion3` daemon repo (`orchestrationProtocol`, `apps/server/src/ws.ts`, `ServerProvider.usageLimits`). If checked out locally, run `./node_modules/.bin/effect-tsgo tsrs --noEmit -p <companion3>/tsconfig.json` and `node --test test/*.test.ts` inside it.",
    "6. Report the new tag, every conflict you resolved, and any `companion3` protocol change before I reload.",
  ].join("\n");
}

export function useNewerServerVersion(): string | null {
  const serverVersion = usePrimaryEnvironment()?.serverConfig?.environment.serverVersion;
  return resolveNewerServerVersion(serverVersion, APP_VERSION);
}

export function useFrontendUpdateProject() {
  const config = useFrontendUpdatesConfig();
  return useProjects().find(
    (candidate) =>
      candidate.id === config.projectId && candidate.environmentId === config.environmentId,
  );
}

export function useStartFrontendUpdate() {
  const gt = useGT();
  const messages = useMessages();
  const navigate = useNavigate();
  const handleNewThread = useNewThreadHandler();
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const project = useFrontendUpdateProject();
  const starting = useRef(false);

  const fail = (description: string) =>
    toastManager.add({
      type: "error",
      title: gt`Could not start custom frontend update`,
      description,
    });

  const start = async (targetVersion: string) => {
    if (project === undefined) {
      await navigate({ to: "/settings/extensions" });
      return;
    }
    const prompt = buildCustomFrontendUpdatePrompt(targetVersion);
    const opened = await handleNewThread(scopeProjectRef(project.environmentId, project.id), {
      prompt,
    }).catch(() => null);
    if (opened === null) return fail(gt`T3 Code could not open a new thread.`);

    const draftStore = useComposerDraftStore.getState();
    const session = draftStore.getDraftSession(opened.draftId);
    const draft = draftStore.getComposerDraft(opened.draftId);
    const modelSelection = draft?.activeProvider
      ? draft.modelSelectionByProvider[draft.activeProvider]
      : undefined;
    if (readComposerDraftPrompt(opened.draftId) !== prompt) {
      return fail(gt`Send or clear your current draft in this project first.`);
    }
    if (session === null || modelSelection === undefined) return;

    const threadRef = scopeThreadRef(project.environmentId, opened.threadId);
    markPromotedDraftThreadByRef(threadRef);
    const createdAt = new Date().toISOString();
    const result = await startTurn({
      environmentId: project.environmentId,
      input: {
        threadId: opened.threadId,
        message: {
          messageId: newMessageId(),
          role: "user",
          text: prompt,
          attachments: [],
        },
        modelSelection,
        runtimeMode: session.runtimeMode,
        interactionMode: session.interactionMode,
        bootstrap: {
          createThread: {
            projectId: project.id,
            title: gt`Update custom frontend to v${{ version: targetVersion }}`,
            modelSelection,
            runtimeMode: session.runtimeMode,
            interactionMode: session.interactionMode,
            branch: null,
            worktreePath: null,
            createdAt,
          },
        },
        createdAt,
      },
    });
    if (result._tag === "Failure") {
      restoreFailedDraftThread(opened.draftId, session, opened.threadId);
      return fail(
        thrownErrorMessage(squashAtomCommandFailure(result), messages) ?? gt`An error occurred.`,
      );
    }
    finalizePromotedDraftThreadByRef(threadRef);
    await navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(threadRef),
    });
  };

  return async (targetVersion: string) => {
    if (starting.current) return;
    starting.current = true;
    await start(targetVersion).finally(() => {
      starting.current = false;
    });
  };
}
