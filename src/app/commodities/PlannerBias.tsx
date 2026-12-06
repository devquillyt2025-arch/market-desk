"use client";

import { BIAS_PCT, plannerBias, type BiasTally, type Lean } from "@/lib/natgasPlanner/bias";
import type { TfOverview } from "@/lib/natgasPlanner/signals";

import styles from "./desk.module.css";
import { DIRECTION, MoveArrow } from "./direction";

const LOOK: Record<Lean, { direction: "up" | "down" | "flat"; headline: string }> = {
  long: { direction: "up", headline: "Long bias" },
  short: { direction: "down", headline: "Short bias" },
  mixed: { direction: "flat", headline: "Mixed bias" },
};

function Reading({ name, tally }: { name: string; tally: BiasTally }) {
  return (
    <div>
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs">
        <span className="font-medium">{name}</span>
        <span className="tabular-nums text-muted-foreground">
          <span className="text-profit">{tally.green} up</span> · <span className="text-danger-fg">{tally.red} down</span>
        </span>
      </p>
      <div aria-hidden="true" className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-muted">
        <span className="bg-profit" style={{ flexGrow: tally.green }} />
        <span className="bg-danger-fg" style={{ flexGrow: tally.red }} />
      </div>
    </div>
  );
}

export default function PlannerBias({ heikinAshi, candles }: { heikinAshi: readonly TfOverview[]; candles: readonly TfOverview[] }) {
  const bias = plannerBias(heikinAshi, candles);
  const look = bias.lean ? LOOK[bias.lean] : null;
  return (
    <section aria-labelledby="plan-bias-title" className={styles.hero + " min-w-0 rounded-2xl border p-4 sm:p-5"}>
      <h3 id="plan-bias-title" className="text-sm font-semibold">Timeframe bias</h3>
      <p className={"mt-1.5 flex items-center gap-2 text-2xl font-semibold tracking-tight " + (look ? DIRECTION[look.direction].text : "text-muted-foreground")}>
        {look && <MoveArrow direction={look.direction} className="size-4 shrink-0" />}
        {look?.headline ?? "Waiting for candles"}
      </p>
      {bias.greenPct !== null && <p className="mt-1 text-xs text-muted-foreground">{bias.greenPct}% of readings point up on average</p>}
      {bias.disagree && <p className="mt-2 text-xs font-semibold text-warning-strong">Candles and Heikin Ashi point in opposite directions.</p>}
      <div className="mt-4 space-y-3 border-t border-border pt-3">
        <Reading name="Candles" tally={bias.candles} />
        <Reading name="Heikin Ashi" tally={bias.heikinAshi} />
      </div>
      <p className="mt-3 text-xs text-muted-foreground">Bias counts completed bars. Long or short requires {BIAS_PCT}% agreement.</p>
    </section>
  );
}
