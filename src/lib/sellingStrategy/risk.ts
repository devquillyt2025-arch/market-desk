import { impliedVolFromPrice, normCdf, yearsToExpiry } from "@/lib/calculateRisk";
import { expiryCloseMs } from "@/lib/calculateStrategy";
import { isCommodityInstrument, type Instrument } from "@/lib/types";

import { contractId, type Contract, type Greeks, type Rules } from "@/lib/sellingStrategy/types";

export type Position = Contract & Greeks & {
  key: string | null; quantity: number; entry: number | null; mark: number | null; spot: number | null;
  iv: number | null; openFees: number | null; underlyingKey?: string;
};
type Payoff = { loss: number | null; unlimited: boolean; breakevens: number[]; points: { spot: number; pnl: number }[] };
export const runningPnl = (p: Position) => p.mark === null || p.entry === null ? null : (p.mark - p.entry) * p.quantity;

export function sensitivityKey(contract: Contract & { underlyingKey?: string }) {
  if (!isCommodityInstrument(contract.instrument)) return contract.instrument;
  return contract.underlyingKey ?? `${contract.instrument}|${contract.expiry}`;
}

function valueAt(p: Contract, spot: number) {
  if (p.type === "FUT") return spot;
  return Math.max(0, p.type === "CE" ? spot - p.strike! : p.strike! - spot);
}

export function expiryPayoff(positions: Position[], anchor: number | null, booked = 0): Payoff | null {
  if (!positions.length || positions.some(p => p.entry === null || p.openFees === null
    || p.instrument !== positions[0].instrument || p.expiry !== positions[0].expiry)) return null;
  const strikes = [...new Set(positions.flatMap(p => p.strike === null ? [] : [p.strike]))].sort((a, b) => a - b);
  const center = anchor ?? strikes[Math.floor(strikes.length / 2)] ?? positions[0].entry ?? 1;
  const pnl = (spot: number) => booked + positions.reduce((s, p) => s + (valueAt(p, spot) - p.entry!) * p.quantity - p.openFees!, 0);
  const ends = [0, ...strikes];
  const slope = positions.reduce((s, p) => s + (p.type === "PE" ? 0 : p.quantity), 0);
  const unlimited = slope < 0;
  const min = Math.min(...ends.map(pnl));
  const breakevens: number[] = [];
  ends.forEach((level, index) => {
    const value = pnl(level), next = ends[index + 1];
    if (Math.abs(value) < 0.00001 && (index === 0 || Math.abs(pnl(ends[index - 1])) >= 0.00001)) breakevens.push(level);
    if (next !== undefined && value * pnl(next) < 0) breakevens.push(level + (next - level) * -value / (pnl(next) - value));
    if (next === undefined && slope !== 0 && -value / slope > 0) breakevens.push(level - value / slope);
  });
  const low = Math.max(0, Math.min(center * 0.85, ...strikes, ...breakevens));
  const high = Math.max(low + 1, center * 1.15, ...strikes, ...breakevens);
  const grid = [...new Set([...strikes, ...breakevens, ...Array.from({ length: 71 }, (_, i) => low + (high - low) * i / 70)])].sort((a, b) => a - b);
  return { loss: unlimited ? null : Math.max(0, -min), unlimited, breakevens, points: grid.map(spot => ({ spot, pnl: pnl(spot) })) };
}

export function portfolioRisk(positions: Position[], rules: Rules, now: number, booked: number | null, openFees: number | null) {
  const marks = positions.map(runningPnl);
  const running = marks.every(x => x !== null) ? marks.reduce<number>((sum, x) => sum + (x ?? 0), 0) : null;
  const combined = running !== null && booked !== null && openFees !== null ? running + booked - openFees : null;
  const groups = new Map<string, Position[]>();
  const greekGroups = new Map<string, Position[]>();
  for (const p of positions) {
    const id = `${p.instrument}|${p.expiry}`;
    groups.set(id, [...(groups.get(id) ?? []), p]);
    // MCX delivery months are different underlyings. Keep their sensitivities separate.
    const riskId = sensitivityKey(p);
    greekGroups.set(riskId, [...(greekGroups.get(riskId) ?? []), p]);
  }
  const warnings: string[] = [];
  const sensitivities = [...greekGroups].map(([key, legs]) => {
    const sum = (greek: keyof Greeks) => legs.every(leg => leg[greek] !== null)
      ? legs.reduce((n, leg) => n + leg[greek]! * leg.quantity, 0) : null;
    const spot = legs.find(p => p.spot !== null)?.spot ?? null;
    const delta = sum("delta");
    return { key, instrument: legs[0].instrument, expiry: isCommodityInstrument(legs[0].instrument) ? legs[0].expiry : null,
      spot, delta, gamma: sum("gamma"), theta: sum("theta"), vega: sum("vega"),
      deltaRisk: spot !== null && delta !== null ? Math.abs(delta * spot * 0.01) : null };
  });
  const deltaRisk = sensitivities.every(x => x.deltaRisk !== null) ? sensitivities.reduce((total, row) => total + row.deltaRisk!, 0) : null;
  const payoffs = [...groups].map(([key, legs]) => ({ key, payoff: expiryPayoff(legs, legs[0].spot) }));
  const sumSide = (type: Position["type"]) => positions.reduce((sum, p, i) => sum + (p.type === type ? marks[i] ?? 0 : 0), 0);
  const call = running !== null ? sumSide("CE") : null, put = running !== null ? sumSide("PE") : null;
  if (call !== null && put !== null && put > 0 && -call > put) warnings.push("Current call losses outweigh put profits.");
  if (call !== null && put !== null && call > 0 && -put > call) warnings.push("Current put losses outweigh call profits.");
  if (booked !== null && booked > 0 && running !== null && running < 0) warnings.push("Open losses are eroding booked profits.");
  if (deltaRisk !== null && deltaRisk >= rules.deltaRisk) warnings.push("Directional risk exceeds the configured 1% underlying shock limit.");
  if (payoffs.some(group => group.payoff?.unlimited)) warnings.push("At least one expiry group has unbounded upside loss exposure.");
  if (positions.some(p => p.type !== "FUT" && p.quantity < 0 && isCommodityInstrument(p.instrument)
    && expiryCloseMs(p.expiry, p.instrument) - now <= Math.max(3, rules.minExpiryDays) * 86_400_000)) {
    warnings.push("Short commodity options are near expiry. Check possible futures devolvement and expiry margin.");
  }
  return { running, combined, deltaRisk, sensitivities, payoffs, warnings, call, put };
}

function blackPrice(p: Position, underlying: number, iv: number, time: number) {
  if (time <= 0 || iv <= 0 || underlying <= 0 || !p.strike) return valueAt(p, underlying);
  const r = 0.06;
  const futures = isCommodityInstrument(p.instrument);
  const std = iv * Math.sqrt(time);
  const d1 = (Math.log(underlying / p.strike) + (futures ? 0 : r * time)) / std + std / 2;
  const d2 = d1 - std;
  const discount = Math.exp(-r * time);
  const first = underlying * (futures ? discount : 1);
  const second = p.strike * discount;
  return p.type === "CE" ? first * normCdf(d1) - second * normCdf(d2) : second * normCdf(-d2) - first * normCdf(-d1);
}

export type Shock = { underlyingPct: number; premiumPct: number; ivPoints: number; days: number };

export function shockPortfolio(positions: Position[], shock: Shock, now: number, instrument?: Instrument) {
  let change = 0;
  const unavailable: string[] = [];
  for (const p of positions) {
    if (instrument && p.instrument !== instrument) continue;
    const key = contractId(p);
    if (p.mark === null) {
      unavailable.push(key);
      continue;
    }
    const ratio = 1 + shock.underlyingPct / 100;
    const time = yearsToExpiry(p.expiry, new Date(now), p.instrument);
    const newTime = Math.max(0, time - shock.days / 365);
    if (p.type === "FUT") {
      change += p.mark * (ratio - 1) * p.quantity;
      continue;
    }
    let modelChange = 0, settled: number | null = null;
    if (shock.underlyingPct || shock.ivPoints || shock.days) {
      if (p.spot === null) {
        unavailable.push(key);
        continue;
      }
      if (newTime === 0) settled = valueAt(p, p.spot * ratio);
      else {
        const iv = p.iv ?? impliedVolFromPrice(p.spot, p.strike!, time, p.mark, p.type === "CE");
        if (iv === null || iv <= 0) {
          unavailable.push(key);
          continue;
        }
        modelChange = blackPrice(p, p.spot * ratio, Math.max(0.001, iv + shock.ivPoints / 100), newTime) - blackPrice(p, p.spot, iv, time);
      }
    }
    const mark = settled ?? Math.max(0, (p.mark + modelChange) * (1 + shock.premiumPct / 100));
    change += (mark - p.mark) * p.quantity;
  }
  return { change: unavailable.length ? null : change, unavailable };
}
