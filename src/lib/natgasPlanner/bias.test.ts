/** The bias count: shares per reading, their average, where it tips to long or short, and what happens with bars missing. */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { leanOf, plannerBias } from "@/lib/natgasPlanner/bias";

/** `green` green bars, `red` red ones and `none` timeframes with no completed bar. */
const bars = (green: number, red: number, none = 0) => [
  ...Array.from({ length: green }, () => ({ green: true })),
  ...Array.from({ length: red }, () => ({ green: false })),
  ...Array.from({ length: none }, () => ({ green: null })),
];

describe("leanOf", () => {
  it("is long from 60% green, short from 60% red, and neither in between", () => {
    assert.equal(leanOf(60), "long");
    assert.equal(leanOf(59), "mixed");
    assert.equal(leanOf(50), "mixed");
    assert.equal(leanOf(41), "mixed");
    assert.equal(leanOf(40), "short");
    assert.equal(leanOf(0), "short");
    assert.equal(leanOf(100), "long");
  });
});

describe("plannerBias", () => {
  it("counts each reading and averages the two", () => {
    const b = plannerBias(bars(7, 2), bars(5, 4));
    assert.deepEqual(b.heikinAshi, { green: 7, red: 2, greenPct: 78, lean: "long" });
    assert.deepEqual(b.candles, { green: 5, red: 4, greenPct: 56, lean: "mixed" });
    assert.equal(b.greenPct, 67); // 12 of 18
    assert.equal(b.lean, "long");
    assert.equal(b.disagree, false);
  });

  it("leans short when most are red", () => {
    const b = plannerBias(bars(2, 7), bars(3, 6));
    assert.equal(b.greenPct, 28);
    assert.equal(b.lean, "short");
  });

  it("calls an even split no clear bias: 5 of 9 and 4 of 9 are not enough", () => {
    const b = plannerBias(bars(5, 4), bars(4, 5));
    assert.equal(b.greenPct, 50);
    assert.equal(b.lean, "mixed");
    assert.equal(plannerBias(bars(5, 4), bars(5, 4)).lean, "mixed"); // 10 of 18
    assert.equal(plannerBias(bars(6, 3), bars(5, 4)).lean, "long"); // 11 of 18
  });

  it("says when the two readings point opposite ways, even if the average still leans", () => {
    const b = plannerBias(bars(9, 0), bars(3, 6));
    assert.equal(b.disagree, true);
    assert.equal(b.greenPct, 67);
    assert.equal(b.lean, "long");
  });

  it("leaves out timeframes with no completed bar", () => {
    const b = plannerBias(bars(5, 2, 2), bars(2, 5, 2));
    assert.deepEqual(b.heikinAshi, { green: 5, red: 2, greenPct: 71, lean: "long" });
    assert.equal(b.greenPct, 50);
  });

  it("calls nothing from fewer than five timeframes, and uses the other reading alone", () => {
    const b = plannerBias(bars(4, 0, 5), bars(7, 2));
    assert.deepEqual(b.heikinAshi, { green: 4, red: 0, greenPct: null, lean: null });
    assert.equal(b.greenPct, 78);
    assert.equal(b.lean, "long");
    const empty = plannerBias(bars(0, 0, 9), []);
    assert.equal(empty.greenPct, null);
    assert.equal(empty.lean, null);
  });
});
