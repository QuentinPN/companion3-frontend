import { latestProviderTurnTokenUsage } from "@t3tools/client-runtime/state/context-window";
import type {
  OrchestrationV2ProviderThread,
  OrchestrationV2ProviderTurn,
  OrchestrationV2ProviderTurnTokenUsage,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";

/** The band turns amber under this much cache time left. */
const CACHE_SOON_MS = 60_000;
/** An expired cache this big gets a sidebar dot; re-writing a small one costs little. */
export const CACHE_BIG_TOKENS = 50_000;
/** OpenAI and Gemini report no cache TTL; their automatic caches last about 5 minutes idle. */
const ESTIMATED_CACHE_TTL_MS = 5 * 60_000;

export interface CacheWindow {
  readonly expiresAt: number;
  readonly ttlMs: number;
  /** Context size. */
  readonly tokens: number;
  /** Share of the last request's input read from the cache, 0-1. */
  readonly hitRate: number | null;
  /** The provider reports no TTL, so the expiry is a guess. */
  readonly estimated: boolean;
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

function hitRateOf(inputTokens: number | undefined, cachedInputTokens: number | undefined) {
  return inputTokens !== undefined && inputTokens > 0 && cachedInputTokens !== undefined
    ? Math.min(1, Math.max(0, cachedInputTokens / inputTokens))
    : null;
}

/**
 * The prompt cache a thread's latest usage report describes. The server stamps
 * `promptCacheExpiresAt` from the request time; without it the TTL counts from `updatedAt`. A report
 * without `promptCacheTtlMs` uses `estimatedTtlMs`, or yields null without one. `inputTokens`
 * include the cached ones.
 */
export function cacheWindowOf(
  usage: CacheUsage | null | undefined,
  estimatedTtlMs?: number,
): CacheWindow | null {
  if (usage === null || usage === undefined) return null;
  const estimated = usage.promptCacheTtlMs === undefined;
  const ttlMs = usage.promptCacheTtlMs ?? estimatedTtlMs;
  if (ttlMs === undefined || !(ttlMs > 0)) return null;
  const expiresAt =
    (estimated ? NaN : Date.parse(usage.promptCacheExpiresAt ?? "")) ||
    Date.parse(usage.updatedAt) + ttlMs;
  if (!Number.isFinite(expiresAt)) return null;
  return {
    expiresAt,
    ttlMs,
    tokens: Math.max(0, usage.usedTokens),
    hitRate: hitRateOf(usage.inputTokens, usage.cachedInputTokens),
    estimated,
  };
}

type CacheTurn = Pick<
  OrchestrationV2ProviderTurn,
  | "providerThreadId"
  | "ordinal"
  | "tokenUsage"
  | "turnTokenUsage"
  | "startedAt"
  | "completedAt"
  | "promptDropped"
>;
type CacheProviderThread = Pick<
  OrchestrationV2ProviderThread,
  "id" | "driver" | "contextUsage" | "updatedAt"
>;

/**
 * Antigravity (ACP) reports usage on the provider thread, not on turns. The thread's `updatedAt`
 * also moves on session metadata and status changes, so a settled turn's `completedAt`, which
 * follows its last `usage_update`, marks the last request. A running turn is refreshing the cache.
 */
function antigravityCacheWindow(
  turns: ReadonlyArray<CacheTurn>,
  thread: CacheProviderThread,
): CacheWindow | null {
  const usage = thread.contextUsage;
  if (usage == null || !(usage.usedTokens > 0)) return null;
  let latest: CacheTurn | undefined;
  let latestWithInput: CacheTurn | undefined;
  for (const turn of turns) {
    if (turn.providerThreadId !== thread.id) continue;
    if (turn.promptDropped === true) continue;
    if (turn.startedAt === null && turn.completedAt === null) continue;
    if (latest === undefined || turn.ordinal > latest.ordinal) latest = turn;
    if (
      turn.turnTokenUsage?.inputTokens !== undefined &&
      (latestWithInput === undefined || turn.ordinal > latestWithInput.ordinal)
    ) {
      latestWithInput = turn;
    }
  }
  // A thread with no delivered turns of its own carries usage handed over from another conversation.
  if (latest === undefined) return null;
  const requestAt = latest.completedAt ?? DateTime.max(latest.startedAt!, thread.updatedAt);
  const ttlMs = ESTIMATED_CACHE_TTL_MS;
  // A settled turn without turnTokenUsage shouldn't display an older turn's hit rate;
  // while a turn is still running, the previous turn's hit rate is the latest known one.
  const turnUsage =
    latest.completedAt !== null
      ? latest.turnTokenUsage?.inputTokens !== undefined
        ? latest.turnTokenUsage
        : undefined
      : latestWithInput?.turnTokenUsage;
  return {
    expiresAt: DateTime.toEpochMillis(requestAt) + ttlMs,
    ttlMs,
    tokens: usage.usedTokens,
    hitRate:
      turnUsage !== undefined
        ? hitRateOf(turnUsage.inputTokens, turnUsage.cachedInputTokens)
        : usage.lastInputTokens !== undefined
          ? hitRateOf(usage.lastInputTokens, usage.lastCachedInputTokens)
          : hitRateOf(usage.inputTokens, usage.cachedInputTokens),
    estimated: true,
  };
}

/**
 * The prompt cache of a thread's active provider thread: exact where the provider reports a TTL
 * (Claude), estimated for Codex and Antigravity, null for other providers.
 */
export function threadCacheWindow(
  turns: ReadonlyArray<CacheTurn>,
  providerThread: CacheProviderThread | null | undefined,
): CacheWindow | null {
  if (providerThread == null) return null;
  const usage = latestProviderTurnTokenUsage(turns, null, providerThread);
  if (usage !== null) {
    return cacheWindowOf(
      usage,
      providerThread.driver === "codex" ? ESTIMATED_CACHE_TTL_MS : undefined,
    );
  }
  return providerThread.driver === "antigravity"
    ? antigravityCacheWindow(turns, providerThread)
    : null;
}

export function sameCacheWindow(a: CacheWindow | null, b: CacheWindow | null) {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      a.expiresAt === b.expiresAt &&
      a.ttlMs === b.ttlMs &&
      a.tokens === b.tokens &&
      a.hitRate === b.hitRate &&
      a.estimated === b.estimated)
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
