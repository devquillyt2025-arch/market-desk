import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { agoText, priceAxisTicks } from "@/app/commodities/plannerFormat";

describe("agoText", () => {
  it("says just now for the first moment, then counts seconds", () => {
    assert.equal(agoText(0), "just now");
    assert.equal(agoText(1999), "just now");
    assert.equal(agoText(2000), "2 sec ago");
    assert.equal(agoText(7400), "7 sec ago");
    assert.equal(agoText(59_999), "59 sec ago");
  });

  it("moves to minutes at a minute, and to hours and minutes at an hour", () => {
    assert.equal(agoText(60_000), "1 min ago");
    assert.equal(agoText(119_000), "1 min ago");
    assert.equal(agoText(5 * 60_000 + 20_000), "5 min ago");
    assert.equal(agoText(3_600_000), "1h 00m ago");
    assert.equal(agoText(2 * 3_600_000 + 5 * 60_000), "2h 05m ago");
  });

  it("never goes negative when the clock is a moment behind", () => {
    assert.equal(agoText(-5000), "just now");
  });
});

describe("priceAxisTicks", () => {
  it("uses five-paise labels for a narrow candle range", () => {
    assert.deepEqual(priceAxisTicks(326.42, 326.46), [326.55, 326.5, 326.45, 326.4, 326.35]);
  });

  it("keeps a nonzero axis for a flat chart", () => {
    assert.deepEqual(priceAxisTicks(326.4, 326.4), [326.45, 326.4, 326.35]);
  });

  it("spaces labels on wider ranges and still covers the candle extremes", () => {
    const [high, ...ticks] = priceAxisTicks(228.1, 334);
    assert.ok(high > 334 && ticks.at(-1)! < 228.1);
    assert.ok(ticks.length <= 5);
    assert.ok([high, ...ticks].every((price) => Math.round(price * 100) % 5 === 0));
  });
});
