/**
 * The Trade plan's bias: of the nine timeframes, how many latest completed bars are green and how many red - counted once for Heikin Ashi
 * and once for plain candles - then the two shares averaged, and the side that average leans to. Every timeframe counts once. It is a count
 * of colours, not a forecast.
 */

import type { Side } from "@/lib/natgasPlanner/types";

/** Green on at least this percent of the readings leans long; red on at least this percent leans short. Between is no clear bias. */
export const BIAS_PCT = 60;
/** With fewer timeframes than this holding a completed bar there is too little to call a side from. */
export const BIAS_MIN_READ = 5;

export type Lean = Side | "mixed";

export type BiasTally = {
  green: number;
  red: number;
  /** Green as a whole percent of the timeframes read; null when too few were. */
  greenPct: number | null;
  lean: Lean | null;
};

export type Bias = {
  heikinAshi: BiasTally;
  candles: BiasTally;
  /** The average of the two readings' green percent (of the one there is, when the other has too few bars). */
  greenPct: number | null;
  lean: Lean | null;
  /** One reading leans long while the other leans short. */
  disagree: boolean;
};

/** Judged on the whole percent that is shown, so the verdict never disagrees with the figure beside it. */
export function leanOf(greenPct: number): Lean {
  if (greenPct >= BIAS_PCT) return "long";
  if (greenPct <= 100 - BIAS_PCT) return "short";
  return "mixed";
}

type Reading = { green: boolean | null };

function exactShare(readings: readonly Reading[]): { green: number; red: number; share: number | null } {
  const green = readings.filter((r) => r.green === true).length;
  const red = readings.filter((r) => r.green === false).length;
  return { green, red, share: green + red >= BIAS_MIN_READ ? (green / (green + red)) * 100 : null };
}

function tallyOf({ green, red, share }: ReturnType<typeof exactShare>): BiasTally {
  const greenPct = share === null ? null : Math.round(share);
  return { green, red, greenPct, lean: greenPct === null ? null : leanOf(greenPct) };
}

export function plannerBias(heikinAshi: readonly Reading[], candles: readonly Reading[]): Bias {
  const ha = exactShare(heikinAshi);
  const plain = exactShare(candles);
  // Averaged before rounding: two rounded figures averaged and rounded again can land a point out.
  const shares = [ha.share, plain.share].filter((s): s is number => s !== null);
  const greenPct = shares.length > 0 ? Math.round(shares.reduce((sum, s) => sum + s, 0) / shares.length) : null;
  const first = tallyOf(ha);
  const second = tallyOf(plain);
  return {
    heikinAshi: first,
    candles: second,
    greenPct,
    lean: greenPct === null ? null : leanOf(greenPct),
    disagree: (first.lean === "long" && second.lean === "short") || (first.lean === "short" && second.lean === "long"),
  };
}
