import { issueTrackerKey } from "@t3tools/client-runtime/issue-list";
import { issueEntryKey, type IssueListTarget } from "@t3tools/client-runtime/state/issues";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  IssueListCursors,
  IssueListEntry,
  IssueListInput,
  IssueListProjectError,
  IssueListResult,
  IssueListSort,
  IssueScopeRef,
  IssueTrackerSummary,
} from "@t3tools/contracts/issue";
import * as Schema from "effect/Schema";

export const ME_INVOLVEMENT_LEGS = ["assigned", "authored", "mentioned"] as const;
export type MeInvolvementLeg = (typeof ME_INVOLVEMENT_LEGS)[number];

/**
 * Web-only involvement filter: `"me"` is fanned out client-side into the three stock server
 * involvement queries (`assigned`, `authored`, `mentioned`) so the custom frontend works against
 * any unmodified upstream T3 Code server.
 */
export const WebIssueInvolvement = Schema.Literals([
  "all",
  "me",
  "assigned",
  "authored",
  "mentioned",
]);
export type WebIssueInvolvement = typeof WebIssueInvolvement.Type;

export type WebIssueListInput = Omit<IssueListInput, "involvement"> & {
  readonly involvement?: WebIssueInvolvement | undefined;
};

export interface WebIssueListTarget {
  readonly environmentId: EnvironmentId;
  readonly input: WebIssueListInput;
}

const LEG_SEPARATOR = "\u0000";

function isMeInvolvementLeg(value: string): value is MeInvolvementLeg {
  return value === "assigned" || value === "authored" || value === "mentioned";
}

export function expandIssueListTargets(
  targets: ReadonlyArray<WebIssueListTarget>,
): ReadonlyArray<IssueListTarget> {
  return targets.flatMap((target) =>
    target.input.involvement === "me"
      ? ME_INVOLVEMENT_LEGS.map((leg) => ({
          environmentId: target.environmentId,
          input: { ...target.input, involvement: leg },
        }))
      : [{ environmentId: target.environmentId, input: target.input as IssueListInput }],
  );
}

/**
 * Suffixes a server cursor key with its leg so `issueCursorsForHost` (which matches by `${host} `
 * prefix) still selects all legs for that host without collisions between legs.
 */
export function encodeMeCursorKey(cursorKey: string, leg: MeInvolvementLeg): string {
  return `${cursorKey}${LEG_SEPARATOR}${leg}`;
}

export function splitMeCursors(
  cursors: IssueListCursors,
): ReadonlyArray<readonly [MeInvolvementLeg, IssueListCursors]> {
  const byLeg = new Map<MeInvolvementLeg, Record<string, string>>();
  for (const [encodedKey, cursor] of Object.entries(cursors)) {
    const sep = encodedKey.lastIndexOf(LEG_SEPARATOR);
    if (sep <= 0) continue;
    const leg = encodedKey.slice(sep + 1);
    if (!isMeInvolvementLeg(leg)) continue;
    const rawKey = encodedKey.slice(0, sep);
    const bucket = byLeg.get(leg) ?? {};
    bucket[rawKey] = cursor;
    byLeg.set(leg, bucket);
  }
  return ME_INVOLVEMENT_LEGS.flatMap((leg) => {
    const bucket = byLeg.get(leg);
    return bucket !== undefined ? ([[leg, bucket]] as const) : [];
  });
}

function timestampOf(iso: string): number {
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function scopeKey(scope: IssueScopeRef): string {
  return `${scope.projectId}\u0000${scope.tracker}\u0000${(scope.host ?? "").toLowerCase()}\u0000${scope.scope.toLowerCase()}`;
}

export function mergeMeIssueListResults(
  results: ReadonlyArray<readonly [MeInvolvementLeg, IssueListResult]>,
  sort: IssueListSort | undefined,
): IssueListResult {
  const entriesByKey = new Map<string, IssueListEntry>();
  const trackersByKey = new Map<string, IssueTrackerSummary>();
  const errorsByKey = new Map<string, IssueListProjectError>();
  const viewers: Record<string, string> = {};
  let scopesByKey: Map<string, IssueScopeRef> | undefined;
  const nextCursors: Record<string, string> = {};

  for (const [leg, result] of results) {
    Object.assign(viewers, result.viewers);
    for (const entry of result.entries) {
      entriesByKey.set(issueEntryKey(entry), entry);
    }
    for (const tracker of result.trackers) {
      const key = issueTrackerKey(tracker);
      const existing = trackersByKey.get(key);
      if (existing === undefined || (!existing.configured && tracker.configured)) {
        trackersByKey.set(key, tracker);
      }
    }
    if (result.scopes !== undefined) {
      scopesByKey ??= new Map();
      for (const scope of result.scopes) {
        scopesByKey.set(scopeKey(scope), scope);
      }
    }
    for (const error of result.errors) {
      errorsByKey.set(`${error.projectId}\u0000${error.message}`, error);
    }
    for (const [cursorKey, cursor] of Object.entries(result.nextCursors)) {
      nextCursors[encodeMeCursorKey(cursorKey, leg)] = cursor;
    }
  }

  const sortField = sort === "created" ? "createdAt" : "updatedAt";
  const entries = [...entriesByKey.values()].sort((a, b) => {
    const delta = timestampOf(b[sortField]) - timestampOf(a[sortField]);
    return delta !== 0 ? delta : b.key.localeCompare(a.key);
  });

  return {
    viewers,
    entries,
    trackers: [...trackersByKey.values()],
    ...(scopesByKey !== undefined ? { scopes: [...scopesByKey.values()] } : {}),
    errors: [...errorsByKey.values()],
    nextCursors,
    // The client runtime marks lists it restored from storage; a merge with one is not current.
    ...(results.some(([, result]) => "saved" in result) ? { saved: true } : {}),
  };
}
