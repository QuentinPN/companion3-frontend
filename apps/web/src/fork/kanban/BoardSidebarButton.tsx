import { useAtomValue } from "@effect/atom-react";
import { KanbanIcon } from "lucide-react";
import { useGT } from "gt-react";

import { SidebarHeaderIconButton } from "../../components/sidebar/SidebarThreadHeader";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { useForkExtensionEnabled } from "../extensions";
import { boardShortcutLabel } from "./boardShortcut";
import { toggleBoard } from "./boardStore";

/** Beside the sidebar's project filter; opens the board. */
export function BoardSidebarButton() {
  const gt = useGT();
  const shortcut = boardShortcutLabel(useAtomValue(primaryServerKeybindingsAtom));
  if (!useForkExtensionEnabled("kanban")) return null;
  return (
    <SidebarHeaderIconButton
      label={gt`Board`}
      tooltip={shortcut ? gt`Board (${{ shortcut }})` : gt`Board`}
      onClick={toggleBoard}
    >
      <KanbanIcon />
    </SidebarHeaderIconButton>
  );
}
