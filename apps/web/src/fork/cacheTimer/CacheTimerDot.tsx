import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";

import { useDeadlinePassed } from "~/hooks/useDeadline";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { formatContextWindowTokens } from "~/lib/contextWindow";
import { cn } from "~/lib/utils";
import { useForkExtensionEnabled } from "../extensions";
import {
  CACHE_BIG_TOKENS,
  cacheRemainingMs,
  formatRemaining,
  type CacheWindow,
} from "./cacheWindow";
import { useCacheWindow } from "./cacheWindowStore";

function Dot({ cache }: { readonly cache: CacheWindow }) {
  const gt = useGT();
  const formattingLocale = useFormattingLocale();
  const enabled = useForkExtensionEnabled("cache-timer");
  // One timer, at the expiry; none while the extension is off.
  const expired = useDeadlinePassed(enabled ? cache.expiresAt : null);
  if (!enabled || (expired && cache.tokens < CACHE_BIG_TOKENS)) return null;

  const tokens = formatContextWindowTokens(cache.tokens, formattingLocale);
  // The time left is read on hover, so the dot itself never re-renders for it.
  const titleNow = () => {
    if (expired) {
      return cache.estimated
        ? gt`Cache likely expired · ${{ tokens }} to re-write`
        : gt`Cache expired · ${{ tokens }} to re-write`;
    }
    const time = formatRemaining(cacheRemainingMs(cache, Date.now()));
    return cache.estimated
      ? gt`Cache ~${{ time }} left · ${{ tokens }} context`
      : gt`Cache ${{ time }} left · ${{ tokens }} context`;
  };
  const refreshTitle = (element: HTMLElement) => {
    element.title = titleNow();
  };

  return (
    <span
      role="img"
      aria-label={
        expired
          ? cache.estimated
            ? gt`Prompt cache likely expired`
            : gt`Prompt cache expired`
          : gt`Prompt cache live`
      }
      onPointerEnter={(event) => refreshTitle(event.currentTarget)}
      className={cn(
        "size-1.5 shrink-0 self-center rounded-full",
        expired ? "bg-warning" : "bg-success",
      )}
    />
  );
}

/** A dot before a sidebar thread's time: green while its prompt cache lives, amber once a big one expired. */
export function CacheTimerDot({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const cache = useCacheWindow(scopedThreadKey(threadRef));
  return cache === null ? null : <Dot cache={cache} />;
}
