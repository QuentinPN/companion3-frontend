import { issueCursorsForHost } from "@t3tools/client-runtime/issue-list";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { IssueListEntry, IssueListResult, IssueTrackerKind } from "@t3tools/contracts/issue";
import { describe, expect, it } from "vite-plus/test";

import {
  encodeMeCursorKey,
  expandIssueListTargets,
  mergeMeIssueListResults,
  splitMeCursors,
} from "./issueMeInvolvement";

const envId = "env-1" as EnvironmentId;
const projectId = "proj-1" as ProjectId;
const github = "github" as IssueTrackerKind;

function entry(key: string, updatedAt: string, createdAt = updatedAt): IssueListEntry {
  return {
    projectId,
    projectTitle: "repo",
    tracker: github,
    host: "github.com",
    scope: "owner/repo",
    key,
    displayKey: `#${key}`,
    title: `Issue ${key}`,
    url: `https://github.com/owner/repo/issues/${key}`,
    state: { category: "open", name: "open" },
    author: { login: "alice", name: null, avatarUrl: null },
    assignees: [],
    labels: [],
    commentCount: 0,
    createdAt,
    updatedAt,
    closedAt: null,
  };
}

function listResult(partial: Partial<IssueListResult>): IssueListResult {
  return {
    viewers: {},
    entries: [],
    trackers: [],
    errors: [],
    nextCursors: {},
    ...partial,
  };
}

describe("issueMeInvolvement", () => {
  it("expands 'me' targets into the three stock involvement queries", () => {
    const expanded = expandIssueListTargets([
      {
        environmentId: envId,
        input: { state: "open", involvement: "me", limit: 50 },
      },
    ]);
    expect(expanded.map((t) => t.input.involvement)).toEqual(["assigned", "authored", "mentioned"]);
  });

  it("merges, deduplicates, and sorts entries across legs while preserving host-prefixed cursors", () => {
    const merged = mergeMeIssueListResults(
      [
        [
          "assigned",
          listResult({
            entries: [entry("1", "2026-01-03T00:00:00Z"), entry("2", "2026-01-01T00:00:00Z")],
            trackers: [
              {
                tracker: github,
                host: "github.com",
                projectCount: 1,
                capabilities: null,
                configured: true,
                detail: null,
              },
            ],
            nextCursors: { "github.com owner/repo": "c-assigned" },
          }),
        ],
        [
          "authored",
          listResult({
            entries: [entry("1", "2026-01-03T00:00:00Z"), entry("3", "2026-01-04T00:00:00Z")],
            trackers: [
              {
                tracker: github,
                host: "github.com",
                projectCount: 1,
                capabilities: null,
                configured: true,
                detail: null,
              },
            ],
            nextCursors: { "github.com owner/repo": "c-authored" },
          }),
        ],
        ["mentioned", listResult({})],
      ],
      "updated",
    );

    expect(merged.entries.map((e) => e.key)).toEqual(["3", "1", "2"]);
    expect(merged.trackers).toHaveLength(1);

    const hostCursors = issueCursorsForHost(merged.nextCursors, "github.com");
    expect(hostCursors).toEqual({
      [encodeMeCursorKey("github.com owner/repo", "assigned")]: "c-assigned",
      [encodeMeCursorKey("github.com owner/repo", "authored")]: "c-authored",
    });
    expect(splitMeCursors(hostCursors)).toEqual([
      ["assigned", { "github.com owner/repo": "c-assigned" }],
      ["authored", { "github.com owner/repo": "c-authored" }],
    ]);
  });
});
