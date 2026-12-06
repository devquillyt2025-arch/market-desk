import assert from "node:assert/strict";
import { test } from "node:test";

import { BAR_MS, evaluate, lossLimitReason, type RiskContext } from "@/lib/sellingStrategy/engine";
import { technical, type Technical } from "@/lib/sellingStrategy/indicators";
import { dayFill, historicalFill } from "@/lib/sellingStrategy/journal";
import { buildLedger, orderFee, paperDayPnl } from "@/lib/sellingStrategy/ledger";
import { marketBars, parseQuote } from "@/lib/sellingStrategy/market";
import { paperFill, validPaperFill } from "@/lib/sellingStrategy/paper";
import { backtest } from "@/lib/sellingStrategy/replay";
import { expiryPayoff, portfolioRisk, shockPortfolio, type Position } from "@/lib/sellingStrategy/risk";
import { contractId, DEFAULT_RULES, type Bar, type Fill, type Option } from "@/lib/sellingStrategy/types";

const now = Date.parse("2026-12-04T16:05:00+05:30");
const expiry = "2026-12-23";
const units = 1250;
const option: Option = { instrument: "NATURALGAS", expiry, strike: 330, type: "PE", delta: -0.1, gamma: 0.002, theta: -0.2, vega: 0.7, iv: 0.4,
  quote: { key: "MCX_FO|112", premium: 21.9, bid: 21.85, ask: 21.95, bidSize: 10, askSize: 10, volume: 50,
    oi: 500, oiChange: 20, lastTrade: now - 5000, asOf: now - 1000 } };
const market: Technical = { bias: "Sideways", volatility: "Typical volatility", trend: 0, time: now,
  price: 350, fast: 352, medium: 350, slow: 351, rsi: 50, atr: 2, vwap: 352, support: 340, resistance: 365,
  volume: 50, relativeVolume: 1.2, structure: "Mixed" };
const risk: RiskContext = { combined: 0, daily: 0, peak: 0, deltaRisk: 0, projectedDelta: 300,
  funds: { used: 10000, available: 90000 }, margin: 20000, complete: true };
const bars = Array.from({ length: 160 }, (_, i): Bar => {
  const price = 24 + Math.sin(i / 3) * 3;
  return { time: now - (160 - i) * BAR_MS, open: price, high: price + 0.15, low: price - 0.15, close: price + 0.1, volume: 50 };
});
const rules = { ...DEFAULT_RULES, minRewardRisk: 0.1, tradeLoss: 3000, minReentry: 400 };
const args = { option, bars: bars.map(b => ({ ...b, close: 21.9 })), technical: market, risk, units, rules, now, session: true, underlyingFresh: true };
const fill = (id: string, side: Fill["side"], price: number, size = units): Fill => ({
  instrument: option.instrument, expiry, strike: 330, type: "PE", id, side, units: size, price,
  date: "2026-12-04", time: now - (4 - Number(id)) * 60_000, sequence: id, fee: 45, source: "broker",
});

test("lower premium yields WAIT and a cost-, spread- and volatility-adjusted recovery threshold", () => {
  const history = { lastEntry: 24.4, reentries: 0, exit: { price: 21.95, feePerUnit: 45 / units, date: "2026-12-04", time: now - 60 * 60_000 } };
  const signal = evaluate({ ...args, history });
  assert.equal(signal.kind, "WAIT");
  assert.ok(signal.threshold! > 21.95 + 400 / units);
  assert.match(signal.reason, /₹21.95/);
  assert.ok(signal.edge! < 0);
  const optionRecovered = { ...option, quote: { ...option.quote, premium: 26, bid: 25.95, ask: 26.05 } };
  const recovered = evaluate({ ...args, history, option: optionRecovered });
  assert.equal(recovered.kind, "RE-SELL");
  assert.equal(recovered.score, 100);
  assert.equal(evaluate({ ...args, history, option: optionRecovered, risk: { ...risk, projectedDelta: 8000 } }).kind, "NO TRADE");
  assert.equal(evaluate({ ...args, history: { ...history, reentries: 3 }, option: optionRecovered }).kind, "WAIT");
  assert.equal(evaluate({ ...args, history: { ...history, exit: { ...history.exit, time: now - 1000 } }, option: optionRecovered }).kind, "WAIT");
});

test("management prioritizes breached limits, defers stale quotes and books only fee-net targets", () => {
  const short = { quantity: -units, entry: 28, fees: 45 };
  assert.equal(evaluate({ ...args, exposure: short }).kind, "HOLD");
  assert.equal(evaluate({ ...args, exposure: { ...short, entry: 32 } }).kind, "BOOK PROFIT");
  assert.equal(evaluate({ ...args, exposure: short, risk: { ...risk, deltaRisk: 7000 } }).kind, "HEDGE");
  assert.equal(evaluate({ ...args, exposure: short, risk: { ...risk, daily: -5100 } }).kind, "EXIT");
  assert.equal(evaluate({ ...args, underlyingFresh: false }).kind, "NO TRADE");
  assert.equal(evaluate({ ...args, option: { ...option, quote: { ...option.quote, lastTrade: now - 240_000 } } }).kind, "NO TRADE");
  assert.equal(evaluate({ ...args, option: { ...option, quote: { ...option.quote, asOf: null } } }).kind, "NO TRADE");
  assert.match(lossLimitReason({ ...risk, peak: 6500, combined: 4000 }, rules) ?? "", /given back/);
});

test("FIFO ledger nets partial fills and measures only matched re-entry units", () => {
  const fills = [fill("1", "sell", 24.4), fill("2", "buy", 21.95, 625), fill("3", "sell", 23.10, 625)];
  const ledger = buildLedger([...fills, fills[1]], rules);
  assert.equal(ledger.rows.length, 3);
  assert.ok(Math.abs(ledger.gross - 1531.25) < 1e-8);
  assert.ok(Math.abs(ledger.net - (1531.25 - 67.5)) < 1e-8);
  assert.ok(Math.abs(ledger.edge - (1.15 * 625 - 90)) < 1e-8);
  assert.ok(Math.abs(ledger.rows[2].actualAtReentry! - ledger.rows[2].continuousAtReentry! - ledger.edge) < 1e-8);
  assert.equal(ledger.rows[2].kind, "Re-sell");
  assert.equal(ledger.histories.get(contractId(option))?.reentries, 1);
  assert.ok(Math.abs(paperDayPnl(ledger, "2026-12-04", new Map([[contractId(option), 22]]), new Map())!
    - (24.4 * 1250 - 21.95 * 625 + 23.1 * 625 - 22 * 1250 - 135)) < 1e-8);
});

test("a split broker order is charged once when the order identifier is available", () => {
  const fills = [
    { ...fill("1", "sell", 24.35, 625), fee: null, orderId: "one-order" },
    { ...fill("2", "sell", 24.45, 625), fee: null, orderId: "one-order" },
  ];
  const ledger = buildLedger(fills, rules);
  assert.equal(ledger.fees, orderFee(option, "sell", 24.4, 1250, rules, fills[0].date));
});

test("paper fills use executable prices, enforce expiry and freshness, and share a stable id per broker trade", () => {
  const signal = evaluate(args);
  assert.equal(signal.kind, "SELL");
  const opened = paperFill({ option, signal, side: "sell", units, rules, now, session: true });
  assert.ok(validPaperFill(opened));
  assert.ok(opened.price < option.quote.bid!);
  assert.equal(opened.fee, orderFee(option, "sell", opened.price, units, rules, opened.date));
  const next = paperFill({ option: { ...option, quote: { ...option.quote, asOf: now } }, signal, side: "sell", units, rules, now, session: true });
  assert.equal(opened.id, next?.id);
  assert.equal(paperFill({ option, signal, side: "sell", units, rules, now: now + 123_000, session: true }), null);
  assert.equal(paperFill({ option, signal, side: "sell", units, rules, now, session: false }), null);
  assert.equal(paperFill({ option, signal, side: "sell", units, rules, now, session: true, depthQuantity: 11 }), null);
});

test("expired or missing market fields stay unavailable and fill normalization retains units and chronology", () => {
  const quote = parseQuote({
    instrument_token: "MCX_FO|112", last_price: 21.9, oi: 20, previous_oi: 30, timestamp: "2026-12-04T16:05:00+05:30",
    last_trade_time: String(now - 1000), depth: { buy: [{ price: 21.85, quantity: 10 }], sell: [{ price: 22, quantity: 20 }] },
  });
  assert.equal(quote?.asOf, now);
  assert.equal(quote?.oiChange, -10);
  assert.equal(parseQuote({ instrument_token: "MCX_FO|112" })?.lastTrade, null);
  const day = dayFill({ instrument_token: "MCX_FO|112", order_timestamp: "2026-12-04 16:05:00", trade_id: "42",
    transaction_type: "SELL", quantity: 1, average_price: 24.4 }, { instrument: "NATURALGAS", optionType: "PE", strike: 330, expiry, lotSize: units });
  const history = historicalFill({ tradeId: "42", date: "2026-12-04", symbol: "NATURALGAS", optionType: "PE", strike: 330,
    expiry, quantity: 1, price: 24.4, side: "SELL" }, "COM");
  assert.equal(day?.id, history?.id);
  assert.equal(day?.units, units);
  assert.equal(day?.time, now);
  assert.equal(history?.time, null);
});

test("calculates exact same-expiry payoff and marks a shocked portfolio from the observed premium", () => {
  const short: Position = { ...option, key: option.quote.key, type: "CE", delta: 0.4, quantity: -1250, entry: 12, mark: 9, spot: 327, openFees: 0 };
  const hedge: Position = { ...short, strike: 340, quantity: 1250, entry: 4, mark: 2.5 };
  assert.equal(expiryPayoff([short], 327)?.unlimited, true);
  assert.equal(expiryPayoff([short, hedge], 327)?.loss, 2500);
  assert.deepEqual(expiryPayoff([short, hedge], 327)?.breakevens, [338]);
  assert.equal(expiryPayoff([short, { ...hedge, expiry: "2026-12-30" }], 327), null);
  assert.equal(shockPortfolio([short, hedge], { underlyingPct: 0, premiumPct: 0, days: 0, ivPoints: 0 }, now).change, 0);
  assert.equal(shockPortfolio([short], { underlyingPct: 0, premiumPct: 20, days: 0, ivPoints: 0 }, now).change?.toFixed(2), "-2250.00");
  assert.equal(portfolioRisk([short, hedge], rules, now, 1000, 0).combined, 2875);
});

test("ignores the still-forming candle and future data in indicators", () => {
  const before = technical(bars, rules, now, BAR_MS);
  const forming = { ...bars.at(-1)!, time: now, close: 900, high: 1000, volume: 60_000 };
  assert.equal(technical([...bars, forming], rules, now, BAR_MS).fast, before.fast);
  assert.ok(before.vwap! > 0);
  assert.ok(before.rsi! >= 0 && before.rsi! <= 100);
});

test("the candle adapter combines Upstox history with today's completed bars", async t => {
  const seen: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: string) => {
    const path = new URL(input).pathname;
    seen.push(path);
    return Response.json({ data: { candles: path.includes("/intraday/")
      ? [[now, 11, 12, 10, 11, 100], [now - BAR_MS, 10, 11, 9, 10, 50]]
      : [["2026-12-03T18:30:00+05:30", 9, 10, 8, 9, 80]] } });
  });
  const result = await marketBars("fixture", [option.quote.key], "2026-12-03", "2026-12-04", now);
  assert.equal(result.issues.length, 0);
  assert.equal(result.series[option.quote.key].length, 2);
  assert.equal(result.series[option.quote.key].at(-1)?.time, now - BAR_MS);
  assert.ok(seen.some(path => path.endsWith("/minutes/5/2026-12-03/2026-12-03")));
  assert.ok(seen.some(path => path.endsWith("/intraday/MCX_FO%7C112/minutes/5")));
});

test("replay aligns five policies, selects settings on earlier data, and fills at a later bar open", () => {
  const moves = bars.map((bar, i) => {
    const price = i % 16 < 8 ? 30 : 20;
    return { ...bar, open: price, close: price, high: price + 0.15, low: price - 0.15 };
  });
  const future = moves.map((bar, i) => ({ ...bar, open: 350, close: 350 + Math.sin(i / 10), high: 352, low: 348 }));
  const hedge = { ...option, strike: 315, quote: { ...option.quote, key: "MCX_FO|113" } };
  const result = backtest({ legs: [{ option, units, bars: moves }], underlying: future, hedge: { option: hedge, units, bars: moves },
    rules: { ...rules, tradeLoss: 9500, targetPct: 8, stopPct: 20, cooldown: 0 }, executionBps: 50, combinedTarget: 3000 });
  assert.equal(result.count, bars.length);
  assert.equal(result.split, bars[112].time);
  assert.ok(result.rows.every(row => row.result?.curve[0].time === bars[112].time + BAR_MS));
  assert.ok(result.rows.every(row => row.result?.curve.at(-1)?.time === bars.at(-1)!.time + BAR_MS));
  const immediate = result.rows.find(row => row.policy === "Immediate re-entry")?.result;
  assert.ok(immediate!.trades.length >= 3);
  assert.equal(immediate!.trades[1].time, moves[121].time);
  for (const order of immediate!.trades) {
    const bar = moves.find(b => b.time === order.time)!;
    assert.ok(Math.abs(order.price - bar.open * (order.side === "buy" ? 1.005 : 0.995)) < 1e-7);
  }
  const protection = result.rows.find(row => row.policy === "Hedged short")?.result?.trades.find(order => order.contract === "315 PE");
  assert.equal(protection?.side, "buy");
  assert.equal(protection?.time, moves[112].time);
});
