import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

import { readRemoteOpenState, useRemoteOpenState } from "../../remoteOpen";
import { readEnvironmentScope, useEnvironmentScope } from "~/state/session";
import { shellEnvironment } from "~/state/shell";
import { useAtomCommand } from "~/state/use-atom-command";
import { isForkExtensionEnabled, useForkExtensionEnabled } from "../extensions";

export interface OpenFolderTarget {
  readonly environmentId: EnvironmentId;
  readonly workspaceRoot: string;
  readonly disabled: boolean;
}

export function resolveOpenFolderTarget(group: {
  readonly environmentId: EnvironmentId;
  readonly workspaceRoot: string;
  readonly memberProjects?: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly workspaceRoot: string;
  }>;
}): OpenFolderTarget | null {
  if (!isForkExtensionEnabled("open-folder")) return null;
  const candidates = [
    { environmentId: group.environmentId, workspaceRoot: group.workspaceRoot },
    ...(group.memberProjects ?? []),
  ];
  for (const candidate of candidates) {
    if (candidate.workspaceRoot.length === 0) continue;
    if (readRemoteOpenState(candidate.environmentId).mode !== "local-exec") continue;
    return {
      environmentId: candidate.environmentId,
      workspaceRoot: candidate.workspaceRoot,
      disabled: !readEnvironmentScope(candidate.environmentId, AuthOrchestrationOperateScope),
    };
  }
  return null;
}

export function useOpenFolderCommand() {
  const openInEditor = useAtomCommand(shellEnvironment.openInEditor, "open folder");
  return (environmentId: EnvironmentId, cwd: string) =>
    void openInEditor({ environmentId, input: { cwd, editor: "file-manager" } });
}

/**
 * Opens a folder in the file manager of the machine running the environment's server, which is
 * this machine only for a local-exec environment. Unlike the Open in picker, it never changes the
 * preferred editor.
 */
export function useOpenFolder(environmentId: EnvironmentId) {
  const enabled = useForkExtensionEnabled("open-folder");
  const remote = useRemoteOpenState(environmentId);
  const canOperateHost = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const openInEditor = useAtomCommand(shellEnvironment.openInEditor, "open folder");
  return {
    visible: enabled && remote.mode === "local-exec",
    disabled: !canOperateHost,
    open: (cwd: string) =>
      void openInEditor({ environmentId, input: { cwd, editor: "file-manager" } }),
  };
}
