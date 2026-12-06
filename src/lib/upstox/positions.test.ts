import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { computePortfolioRow, futureGroupKey } from "@/lib/calculatePortfolio";
import { positionsAtOpen } from "@/lib/natgasDesk";
import type { LivePortfolioEntry } from "@/lib/types";
import { planPositionSync, positionDayPnl } from "@/lib/upstoxSync";

import type { PositionContract } from "@/lib/upstox/contracts";
import { normalizeUpstoxPositions } from "@/lib/upstox/positions";

const FUTURE = "MCX_FO|1";
const OPTION = "MCX_FO|2";
const CONTRACTS = new Map<string, PositionContract>([
  [FUTURE, { instrument: "NATURALGAS", strike: null, optionType: null, expiry: "2026-12-28", lotSize: 1250 }],
  [OPTION, { instrument: "NATURALGAS", strike: 335, optionType: "PE", expiry: "2026-12-23", lotSize: 1250 }],
]);
const contractFor = (key: string) => CONTRACTS.get(key);

// Upstox's carried short: 658 is two lots at 329 before the lot multiplier.
const CARRIED = {
  instrument_token: FUTURE,
  multiplier: 1250,
  average_price: 329,
  overnight_sell_quantity: 2,
  overnight_sell_amount: 658,
  last_price: 326.4,
  close_price: 326.7,
};

const SAVED: LivePortfolioEntry = {
  id: "future",
  user_id: null,
  entry_date: "2026-12-02",
  instrument: "NATURALGAS",
  strike_price: null,
  option_type: null,
  expiry_date: "2026-12-28",
  closing_date: null,
  lots: 2,
  side: "sell",
  buy_price: 325.37,
  sell_price: 325.37,
  pnl: 0,
  status: "hold",
  remarks: null,
  created_at: "2026-12-02T00:00:00Z",
  updated_at: "2026-12-02T00:00:00Z",
};

describe("normalizing Upstox commodity positions", () => {
  it("normalizes the carried short and repairs its stale saved average without a trade today", () => {
    const { positions: [short] } = normalizeUpstoxPositions([CARRIED], contractFor);
    assert.equal(short.quantity, -2500);
    assert.equal(short.overnightQuantity, -2500);
    assert.equal(short.sellValue, 822500);
    assert.equal(short.averagePrice, 329);
    assert.equal(short.averagePriceFromBroker, true);

    const { updates, inserts, closes } = planPositionSync([SAVED], [short], "2026-12-03");
    assert.equal(inserts.length + closes.length, 0);
    assert.equal(updates.length, 1);
    const { input } = updates[0];
    assert.deepEqual([input.entryDate, input.lots, input.sellPrice, input.buyPrice], ["2026-12-02", 2, 329, 329]);
    const corrected = { ...SAVED, buy_price: input.buyPrice, sell_price: input.sellPrice };
    assert.deepEqual(planPositionSync([corrected], [short], "2026-12-03"), { updates: [], inserts: [], closes: [] });

    const row = computePortfolioRow(corrected, {}, undefined, {
      [futureGroupKey("NATURALGAS", "2026-12-28")]: { instrumentKey: FUTURE, ltp: 326.4, prevClose: 326.7, oi: null, volume: null },
    });
    assert.equal(row.livePnl, 6500);
    const estimate = positionsAtOpen([row], (329.75 / 326.4 - 1) * 100, Date.parse("2026-12-03T02:00:00+05:30"), Date.parse("2026-12-03T09:00:00+05:30"));
    assert.equal(estimate.rows[0].entryPrice, 329);
    assert.ok(Math.abs(estimate.totalAtOpen - (-1875)) < 1e-6);
  });

  it("takes the net basis, weighting open products and excluding squared-off trades", () => {
    const extraShort = { instrument_token: FUTURE, multiplier: 1250, average_price: 331, day_sell_quantity: 1, day_sell_value: 413750 };
    const closed = { instrument_token: FUTURE, multiplier: 1250, day_buy_quantity: 1, day_sell_quantity: 1, day_buy_value: 426250, day_sell_value: 437500 };
    const { positions: [short] } = normalizeUpstoxPositions([CARRIED, extraShort, closed], contractFor);
    assert.equal(short.quantity, -3750);
    assert.equal(short.averagePrice, 329.67);
    assert.equal(short.averagePriceFromBroker, true);
    assert.equal(short.daySellValue, 413750 + 437500);
  });

  it("scales carried option amounts once and keeps today's full rupee value", () => {
    const closed = { instrument_token: OPTION, multiplier: 1250, overnight_sell_quantity: 1, overnight_sell_amount: 32.4, day_buy_quantity: 1, day_buy_value: 33750, close_price: 27.8 };
    const { positions: [option] } = normalizeUpstoxPositions([closed], contractFor);
    assert.equal(option.quantity, 0);
    assert.equal(option.averagePrice, null);
    assert.equal(option.dayBuyValue, 33750);
    assert.equal(option.sellValue - option.buyValue, 6750);
    assert.equal(positionDayPnl(option, null), 1000);
  });

  it("uses turnover as a fallback and keeps a carried row when its basis is missing", () => {
    const { positions: [fallback] } = normalizeUpstoxPositions([{ ...CARRIED, average_price: 0 }], contractFor);
    assert.equal(fallback.averagePrice, 329);
    assert.equal(fallback.averagePriceFromBroker, false);
    assert.equal(planPositionSync([SAVED], [fallback], "2026-12-03").updates.length, 0);

    const { positions: [missing] } = normalizeUpstoxPositions([{ ...CARRIED, average_price: 0, overnight_sell_amount: 0 }], contractFor);
    assert.deepEqual(planPositionSync([SAVED], [missing], "2026-12-03"), { updates: [], inserts: [], closes: [] });
  });
});
