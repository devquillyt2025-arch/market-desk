import { istDateString } from "@/lib/calculateStrategy";

import type { Bar, Rules } from "@/lib/sellingStrategy/types";

export type Bias = "Strong bullish" | "Moderately bullish" | "Sideways" | "Moderately bearish" | "Strong bearish";
export type Technical = {
  bias: Bias | null; volatility: "High volatility" | "Typical volatility" | "Low volatility" | null;
  time: number | null; price: number | null; fast: number | null; medium: number | null; slow: number | null;
  rsi: number | null; atr: number | null; vwap: number | null; support: number | null; resistance: number | null;
  volume: number | null; relativeVolume: number | null; structure: "Higher highs/lows" | "Lower highs/lows" | "Mixed" | null;
  trend: number | null;
};

function ema(values: number[], period: number): number | null {
  if (values.length < period) return null;
  const alpha = 2 / (period + 1);
  return values.slice(period).reduce((avg, x) => avg + alpha * (x - avg), values.slice(0, period).reduce((a, b) => a + b, 0) / period);
}

function wilder(values: number[], period: number): number | null {
  if (values.length < period) return null;
  return values.slice(period).reduce((avg, x) => (avg * (period - 1) + x) / period, values.slice(0, period).reduce((a, b) => a + b, 0) / period);
}

export function technical(bars: readonly Bar[], rules: Rules, asOf: number, intervalMs: number): Technical {
  const complete = bars.filter((b) => b.time + intervalMs <= asOf);
  const last = complete.at(-1);
  const recent = complete.slice(-Math.max(130, rules.slowEma + 30, rules.atrPeriod * 2));
  const closes = recent.map((b) => b.close);
  const changes = closes.slice(1).map((x, i) => x - closes[i]);
  const tr = recent.slice(1).map((b, i) => Math.max(b.high - b.low, Math.abs(b.high - recent[i].close), Math.abs(b.low - recent[i].close)));
  const atr = wilder(tr, rules.atrPeriod);
  const typicalAtr = wilder(tr.slice(0, -rules.atrPeriod), rules.atrPeriod);
  const gain = wilder(changes.map((x) => Math.max(0, x)), rules.rsiPeriod);
  const loss = wilder(changes.map((x) => Math.max(0, -x)), rules.rsiPeriod);
  const rsi = gain === null || loss === null ? null : loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss);
  const fast = ema(closes, rules.fastEma), medium = ema(closes, rules.mediumEma), slow = ema(closes, rules.slowEma);
  const day = last ? istDateString(last.time) : null;
  const session = day ? complete.filter((b) => istDateString(b.time) === day) : [];
  const volume = session.reduce((sum, b) => sum + b.volume, 0);
  const vwap = volume > 0 ? session.reduce((sum, b) => sum + (b.high + b.low + b.close) / 3 * b.volume, 0) / volume : null;
  const prior = recent.slice(-21, -1);
  const meanVolume = prior.length ? prior.reduce((s, b) => s + b.volume, 0) / prior.length : 0;
  const pivot = prior.length >= 6 ? { support: Math.min(...prior.map(b => b.low)), resistance: Math.max(...prior.map(b => b.high)) } : null;
  const before = prior.slice(-8, -4), after = prior.slice(-4);
  const structure = before.length < 4 ? null : Math.min(...after.map(b => b.low)) > Math.min(...before.map(b => b.low)) && Math.max(...after.map(b => b.high)) > Math.max(...before.map(b => b.high))
    ? "Higher highs/lows" : Math.min(...after.map(b => b.low)) < Math.min(...before.map(b => b.low)) && Math.max(...after.map(b => b.high)) < Math.max(...before.map(b => b.high))
      ? "Lower highs/lows" : "Mixed";
  const trend = !last || fast === null || medium === null || slow === null || rsi === null ? null
    : (fast > medium && medium > slow ? 2 : fast < medium && medium < slow ? -2 : 0)
      + (rsi > 55 ? 1 : rsi < 45 ? -1 : 0)
      + (vwap === null ? 0 : last.close > vwap ? 1 : last.close < vwap ? -1 : 0)
      + (structure === "Higher highs/lows" ? 1 : structure === "Lower highs/lows" ? -1 : 0);
  const bias = trend === null ? null : trend >= 4 ? "Strong bullish" : trend >= 2 ? "Moderately bullish" : trend <= -4 ? "Strong bearish" : trend <= -2 ? "Moderately bearish" : "Sideways";
  const volatility = atr === null || typicalAtr === null || typicalAtr <= 0 ? null : atr / typicalAtr >= 1.5 ? "High volatility" : atr / typicalAtr <= 0.7 ? "Low volatility" : "Typical volatility";
  return { bias, volatility, time: last ? last.time + intervalMs : null, price: last?.close ?? null, fast, medium, slow, rsi, atr, vwap,
    support: pivot?.support ?? null, resistance: pivot?.resistance ?? null, volume: last?.volume ?? null,
    relativeVolume: last && meanVolume > 0 ? last.volume / meanVolume : null, structure, trend };
}
