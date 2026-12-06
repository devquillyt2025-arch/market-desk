import { DEFAULT_LOT_SIZES, INSTRUMENTS, type Instrument } from "@/lib/types";

export type OptionSide = "CE" | "PE";
export type Contract = { instrument: Instrument; expiry: string; strike: number | null; type: OptionSide | "FUT" };
export type Bar = { time: number; open: number; high: number; low: number; close: number; volume: number };
export type Greeks = { delta: number | null; gamma: number | null; theta: number | null; vega: number | null };
export type Quote = {
  key: string; premium: number | null; bid: number | null; ask: number | null; bidSize: number | null; askSize: number | null;
  volume: number | null; oi: number | null; oiChange: number | null; lastTrade: number | null; asOf: number | null;
  previousClose?: number | null;
};
export type Option = Contract & Greeks & { strike: number; type: OptionSide; quote: Quote; iv: number | null; underlyingKey?: string };
export type Fill = Contract & {
  id: string; side: "buy" | "sell"; units: number; price: number; date: string; time: number | null;
  sequence: string; fee: number | null; source: "broker" | "paper";
  key?: string; orderId?: string;
};
export type Funds = { used: number; available: number };
export type MarketSnapshot = { asOf: number; underlying: Quote | null; futureKey?: string | null; quotes: Record<string, Quote>; session: string | null; issues: string[] };
export type Journal = {
  fills: Fill[]; asOf: number; from: string; coverage: "complete" | "partial"; issues: string[];
  filedGross: number | null; filedCharges: number | null; filedThrough: string | null;
  funds: { commodity: Funds | null; equity: Funds | null };
};

export const DEFAULT_RULES = {
  lotSize: 0, callLots: 1, putLots: 1, capital: 0,
  tradeLoss: 3000, portfolioLoss: 10000, dailyLoss: 5000,
  profitTrigger: 5000, giveback: 2000, minProfit: 500, minReentry: 400, minRewardRisk: 1.25,
  targetPct: 25, stopPct: 25, brokerage: 30, exchangePct: 0, taxPct: 0, stampPct: 0, customFees: 0,
  slippageBps: 10, cooldown: 15, maxReentries: 3, marginLimit: 75, minExpiryDays: 2,
  maxSpreadPct: 4, minVolume: 10, minOi: 10, maxAbsDelta: 0.45, deltaRisk: 6000,
  fastEma: 9, mediumEma: 20, slowEma: 50, rsiPeriod: 14, atrPeriod: 14, maxQuoteAge: 120,
};
export type Rules = typeof DEFAULT_RULES;
export type RuleKey = keyof Rules;
export type Settings = { instrument: Instrument; mode: "advisory" | "paper"; rules: Rules };
export const DEFAULT_SETTINGS: Settings = { instrument: "NATURALGAS", mode: "advisory", rules: DEFAULT_RULES };

export const contractId = (c: Contract) => `${c.instrument}|${c.expiry}|${c.type}|${c.strike ?? ""}`;
export const validInstrument = (value: unknown): value is Instrument => typeof value === "string" && INSTRUMENTS.includes(value as Instrument);
export const unitsPerLot = (settings: Settings, instrument = settings.instrument) =>
  (instrument === settings.instrument ? settings.rules.lotSize : 0) || DEFAULT_LOT_SIZES[instrument];
export const entryUnits = (settings: Settings, type: OptionSide) =>
  unitsPerLot(settings) * (type === "CE" ? settings.rules.callLots : settings.rules.putLots);
export const validDate = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const ms = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(value);
};
