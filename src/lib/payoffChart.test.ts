import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { curveBreakevens, niceTicks, payoffChartHeight } from "@/lib/payoffChart";

describe("payoffChartHeight", () => {
  it("follows the width, but never makes the chart taller than 380px, so it fits one screen on a wide window", () => {
    assert.equal(payoffChartHeight(700), 280);
    assert.equal(payoffChartHeight(900), 360);
    assert.equal(payoffChartHeight(1431), 380);
    assert.equal(payoffChartHeight(2560), 380);
  });

  it("keeps a phone-width chart readable: at least 240px tall", () => {
    assert.equal(payoffChartHeight(309), 240);
    assert.equal(payoffChartHeight(0), 240);
  });
});

describe("niceTicks", () => {
  it("picks round values inside the range", () => {
    assert.deepEqual(niceTicks(24000, 26800, 6), [24000, 24500, 25000, 25500, 26000, 26500]);
  });

  it("writes an exact zero where the range crosses it", () => {
    const ticks = niceTicks(-80000, 20000, 5);
    assert.ok(ticks.includes(0));
    assert.ok(ticks.every((t) => t >= -80000 && t <= 20000));
  });

  it("does not loop or throw on a flat range", () => {
    assert.ok(niceTicks(5, 5, 4).length > 0);
  });
});

describe("curveBreakevens", () => {
  it("finds the level where the expiry curve crosses zero, between the two samples", () => {
    // A short call: +17,550 up to the strike, then losing 1 per point; crosses zero between 25,600 and 25,700.
    const points = [
      { spot: 25500, expiry: 7800 },
      { spot: 25600, expiry: 1300 },
      { spot: 25700, expiry: -5200 },
    ];
    const [be] = curveBreakevens(points);
    assert.ok(Math.abs(be - 25620) < 0.5, String(be));
  });

  it("finds both ends of a profit tent (two breakevens)", () => {
    const points = [
      { spot: 100, expiry: -50 },
      { spot: 110, expiry: 50 },
      { spot: 120, expiry: -50 },
    ];
    assert.deepEqual(curveBreakevens(points), [105, 115]);
  });

  it("is empty when the curve never crosses zero", () => {
    assert.deepEqual(curveBreakevens([{ spot: 1, expiry: 5 }, { spot: 2, expiry: 9 }]), []);
    assert.deepEqual(curveBreakevens([{ spot: 1, expiry: -5 }, { spot: 2, expiry: -9 }]), []);
    assert.deepEqual(curveBreakevens([]), []);
  });
});
