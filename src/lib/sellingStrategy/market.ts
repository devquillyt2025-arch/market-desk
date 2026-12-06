import { addDays, istDateString } from "@/lib/calculateStrategy";
import { isCommodityInstrument, type Instrument } from "@/lib/types";
import { isUpstoxGetError, upstoxData, upstoxGet } from "@/lib/upstox/api";
import { futuresExchangeFor, getIndexFutures } from "@/lib/upstox/futures";
import { getMcxContracts, isMcxError, mcxUnderlyingKeyId } from "@/lib/upstox/mcx";
import { parseCandles } from "@/lib/upstox/minuteCandles";

import { BAR_MS } from "@/lib/sellingStrategy/engine";
import type { Bar, MarketSnapshot, Quote } from "@/lib/sellingStrategy/types";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

export function numberOrNull(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function positive(value: unknown): number | null {
  const n = numberOrNull(value);
  return n !== null && n > 0 ? n : null;
}

function timestamp(value: unknown): number | null {
  const n = numberOrNull(value);
  const time = n ?? (typeof value === "string" ? Date.parse(value) : NaN);
  return Number.isFinite(time) && time > 1e12 ? time : null;
}

export function parseQuote(value: unknown): Quote | null {
  const q = record(value);
  if (typeof q.instrument_token !== "string") return null;
  const depth = record(q.depth);
  const bid = record(Array.isArray(depth.buy) ? depth.buy[0] : null);
  const ask = record(Array.isArray(depth.sell) ? depth.sell[0] : null);
  const oi = numberOrNull(q.oi), previous = numberOrNull(q.previous_oi);
  return { key: q.instrument_token, premium: positive(q.last_price), bid: positive(bid.price), ask: positive(ask.price),
    bidSize: positive(bid.quantity), askSize: positive(ask.quantity), volume: numberOrNull(q.volume),
    oi, oiChange: oi === null || previous === null ? null : oi - previous, previousClose: positive(q.prev_close_price),
    lastTrade: timestamp(q.last_trade_time), asOf: timestamp(q.timestamp) };
}

export async function underlyingKey(instrument: Instrument, expiry: string): Promise<string | null> {
  if (isCommodityInstrument(instrument)) {
    const mcx = await getMcxContracts();
    return isMcxError(mcx) ? null : mcx.underlyingKeys.get(mcxUnderlyingKeyId(instrument, expiry)) ?? null;
  }
  const futures = await getIndexFutures([futuresExchangeFor(instrument)]);
  if (isUpstoxGetError(futures)) return null;
  const suitable = [...futures.contracts].filter(([, c]) => c.instrument === instrument && c.expiry >= expiry);
  return suitable.sort(([, a], [, b]) => a.expiry.localeCompare(b.expiry))[0]?.[0] ?? null;
}

export async function marketSnapshot(token: string, instrument: Instrument, expiry: string, keys: string[]): Promise<MarketSnapshot> {
  const asOf = Date.now();
  const exchange = isCommodityInstrument(instrument) ? "MCX" : futuresExchangeFor(instrument);
  const [futureKey, status] = await Promise.all([
    underlyingKey(instrument, expiry),
    upstoxGet(token, `/v2/market/status/${exchange}`),
  ]);
  const listed = [...new Set([...keys, ...(futureKey ? [futureKey] : [])])];
  const exchangeStatus = isUpstoxGetError(status) ? null : record(upstoxData(status.body)).status;
  const quotes: Record<string, Quote> = {};
  const issues: string[] = [];
  if (!futureKey) issues.push("Underlying futures contract unavailable.");
  const session = typeof exchangeStatus === "string" ? exchangeStatus : null;
  if (!session) issues.push("Exchange status unavailable.");
  if (listed.length) {
    const response = await upstoxGet(token, `/v3/market-quote/quotes?${new URLSearchParams({ instrument_key: listed.join(",") })}`);
    if (isUpstoxGetError(response)) issues.push(response.error === "token_expired" ? "Upstox connection expired." : "Upstox market quotes unavailable.");
    else for (const value of Object.values(record(upstoxData(response.body)))) {
      const quote = parseQuote(value);
      if (quote && listed.includes(quote.key)) quotes[quote.key] = quote;
    }
    if (listed.some(key => !quotes[key])) issues.push("At least one requested quote is missing.");
  }
  return { asOf, session, quotes, futureKey, underlying: futureKey ? quotes[futureKey] ?? null : null, issues };
}

export async function marketBars(token: string, keys: string[], from: string, to: string, now: number) {
  const today = istDateString(now);
  const historyEnd = to < today ? to : addDays(today, -1);
  const series: Record<string, Bar[]> = {};
  const issues: string[] = [];
  await Promise.all(keys.map(async key => {
    const encoded = encodeURIComponent(key);
    const requests = [];
    if (from <= historyEnd) requests.push(upstoxGet(token, `/v3/historical-candle/${encoded}/minutes/5/${historyEnd}/${from}`));
    if (to === today) requests.push(upstoxGet(token, `/v3/historical-candle/intraday/${encoded}/minutes/5`));
    const results = await Promise.all(requests);
    const candles = new Map<number, Bar>();
    for (const result of results) {
      if (isUpstoxGetError(result)) {
        issues.push(result.error === "token_expired" ? "Upstox connection expired." : `Candle history partially unavailable for ${key}.`);
        continue;
      }
      for (const bar of parseCandles(result.body)) {
        if (bar.t + BAR_MS <= now) candles.set(bar.t, { time: bar.t, open: bar.o, high: bar.h, low: bar.l, close: bar.c, volume: bar.v });
      }
    }
    series[key] = [...candles.values()].sort((a, b) => a.time - b.time);
    if (!candles.size) issues.push(`No completed candles for ${key}.`);
  }));
  return { series, asOf: now, issues: [...new Set(issues)] };
}
