import type { ProviderThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ProviderThread } from "@t3tools/contracts/orchestrationV2";
import type { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import type { ThreadTokenUsageSnapshot, TurnTokenUsage } from "@t3tools/contracts/providerRuntime";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  cacheTone,
  cacheWindowOf,
  formatRemaining,
  sameCacheWindow,
  threadCacheWindow,
} from "./cacheWindow";

const base = { usedTokens: 142_000, updatedAt: "2026-12-03T10:00:00.000Z" };

describe("cacheWindowOf", () => {
  it("prefers the server's expiry over updatedAt plus the TTL", () => {
    const cache = cacheWindowOf({
      ...base,
      promptCacheTtlMs: 300_000,
      promptCacheExpiresAt: "2026-12-03T10:03:00.000Z",
    });
    expect(cache?.expiresAt).toBe(Date.parse("2026-12-03T10:03:00.000Z"));
  });

  it("counts the TTL from updatedAt without a server expiry", () => {
    expect(cacheWindowOf({ ...base, promptCacheTtlMs: 300_000 })?.expiresAt).toBe(
      Date.parse("2026-12-03T10:05:00.000Z"),
    );
  });

  it("is null for a provider that reports no TTL", () => {
    expect(cacheWindowOf(base)).toBeNull();
  });

  it("estimates from updatedAt with a fallback TTL, ignoring any server expiry", () => {
    const cache = cacheWindowOf(
      { ...base, promptCacheExpiresAt: "2026-12-03T10:03:00.000Z" },
      300_000,
    );
    expect(cache).toMatchObject({
      expiresAt: Date.parse("2026-12-03T10:05:00.000Z"),
      ttlMs: 300_000,
      estimated: true,
    });
    expect(cacheWindowOf({ ...base, promptCacheTtlMs: 3_600_000 }, 300_000)).toMatchObject({
      ttlMs: 3_600_000,
      estimated: false,
    });
  });

  it("reads the hit rate as cached over input, clamped, or null without input", () => {
    const withInput = (inputTokens: number, cachedInputTokens: number) =>
      cacheWindowOf({ ...base, promptCacheTtlMs: 300_000, inputTokens, cachedInputTokens })
        ?.hitRate;
    expect(withInput(1000, 930)).toBeCloseTo(0.93);
    expect(withInput(1000, 2000)).toBe(1);
    expect(withInput(0, 0)).toBeNull();
  });
});

const threadId = "pt-active" as ProviderThreadId;
const at = (iso: string) => DateTime.makeUnsafe(iso);

const providerThread = (
  driver: string,
  overrides: {
    readonly contextUsage?: ThreadTokenUsageSnapshot | null;
    readonly updatedAt?: string;
  } = {},
): Pick<OrchestrationV2ProviderThread, "id" | "driver" | "contextUsage" | "updatedAt"> => ({
  id: threadId,
  driver: driver as ProviderDriverKind,
  contextUsage: overrides.contextUsage ?? null,
  updatedAt: at(overrides.updatedAt ?? "2026-12-03T10:30:00.000Z"),
});

type Turn = Parameters<typeof threadCacheWindow>[0][number];
const turn = (
  ordinal: number,
  overrides: Partial<Omit<Turn, "startedAt" | "completedAt">> & {
    readonly startedAt?: string | null;
    readonly completedAt?: string | null;
  } = {},
): Turn => {
  const { startedAt, completedAt, ...rest } = overrides;
  return {
    providerThreadId: threadId,
    ordinal,
    startedAt: startedAt === null ? null : at(startedAt ?? "2026-12-03T09:59:00.000Z"),
    completedAt: completedAt == null ? null : at(completedAt),
    ...rest,
  } as Turn;
};

const turnUsage = (inputTokens: number, cachedInputTokens: number): TurnTokenUsage => ({
  usageScope: "main_agent",
  usageStatus: "complete",
  hasSubagents: false,
  inputTokens,
  outputTokens: 100,
  cachedInputTokens,
});

describe("threadCacheWindow", () => {
  it("keeps Claude's exact TTL and server expiry", () => {
    const cache = threadCacheWindow(
      [
        turn(1, {
          tokenUsage: {
            ...base,
            promptCacheTtlMs: 3_600_000,
            promptCacheExpiresAt: "2026-12-03T11:00:00.000Z",
          },
        }),
      ],
      providerThread("claudeAgent"),
    );
    expect(cache).toEqual({
      expiresAt: Date.parse("2026-12-03T11:00:00.000Z"),
      ttlMs: 3_600_000,
      tokens: 142_000,
      hitRate: null,
      estimated: false,
    });
  });

  it("shows nothing for Claude usage without a TTL", () => {
    expect(
      threadCacheWindow([turn(1, { tokenUsage: base })], providerThread("claudeAgent")),
    ).toBeNull();
  });

  it("estimates Codex's cache as 5 minutes from the latest report", () => {
    const cache = threadCacheWindow(
      [
        turn(1, { tokenUsage: { ...base, updatedAt: "2026-12-03T09:00:00.000Z" } }),
        turn(2, { tokenUsage: { ...base, inputTokens: 1000, cachedInputTokens: 800 } }),
      ],
      providerThread("codex"),
    );
    expect(cache).toEqual({
      expiresAt: Date.parse("2026-12-03T10:05:00.000Z"),
      ttlMs: 300_000,
      tokens: 142_000,
      hitRate: 0.8,
      estimated: true,
    });
  });

  it("estimates Antigravity's cache from the last settled turn, not the thread's updatedAt", () => {
    const cache = threadCacheWindow(
      [
        turn(1, { completedAt: "2026-12-03T09:00:00.000Z", turnTokenUsage: turnUsage(1000, 0) }),
        turn(2, { completedAt: "2026-12-03T10:00:00.000Z", turnTokenUsage: turnUsage(2000, 1500) }),
      ],
      providerThread("antigravity", {
        contextUsage: { usedTokens: 90_000, lastInputTokens: 1000, lastCachedInputTokens: 100 },
      }),
    );
    expect(cache).toEqual({
      expiresAt: Date.parse("2026-12-03T10:05:00.000Z"),
      ttlMs: 300_000,
      tokens: 90_000,
      hitRate: 0.75,
      estimated: true,
    });
  });

  it("reads Antigravity's hit rate from the context usage without turn usage", () => {
    const thread = (contextUsage: ThreadTokenUsageSnapshot) =>
      threadCacheWindow(
        [turn(1, { completedAt: "2026-12-03T10:00:00.000Z" })],
        providerThread("antigravity", { contextUsage }),
      )?.hitRate;
    expect(
      thread({
        usedTokens: 90_000,
        lastInputTokens: 1000,
        lastCachedInputTokens: 250,
        inputTokens: 1000,
        cachedInputTokens: 900,
      }),
    ).toBe(0.25);
    expect(thread({ usedTokens: 90_000, inputTokens: 1000, cachedInputTokens: 900 })).toBe(0.9);
    expect(thread({ usedTokens: 90_000 })).toBeNull();
  });

  it("counts a running Antigravity turn from its latest activity", () => {
    const expiresAt = (updatedAt: string) =>
      threadCacheWindow(
        [
          turn(1, { completedAt: "2026-12-03T09:00:00.000Z" }),
          turn(2, { startedAt: "2026-12-03T10:00:00.000Z" }),
        ],
        providerThread("antigravity", { contextUsage: { usedTokens: 90_000 }, updatedAt }),
      )?.expiresAt;
    expect(expiresAt("2026-12-03T10:02:00.000Z")).toBe(Date.parse("2026-12-03T10:07:00.000Z"));
    expect(expiresAt("2026-12-03T09:30:00.000Z")).toBe(Date.parse("2026-12-03T10:05:00.000Z"));
  });

  it("shows nothing for Antigravity without context usage or turns of its own", () => {
    const settled = [turn(1, { completedAt: "2026-12-03T10:00:00.000Z" })];
    expect(threadCacheWindow(settled, providerThread("antigravity"))).toBeNull();
    expect(
      threadCacheWindow(
        settled,
        providerThread("antigravity", { contextUsage: { usedTokens: 0 } }),
      ),
    ).toBeNull();
    expect(
      threadCacheWindow(
        [{ ...settled[0]!, providerThreadId: "pt-source" as ProviderThreadId }],
        providerThread("antigravity", { contextUsage: { usedTokens: 90_000 } }),
      ),
    ).toBeNull();
  });

  it("shows nothing for other providers or without a provider thread", () => {
    const turns = [
      turn(1, {
        tokenUsage: { ...base, promptCacheTtlMs: 300_000 },
        completedAt: "2026-12-03T10:00:00.000Z",
      }),
    ];
    expect(
      threadCacheWindow(
        [turn(1, { tokenUsage: base, completedAt: "2026-12-03T10:00:00.000Z" })],
        providerThread("opencode"),
      ),
    ).toBeNull();
    expect(threadCacheWindow(turns, undefined)).toBeNull();
    expect(threadCacheWindow([], providerThread("codex"))).toBeNull();
  });

  it("ignores retired provider threads after a provider switch", () => {
    const retiredClaudeTurn = turn(1, {
      providerThreadId: "pt-retired-claude" as ProviderThreadId,
      tokenUsage: {
        ...base,
        promptCacheTtlMs: 3_600_000,
        promptCacheExpiresAt: "2026-12-03T11:00:00.000Z",
      },
      completedAt: "2026-12-03T10:00:00.000Z",
    });
    expect(threadCacheWindow([retiredClaudeTurn], providerThread("codex"))).toBeNull();
    expect(
      threadCacheWindow(
        [retiredClaudeTurn],
        providerThread("antigravity", { contextUsage: { usedTokens: 90_000 } }),
      ),
    ).toBeNull();
  });

  it("ignores dropped and pending Antigravity turns, handles out-of-order ordinals, and avoids stale hit rates", () => {
    const settled = [
      turn(2, { completedAt: "2026-12-03T10:00:00.000Z", turnTokenUsage: turnUsage(1000, 800) }),
      turn(1, { completedAt: "2026-12-03T09:00:00.000Z", turnTokenUsage: turnUsage(1000, 100) }),
      turn(3, {
        completedAt: "2026-12-03T10:20:00.000Z",
        promptDropped: true,
      }),
      turn(4, { startedAt: null, completedAt: null }),
    ];
    expect(
      threadCacheWindow(
        settled,
        providerThread("antigravity", {
          contextUsage: { usedTokens: 90_000 },
          updatedAt: "2026-12-03T10:30:00.000Z",
        }),
      ),
    ).toEqual({
      expiresAt: Date.parse("2026-12-03T10:05:00.000Z"),
      ttlMs: 300_000,
      tokens: 90_000,
      hitRate: 0.8,
      estimated: true,
    });

    // A settled turn without turnTokenUsage falls back to contextUsage, not an older turn's hitRate.
    expect(
      threadCacheWindow(
        [
          turn(1, {
            completedAt: "2026-12-03T09:00:00.000Z",
            turnTokenUsage: turnUsage(1000, 900),
          }),
          turn(2, { completedAt: "2026-12-03T10:00:00.000Z" }),
        ],
        providerThread("antigravity", { contextUsage: { usedTokens: 90_000 } }),
      )?.hitRate,
    ).toBeNull();
  });
});

describe("sameCacheWindow", () => {
  it("distinguishes estimated from exact windows", () => {
    const exact = {
      expiresAt: 1000,
      ttlMs: 300_000,
      tokens: 90_000,
      hitRate: 0.5,
      estimated: false,
    };
    expect(sameCacheWindow(exact, { ...exact })).toBe(true);
    expect(sameCacheWindow(exact, { ...exact, estimated: true })).toBe(false);
  });
});

describe("cacheTone", () => {
  it("is soon under a minute left and expired at zero", () => {
    expect([cacheTone(60_000), cacheTone(59_999), cacheTone(0)]).toEqual([
      "live",
      "soon",
      "expired",
    ]);
  });
});

describe("formatRemaining", () => {
  it("rounds up so the last second reads 0:01", () => {
    expect([formatRemaining(247_000), formatRemaining(300), formatRemaining(60_000)]).toEqual([
      "4:07",
      "0:01",
      "1:00",
    ]);
  });
});
