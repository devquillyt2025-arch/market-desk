/**
 * Server side of the small price traces on the Commodities cards and the Watchlist rows: each instrument's price from today's open to
 * now, read from Upstox's one-minute candles and reduced to a few dozen prices (lib/dayTrace.ts). The pages ask once a minute; what is
 * read is kept in memory for a little while (by instrument, so both pages share it), so several open tabs - or a list refreshed on a
 * timer - don't each cost Upstox a request per instrument.
 *
 * Before the first trade of a day (the morning, a weekend, a holiday) today's candles are empty, so the trace is the latest session
 * that did trade - the same one the row's price and "today" move still describe.
 */

import { isMarketOpen } from "@/lib/averaging";
import { traceCloses, type DayTrace } from "@/lib/dayTrace";
import { istDay } from "@/lib/natgasPlanner/bars";
import type { Candle } from "@/lib/natgasPlanner/types";
import { fetchIntraday, fetchMinuteHistory, isCandleError, type CandleDeps } from "@/lib/upstox/minuteCandles";

const DAY_MS = 86_400_000;
/** How far back to look for the last session that traded: a long weekend and a holiday or two. */
const LOOKBACK_DAYS = 6;
/** Pace of the requests: the planner's 450ms would make a board of twenty contracts take ten seconds to appear. */
const SPACING_MS = 150;
/** How long a read is kept: short while the market moves, long once it is shut and nothing will change. */
const LIVE_TTL_MS = 45_000;
const SHUT_TTL_MS = 10 * 60_000;

export type DayTraceError = { error: string; status: number };
export type DayTraceDeps = CandleDeps;

/** One trace to read: `id` is what the page calls it (its watchlist item key), `key` the Upstox instrument key, `commodity` which exchange hours apply (MCX, else NSE). */
export type TraceTarget = { id: string; key: string; commodity: boolean };

type Held = { at: number; trace: DayTrace | null };
const held = new Map<string, Held>();
const inflight = new Map<string, Promise<DayTrace | null | DayTraceError>>();

export function resetDayTraceFeed(): void {
  held.clear();
  inflight.clear();
}

function toTrace(candles: Candle[], session: DayTrace["session"]): DayTrace | null {
  if (candles.length === 0) return null;
  return { prices: traceCloses(candles), from: candles[0].t, to: candles[candles.length - 1].t, session };
}

/** One contract's trace, or null when it has no candles at all, or an error when the token has lapsed. Other failures read as "nothing for this one". */
async function readOne(token: string, key: string, now: number, deps: DayTraceDeps): Promise<DayTrace | null | DayTraceError> {
  const today = istDay(now);

  const intraday = await fetchIntraday(token, key, deps);
  if (isCandleError(intraday)) return intraday.error === "token_expired" ? { error: intraday.error, status: 401 } : null;
  const todays = toTrace(intraday.candles.filter((c) => istDay(c.t) === today), "today");
  if (todays) return todays;

  const to = new Date(Date.parse(`${today}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - LOOKBACK_DAYS * DAY_MS).toISOString().slice(0, 10);
  const earlier = await fetchMinuteHistory(token, key, from, to, deps);
  if (isCandleError(earlier)) return earlier.error === "token_expired" ? { error: earlier.error, status: 401 } : null;
  const lastDay = earlier.candles.at(-1) ? istDay(earlier.candles[earlier.candles.length - 1].t) : null;
  return lastDay ? toTrace(earlier.candles.filter((c) => istDay(c.t) === lastDay), "last") : null;
}

async function traceFor(token: string, key: string, commodity: boolean, now: number, deps: DayTraceDeps): Promise<DayTrace | null | DayTraceError> {
  const ttl = isMarketOpen(now, commodity ? "CRUDEOIL" : undefined) ? LIVE_TTL_MS : SHUT_TTL_MS;
  const kept = held.get(key);
  if (kept && now - kept.at < ttl) return kept.trace;
  const running = inflight.get(key);
  if (running) return running;

  const run = readOne(token, key, now, deps)
    .then((result) => {
      if (result && "error" in result) return result;
      held.set(key, { at: now, trace: result });
      return result;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, run);
  return run;
}

/**
 * The trace of every target asked for, by its `id`. A target with no candles is simply left out. Reads one at a time, so the pace holds.
 */
export async function getDayTraces(token: string, targets: readonly TraceTarget[], deps: DayTraceDeps = {}): Promise<{ traces: Record<string, DayTrace>; asOf: number } | DayTraceError> {
  const now = (deps.now ?? Date.now)();
  const paced: DayTraceDeps = { spacingMs: SPACING_MS, ...deps };
  const traces: Record<string, DayTrace> = {};
  for (const { id, key, commodity } of targets) {
    const result = await traceFor(token, key, commodity, now, paced);
    if (result && "error" in result) return result;
    if (result) traces[id] = result;
  }
  return { traces, asOf: now };
}
