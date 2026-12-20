import { KanbanIcon } from "lucide-react";
import { useGT } from "gt-react";

import {
  ITEM_ICON_CLASS,
  type CommandPaletteActionItem,
} from "../../components/CommandPalette.logic";
import { useForkExtensionEnabled } from "../extensions";
import { setBoardOpen } from "./boardStore";

/** The palette row that opens the board; null while the extension is off. */
export function useBoardPaletteItem(): CommandPaletteActionItem | null {
  const gt = useGT();
  if (!useForkExtensionEnabled("kanban")) return null;
  return {
    kind: "action",
    value: "action:board",
    searchTerms: ["board", "kanban", "columns", "threads", "status"],
    title: gt`Open board`,
    icon: <KanbanIcon className={ITEM_ICON_CLASS} />,
    run: async () => setBoardOpen(true),
  };
}
