import { describe, expect, it } from "vite-plus/test";

import { cacheTone, cacheWindowOf, formatRemaining } from "./cacheWindow";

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

  it("reads the hit rate as cached over input, clamped, or null without input", () => {
    const withInput = (inputTokens: number, cachedInputTokens: number) =>
      cacheWindowOf({ ...base, promptCacheTtlMs: 300_000, inputTokens, cachedInputTokens })
        ?.hitRate;
    expect(withInput(1000, 930)).toBeCloseTo(0.93);
    expect(withInput(1000, 2000)).toBe(1);
    expect(withInput(0, 0)).toBeNull();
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
