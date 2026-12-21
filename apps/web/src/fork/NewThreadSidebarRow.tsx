import { SquarePenIcon } from "lucide-react";
import { useGT } from "gt-react";
import type { MouseEvent as ReactMouseEvent } from "react";

import { Kbd } from "../components/ui/kbd";
import { SidebarMenuButton } from "../components/ui/sidebar";

export function NewThreadSidebarRow(props: {
  onNewThread: (event: ReactMouseEvent) => void;
  disabled: boolean;
  shortcutLabel: string | null | undefined;
}) {
  const gt = useGT();
  return (
    <SidebarMenuButton type="button" disabled={props.disabled} onClick={props.onNewThread}>
      <SquarePenIcon aria-hidden className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{gt`New thread`}</span>
      {props.shortcutLabel ? <Kbd aria-hidden>{props.shortcutLabel}</Kbd> : null}
    </SidebarMenuButton>
  );
}
