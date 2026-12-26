import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { PendingUserInputDraftAnswer } from "@t3tools/client-runtime/state/pending-user-input";
import type { ThreadUserInputQuestion } from "@t3tools/client-runtime/state/thread-requests";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { isListedThreadLineage } from "@t3tools/contracts/orchestrationV2";

const RECOMMENDED_LABEL_PATTERN = /\((?:recommended|recommand[eé])\)\s*$/i;

export function isInboxThread(thread: EnvironmentThreadShell): boolean {
  return (
    thread.archivedAt == null &&
    thread.deletedAt == null &&
    (thread.hasPendingApprovals ||
      thread.hasPendingUserInput ||
      thread.hasActionableProposedPlan ||
      thread.source.pendingRuntimeRequest?.userOnly === true)
  );
}

/**
 * Walks up parent links to find the nearest visible listed ancestor thread for a hidden worker
 * or subagent, stopping on cycles or missing threads.
 */
export function findListedAncestorThreadRef(
  startRef: ScopedThreadRef,
  readShell: (ref: ScopedThreadRef) => EnvironmentThreadShell | null,
): ScopedThreadRef {
  let currentRef = startRef;
  const visited = new Set<string>([`${startRef.environmentId}:${startRef.threadId}`]);
  for (let depth = 0; depth < 16; depth += 1) {
    const shell = readShell(currentRef);
    if (shell === null) return startRef;
    if (isListedThreadLineage(shell.lineage) && shell.delegatedFrom == null) {
      return currentRef;
    }
    const nextRef =
      shell.lineage.parentThreadId !== null
        ? scopeThreadRef(currentRef.environmentId, shell.lineage.parentThreadId)
        : shell.delegatedFrom != null
          ? scopeThreadRef(shell.delegatedFrom.environmentId, shell.delegatedFrom.threadId)
          : null;
    if (nextRef === null) return currentRef;
    const key = `${nextRef.environmentId}:${nextRef.threadId}`;
    if (visited.has(key)) return currentRef;
    visited.add(key);
    currentRef = nextRef;
  }
  return currentRef;
}

export function isRecommendedOptionLabel(label: string): boolean {
  return RECOMMENDED_LABEL_PATTERN.test(label.trim());
}

/** Pre-selects single-choice options marked "(Recommended)" when a question has no draft yet. */
export function seedRecommendedSelections(
  questions: ReadonlyArray<ThreadUserInputQuestion>,
  initialDrafts: Record<string, PendingUserInputDraftAnswer>,
): Record<string, PendingUserInputDraftAnswer> {
  let next: Record<string, PendingUserInputDraftAnswer> | null = null;
  for (const question of questions) {
    if (question.multiSelect) continue;
    const existing = initialDrafts[question.id];
    if (
      existing !== undefined &&
      ((existing.selectedOptionValues?.length ?? 0) > 0 ||
        (existing.customAnswer?.trim().length ?? 0) > 0)
    ) {
      continue;
    }
    const recommended = question.options.find((option) => isRecommendedOptionLabel(option.label));
    if (!recommended) continue;
    next ??= { ...initialDrafts };
    next[question.id] = {
      ...existing,
      selectedOptionValues: [recommended.value ?? recommended.label],
    };
  }
  return next ?? initialDrafts;
}
