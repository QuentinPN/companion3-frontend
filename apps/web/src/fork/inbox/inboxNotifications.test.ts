import { EnvironmentId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import { makeThreadFixture } from "../../test-fixtures";
import {
  appendHistoryEvents,
  captureThreadTransitionSnapshot,
  deriveInboxHistory,
  deriveLiveInboxNotifications,
  detectThreadTransitionEvents,
  type InboxActivityState,
} from "./inboxNotifications";
import { DEFAULT_INBOX_NOTIFICATIONS_PREF } from "./inboxNotificationsPref";

const ENV = EnvironmentId.make("env-1");
const NOW = Date.parse("2026-12-21T14:00:00.000Z");
const EMPTY_ACTIVITY: InboxActivityState = { dismissed: {}, history: [] };

describe("inboxNotifications", () => {
  it("derives unseen completed, failed, limited, PR issue, and guest notifications", () => {
    const doneThread = makeThreadFixture({
      id: ThreadId.make("done-1"),
      environmentId: ENV,
      title: "Finished task",
      latestRun: {
        runId: RunId.make("run-1"),
        status: "completed",
        requestedAt: "2026-12-21T13:50:00.000Z",
        startedAt: "2026-12-21T13:50:05.000Z",
        completedAt: "2026-12-21T13:55:00.000Z",
        assistantMessageId: null,
      },
    });
    const failedThread = makeThreadFixture({
      id: ThreadId.make("fail-1"),
      environmentId: ENV,
      title: "Broken task",
      runtime: {
        status: "failed",
        activeRunId: null,
        providerInstanceId: doneThread.providerInstanceId,
        providerName: null,
        lastError: "Provider crashed",
        updatedAt: "2026-12-21T13:56:00.000Z",
      },
    });
    const prThread = makeThreadFixture({
      id: ThreadId.make("pr-1"),
      environmentId: ENV,
      title: "PR thread",
      pullRequests: [
        {
          host: "github.com",
          number: 42,
          repository: "owner/repo",
          url: "https://github.com/owner/repo/pull/42",
          source: "created",
          linkedAt: "2026-12-21T13:50:00.000Z",
          stack: null,
          snapshot: {
            state: "open",
            title: "Fix things",
            headBranch: "feat/fix",
            baseBranch: "main",
            isDraft: false,
            checksState: "failing",
            mergeability: "conflicting",
            reviewDecision: "changes-requested",
            updatedAt: "2026-12-21T13:57:00.000Z",
            syncedAt: "2026-12-21T13:57:00.000Z",
          },
        },
      ],
    });
    const guestThread = makeThreadFixture({
      id: ThreadId.make("guest-1"),
      environmentId: ENV,
      title: "Shared thread",
      pendingGuestMessageCount: 2,
      updatedAt: "2026-12-21T13:58:00.000Z",
    });

    const items = deriveLiveInboxNotifications({
      shells: [doneThread, failedThread, prThread, guestThread],
      lastVisitedAtOf: () => "2026-12-21T13:00:00.000Z",
      activity: EMPTY_ACTIVITY,
      pref: DEFAULT_INBOX_NOTIFICATIONS_PREF,
      now: NOW,
    });

    expect(items.map((item) => item.kind)).toEqual([
      "guest",
      "pr-conflict",
      "pr-checks-failed",
      "pr-changes-requested",
      "failed",
      "completed",
    ]);
    expect(items.find((item) => item.kind === "failed")?.detail).toBe("Provider crashed");
  });

  it("skips completed notifications for threads already awaiting a decision and respects prefs & dismiss", () => {
    const decisionThread = makeThreadFixture({
      id: ThreadId.make("decision-1"),
      environmentId: ENV,
      hasActionableProposedPlan: true,
      latestRun: {
        runId: RunId.make("run-2"),
        status: "completed",
        requestedAt: "2026-12-21T13:50:00.000Z",
        startedAt: "2026-12-21T13:50:05.000Z",
        completedAt: "2026-12-21T13:55:00.000Z",
        assistantMessageId: null,
      },
    });
    const doneThread = makeThreadFixture({
      id: ThreadId.make("done-2"),
      environmentId: ENV,
      latestRun: {
        runId: RunId.make("run-3"),
        status: "completed",
        requestedAt: "2026-12-21T13:50:00.000Z",
        startedAt: "2026-12-21T13:50:05.000Z",
        completedAt: "2026-12-21T13:55:00.000Z",
        assistantMessageId: null,
      },
    });

    const withoutDismiss = deriveLiveInboxNotifications({
      shells: [decisionThread, doneThread],
      lastVisitedAtOf: () => "2026-12-21T13:00:00.000Z",
      activity: EMPTY_ACTIVITY,
      pref: DEFAULT_INBOX_NOTIFICATIONS_PREF,
      now: NOW,
    });
    expect(withoutDismiss).toHaveLength(1);
    expect(withoutDismiss[0]?.threadId).toBe(doneThread.id);

    const dismissed = deriveLiveInboxNotifications({
      shells: [doneThread],
      lastVisitedAtOf: () => "2026-12-21T13:00:00.000Z",
      activity: { dismissed: { [withoutDismiss[0]!.key]: NOW }, history: [] },
      pref: DEFAULT_INBOX_NOTIFICATIONS_PREF,
      now: NOW,
    });
    expect(dismissed).toHaveLength(0);

    const disabledPref = deriveLiveInboxNotifications({
      shells: [doneThread],
      lastVisitedAtOf: () => "2026-12-21T13:00:00.000Z",
      activity: EMPTY_ACTIVITY,
      pref: { ...DEFAULT_INBOX_NOTIFICATIONS_PREF, completed: false },
      now: NOW,
    });
    expect(disabledPref).toHaveLength(0);
  });

  it("detects PR positive transitions and surfaces them live until dismissed, then in history", () => {
    const before = makeThreadFixture({
      id: ThreadId.make("pr-2"),
      environmentId: ENV,
      title: "Feature PR",
      pullRequests: [
        {
          host: "github.com",
          number: 99,
          repository: "owner/repo",
          url: "https://github.com/owner/repo/pull/99",
          source: "created",
          linkedAt: "2026-12-21T13:50:00.000Z",
          stack: null,
          snapshot: {
            state: "open",
            title: "Feature PR",
            headBranch: "feat/pr",
            baseBranch: "main",
            isDraft: false,
            checksState: "pending",
            mergeability: "mergeable",
            reviewDecision: null,
            updatedAt: "2026-12-21T13:50:00.000Z",
            syncedAt: "2026-12-21T13:50:00.000Z",
          },
        },
      ],
    });
    const after = makeThreadFixture({
      ...before,
      pullRequests: [
        {
          host: "github.com",
          number: 99,
          repository: "owner/repo",
          url: "https://github.com/owner/repo/pull/99",
          source: "created",
          linkedAt: "2026-12-21T13:50:00.000Z",
          stack: null,
          snapshot: {
            state: "open",
            title: "Feature PR",
            headBranch: "feat/pr",
            baseBranch: "main",
            isDraft: false,
            checksState: "passing",
            mergeability: "mergeable",
            reviewDecision: "approved",
            updatedAt: "2026-12-21T13:59:00.000Z",
            syncedAt: "2026-12-21T13:59:00.000Z",
          },
        },
      ],
    });

    const events = detectThreadTransitionEvents(
      captureThreadTransitionSnapshot(before),
      after,
      NOW,
    );
    expect(events.map((event) => event.kind)).toEqual(["pr-checks-passed", "pr-approved"]);

    const activity = appendHistoryEvents(EMPTY_ACTIVITY, events, NOW);
    const live = deriveLiveInboxNotifications({
      shells: [after],
      lastVisitedAtOf: () => undefined,
      activity,
      pref: DEFAULT_INBOX_NOTIFICATIONS_PREF,
      now: NOW,
    });
    expect(live.map((item) => item.kind)).toEqual(["pr-checks-passed", "pr-approved"]);

    const dismissedActivity: InboxActivityState = {
      ...activity,
      dismissed: { [live[0]!.key]: NOW },
    };
    const afterDismissLive = deriveLiveInboxNotifications({
      shells: [after],
      lastVisitedAtOf: () => undefined,
      activity: dismissedActivity,
      pref: DEFAULT_INBOX_NOTIFICATIONS_PREF,
      now: NOW,
    });
    const history = deriveInboxHistory({
      activity: dismissedActivity,
      liveKeys: new Set(afterDismissLive.map((item) => item.key)),
      now: NOW,
    });
    expect(afterDismissLive).toHaveLength(1);
    expect(history).toHaveLength(1);
    expect(history[0]?.key).toBe(live[0]!.key);
  });
});
