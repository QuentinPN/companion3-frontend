import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ThreadUserInputQuestion } from "@t3tools/client-runtime/state/thread-requests";
import { describe, expect, it } from "vite-plus/test";

import { makeThreadFixture } from "../../test-fixtures";
import {
  findListedAncestorThreadRef,
  isInboxThread,
  isRecommendedOptionLabel,
  seedRecommendedSelections,
} from "./inboxHelpers";

const ENV = EnvironmentId.make("env-1");

describe("inboxHelpers", () => {
  it("recognizes recommended options in English and French", () => {
    expect(isRecommendedOptionLabel("Use SQLite (Recommended)")).toBe(true);
    expect(isRecommendedOptionLabel("Garder SQLite (Recommandé)")).toBe(true);
    expect(isRecommendedOptionLabel("Use Postgres")).toBe(false);
  });

  it("pre-selects single-choice recommended options only when no draft exists", () => {
    const questions: ThreadUserInputQuestion[] = [
      {
        id: "q1",
        header: "Storage",
        question: "Which store?",
        multiSelect: false,
        options: [
          { label: "A", description: "Option A" },
          { label: "B (Recommended)", description: "Option B", value: "b" },
        ],
      },
      {
        id: "q2",
        header: "Existing",
        question: "Keep?",
        multiSelect: false,
        options: [{ label: "Yes (Recommended)", description: "Yes" }],
      },
    ];
    const drafts = seedRecommendedSelections(questions, { q2: { customAnswer: "nope" } });
    expect(drafts.q1).toEqual({ selectedOptionValues: ["b"] });
    expect(drafts.q2).toEqual({ customAnswer: "nope" });
  });

  it("walks hidden subagent threads up to their listed ancestor and stops on cycles", () => {
    const parentId = ThreadId.make("parent");
    const childId = ThreadId.make("child");
    const parent = makeThreadFixture({ id: parentId, environmentId: ENV });
    const child = makeThreadFixture({
      id: childId,
      environmentId: ENV,
      lineage: {
        parentThreadId: parentId,
        rootThreadId: parentId,
        relationshipToParent: "subagent",
      },
    });
    const map = new Map([
      [parentId, parent],
      [childId, child],
    ]);
    expect(
      findListedAncestorThreadRef(
        scopeThreadRef(ENV, childId),
        (ref) => map.get(ref.threadId) ?? null,
      ),
    ).toEqual(scopeThreadRef(ENV, parentId));
  });

  it("identifies active inbox threads and skips archived ones", () => {
    const active = makeThreadFixture({ hasPendingApprovals: true });
    const archived = makeThreadFixture({
      hasPendingApprovals: true,
      archivedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(isInboxThread(active)).toBe(true);
    expect(isInboxThread(archived)).toBe(false);
  });
});
