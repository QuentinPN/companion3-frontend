import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { FolderOpenIcon } from "lucide-react";
import { useGT } from "gt-react";

import { Button } from "../../components/ui/button";
import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";
import { useOpenFolder } from "./useOpenFolder";

/**
 * Reserves room on a hovered folder header's name for this button, which sits beside the
 * new-thread one; only while the button is rendered.
 */
export const OPEN_FOLDER_NAME_CLASS =
  "group-has-[[data-open-folder]]/project-folder:group-hover/project-folder:me-6 group-has-[[data-open-folder]]/project-folder:group-focus-within/project-folder:me-6 group-has-[[data-open-folder]]/project-folder:pointer-coarse:me-6";

export function OpenFolderSidebarButton(props: {
  environmentId: EnvironmentId;
  path: string;
  name: string;
}) {
  const gt = useGT();
  const folder = useOpenFolder(props.environmentId);
  if (!folder.visible) return null;
  const label = gt`Open ${{ project: props.name }} folder`;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          data-open-folder=""
          size="icon-xs"
          variant="ghost-muted"
          aria-label={label}
          disabled={folder.disabled}
          onClick={() => folder.open(props.path)}
        />
      }
      label={label}
    >
      <FolderOpenIcon aria-hidden />
    </SharedTooltipTrigger>
  );
}
