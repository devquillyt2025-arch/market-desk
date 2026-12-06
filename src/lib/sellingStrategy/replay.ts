import { expiryCloseMs, istDateString } from "@/lib/calculateStrategy";

import { BAR_MS, reentryThreshold, slip } from "@/lib/sellingStrategy/engine";
import { orderFee } from "@/lib/sellingStrategy/ledger";
import type { Bar, Option, Rules } from "@/lib/sellingStrategy/types";

export const POLICIES = ["Hold original", "Immediate re-entry", "Wait for recovery", "Hedged short", "Combined target"] as const;
type Policy = (typeof POLICIES)[number];
type Stream = { option: Option; bars: Bar[]; units: number };
type Order = { time: number; contract: string; side: "sell" | "buy"; price: number; fees: number; net: number | null };
export type ReplayPoint = { time: number; gross: number; net: number; booked: number; running: number };
type Aligned = { time: number; spot: Bar; bars: Bar[]; hedge?: Bar };
type Input = { legs: Stream[]; underlying: Bar[]; hedge?: Stream; rules: Rules; executionBps: number; combinedTarget: number };

function align(input: Input) {
  const options = input.legs.map(leg => new Map(leg.bars.map(bar => [bar.time, bar])));
  const hedge = new Map(input.hedge?.bars.map(bar => [bar.time, bar]));
  return input.underlying.flatMap(spot => {
    const bars = options.map(leg => leg.get(spot.time));
    const hedgeBar = hedge.get(spot.time);
    if (bars.some(bar => !bar) || (input.hedge && !hedgeBar)) return [];
    if (input.legs.some(leg => spot.time + BAR_MS > expiryCloseMs(leg.option.expiry, leg.option.instrument))) return [];
    return [{ time: spot.time, spot, bars: bars as Bar[], hedge: hedgeBar }];
  });
}

function replay(input: Input, points: Aligned[], policy: Policy) {
  if (points.length < 12 || (policy === "Hedged short" && !input.hedge)) return null;
  const { rules, legs, hedge, executionBps } = input;
  const trades: Order[] = [];
  const curve: ReplayPoint[] = [];
  const regime = { Bullish: 0, Bearish: 0, Sideways: 0 };
  let gross = 0, fees = 0, booked = 0, peak = 0, drawdown = 0, previous = 0, combinedClosed = false;
  let hedgeEntry: number | null = null;
  let pending = points[0].bars.map(() => "sell" as Order["side"] | null);
  const states = legs.map(() => ({ open: null as { price: number; fee: number } | null,
    exit: null as { price: number; feePerUnit: number; time: number; date: string } | null, reentries: 0 }));

  for (const [i, point] of points.entries()) {
    const { time, spot, bars } = point;
    const date = istDateString(time);
    for (const [index, side] of pending.entries()) {
      if (side === null || bars[index].volume <= 0 || spot.volume <= 0) continue;
      if (policy === "Hedged short" && hedge && hedgeEntry === null && (!point.hedge || point.hedge.volume <= 0)) continue;
      const leg = legs[index], state = states[index], bar = bars[index];
      const price = Math.max(0.01, bar.open + slip(bar.open, executionBps) * (side === "buy" ? 1 : -1));
      const charge = orderFee(leg.option, side, price, leg.units, rules, date);
      let net: number | null = null;
      if (side === "sell" && state.open === null) {
        if (time >= expiryCloseMs(leg.option.expiry, leg.option.instrument) - rules.minExpiryDays * 86_400_000) continue;
        if (state.exit && policy === "Wait for recovery" && price < reentryThreshold(leg.option, state.exit, leg.units, rules, date, 0)) continue;
        if (state.exit) state.reentries++;
        state.open = { price, fee: charge };
        if (policy === "Hedged short" && hedge && point.hedge && hedgeEntry === null) {
          hedgeEntry = point.hedge.open + slip(point.hedge.open, executionBps);
          const hedgeFee = orderFee(hedge.option, "buy", hedgeEntry, hedge.units, rules, date);
          fees += hedgeFee;
          trades.push({ time, contract: `${hedge.option.strike} ${hedge.option.type}`, side: "buy", price: hedgeEntry, fees: hedgeFee, net: null });
        }
      } else if (side === "buy" && state.open) {
        const pnl = (state.open.price - price) * leg.units;
        net = pnl - state.open.fee - charge;
        gross += pnl;
        booked += net;
        state.open = null;
        state.exit = { price, date, time, feePerUnit: charge / leg.units };
      } else continue;
      fees += charge;
      trades.push({ time, contract: `${leg.option.strike} ${leg.option.type}`, side, price, fees: charge, net });
    }

    const running = states.reduce((sum, state, j) => sum + (state.open ? (state.open.price - bars[j].close) * legs[j].units : 0), 0)
      + (hedgeEntry !== null && hedge && point.hedge ? (point.hedge.close - hedgeEntry) * hedge.units : 0);
    const reserved = states.reduce((sum, state, j) => sum + (state.open ? orderFee(legs[j].option, "buy", bars[j].close, legs[j].units, rules, date) : 0), 0)
      + (hedgeEntry !== null && hedge && point.hedge ? orderFee(hedge.option, "sell", point.hedge.close, hedge.units, rules, date) : 0);
    const net = gross + running - fees - reserved;
    curve.push({ time: time + BAR_MS, gross: gross + running, net, booked, running });
    peak = Math.max(peak, net);
    drawdown = Math.max(drawdown, peak - net);
    const baseline = points[Math.max(0, i - 9)].spot.close;
    const move = spot.close / baseline - 1;
    regime[move > 0.003 ? "Bullish" : move < -0.003 ? "Bearish" : "Sideways"] += net - previous;
    previous = net;

    if (policy === "Combined target" && net >= input.combinedTarget && states.some(state => state.open)) combinedClosed = true;
    pending = states.map((state, j) => {
      const leg = legs[j], mark = bars[j].close;
      if (!state.open) {
        if (combinedClosed) return null;
        if (!state.exit) return "sell";
        if (policy === "Immediate re-entry") return "sell";
        if (policy !== "Wait for recovery" || state.reentries >= rules.maxReentries || time + BAR_MS - state.exit.time < rules.cooldown * 60_000) return null;
        const range = bars[j].high - bars[j].low;
        const adverse = leg.option.type === "CE" ? move > 0.003 : move < -0.003;
        const threshold = reentryThreshold(leg.option, state.exit, leg.units, rules, date, range * 0.25 + slip(mark, executionBps));
        return !adverse && mark >= threshold ? "sell" : null;
      }
      if (policy === "Hold original" || policy === "Hedged short") return null;
      const openNet = (state.open.price - mark) * leg.units - state.open.fee - orderFee(leg.option, "buy", mark, leg.units, rules, date);
      const stopped = mark >= state.open.price * (1 + rules.stopPct / 100) || openNet <= -rules.tradeLoss;
      if (stopped || combinedClosed) return "buy";
      if (policy === "Combined target") return null;
      return mark <= state.open.price * (1 - rules.targetPct / 100) && openNet >= rules.minProfit ? "buy" : null;
    });
  }

  const last = curve.at(-1)!;
  const closed = trades.flatMap(t => t.net === null ? [] : [t.net]);
  const wins = closed.filter(pnl => pnl > 0), losses = closed.filter(pnl => pnl < 0);
  const sum = (list: number[]) => list.reduce((s, x) => s + x, 0);
  let streak = 0, maxStreak = 0;
  for (const pnl of closed) {
    streak = pnl < 0 ? streak + 1 : 0;
    maxStreak = Math.max(maxStreak, streak);
  }
  const entries = trades.filter(t => t.side === "sell").length;
  const shortCalls = legs.filter((leg, i) => leg.option.type === "CE" && states[i].open).reduce((n, leg) => n + leg.units, 0);
  const hedgeCalls = hedgeEntry !== null && hedge?.option.type === "CE" ? hedge.units : 0;
  return { policy, trades, curve, regime, gross: last.gross, net: last.net, drawdown, fees, valuationCosts: last.gross - last.net - fees,
    winRate: closed.length ? wins.length / closed.length : null, profitFactor: losses.length ? sum(wins) / -sum(losses) : null,
    expectancy: closed.length ? sum(closed) / closed.length : null, avgWin: wins.length ? sum(wins) / wins.length : null,
    avgLoss: losses.length ? sum(losses) / losses.length : null, maxStreak, entries,
    returnOnCapital: rules.capital > 0 ? last.net / rules.capital : null, unboundedAtEnd: shortCalls > hedgeCalls };
}

export function backtest(input: Input) {
  const points = align(input);
  const cut = Math.floor(points.length * 0.7);
  const train = points.slice(0, cut), test = points.slice(cut);
  const grid = [
    input.rules,
    { ...input.rules, targetPct: input.rules.targetPct * 0.8, stopPct: input.rules.stopPct * 0.8 },
    { ...input.rules, targetPct: Math.min(90, input.rules.targetPct * 1.2), minReentry: input.rules.minReentry * 1.5, cooldown: input.rules.cooldown + 10 },
    { ...input.rules, stopPct: Math.min(100, input.rules.stopPct * 1.2), minReentry: input.rules.minReentry * 0.75, cooldown: Math.max(0, input.rules.cooldown - 5) },
  ].map(rules => ({ rules, result: replay({ ...input, rules }, train, "Wait for recovery") }));
  const ranked = grid.filter(row => (row.result?.entries ?? 0) >= 2)
    .sort((a, b) => (b.result!.net - b.result!.drawdown * 0.5) - (a.result!.net - a.result!.drawdown * 0.5));
  const chosen = ranked[0]?.rules ?? input.rules;
  return { rows: POLICIES.map(policy => ({ policy, result: replay({ ...input, rules: chosen }, test, policy) })),
    candidates: grid.map(row => ({ rules: row.rules, net: row.result?.net ?? null, entries: row.result?.entries ?? 0 })),
    first: points[0]?.time ?? null, split: test[0]?.time ?? null, count: points.length,
    last: points.at(-1)?.time ?? null, chosen, selectedOnTraining: ranked.length > 0 };
}
