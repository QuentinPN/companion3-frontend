import type { OrchestrationV2ProviderTurnTokenUsage } from "@t3tools/contracts";

/** The band turns amber under this much cache time left. */
const CACHE_SOON_MS = 60_000;
/** An expired cache this big gets a sidebar dot; re-writing a small one costs little. */
export const CACHE_BIG_TOKENS = 50_000;

export interface CacheWindow {
  readonly expiresAt: number;
  readonly ttlMs: number;
  /** Context size. */
  readonly tokens: number;
  /** Share of the last request's input read from the cache, 0-1. */
  readonly hitRate: number | null;
}

export type CacheTone = "live" | "soon" | "expired";

type CacheUsage = Pick<
  OrchestrationV2ProviderTurnTokenUsage,
  | "usedTokens"
  | "inputTokens"
  | "cachedInputTokens"
  | "promptCacheTtlMs"
  | "promptCacheExpiresAt"
  | "updatedAt"
>;

/**
 * The prompt cache a thread's latest usage report describes, or null when the provider reports no
 * TTL. The server stamps `promptCacheExpiresAt` from the request time; without it the TTL counts
 * from `updatedAt`. `inputTokens` include the cached ones.
 */
export function cacheWindowOf(usage: CacheUsage | null | undefined): CacheWindow | null {
  const ttlMs = usage?.promptCacheTtlMs;
  if (usage === null || usage === undefined || ttlMs === undefined || !(ttlMs > 0)) return null;
  const expiresAt =
    Date.parse(usage.promptCacheExpiresAt ?? "") || Date.parse(usage.updatedAt) + ttlMs;
  if (!Number.isFinite(expiresAt)) return null;
  const { inputTokens, cachedInputTokens } = usage;
  return {
    expiresAt,
    ttlMs,
    tokens: Math.max(0, usage.usedTokens),
    hitRate:
      inputTokens !== undefined && inputTokens > 0 && cachedInputTokens !== undefined
        ? Math.min(1, Math.max(0, cachedInputTokens / inputTokens))
        : null,
  };
}

export function sameCacheWindow(a: CacheWindow | null, b: CacheWindow | null) {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      a.expiresAt === b.expiresAt &&
      a.ttlMs === b.ttlMs &&
      a.tokens === b.tokens &&
      a.hitRate === b.hitRate)
  );
}

export function cacheRemainingMs(cache: CacheWindow, now: number) {
  return Math.max(0, cache.expiresAt - now);
}

export function cacheTone(remainingMs: number): CacheTone {
  return remainingMs === 0 ? "expired" : remainingMs < CACHE_SOON_MS ? "soon" : "live";
}

/** m:ss, rounded up so the last second reads 0:01, not 0:00. */
export function formatRemaining(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
