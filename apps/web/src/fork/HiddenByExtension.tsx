import type { ReactNode } from "react";

import { useForkExtensionEnabled, type ForkExtensionId } from "./extensions";

/** Renders nothing while the extension is on. */
export function HiddenByExtension({
  id,
  children,
}: {
  readonly id: ForkExtensionId;
  readonly children: ReactNode;
}) {
  return useForkExtensionEnabled(id) ? null : children;
}
