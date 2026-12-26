import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { keptProviderTurns } from "@t3tools/client-runtime/state/context-window";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { useEffect, type ReactNode } from "react";

import { useDeadlinePassed } from "~/hooks/useDeadline";
import { useNowSecond } from "~/hooks/useNowSecond";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { formatContextWindowTokens } from "~/lib/contextWindow";
import { cn } from "~/lib/utils";
import { useQuietThreadProjection } from "~/state/entities";
import { useForkExtensionEnabled } from "../extensions";
import {
  cacheRemainingMs,
  cacheTone,
  formatRemaining,
  threadCacheWindow,
  type CacheTone,
  type CacheWindow,
} from "./cacheWindow";
import { recordCacheWindow } from "./cacheWindowStore";

const FILL_CLASS: Record<CacheTone, string> = {
  live: "bg-muted-foreground",
  soon: "bg-warning",
  expired: "bg-destructive",
};

function Band({
  tone,
  fraction,
  children,
}: {
  readonly tone: CacheTone;
  readonly fraction: number;
  readonly children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "mx-auto mb-1.5 w-full text-2xs leading-4 tabular-nums text-muted-foreground",
        tone === "expired" && "text-foreground",
      )}
    >
      <div
        className={cn(
          "mb-[3px] h-0.5 overflow-hidden rounded-xs",
          tone === "expired" ? "bg-destructive" : "bg-border",
        )}
      >
        <div className={cn("h-full", FILL_CLASS[tone])} style={{ width: `${fraction * 100}%` }} />
      </div>
      <div className="truncate px-1">{children}</div>
    </div>
  );
}

// The only part that re-renders each second, and only while the cache lives.
function LiveBand({ cache }: { readonly cache: CacheWindow }) {
  const gt = useGT();
  const formattingLocale = useFormattingLocale();
  const remainingMs = cacheRemainingMs(cache, useNowSecond());
  const tokens = formatContextWindowTokens(cache.tokens, formattingLocale);
  const time = formatRemaining(remainingMs);
  const parts = [cache.estimated ? gt`Cache ~${{ time }}` : gt`Cache ${{ time }}`];
  if (cache.hitRate !== null)
    parts.push(gt`${{ percent: Math.round(cache.hitRate * 100) }}% cached`);
  parts.push(gt`${{ tokens }} context`);
  return (
    <Band tone={cacheTone(remainingMs)} fraction={Math.min(1, remainingMs / cache.ttlMs)}>
      {parts.join(" · ")}
    </Band>
  );
}

function CacheLine({ cache }: { readonly cache: CacheWindow }) {
  const gt = useGT();
  const formattingLocale = useFormattingLocale();
  const expired = useDeadlinePassed(cache.expiresAt);
  if (!expired) return <LiveBand cache={cache} />;
  const tokens = formatContextWindowTokens(cache.tokens, formattingLocale);
  return (
    <Band tone="expired" fraction={0}>
      {cache.estimated
        ? gt`Cache likely expired. Your next message may re-write ${{ tokens }} tokens. Consider a new thread.`
        : gt`Cache expired. Your next message re-writes ${{ tokens }} tokens. Consider a new thread.`}
    </Band>
  );
}

function OpenThreadCache({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const structure = useQuietThreadProjection(threadRef);
  const projection = structure?.projection ?? null;
  // The source thread's usage is a different conversation's cache, so a fork shows nothing yet.
  const cache =
    projection === null
      ? null
      : threadCacheWindow(
          keptProviderTurns(projection),
          projection.providerThreads.find(
            (thread) => thread.id === projection.thread.activeProviderThreadId,
          ),
        );
  const key = scopedThreadKey(threadRef);

  const loaded = projection !== null;
  const { expiresAt, ttlMs, tokens, hitRate, estimated } = cache ?? {};
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes the open thread's cache window to the sidebar dots' external store
  useEffect(() => {
    if (!loaded) return;
    recordCacheWindow(
      key,
      expiresAt === undefined
        ? null
        : { expiresAt, ttlMs: ttlMs!, tokens: tokens!, hitRate: hitRate!, estimated: estimated! },
    );
  }, [key, loaded, expiresAt, ttlMs, tokens, hitRate, estimated]);

  return cache === null ? null : <CacheLine cache={cache} />;
}

/** The prompt-cache countdown (exact for Claude, estimated for Codex and Antigravity) above the composer of the open thread. */
export function CacheTimerBand({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  return useForkExtensionEnabled("cache-timer") ? <OpenThreadCache threadRef={threadRef} /> : null;
}
