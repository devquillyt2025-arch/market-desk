import { round2 } from "@/lib/calculateTrade";
import { isUpstoxGetError, upstoxData, upstoxGet, type UpstoxGetError } from "@/lib/upstox/api";
import { UPSTOX_PNL_SEGMENTS, type UpstoxPnlSegment } from "@/lib/upstox/types";

export type SessionSegment = {
  fills: number;
  orders: number | null;
  bookedGross: number | null;
  estimatedCharges: number | null;
};

export type UpstoxSessionReport = {
  date: string;
  fetchedAt: number;
  segments: Record<UpstoxPnlSegment, SessionSegment>;
};

type Row = Record<string, unknown>;
type Side = "BUY" | "SELL";
type Order = { segment: UpstoxPnlSegment; key: string; product: string; side: Side; quantity: number; value: number };
type Position = { buys: number; sells: number; realized: number | null; multiplier: number | null };

function number(value: unknown): number | null {
  if (typeof value !== "number" && !(typeof value === "string" && value.trim())) return null;
  const result = Number(value);
  return Number.isFinite(result) ? result : null;
}

function segmentOf(key: string): UpstoxPnlSegment | null {
  if (key.startsWith("MCX_FO|")) return "COM";
  if (/^(NSE|BSE)_FO\|/.test(key)) return "FO";
  if (/^(NSE|BSE)_EQ\|/.test(key)) return "EQ";
  return null;
}

/** Reconcile the day book with positions before using the broker's realized P&L, including carry-in and partial closes. */
export function prepareSessionReport(date: string, trades: readonly Row[], positions: readonly Row[]) {
  const groups: Record<UpstoxPnlSegment, SessionSegment> = {
    FO: { fills: 0, orders: 0, bookedGross: 0, estimatedCharges: null },
    COM: { fills: 0, orders: 0, bookedGross: 0, estimatedCharges: null },
    EQ: { fills: 0, orders: 0, bookedGross: 0, estimatedCharges: null },
  };
  const positionMap = new Map<string, Position>();
  for (const position of positions) {
    const key = String(position.instrument_token ?? ""), product = String(position.product ?? "");
    const segment = segmentOf(key);
    if (!segment) continue;
    const buys = number(position.day_buy_quantity), sells = number(position.day_sell_quantity);
    if (!(buys || sells)) continue;
    const id = `${key}|${product}`;
    const old = positionMap.get(id);
    const realized = number(position.realised);
    const multiplier = segment === "COM" ? number(position.multiplier) : 1;
    positionMap.set(id, {
      buys: (old?.buys ?? 0) + (buys ?? 0), sells: (old?.sells ?? 0) + (sells ?? 0),
      realized: realized === null || old?.realized === null ? null : (old?.realized ?? 0) + realized,
      multiplier: multiplier && multiplier > 0 && (!old || old.multiplier === multiplier) ? multiplier : null,
    });
  }

  const orderMap = new Map<string, Order>();
  const unpriced = new Set<string>();
  const fillsByPosition = new Map<string, { buys: number; sells: number }>();
  const invalid = new Set<UpstoxPnlSegment>();
  const seen = new Set<string>();
  for (const trade of trades) {
    const key = String(trade.instrument_token ?? trade.instrument_key ?? "");
    const segment = segmentOf(key);
    if (!segment || String(trade.order_timestamp ?? "").slice(0, 10) !== date) continue;
    const product = String(trade.product ?? "");
    const orderId = String(trade.order_id ?? ""), tradeId = String(trade.trade_id ?? "");
    const identity = `${key}|${orderId}|${tradeId}`;
    if (tradeId && seen.has(identity)) continue;
    if (tradeId) seen.add(identity);
    groups[segment].fills++;
    const side = trade.transaction_type;
    const quantity = number(trade.quantity), price = number(trade.average_price ?? trade.price);
    if (!product || (side !== "BUY" && side !== "SELL") || quantity === null || quantity <= 0) {
      invalid.add(segment);
      groups[segment].orders = null;
      continue;
    }
    const positionId = `${key}|${product}`;
    const totals = fillsByPosition.get(positionId) ?? { buys: 0, sells: 0 };
    totals[side === "BUY" ? "buys" : "sells"] += quantity;
    fillsByPosition.set(positionId, totals);
    // The brokerage endpoint values the order in underlying units. The MCX trade book counts lots.
    const multiplier = segment === "COM" ? positionMap.get(positionId)?.multiplier : 1;
    const id = `${positionId}|${side}|${orderId}`;
    if (unpriced.has(id)) continue;
    if (!orderId || price === null || price <= 0 || !multiplier) {
      if (!orderId) groups[segment].orders = null;
      else {
        unpriced.add(id);
        orderMap.set(id, { segment, key, product, side, quantity: 0, value: 0 });
      }
      continue;
    }
    const units = quantity * multiplier;
    const previous = orderMap.get(id);
    orderMap.set(id, { segment, key, product, side, quantity: (previous?.quantity ?? 0) + units, value: (previous?.value ?? 0) + units * price });
  }

  for (const [id, fills] of fillsByPosition) {
    const position = positionMap.get(id);
    const segment = segmentOf(id)!;
    if (!position || position.realized === null || fills.buys !== position.buys || fills.sells !== position.sells) invalid.add(segment);
    else groups[segment].bookedGross = round2((groups[segment].bookedGross ?? 0) + position.realized);
  }
  for (const id of positionMap.keys()) {
    if (!fillsByPosition.has(id)) invalid.add(segmentOf(id)!);
  }
  for (const segment of invalid) groups[segment].bookedGross = null;
  const orders = [...orderMap.values()];
  for (const segment of UPSTOX_PNL_SEGMENTS) {
    if (groups[segment].orders !== null) groups[segment].orders = orders.filter(order => order.segment === segment).length;
  }
  return { groups, orders };
}

async function orderCharge(token: string, order: Order): Promise<number | null> {
  if (!Number.isSafeInteger(order.quantity) || order.quantity <= 0) return null;
  const params = new URLSearchParams({
    instrument_token: order.key, quantity: String(order.quantity), product: order.product,
    transaction_type: order.side, price: String(round2(order.value / order.quantity)),
  });
  const quote = await upstoxGet(token, `/v2/charges/brokerage?${params}`);
  if (isUpstoxGetError(quote)) return null;
  return number((upstoxData(quote.body) as { charges?: { total?: unknown } } | undefined)?.charges?.total);
}

export async function readSessionReport(token: string, date: string): Promise<UpstoxSessionReport | UpstoxGetError> {
  const [daybook, positions] = await Promise.all([
    upstoxGet(token, "/v2/order/trades/get-trades-for-day"),
    upstoxGet(token, "/v2/portfolio/short-term-positions"),
  ]);
  if (isUpstoxGetError(daybook)) return daybook;
  const trades = upstoxData(daybook.body);
  if (!Array.isArray(trades)) return { error: "Upstox's trade book was missing the expected data.", status: 502 };
  const rawPositions = isUpstoxGetError(positions) ? null : upstoxData(positions.body);
  const { groups, orders } = prepareSessionReport(date, trades, Array.isArray(rawPositions) ? rawPositions : []);
  const estimates: { segment: UpstoxPnlSegment; cost: number | null }[] = [];
  for (let offset = 0; offset < orders.length; offset += 8) {
    estimates.push(...await Promise.all(orders.slice(offset, offset + 8).map(async (order) => ({
      segment: order.segment, cost: await orderCharge(token, order),
    }))));
  }
  for (const segment of UPSTOX_PNL_SEGMENTS) {
    const costs = estimates.filter(estimate => estimate.segment === segment);
    if (groups[segment].orders !== null && costs.every(estimate => estimate.cost !== null)) {
      groups[segment].estimatedCharges = round2(costs.reduce((total, estimate) => total + (estimate.cost ?? 0), 0));
    }
  }
  return { date, fetchedAt: Date.now(), segments: groups };
}
