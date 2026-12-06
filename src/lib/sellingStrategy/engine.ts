import { expiryCloseMs, istDateString } from "@/lib/calculateStrategy";

import type { Technical } from "@/lib/sellingStrategy/indicators";
import { orderFee, reentryReference, type ContractHistory, type Exit } from "@/lib/sellingStrategy/ledger";
import type { Bar, Funds, Option, Rules } from "@/lib/sellingStrategy/types";

export const BAR_MS = 5 * 60_000;
const DAY_MS = 86_400_000;
export type SignalKind = "SELL" | "WAIT" | "HOLD" | "BOOK PROFIT" | "RE-SELL" | "HEDGE" | "EXIT" | "NO TRADE";
export type Check = { label: string; pass: boolean; detail: string };
export type Signal = {
  kind: SignalKind; reason: string; quoteAge: number | null; asOf: number; checks: Check[]; score: number;
  entry: number | null; executable: number | null; entryLow: number | null; entryHigh: number | null; target: number | null; stop: number | null;
  reward: number | null; loss: number | null; rr: number | null; threshold: number | null; edge: number | null;
  units: number; previousEntry: number | null; previousExit: number | null;
};
export type Exposure = { quantity: number; entry: number | null; fees: number | null };
export type RiskContext = {
  combined: number | null; daily: number | null; peak: number | null; deltaRisk: number | null;
  projectedDelta?: number | null;
  funds: Funds | null; complete: boolean; margin: number | null;
};

const roundUp = (price: number) => Math.ceil(price * 100 - 1e-7) / 100;
const roundDown = (price: number) => Math.floor(price * 100 + 1e-7) / 100;
export const slip = (price: number, bps: number) => price * bps / 10_000;

export function reentryThreshold(option: Option, exit: Exit, units: number, rules: Rules, date: string, buffer: number): number {
  const base = exit.price + exit.feePerUnit + rules.minReentry / units + buffer;
  let threshold = base;
  for (let i = 0; i < 6; i++) threshold = base + orderFee(option, "sell", threshold, units, rules, date) / units;
  return roundUp(threshold);
}

export function lossLimitReason(risk: RiskContext, rules: Rules): string | null {
  if (risk.combined !== null && risk.combined <= -rules.portfolioLoss) return "The portfolio loss limit has been reached.";
  if (risk.daily !== null && risk.daily <= -rules.dailyLoss) return "The daily loss limit has been reached.";
  if (risk.peak !== null && risk.combined !== null && risk.peak >= rules.profitTrigger && risk.peak - risk.combined >= rules.giveback) {
    return "The portfolio has given back the allowed amount from its tracked profit peak.";
  }
  return null;
}

export function evaluate({ option, bars, technical, history, exposure, risk, units, depthQuantity = 1, rules, now, session, underlyingFresh }: {
  option: Option; bars: Bar[]; technical: Technical; history?: ContractHistory; exposure?: Exposure;
  risk: RiskContext; units: number; depthQuantity?: number; rules: Rules; now: number; session: boolean; underlyingFresh: boolean;
}): Signal {
  const q = option.quote, date = istDateString(now);
  const lastTrade = q.lastTrade;
  const quoteAge = lastTrade === null || lastTrade > now + 10_000 ? null : Math.max(0, (now - lastTrade) / 1000);
  const depthAge = q.asOf === null || q.asOf > now + 10_000 ? null : Math.max(0, (now - q.asOf) / 1000);
  const fresh = session && q.premium !== null && quoteAge !== null && depthAge !== null
    && Math.max(quoteAge, depthAge) <= rules.maxQuoteAge;
  const spread = q.bid !== null && q.ask !== null && q.ask >= q.bid ? q.ask - q.bid : null;
  const short = (exposure?.quantity ?? 0) < 0;
  const size = short && exposure ? Math.abs(exposure.quantity) : units;
  const days = (expiryCloseMs(option.expiry, option.instrument) - now) / DAY_MS;
  const opening = spread === null || q.bid === null ? null : roundDown(q.bid - slip(q.bid, rules.slippageBps));
  const covering = spread === null || q.ask === null ? null : roundUp(q.ask + slip(q.ask, rules.slippageBps));
  const completed = bars.filter(b => b.time + BAR_MS <= now);
  const recent = completed.slice(-5);
  const last = recent.at(-1);
  const premiumFresh = !!last && now - (last.time + BAR_MS) <= BAR_MS * 2 && last.volume > 0;
  const premiumRising = recent.length >= 3 && recent.at(-1)!.close > recent[0].close * 1.03;
  const optionRange = recent.length >= 3 ? recent.reduce((total, b) => total + b.high - b.low, 0) / recent.length : null;
  const adverseTrend = technical.trend !== null && (option.type === "CE" ? technical.trend >= 2 : technical.trend <= -2);
  const atr = technical.atr ?? 0;
  const barrier = option.type === "CE" ? technical.resistance : technical.support;
  const structureSafe = barrier !== null && (option.type === "CE" ? option.strike >= barrier - atr * 0.25 : option.strike <= barrier + atr * 0.25);
  const volBuffer = (optionRange ?? 0) * (technical.volatility === "High volatility" ? 0.75 : 0.25);
  const buffer = (spread ?? 0) * 0.5 + volBuffer * (days < 4 ? 1.5 : 1) + (adverseTrend || !structureSafe ? volBuffer : 0);
  const exit = reentryReference(history, units);
  const threshold = exit ? reentryThreshold(option, exit, units, rules, date, buffer) : null;
  const minimumEntry = Math.max(threshold ?? 0, opening ?? 0);
  const entry = short ? exposure?.entry ?? null : minimumEntry > 0 ? minimumEntry : null;
  const fees = (price: number) => orderFee(option, "buy", price, size, rules, date);
  const entryFee = short ? exposure?.fees ?? null : entry !== null && entry > 0 ? orderFee(option, "sell", entry, size, rules, date) : null;
  const target = entry !== null && entry > 0 && entryFee !== null ? roundDown(Math.min(entry * (1 - rules.targetPct / 100),
    entry - (rules.minProfit + entryFee + fees(entry)) / size)) : null;
  const stop = entry !== null && entry > 0 && entryFee !== null ? roundDown(Math.min(entry * (1 + rules.stopPct / 100),
    entry + (rules.tradeLoss - entryFee - fees(entry * (1 + rules.stopPct / 100))) / size)) : null;
  const reward = entry !== null && entryFee !== null && target !== null && target > 0 ? (entry - target) * size - entryFee - fees(target) : null;
  const loss = entry !== null && entryFee !== null && stop !== null && stop > entry ? (stop - entry) * size + entryFee + fees(stop) : null;
  const rr = reward !== null && loss !== null && loss > 0 ? reward / loss : null;
  const edge = exit && opening !== null && opening > 0
    ? (opening - exit.price - exit.feePerUnit) * units - orderFee(option, "sell", opening, units, rules, date) : null;
  const cooldown = !exit || (exit.time === null ? exit.date < date : now - exit.time >= rules.cooldown * 60_000);
  const funds = risk.funds;
  const capital = rules.capital > 0 && funds ? Math.min(rules.capital, funds.used + funds.available) : funds ? funds.used + funds.available : 0;
  const marginSafe = funds !== null && risk.margin !== null && capital > 0
    && risk.margin <= funds.available && (funds.used + risk.margin) / capital <= rules.marginLimit / 100;
  const enoughMarket = underlyingFresh && technical.time !== null && now - technical.time <= BAR_MS * 2
    && technical.trend !== null && technical.vwap !== null && optionRange !== null && premiumFresh;
  const quoteLiquidity = spread !== null && q.bid !== null && spread / q.bid * 100 <= rules.maxSpreadPct
    && q.volume !== null && q.volume >= rules.minVolume && q.oi !== null && q.oi >= rules.minOi
    && q.bidSize !== null && q.bidSize >= depthQuantity && q.askSize !== null && q.askSize >= depthQuantity;
  const greeks = option.delta !== null && Math.abs(option.delta) <= rules.maxAbsDelta && option.iv !== null &&
    option.gamma !== null && option.theta !== null && option.vega !== null;
  const checks: Check[] = [
    { label: "Session & quote", pass: fresh, detail: session ? "Recent exchange trade and depth timestamps required." : "Exchange session is closed or unverified." },
    { label: "Futures & premium history", pass: enoughMarket, detail: "Recent completed bars and enough data for the configured indicators." },
    { label: "Liquidity", pass: quoteLiquidity, detail: "Top bid and ask must cover the planned quantity. Spread, volume and open interest must qualify." },
    { label: "Greeks & volatility", pass: greeks && technical.volatility !== null, detail: "IV and Greeks must be present, with delta inside the entry limit." },
    { label: "Direction & price levels", pass: enoughMarket && !adverseTrend && structureSafe && !premiumRising, detail: "Checks futures trend, support or resistance, and short-premium momentum." },
    { label: "Expiry", pass: days >= rules.minExpiryDays, detail: "Minimum time to expiry must remain." },
    { label: "Net reward / risk", pass: rr !== null && rr >= rules.minRewardRisk && (reward ?? 0) >= rules.minProfit, detail: "Targets must clear the minimum profit and reward/risk after fees." },
    { label: "Account & margin", pass: risk.complete && marginSafe && risk.deltaRisk !== null && risk.deltaRisk < rules.deltaRisk
      && risk.projectedDelta != null && risk.projectedDelta < rules.deltaRisk, detail: "Requires complete coverage, a margin estimate, and current and projected directional exposure below the limit." },
    ...(exit ? [
      { label: "Recovery premium", pass: opening !== null && threshold !== null && opening >= threshold, detail: "The executable sell price must clear the last buyback, incremental charges, minimum profit and buffer." },
      { label: "Re-entry cadence", pass: cooldown && (history?.reentries ?? 0) < rules.maxReentries, detail: "Cooldown and per-contract re-entry count must both qualify." },
    ] : []),
  ];
  const fields = { quoteAge, asOf: now, checks, score: Math.round(checks.filter(c => c.pass).length / checks.length * 100),
    entry, executable: short ? covering : opening, entryLow: !short && minimumEntry > 0 ? minimumEntry : null,
    entryHigh: !short && minimumEntry > 0 ? roundUp(minimumEntry + Math.max(0.01, spread ?? 0, (optionRange ?? 0) / 2)) : null,
    target: target !== null && target > 0 ? target : null, stop: stop !== null && entry !== null && stop > entry ? stop : null,
    reward, loss, rr, threshold, edge, units: size, previousEntry: history?.lastEntry ?? exposure?.entry ?? null, previousExit: history?.exit?.price ?? null };
  const signal = (kind: SignalKind, reason: string): Signal => ({ ...fields, kind, reason });
  const breach = lossLimitReason(risk, rules);
  if (breach) return signal(short ? "EXIT" : "NO TRADE", breach);
  if (short && days <= rules.minExpiryDays) return signal("EXIT", "This short is inside the configured expiry window. Review closing or settlement exposure.");
  if (!fresh) return signal("NO TRADE", "A fresh, in-session option quote is unavailable. The displayed premium may be delayed or from the previous session.");
  if (short) {
    if (entry === null || covering === null || entryFee === null) return signal("NO TRADE", "The short is open, but its entry cost or executable buyback price is unavailable.");
    const closeNet = (entry - covering) * size - entryFee - fees(covering);
    if (closeNet <= -rules.tradeLoss || (stop !== null && covering >= stop)) return signal("EXIT", "The estimated buyback meets this short’s stop or maximum trade loss.");
    if (risk.deltaRisk !== null && risk.deltaRisk >= rules.deltaRisk) return signal("HEDGE", "The portfolio’s loss estimate for a 1% underlying move exceeds the directional limit.");
    if (risk.complete && target !== null && covering <= target && closeNet >= rules.minProfit) return signal("BOOK PROFIT", "The estimated buyback meets both the premium target and the minimum net profit.");
    if (!risk.complete || !underlyingFresh || !enoughMarket) return signal("NO TRADE", "The short remains open. Portfolio or market data is incomplete, so hold cannot be confirmed.");
    if (adverseTrend && premiumRising && !structureSafe) return signal("EXIT", "Futures trend, premium momentum and nearby price levels invalidate the short setup.");
    return signal("HOLD", "The short is within its evaluated risk limits. Its net profit target has not been reached.");
  }
  if (exposure && exposure.quantity > 0) return signal("NO TRADE", "This contract is held long. A new short would close part or all of the existing hedge.");
  if (risk.deltaRisk !== null && risk.deltaRisk >= rules.deltaRisk) return signal("HEDGE", "Review protection before increasing the portfolio’s directional exposure.");
  if (exit && (threshold === null || opening === null || opening < threshold)) return signal("WAIT",
    `${exit.price === history?.exit?.price ? "You last bought this option back at" : "The matched buyback averaged"} ₹${exit.price.toFixed(2)}. The estimated sale is ${opening === null ? "unavailable" : `₹${opening.toFixed(2)}`}. Look for an executable sale at ₹${threshold?.toFixed(2) ?? "—"} or higher to cover costs and the required extra profit.`);
  if (exit && !checks.at(-1)?.pass) return signal("WAIT", cooldown ? "This contract has reached its re-entry limit." : "The re-entry cooldown is still active.");
  const blocked = checks.find(check => !check.pass);
  if (blocked) return signal("NO TRADE", blocked.detail);
  return signal(exit ? "RE-SELL" : "SELL", exit
    ? "The executable premium clears the buyback, additional costs and minimum incremental profit. Entry and portfolio checks qualify."
    : "Premium, market direction, liquidity, margin and fees-net reward meet the configured entry rules.");
}
