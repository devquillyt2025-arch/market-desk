/**
 * Keeps Live Portfolio in step with the Upstox account: fetches the open
 * positions on an interval (Upstox itself only refreshes them about once a
 * minute) and writes any difference to live_portfolio_entries, which the page
 * then reads like any other table — Realtime brings the change back. Like
 * useLivePricing, an expired token stops the scheduled retries until a manual
 * sync.
 */

import { useEffect, useRef, useState } from "react";

import { CommodityStorageMissingError } from "@/lib/commodityStorage";
import { istDateString } from "@/lib/calculateStrategy";
import { syncLivePortfolioWithUpstox } from "@/lib/livePortfolioEntriesStore";
import { fetchPositions } from "@/lib/upstox/client";
import { isUpstoxPositionsError, type UpstoxPosition } from "@/lib/upstox/types";

const DEFAULT_POLL_MS = 60000;

export type UpstoxPositionsState = {
  /** The latest positions Upstox reported, squared-off-today ones included — null until the first successful sync. */
  positions: UpstoxPosition[] | null;
  /** Upstox positions left out for being in something other than the tracked options (three indices; MCX crude oil and gold). */
  otherCount: number;
  syncedAt: number | null;
  tokenExpired: boolean;
  offline: boolean;
  /** Any other failure (Upstox erroring, the write to the table failing), worded for display. */
  error: string | null;
  manualSyncing: boolean;
  syncNow: () => Promise<void>;
};

export function useUpstoxPositions(pollMs = DEFAULT_POLL_MS, enabled = true): UpstoxPositionsState {
  const [positions, setPositions] = useState<UpstoxPosition[] | null>(null);
  const [otherCount, setOtherCount] = useState(0);
  const [syncedAt, setSyncedAt] = useState<number | null>(null);
  const [tokenExpired, setTokenExpired] = useState(false);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manualSyncing, setManualSyncing] = useState(false);
  // Read by the interval synchronously — same reason as useLivePricing's tokenExpiredRef.
  const tokenExpiredRef = useRef(false);
  // Lets the manual sync call the effect's own sync function, same as useLivePricing's pollOnceRef.
  const syncOnceRef = useRef<(force?: boolean) => Promise<void>>(async () => {});

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let inFlight: Promise<void> | null = null;

    async function sync() {
      const result = await fetchPositions();
      if (cancelled) return;
      if (isUpstoxPositionsError(result)) {
        tokenExpiredRef.current = result.error === "token_expired";
        setTokenExpired(result.error === "token_expired");
        setOffline(result.error === "network_error");
        setError(result.error === "token_expired" || result.error === "network_error" ? null : result.error);
        return;
      }
      tokenExpiredRef.current = false;
      setTokenExpired(false);
      setOffline(false);

      const now = Date.now();
      let saveError: string | null = null;
      try {
        await syncLivePortfolioWithUpstox(result.positions, istDateString(now));
      } catch (e) {
        saveError = e instanceof CommodityStorageMissingError ? e.message : "Couldn't save the synced positions.";
      }
      if (cancelled) return;
      setError(saveError);
      setPositions(result.positions);
      setOtherCount(result.otherCount);
      if (saveError === null) setSyncedAt(now);
    }

    async function syncOnce(force = false) {
      if (cancelled || (!force && (tokenExpiredRef.current || document.hidden))) return;
      inFlight ??= sync().finally(() => { inFlight = null; });
      await inFlight;
    }

    syncOnceRef.current = syncOnce;
    const poll = () => void syncOnce();
    poll();
    const interval = setInterval(poll, pollMs);
    document.addEventListener("visibilitychange", poll);
    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [enabled, pollMs]);

  async function syncNow() {
    setManualSyncing(true);
    try {
      await syncOnceRef.current(true);
    } finally {
      setManualSyncing(false);
    }
  }

  return { positions, otherCount, syncedAt, tokenExpired, offline, error, manualSyncing, syncNow };
}
