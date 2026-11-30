/**
 * The small price trace on a Commodities card: the contract's day so far, from the session's open to now. Pure, so the server (which
 * reduces a day of one-minute candles) and the page (which puts the live price on the end) share one definition and one set of tests.
 */

/** The most prices a trace carries: a card draws it 112px wide, so more points would only be noise - and every contract's trace is sent each minute. */
export const TRACE_POINTS = 72;

/** One contract's trace as it crosses the wire. */
export type DayTrace = {
  /** Oldest first: the session's opening price, then the close of each stretch of the session since. */
  prices: number[];
  /** Start of the first and last candle behind it (ms) - when "today" began and how fresh the trace is. */
  from: number;
  to: number;
  /** `today`: this session's candles. `last`: nothing has traded yet today (before the open, a weekend, a holiday), so it is the latest session that did. */
  session: "today" | "last";
};

type CandleLike = { t: number; o: number; c: number };

/**
 * The session as at most `max` prices: its opening price, then the last close of each of `max - 1` equal stretches of time. Equal
 * stretches (not equal counts of candles), so a bar of the trace always means the same amount of time and the line's width is the
 * session's length. A stretch with no candle in it (a halt) is skipped, which joins its neighbours with a straight line.
 */
export function traceCloses(candles: readonly CandleLike[], max: number = TRACE_POINTS): number[] {
  if (candles.length === 0) return [];
  const first = candles[0];
  if (candles.length < max) return [first.o, ...candles.map((c) => c.c)];

  const stretches = max - 1;
  const span = Math.max(candles[candles.length - 1].t - first.t, 1);
  const lastInStretch = new Map<number, number>();
  for (const c of candles) lastInStretch.set(Math.min(stretches - 1, Math.floor(((c.t - first.t) / span) * stretches)), c.c);
  return [first.o, ...[...lastInStretch.entries()].sort((a, b) => a[0] - b[0]).map(([, close]) => close)];
}

/**
 * The trace with its last price replaced by the live one, so the dot at the end is the price printed on the card even when the
 * candles behind the trace are up to a minute old. A trace with nothing to draw stays empty.
 */
export function withLivePrice(prices: readonly number[], live: number | null | undefined): number[] {
  if (prices.length === 0) return [];
  if (typeof live !== "number" || !Number.isFinite(live) || !(live > 0)) return [...prices];
  return [...prices.slice(0, -1), live];
}
