import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { FolderOpenIcon, GitBranchIcon } from "lucide-react";
import { useGT } from "gt-react";

import { cn } from "~/lib/utils";

import { ThreadDetailsControl } from "../../components/chat/ThreadDetailsControl";
import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_LABEL_CLASS,
  THREAD_DETAILS_PANEL_SPLIT_GROUP_CLASS,
  THREAD_DETAILS_PANEL_SPLIT_SEPARATOR_CLASS,
} from "../../components/chat/threadDetailsPanelStyles";
import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";
import { useOpenFolder } from "./useOpenFolder";
import { worktreeFolder } from "./worktreeFolder";

/** Under the Open in row: the project folder, split with a worktree button when the thread has one. */
export function OpenFolderPanelRows(props: {
  environmentId: EnvironmentId;
  projectRoot: string | null;
  threadFolder: string | null;
}) {
  const gt = useGT();
  const folder = useOpenFolder(props.environmentId);
  if (!folder.visible || !props.projectRoot) return null;
  const projectRoot = props.projectRoot;
  const worktree = worktreeFolder(projectRoot, props.threadFolder);
  const label = gt`Open project folder`;
  const main = (
    <SharedTooltipTrigger
      render={
        <ThreadDetailsControl
          aria-label={label}
          size="sm"
          variant="ghost"
          part={worktree ? "primary" : "row"}
          disabled={folder.disabled}
          onClick={() => folder.open(projectRoot)}
        />
      }
      label={gt`Open project folder: ${{ path: projectRoot }}`}
    >
      <FolderOpenIcon aria-hidden className={THREAD_DETAILS_PANEL_ICON_CLASS} />
      <span className={cn("min-w-0 truncate", THREAD_DETAILS_PANEL_LABEL_CLASS)}>{label}</span>
    </SharedTooltipTrigger>
  );
  if (!worktree) return main;
  const worktreeLabel = gt`Open worktree`;
  return (
    <div
      role="group"
      aria-label={gt`Open folder`}
      className={THREAD_DETAILS_PANEL_SPLIT_GROUP_CLASS}
    >
      {main}
      <span aria-hidden="true" className={THREAD_DETAILS_PANEL_SPLIT_SEPARATOR_CLASS} />
      <SharedTooltipTrigger
        render={
          <ThreadDetailsControl
            aria-label={worktreeLabel}
            size="sm"
            variant="ghost"
            part="secondary"
            disabled={folder.disabled}
            onClick={() => folder.open(worktree)}
          />
        }
        label={gt`Open worktree: ${{ path: worktree }}`}
      >
        <GitBranchIcon aria-hidden className={THREAD_DETAILS_PANEL_ICON_CLASS} />
      </SharedTooltipTrigger>
    </div>
  );
}
