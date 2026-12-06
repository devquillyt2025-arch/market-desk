"use client";

import { useEffect, useMemo, useState } from "react";

import { normalizeIv } from "@/lib/calculateRisk";
import { addDays, istDateString } from "@/lib/calculateStrategy";
import { contractId, type Bar, type Contract, type Funds, type Journal, type MarketSnapshot, type Option, type Quote } from "@/lib/sellingStrategy/types";
import { DEFAULT_LOT_SIZES, isCommodityInstrument, ORDER_QUANTITY_PER_LOT, type Instrument } from "@/lib/types";
import { fetchExpiries, fetchMargin, fetchOptionChain, fetchPositions } from "@/lib/upstox/client";
import type { UpstoxMarginInstrumentRequest, UpstoxOptionChainStrike, UpstoxOptionChainSuccess, UpstoxPosition, UpstoxPositionsSuccess } from "@/lib/upstox/types";

type Result<T> = { key: string; data: T | null; error: string | null; at: number };
export type Candles = { series: Record<string, Bar[]>; issues: string[]; asOf: number };

function useResource<T>(key: string, loader: (key: string, signal: AbortSignal) => Promise<T>, period = 0, refresh = 0) {
  const [result, setResult] = useState<Result<T> | null>(null);
  useEffect(() => {
    if (!key) return;
    const control = new AbortController();
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      if (inFlight || control.signal.aborted || (period > 0 && document.hidden)) return;
      inFlight = true;
      try {
        const data = await loader(key, control.signal);
        if (!control.signal.aborted) setResult({ key, data, error: null, at: Date.now() });
      } catch (error) {
        if (!control.signal.aborted) setResult({ key, data: null, error: error instanceof Error ? error.message : "Data unavailable.", at: Date.now() });
      } finally {
        inFlight = false;
        if (period && !control.signal.aborted && !document.hidden) timer = setTimeout(load, period);
      }
    };
    const onVisibility = () => {
      clearTimeout(timer);
      if (!document.hidden) void load();
    };
    void load();
    if (period) document.addEventListener("visibilitychange", onVisibility);
    return () => {
      control.abort();
      clearTimeout(timer);
      if (period) document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [key, loader, period, refresh]);
  return result?.key === key ? result : { key, data: null, error: null, at: 0 };
}

function unwrap<T>(result: T | { error: string }): T {
  if (result && typeof result === "object" && "error" in result) {
    const error = String(result.error);
    throw new Error(error === "token_expired" ? "Connect or refresh Upstox to continue." : error);
  }
  return result;
}

export async function strategyRead<T>(query: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`/api/selling-strategy?${query}`, { cache: "no-store", signal });
  const body = await res.json() as T | { error: string };
  if (!res.ok) throw new Error((body as { error?: string }).error ?? "Upstox data request failed.");
  return unwrap(body);
}

const readExpiries = async (key: string) => unwrap(await fetchExpiries(key as Instrument)).expiries;
const readChain = async (key: string) => {
  const [instrument, expiry, ...strikes] = key.split("|");
  return unwrap<UpstoxOptionChainSuccess>(await fetchOptionChain(instrument as Instrument, expiry, strikes.map(Number))).data;
};
const positionsRead = async () => unwrap<UpstoxPositionsSuccess>(await fetchPositions());
const journalRead = (key: string, signal: AbortSignal) => strategyRead<Journal>(key, signal);
const quotesRead = (key: string, signal: AbortSignal) => strategyRead<MarketSnapshot>(key, signal);
const candlesRead = (key: string, signal: AbortSignal) => strategyRead<Candles>(key, signal);
const marginsRead = async (key: string) => unwrap(await fetchMargin(JSON.parse(key) as UpstoxMarginInstrumentRequest[])).finalMargin;
async function otherChainsRead(key: string) {
  const groups = key.split(",");
  const result = await Promise.allSettled(groups.map(readChain));
  return Object.fromEntries(result.flatMap((r, i) => r.status === "fulfilled" ? [[groups[i].split("|").slice(0, 2).join("|"), r.value]] : []));
}

function finite(n: number | undefined, positive = false) {
  return typeof n === "number" && Number.isFinite(n) && (!positive || n > 0) ? n : null;
}

export function chainOptions(rows: UpstoxOptionChainStrike[], instrument: Instrument, expiry: string) {
  return rows.flatMap(row => {
    if (!row.strike_price) return [];
    const strike = row.strike_price;
    return (["CE", "PE"] as const).flatMap(type => {
      const value = type === "CE" ? row.call_options : row.put_options;
      if (!value?.instrument_key) return [];
      const g = value.option_greeks;
      const validIv = finite(g?.iv, true);
      const iv = validIv === null ? null : normalizeIv(validIv);
      const quote: Quote = { key: value.instrument_key, premium: finite(value.market_data?.ltp, true),
        volume: finite(value.market_data?.volume), oi: finite(value.market_data?.oi), oiChange: null,
        bid: null, ask: null, bidSize: null, askSize: null, lastTrade: null, asOf: null,
        previousClose: finite(value.market_data?.close_price, true) };
      return [{ instrument, expiry, strike, type, quote, iv, underlyingKey: row.underlying_key, delta: iv === null ? null : finite(g?.delta),
        gamma: iv === null ? null : finite(g?.gamma), theta: iv === null ? null : finite(g?.theta),
        vega: iv === null ? null : finite(g?.vega) } satisfies Option];
    });
  });
}

type HeldKey = Contract & { key: string | null; quantity: number };
export function positionContract(p: UpstoxPosition): Contract {
  return { instrument: p.instrument, expiry: p.expiry, strike: p.strike, type: p.optionType ?? "FUT" };
}

export function marginRequest(p: HeldKey, unitsPerLot?: number): UpstoxMarginInstrumentRequest | null {
  if (!p.key || !p.quantity) return null;
  const lots = Math.abs(p.quantity) / (unitsPerLot ?? DEFAULT_LOT_SIZES[p.instrument]);
  const quantity = isCommodityInstrument(p.instrument) ? lots * ORDER_QUANTITY_PER_LOT[p.instrument] : Math.abs(p.quantity);
  return Number.isSafeInteger(quantity) && quantity > 0 ? {
    instrument_key: p.key, quantity, transaction_type: p.quantity < 0 ? "SELL" : "BUY", product: "D",
  } : null;
}

export function useDeskData(instrument: Instrument, expiryChoice: string, optionChoice: string, paper: HeldKey[], dayPaperKeys: string[], refresh: number, now: number) {
  const expiries = useResource(instrument, readExpiries, 300_000, refresh);
  const today = now ? istDateString(now) : "";
  const listed = expiries.data ?? [];
  const expiry = listed.includes(expiryChoice) ? expiryChoice : listed.find(date => date >= today) ?? "";
  const chainKey = expiry ? `${instrument}|${expiry}` : "";
  const broker = useResource("positions", positionsRead, 30_000, refresh);
  const journal = useResource("kind=journal", journalRead, 35_000, refresh);
  const held = useMemo(() => [
    ...(broker.data?.positions ?? []).filter(p => p.quantity !== 0).map(p => ({ ...positionContract(p), key: p.instrumentKey, quantity: p.quantity })),
    ...paper,
  ], [broker.data, paper]);
  const heldStrikes = new Map<string, Set<number>>();
  for (const p of held) {
    if (p.strike === null) continue;
    const key = `${p.instrument}|${p.expiry}`;
    const strikes = heldStrikes.get(key) ?? new Set<number>();
    strikes.add(p.strike);
    heldStrikes.set(key, strikes);
  }
  const withStrikes = (key: string) => [key, ...[...(heldStrikes.get(key) ?? [])].sort((a, b) => a - b)].join("|");
  const chain = useResource(chainKey ? withStrikes(chainKey) : "", readChain, 60_000, refresh);
  const all = useMemo(() => chainOptions(chain.data ?? [], instrument, expiry), [chain.data, instrument, expiry]);
  const focus = chain.data?.find(row => (row.underlying_spot_price ?? 0) > 0)?.underlying_spot_price ?? null;
  const heldIds = new Set(held.map(contractId));
  const near = [...all].sort((a, b) => Number(heldIds.has(contractId(b))) - Number(heldIds.has(contractId(a)))
    || Math.abs(a.strike - (focus ?? a.strike)) - Math.abs(b.strike - (focus ?? b.strike))).slice(0, 12);
  const focusOption = all.find(o => o.quote.key === optionChoice) ?? near[0] ?? null;
  const otherKeys = [...heldStrikes.keys()].filter(key => key !== chainKey);
  const other = useResource(otherKeys.sort().slice(0, 12).map(withStrikes).join(","), otherChainsRead, 90_000, refresh);
  const keys = [...new Set([...(focusOption ? [focusOption.quote.key] : []), ...held.flatMap(p => p.key ? [p.key] : []),
    ...dayPaperKeys, ...near.map(o => o.quote.key)])].slice(0, 90);
  const quotes = useResource(expiry ? new URLSearchParams({ kind: "quotes", instrument, expiry, keys: keys.sort().join(",") }).toString() : "",
    quotesRead, 12_000, refresh);
  const active = focusOption ? withQuote(focusOption, quotes.data) : null;
  const otherOptions = Object.entries(other.data ?? {}).flatMap(([key, rows]) => {
    const [symbol, date] = key.split("|");
    return chainOptions(rows as UpstoxOptionChainStrike[], symbol as Instrument, date);
  });
  const metadata = new Map([...all, ...otherOptions].map(o => [contractId(o), o]));
  const underlying = quotes.data?.underlying ?? null;
  const futureKey = underlying?.key ?? quotes.data?.futureKey ?? undefined;
  const barsKey = futureKey && today ? new URLSearchParams({ kind: "candles",
    keys: [futureKey, active?.quote.key].filter(Boolean).join(","), from: addDays(today, -6), to: today }).toString() : "";
  const bars = useResource(barsKey, candlesRead, 55_000, refresh);
  const spots = new Map<string, number>();
  if (focus !== null) spots.set(chainKey, focus);
  for (const [key, rows] of Object.entries(other.data ?? {})) {
    const spot = (rows as UpstoxOptionChainStrike[]).find(row => (row.underlying_spot_price ?? 0) > 0)?.underlying_spot_price;
    if (spot) spots.set(key, spot);
  }
  return { listed, expiry, all, active, near: near.map(o => withQuote(o, quotes.data)), metadata, spots, quotes,
    underlying, futureKey, bars, broker, journal, issue: expiries.error ?? chain.error, loading: !expiry && !expiries.at };
}

export function withQuote(option: Option, snapshot: MarketSnapshot | null): Option {
  const quote = snapshot?.quotes[option.quote.key];
  return quote ? { ...option, quote: { ...quote, previousClose: quote.previousClose ?? option.quote.previousClose } } : option;
}

export function useDeskMargin(candidate: UpstoxMarginInstrumentRequest | null, holdings: UpstoxMarginInstrumentRequest[], capital: number, refresh: number) {
  const proposed = useResource(candidate ? JSON.stringify([candidate]) : "", marginsRead, 45_000, refresh);
  const current = useResource(holdings.length && holdings.length <= 20 ? JSON.stringify(holdings) : "", marginsRead, 60_000, refresh);
  const used = holdings.length === 0 ? 0 : current.data;
  const syntheticFunds: Funds | null = used !== null && capital > 0 ? { used, available: capital - used } : null;
  return { proposed: proposed.data, proposedAt: proposed.at, syntheticFunds, paperMarginAt: current.at };
}
