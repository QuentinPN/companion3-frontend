import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";

import {
  resolveThreadListRowStatus as resolveSidebarRowStatus,
  type ThreadListStatus as SidebarThreadStatus,
} from "@t3tools/client-runtime/state/thread-status";

/**
 * The sidebar row status, except that upstream's "waiting" also covers a plain idle runtime; the
 * fork's Board, dashboard and forge count it as waiting only while a run is blocked on another
 * thread or background work holds its completion.
 */
export function resolveForkThreadStatus(
  thread: Parameters<typeof resolveSidebarRowStatus>[0],
): SidebarThreadStatus {
  const status = resolveSidebarRowStatus(thread);
  if (
    status !== "waiting" ||
    thread.runtime?.status === "running" ||
    backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks ?? [])
  ) {
    return status;
  }
  return thread.remoteWorking ? "working" : "ready";
}
