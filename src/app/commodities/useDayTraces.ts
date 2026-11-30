"use client";

import { useEffect, useState } from "react";

import type { DayTrace } from "@/lib/dayTrace";
import { fetchDayTraces } from "@/lib/upstox/client";
import type { WatchlistItem } from "@/lib/watchlist";

/** The server keeps what it read for 45 seconds while the market is open, so asking more often would only get the same answer. */
const REFRESH_MS = 60_000;

/**
 * Each instrument's price from the session's open to now, by watchlist item key - for the small trace on a Commodities card or a
 * Watchlist row. Read when the page opens (so a refresh draws the whole day, not a trace that starts again) and once a minute after,
 * while the tab is on screen. A failed read keeps what is already drawn; a page's own live ticks can cover an instrument that has
 * nothing here yet. `items` null (or `enabled` false) reads nothing - the Watchlist's other tab, say.
 */
export function useDayTraces(items: readonly Pick<WatchlistItem, "itemKey" | "kind" | "symbol">[] | null, enabled: boolean): Readonly<Record<string, DayTrace>> {
  const [traces, setTraces] = useState<Record<string, DayTrace>>({});
  // Which instruments are asked for is what matters - not their order, and not a fresh array every render.
  const listKey = items && items.length > 0 ? JSON.stringify(items.map(({ kind, itemKey, symbol }) => [kind, itemKey, symbol]).sort((a, b) => a[1].localeCompare(b[1]))) : "";

  useEffect(() => {
    if (!enabled || !listKey) return;
    const wanted = (JSON.parse(listKey) as [WatchlistItem["kind"], string, string][]).map(([kind, itemKey, symbol]) => ({ kind, itemKey, symbol }));
    let cancelled = false;
    let inFlight = false;

    async function load() {
      if (inFlight || document.hidden) return;
      inFlight = true;
      const result = await fetchDayTraces(wanted);
      inFlight = false;
      if (cancelled || "error" in result) return;
      setTraces((prev) => ({ ...prev, ...result.traces }));
    }
    const onVisible = () => void load();

    void load();
    const interval = setInterval(() => void load(), REFRESH_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, listKey]);

  return traces;
}
