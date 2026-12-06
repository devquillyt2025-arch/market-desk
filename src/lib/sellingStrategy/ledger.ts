import { calculateBrokerage, derivativeSegmentFor } from "@/lib/calculateBrokerage";

import { contractId, type Contract, type Fill, type Rules } from "@/lib/sellingStrategy/types";

export function orderFee(contract: Contract, side: Fill["side"], price: number, units: number, rules: Rules, date: string): number {
  if (price < 0 || units <= 0) return 0;
  const base = calculateBrokerage(derivativeSegmentFor(contract.instrument, contract.type === "FUT"), [
    { buyPrice: side === "buy" ? price : 0, sellPrice: side === "sell" ? price : 0 },
  ], units, date);
  const turnover = price * units;
  const exchange = rules.exchangePct > 0 ? turnover * rules.exchangePct / 100 : base.transactionCharges;
  const tax = rules.taxPct > 0 && (side === "sell" || contract.type === "FUT") ? turnover * rules.taxPct / 100 : base.stt;
  const stamp = rules.stampPct > 0 && side === "buy" ? turnover * rules.stampPct / 100 : base.stampDuty;
  const gst = (rules.brokerage + exchange + base.sebiCharges) * 0.18;
  return Math.round(100 * (rules.brokerage + exchange + tax + stamp + base.sebiCharges + gst + rules.customFees)) / 100;
}

export type Exit = { price: number; feePerUnit: number; date: string; time: number | null };
export type ContractHistory = { lastEntry: number | null; exit: Exit | null; reentries: number; pendingExits?: readonly ClosedShort[] };
type Lot = { fill: Fill; remaining: number; feePerUnit: number };
type ClosedShort = Exit & { remaining: number; original: number; originalFee: number };
type Book = ContractHistory & { lots: Lot[]; pendingExits: ClosedShort[] };
export type LedgerRow = Fill & {
  kind: "Sell" | "Buy" | "Buy back" | "Sell to close" | "Re-sell";
  charges: number; realizedGross: number | null; realizedNet: number | null; reentryEdge: number | null;
  cumulativeNet: number;
  actualAtReentry: number | null; continuousAtReentry: number | null;
};

export function reentryReference(history: ContractHistory | undefined, units: number): Exit | null {
  const newest = history?.exit;
  if (!newest) return null;
  let remaining = units;
  let value = 0, fees = 0;
  for (const exit of history.pendingExits ?? []) {
    const matched = Math.min(remaining, exit.remaining);
    value += exit.price * matched;
    fees += exit.feePerUnit * matched;
    remaining -= matched;
    if (!remaining) break;
  }
  return { ...newest, price: (value + newest.price * remaining) / units, feePerUnit: (fees + newest.feePerUnit * remaining) / units };
}

function estimateCharges(fills: Fill[], rules: Rules) {
  const grouped = new Map<string, Fill[]>();
  for (const fill of fills) {
    const group = fill.orderId ? `${fill.date}|${contractId(fill)}|${fill.side}|${fill.orderId}` : fill.id;
    const rows = grouped.get(group) ?? [];
    rows.push(fill);
    grouped.set(group, rows);
  }
  const byFill = new Map<string, number>();
  for (const rows of grouped.values()) {
    const first = rows[0];
    const units = rows.reduce((sum, fill) => sum + fill.units, 0);
    const weightedPrice = rows.reduce((sum, fill) => sum + fill.price * fill.units, 0) / units;
    const charges = orderFee(first, first.side, weightedPrice, units, rules, first.date);
    for (const fill of rows) byFill.set(fill.id, fill.fee ?? charges * fill.units / units);
  }
  return byFill;
}

export function buildLedger(fills: readonly Fill[], rules: Rules) {
  const unique = new Map(fills.map(fill => [fill.id, fill]));
  const ordered = [...unique.values()].sort((a, b) => a.date.localeCompare(b.date)
    || (a.time !== null && b.time !== null ? a.time - b.time : 0)
    || a.sequence.localeCompare(b.sequence, "en", { numeric: true }) || a.id.localeCompare(b.id));
  const books = new Map<string, Book>();
  const rows: LedgerRow[] = [];
  const chargeByFill = estimateCharges(ordered, rules);
  let gross = 0, net = 0, fees = 0, edge = 0, peak = 0, drawdown = 0;

  for (const fill of ordered) {
    const key = contractId(fill);
    const book = books.get(key) ?? { lastEntry: null, exit: null, reentries: 0, lots: [], pendingExits: [] };
    books.set(key, book);
    const charges = chargeByFill.get(fill.id)!;
    const feePerUnit = charges / fill.units;
    let remaining = fill.units, closed = 0, realizedGross = 0, realizedCosts = 0, reentryEdge: number | null = null;
    let actualAtReentry: number | null = null, continuousAtReentry: number | null = null;
    while (remaining > 0 && book.lots[0] && book.lots[0].fill.side !== fill.side) {
      const lot = book.lots[0];
      const units = Math.min(lot.remaining, remaining);
      realizedGross += units * (fill.price - lot.fill.price) * (lot.fill.side === "buy" ? 1 : -1);
      realizedCosts += units * (feePerUnit + lot.feePerUnit);
      if (fill.side === "buy") book.pendingExits.push({ price: fill.price, feePerUnit, date: fill.date, time: fill.time,
        remaining: units, original: lot.fill.price, originalFee: lot.feePerUnit });
      remaining -= units;
      closed += units;
      lot.remaining -= units;
      if (lot.remaining === 0) book.lots.shift();
    }

    let kind: LedgerRow["kind"] = fill.side === "buy" ? "Buy" : "Sell";
    if (closed > 0) {
      kind = fill.side === "buy" ? "Buy back" : "Sell to close";
      if (fill.side === "buy") {
        book.exit = { price: fill.price, feePerUnit, date: fill.date, time: fill.time };
      }
    }
    if (remaining > 0) {
      if (fill.side === "sell") {
        book.lastEntry = fill.price;
        let claimed = remaining;
        while (claimed > 0 && book.pendingExits[0]) {
          const prior = book.pendingExits[0];
          const units = Math.min(prior.remaining, claimed);
          reentryEdge = (reentryEdge ?? 0) + (fill.price - prior.price - prior.feePerUnit - feePerUnit) * units;
          actualAtReentry = (actualAtReentry ?? 0) + (prior.original - prior.price - prior.originalFee - prior.feePerUnit - feePerUnit) * units;
          continuousAtReentry = (continuousAtReentry ?? 0) + (prior.original - fill.price - prior.originalFee) * units;
          prior.remaining -= units;
          claimed -= units;
          if (prior.remaining === 0) book.pendingExits.shift();
        }
        if (reentryEdge !== null) {
          kind = "Re-sell";
          book.reentries++;
        }
      }
      book.lots.push({ fill, remaining, feePerUnit });
    }
    const realizedNet = realizedGross - realizedCosts;
    gross += realizedGross;
    net += realizedNet;
    fees += charges;
    edge += reentryEdge ?? 0;
    peak = Math.max(peak, net);
    drawdown = Math.max(drawdown, peak - net);
    rows.push({ ...fill, kind, charges, realizedGross: closed ? realizedGross : null, realizedNet: closed ? realizedNet : null,
      reentryEdge, cumulativeNet: net, actualAtReentry, continuousAtReentry });
  }
  const positions = [...books.values()].flatMap(b => b.lots);
  return {
    rows, histories: books as ReadonlyMap<string, ContractHistory>, positions, gross, net, fees, edge, drawdown,
    openFees: positions.reduce((sum, lot) => sum + lot.feePerUnit * lot.remaining, 0),
  };
}

export function paperDayPnl(ledger: ReturnType<typeof buildLedger>, date: string, marks: ReadonlyMap<string, number>, previous: ReadonlyMap<string, number>): number | null {
  const relevant = ledger.rows.filter(row => row.date <= date);
  const balances = new Map<string, number>();
  let pnl = 0;
  for (const row of relevant) {
    const key = contractId(row);
    const units = (row.side === "buy" ? 1 : -1) * row.units;
    if (row.date === date) pnl -= row.price * units + row.charges;
    else balances.set(key, (balances.get(key) ?? 0) + units);
  }
  for (const [key, units] of balances) {
    if (units === 0) continue;
    const mark = previous.get(key);
    if (mark === undefined) return null;
    pnl -= mark * units;
  }
  for (const row of relevant.filter(row => row.date === date)) {
    const key = contractId(row);
    balances.set(key, (balances.get(key) ?? 0) + (row.side === "buy" ? 1 : -1) * row.units);
  }
  for (const [key, units] of balances) {
    if (units === 0) continue;
    const mark = marks.get(key);
    if (mark === undefined) return null;
    pnl += mark * units;
  }
  return pnl;
}
