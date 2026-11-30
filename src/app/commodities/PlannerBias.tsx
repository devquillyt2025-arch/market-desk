"use client";

/**
 * The Trade plan tab's answer first: which side the nine timeframes lean to. The headline is the average of the Heikin Ashi and plain-candle
 * green shares; beside it, each reading's own green and red count. The words say it as well as the colour. It follows the same completed bars
 * as the cards below, so it changes as they do (see lib/natgasPlanner/bias.ts for the rule).
 */

import { BIAS_PCT, plannerBias, type BiasTally, type Lean } from "@/lib/natgasPlanner/bias";
import type { TfOverview } from "@/lib/natgasPlanner/signals";

import { DIRECTION, MoveArrow } from "./direction";

const LOOK: Record<Lean, { direction: "up" | "down" | "flat"; headline: string; word: string; card: string }> = {
  long: { direction: "up", headline: "Long bias", word: "Long", card: "border-profit/50 bg-card bg-linear-to-r from-profit/[0.14] to-profit/[0.03]" },
  short: { direction: "down", headline: "Short bias", word: "Short", card: "border-danger-fg/50 bg-card bg-linear-to-r from-danger-fg/[0.14] to-danger-fg/[0.03]" },
  mixed: { direction: "flat", headline: "No clear bias", word: "Mixed", card: "border-border bg-card" },
};

/** One reading: its count in words, the side it leans to, and the same split as a bar. */
function Reading({ name, tally }: { name: string; tally: BiasTally }) {
  const look = tally.lean ? LOOK[tally.lean] : null;
  const total = tally.green + tally.red;
  return (
    <div>
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
        <span className="font-semibold">{name}</span>
        <span className="tabular-nums">
          <span className="text-profit">{tally.green} green</span>
          <span className="text-muted-foreground"> · </span>
          <span className="text-danger-fg">{tally.red} red</span>
          <span className={`ml-3 inline-block min-w-11 text-right font-semibold ${look ? DIRECTION[look.direction].text : "text-muted-foreground"}`}>{look ? look.word : "–"}</span>
        </span>
      </p>
      <div aria-hidden="true" className="mt-1.5 flex h-2 gap-0.5 overflow-hidden rounded-full bg-muted">
        {total > 0 && (
          <>
            <span className="rounded-full bg-profit transition-[flex-grow] duration-300 motion-reduce:transition-none" style={{ flexGrow: tally.green }} />
            <span className="rounded-full bg-danger-fg transition-[flex-grow] duration-300 motion-reduce:transition-none" style={{ flexGrow: tally.red }} />
          </>
        )}
      </div>
    </div>
  );
}

export default function PlannerBias({ heikinAshi, candles, marketOpen }: { heikinAshi: readonly TfOverview[]; candles: readonly TfOverview[]; marketOpen: boolean }) {
  const bias = plannerBias(heikinAshi, candles);
  const look = bias.lean ? LOOK[bias.lean] : null;
  return (
    <section aria-label="Bias" className={`rounded-2xl border p-3.5 sm:p-4 ${look?.card ?? "border-border bg-card"}`}>
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] md:items-center md:gap-8">
        <div>
          <h2 className="text-sm font-semibold">Bias across the nine timeframes</h2>
          <p className={`mt-1.5 flex items-center gap-2.5 text-3xl font-semibold tracking-tight ${look ? DIRECTION[look.direction].text : "text-muted-foreground"}`}>
            {look && <MoveArrow direction={look.direction} className="size-5" />}
            {look ? look.headline : "Not enough candles yet"}
          </p>
          {bias.greenPct !== null && (
            <p className="mt-1 text-sm tabular-nums text-muted-foreground">
              On average {bias.greenPct}% green, {100 - bias.greenPct}% red
            </p>
          )}
          {bias.disagree && <p className="mt-1 text-sm font-medium text-warning-strong">Heikin Ashi and candles point opposite ways.</p>}
          {!marketOpen && <p className="mt-1 text-sm text-muted-foreground">MCX is shut: this is how the last session ended.</p>}
        </div>
        <div className="space-y-3">
          <Reading name="Heikin Ashi" tally={bias.heikinAshi} />
          <Reading name="Candles" tally={bias.candles} />
        </div>
      </div>
      <p className="mt-3 border-t border-border/60 pt-2.5 text-[13px] text-muted-foreground">
        Each timeframe counts once, by its latest completed bar. {BIAS_PCT}% or more green is a long bias, {BIAS_PCT}% or more red a short one. A count of colours, not a tested forecast.
      </p>
    </section>
  );
}
