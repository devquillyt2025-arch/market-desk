import assert from "node:assert/strict";
import { test } from "node:test";

import { prepareSessionReport, readSessionReport } from "@/lib/upstox/sessionReport";

const date = "2026-12-04";
const token = "fixture";
const key = "MCX_FO|123";
const carried = { instrument_token: key, product: "D", multiplier: 1250, overnight_quantity: -2, quantity: -1,
  day_buy_quantity: 1, day_sell_quantity: 0, realised: 3625 };
const fill = { instrument_token: key, product: "D", order_id: "100", transaction_type: "BUY", order_timestamp: `${date} 10:15:00` };
const fillOne = { ...fill, trade_id: "1", quantity: 1, average_price: 16.50 };

test("uses broker booked P&L for a partial close of a carried MCX position", () => {
  const { groups, orders } = prepareSessionReport(date, [fillOne, fillOne, { ...fillOne, order_timestamp: "2026-12-03 10:00:00", trade_id: "2" }], [carried]);
  assert.equal(groups.COM.fills, 1);
  assert.equal(groups.COM.orders, 1);
  assert.equal(groups.COM.bookedGross, 3625);
  assert.deepEqual(orders.map(order => [order.quantity, order.value]), [[1250, 20625]]);
});

test("does not use realized P&L when snapshots have different quantities", () => {
  const summary = prepareSessionReport(date, [fillOne], [{ ...carried, day_buy_quantity: 2 }]);
  assert.equal(summary.groups.COM.bookedGross, null);
  assert.equal(summary.groups.FO.bookedGross, 0);
});

test("quotes charges once per split order using underlying units and the weighted price", async t => {
  const quotes: URLSearchParams[] = [];
  const tradeBook = [fillOne, { ...fill, trade_id: "2", quantity: 1, average_price: 17.5 }];
  t.mock.method(globalThis, "fetch", async (input: string) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/get-trades-for-day")) return Response.json({ data: tradeBook });
    if (url.pathname.endsWith("/short-term-positions")) return Response.json({ data: [{ ...carried, day_buy_quantity: 2 }] });
    assert.ok(url.pathname.endsWith("/charges/brokerage"));
    quotes.push(url.searchParams);
    return Response.json({ data: { charges: { total: 59.32 } } });
  });
  const result = await readSessionReport(token, date);
  assert.ok("segments" in result);
  assert.equal(result.segments.COM.estimatedCharges, 59.32);
  assert.equal(result.segments.COM.fills, 2);
  assert.equal(result.segments.COM.orders, 1);
  assert.equal(quotes.length, 1);
  assert.equal(quotes[0].get("quantity"), "2500");
  assert.equal(quotes[0].get("price"), "17");
});

test("withholds a charge estimate when a split fill has no price", async t => {
  t.mock.method(globalThis, "fetch", async (input: string) => {
    if (input.endsWith("/get-trades-for-day")) return Response.json({ data: [fillOne, { ...fill, trade_id: "2", quantity: 1 }] });
    if (input.endsWith("/short-term-positions")) return Response.json({ data: [{ ...carried, day_buy_quantity: 2 }] });
    assert.fail("Should not quote brokerage on only part of a split order");
  });
  const result = await readSessionReport(token, date);
  assert.ok("segments" in result);
  assert.equal(result.segments.COM.bookedGross, 3625);
  assert.equal(result.segments.COM.estimatedCharges, null);
});
