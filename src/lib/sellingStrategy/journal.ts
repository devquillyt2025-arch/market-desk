import { addDays, istDateString } from "@/lib/calculateStrategy";
import { DEFAULT_LOT_SIZES } from "@/lib/types";
import { getHistoricalFills, isUpstoxGetError, num, upstoxData, upstoxGet, type FillsSegment, type HistoricalFill } from "@/lib/upstox/api";
import { getOptionContracts, type PositionContract } from "@/lib/upstox/contracts";
import { getIndexFutures } from "@/lib/upstox/futures";
import { getMcxContracts, isMcxError } from "@/lib/upstox/mcx";
import { fyStartOf, getPnlCharges, getPnlReportRows } from "@/lib/upstox/pnlReport";
import { reportRowsToTrades } from "@/lib/upstox/reportTrades";

import { numberOrNull } from "@/lib/sellingStrategy/market";
import { validDate, validInstrument, type Fill, type Funds, type Journal } from "@/lib/sellingStrategy/types";

const SEGMENTS: FillsSegment[] = ["COM", "FO"];
export const JOURNAL_DAYS = 120;

export function historicalFill(row: HistoricalFill, segment: FillsSegment): Fill | null {
  const type = row.optionType === "CE" || row.optionType === "PE" ? row.optionType : "FUT";
  if (!validInstrument(row.symbol) || !validDate(row.date) || !validDate(row.expiry) || !row.tradeId ||
    row.quantity <= 0 || row.price <= 0 || (type !== "FUT" && row.strike <= 0)) return null;
  return { instrument: row.symbol, expiry: row.expiry, strike: type === "FUT" ? null : row.strike, type, date: row.date,
    id: `broker|${segment}|${row.date}|${row.tradeId}`, sequence: row.tradeId, time: null,
    side: row.side === "BUY" ? "buy" : "sell", price: row.price, source: "broker", fee: null,
    units: row.quantity * (segment === "COM" ? DEFAULT_LOT_SIZES[row.symbol] : 1) };
}

export function dayFill(row: Record<string, unknown>, contract: PositionContract): Fill | null {
  const key = String(row.instrument_token ?? row.instrument_key ?? "");
  const mcx = key.startsWith("MCX_FO|");
  const orderTime = String(row.order_timestamp ?? "");
  const date = orderTime.slice(0, 10);
  const time = Date.parse(orderTime.replace(" ", "T").replace(/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?)$/, "$1+05:30"));
  const sequence = String(row.trade_id ?? "");
  const quantity = num(row.quantity), price = num(row.average_price ?? row.price);
  const side = row.transaction_type;
  if (!validDate(date) || !sequence || quantity <= 0 || price <= 0 || (side !== "BUY" && side !== "SELL")) return null;
  return { id: `broker|${mcx ? "COM" : "FO"}|${date}|${sequence}`, instrument: contract.instrument,
    type: contract.optionType ?? "FUT", strike: contract.strike, expiry: contract.expiry, date, sequence,
    time: Number.isFinite(time) ? time : null, units: quantity * (mcx ? contract.lotSize : 1),
    price, side: side === "BUY" ? "buy" : "sell", source: "broker", fee: null,
    orderId: typeof row.order_id === "string" && row.order_id ? row.order_id : undefined };
}

function fundsFrom(value: unknown): Funds | null {
  const data = value as { used_margin?: unknown; available_margin?: unknown } | undefined;
  const used = numberOrNull(data?.used_margin), available = numberOrNull(data?.available_margin);
  return used !== null && available !== null ? { used: Math.max(0, used), available } : null;
}

async function history(token: string, from: string, through: string) {
  const periods = [...new Set([fyStartOf(from), fyStartOf(through)])].map(fyStart => ({
    fyStart, range: { from: from > `${fyStart}-04-01` ? from : `${fyStart}-04-01`, to: through < `${fyStart + 1}-03-31` ? through : `${fyStart + 1}-03-31` },
  }));
  const [segments, reports] = await Promise.all([
    Promise.all(SEGMENTS.map(async segment => ({ segment, result: await getHistoricalFills(token, from, through, segment) }))),
    Promise.all(SEGMENTS.flatMap(segment => periods.map(async period => {
      const scope = { segment, ...period };
      const [report, charges] = await Promise.all([getPnlReportRows(token, scope), getPnlCharges(token, scope)]);
      return { segment, report, charges };
    }))),
  ]);
  const issues: string[] = [];
  const fills = segments.flatMap(({ segment, result }) => {
    if (isUpstoxGetError(result)) {
      issues.push(`${segment} fill history unavailable.`);
      return [];
    }
    return result.fills.flatMap(row => {
      const fill = historicalFill(row, segment);
      return fill ? [fill] : [];
    });
  });
  const hasReport = reports.every(r => !isUpstoxGetError(r.report));
  const hasCharges = reports.every(r => !isUpstoxGetError(r.charges));
  const filedGross = hasReport ? reports.reduce((sum, { report, segment }) =>
    sum + ("rows" in report ? reportRowsToTrades(report.rows, segment).reduce((pnl, trade) => pnl + trade.pnl, 0) : 0), 0) : null;
  const filedCharges = hasCharges ? reports.reduce((sum, { charges }) => sum + ("charges" in charges ? charges.charges.total : 0), 0) : null;
  return { fills, issues, filedGross, filedCharges };
}

let historyCache: { token: string; day: string; at: number; data: ReturnType<typeof history> } | undefined;

export async function brokerJournal(token: string, now: number): Promise<Journal> {
  const today = istDateString(now), from = addDays(today, -JOURNAL_DAYS), through = addDays(today, -1);
  if (!historyCache || historyCache.token !== token || historyCache.day !== today || now - historyCache.at > 5 * 60_000) {
    historyCache = { token, day: today, at: now, data: history(token, from, through) };
  }
  const [historical, daybook, balance] = await Promise.all([
    historyCache.data,
    upstoxGet(token, "/v2/order/trades/get-trades-for-day"),
    upstoxGet(token, "/v2/user/get-funds-and-margin"),
  ]);
  const issues = [...historical.issues];
  const dayRows = isUpstoxGetError(daybook) ? null : upstoxData(daybook.body);
  const unique = new Map(historical.fills.map(f => [f.id, f]));
  if (!Array.isArray(dayRows)) issues.push("Today’s trade book is unavailable.");
  else if (dayRows.length) {
    const rows = dayRows as Record<string, unknown>[];
    const keys = rows.map(row => String(row.instrument_token ?? row.instrument_key ?? ""));
    const [mcx, options] = await Promise.all([
      keys.some(key => key.startsWith("MCX_FO|")) ? getMcxContracts() : Promise.resolve(null),
      keys.some(key => /^(NSE|BSE)_FO\|/.test(key)) ? getOptionContracts(token) : Promise.resolve(null),
    ]);
    const indexOptions = options && !isUpstoxGetError(options) ? options.contracts : null;
    const exchanges = new Set(keys.filter(key => /^(NSE|BSE)_FO\|/.test(key) && !indexOptions?.has(key))
      .map(key => key.startsWith("NSE") ? "NSE" as const : "BSE" as const));
    const futures = exchanges.size ? await getIndexFutures(exchanges) : null;
    const mcxContracts = mcx && !isMcxError(mcx) ? mcx.contracts : null;
    const futureContracts = futures && !isUpstoxGetError(futures) ? futures.contracts : null;
    let unavailable = false;
    rows.forEach((row, i) => {
      const key = keys[i];
      if (!/^(MCX|NSE|BSE)_FO\|/.test(key)) return;
      const contract = mcxContracts?.get(key) ?? indexOptions?.get(key) ?? futureContracts?.get(key);
      const fill = contract ? dayFill(row, contract) : null;
      if (fill && fill.date >= through && fill.date <= today) unique.set(fill.id, fill);
      else if (!fill) unavailable = true;
    });
    if (unavailable) issues.push("Some derivative fills could not be matched to a supported contract.");
  }
  const raw = isUpstoxGetError(balance) ? undefined : upstoxData(balance.body) as { commodity?: unknown; equity?: unknown } | undefined;
  return { asOf: now, from, coverage: issues.length ? "partial" : "complete", issues, fills: [...unique.values()],
    filedGross: historical.filedGross, filedCharges: historical.filedCharges, filedThrough: through,
    funds: { commodity: fundsFrom(raw?.commodity), equity: fundsFrom(raw?.equity) } };
}
