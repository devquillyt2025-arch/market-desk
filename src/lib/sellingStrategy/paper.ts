import { expiryCloseMs, istDateString } from "@/lib/calculateStrategy";

import { slip, type Signal } from "@/lib/sellingStrategy/engine";
import { orderFee } from "@/lib/sellingStrategy/ledger";
import { contractId, validDate, validInstrument, type Fill, type Option, type Rules } from "@/lib/sellingStrategy/types";

export function validPaperFill(value: unknown): value is Fill {
  if (!value || typeof value !== "object") return false;
  const fill = value as Partial<Fill>;
  return fill.source === "paper" && typeof fill.id === "string" && typeof fill.sequence === "string"
    && validInstrument(fill.instrument) && validDate(fill.date) && validDate(fill.expiry) && (fill.type === "CE" || fill.type === "PE")
    && Number.isFinite(fill.strike) && fill.strike! > 0 && (fill.side === "buy" || fill.side === "sell")
    && Number.isSafeInteger(fill.units) && fill.units! > 0 && Number.isFinite(fill.price) && fill.price! > 0
    && Number.isFinite(fill.time) && Number.isFinite(fill.fee) && fill.fee! >= 0
    && typeof fill.key === "string" && /^(MCX|NSE|BSE)_FO\|\d+$/.test(fill.key);
}

export function paperFill({
  option, signal, side, units, depthQuantity = 1, rules, now, session, closeLong = false,
}: {
  option: Option; signal: Signal; side: Fill["side"]; units: number; depthQuantity?: number; rules: Rules; now: number; session: boolean; closeLong?: boolean;
}): Fill | null {
  const q = option.quote;
  if (!session || !Number.isSafeInteger(units) || units <= 0 || now >= expiryCloseMs(option.expiry, option.instrument)
    || q.lastTrade === null || q.asOf === null || now - signal.asOf > rules.maxQuoteAge * 1000
    || Math.max(now - q.lastTrade, now - q.asOf) > rules.maxQuoteAge * 1000
    || Math.min(now - q.lastTrade, now - q.asOf) < -10_000 || q.bid === null || q.ask === null || q.bid > q.ask) return null;
  if (side === "sell" && !closeLong && signal.kind !== "SELL" && signal.kind !== "RE-SELL") return null;
  const depth = side === "sell" ? q.bidSize : q.askSize;
  if (depth === null || depth < depthQuantity) return null;
  const price = side === "sell" ? Math.floor((q.bid - slip(q.bid, rules.slippageBps)) * 100 + 1e-7) / 100
    : Math.ceil((q.ask + slip(q.ask, rules.slippageBps)) * 100 - 1e-7) / 100;
  if (!(price > 0)) return null;
  const date = istDateString(now);
  return { instrument: option.instrument, expiry: option.expiry, strike: option.strike, type: option.type, key: q.key,
    id: `paper|${contractId(option)}|${side}|${q.lastTrade}`, time: now,
    sequence: String(now), date, side, units, price, fee: orderFee(option, side, price, units, rules, date), source: "paper" };
}
