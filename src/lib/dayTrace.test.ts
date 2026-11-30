import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { TRACE_POINTS, traceCloses, withLivePrice } from "@/lib/dayTrace";

const MINUTE = 60_000;
const OPEN = Date.parse("2026-11-18T09:00:00+05:30");

/** `count` one-minute candles from the open, each closing one point above the last (so a trace's order is easy to check). */
function rising(count: number, startAt = 0): { t: number; o: number; c: number }[] {
  return Array.from({ length: count }, (_, i) => ({ t: OPEN + (startAt + i) * MINUTE, o: 100 + i, c: 101 + i }));
}

describe("traceCloses", () => {
  it("is empty without candles", () => {
    assert.deepEqual(traceCloses([]), []);
  });

  it("starts at the session's opening price and then follows each close, while there are few enough to keep them all", () => {
    assert.deepEqual(traceCloses(rising(3)), [100, 101, 102, 103]);
  });

  it("reduces a whole session to at most the point limit, from the open to the last close, in order", () => {
    const day = rising(14 * 60 + 55); // 09:00 to 23:54
    const prices = traceCloses(day);
    assert.ok(prices.length <= TRACE_POINTS, String(prices.length));
    assert.ok(prices.length > TRACE_POINTS - 3, "keeps nearly every point it is allowed");
    assert.equal(prices[0], 100);
    assert.equal(prices.at(-1), 101 + day.length - 1);
    for (let i = 1; i < prices.length; i++) assert.ok(prices[i] > prices[i - 1]);
  });

  it("spreads the points evenly over time, not over candles: a burst of candles does not take over the trace", () => {
    // 600 candles in the first 30 minutes (a feed that repeats itself), then one every minute for 9 hours. The first half hour is
    // 30 / 570 of the session, so it can have only a few of the points.
    const burst = Array.from({ length: 600 }, (_, i) => ({ t: OPEN + (i * 30 * MINUTE) / 600, o: 100, c: 100 }));
    const rest = Array.from({ length: 540 }, (_, i) => ({ t: OPEN + (30 + i) * MINUTE, o: 200, c: 200 }));
    const prices = traceCloses([...burst, ...rest]);
    const early = prices.filter((p) => p === 100).length;
    assert.ok(early <= 6, `${early} of ${prices.length} points are the first half hour`);
  });

  it("skips a stretch with no candles (a halt) rather than inventing a price for it", () => {
    const morning = rising(200);
    const evening = rising(200, 600).map((c) => ({ ...c, c: c.c + 1000, o: c.o + 1000 }));
    const prices = traceCloses([...morning, ...evening], 20);
    assert.ok(prices.length < 20);
    assert.equal(prices.at(-1), 1000 + 101 + 199);
  });

  it("works on one candle", () => {
    assert.deepEqual(traceCloses([{ t: OPEN, o: 7, c: 8 }]), [7, 8]);
  });
});

describe("withLivePrice", () => {
  it("ends the trace on the live price, so its dot is the price on the card", () => {
    assert.deepEqual(withLivePrice([10, 11, 12], 12.5), [10, 11, 12.5]);
  });

  it("does not change the trace it is given", () => {
    const prices = [10, 11, 12];
    withLivePrice(prices, 99);
    assert.deepEqual(prices, [10, 11, 12]);
  });

  it("keeps the trace as it is when there is no usable live price", () => {
    for (const live of [null, undefined, Number.NaN, 0, -3]) assert.deepEqual(withLivePrice([10, 11], live), [10, 11]);
  });

  it("has nothing to draw when the trace is empty", () => {
    assert.deepEqual(withLivePrice([], 5), []);
  });
});
