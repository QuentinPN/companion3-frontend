import { AuthOrchestrationOperateScope, type EnvironmentId } from "@t3tools/contracts";

import { useRemoteOpenState } from "../../remoteOpen";
import { useEnvironmentScope } from "~/state/session";
import { shellEnvironment } from "~/state/shell";
import { useAtomCommand } from "~/state/use-atom-command";
import { useForkExtensionEnabled } from "../extensions";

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
