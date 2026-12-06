"use client";

import { useId, useMemo, useState } from "react";

import { ChevronDownIcon } from "@/components/icons";
import { formatLevel } from "@/lib/format";
import type { ChartBar } from "@/lib/natgasPlanner/signals";

import styles from "./desk.module.css";
import { istStampLong, priceAxisTicks } from "./plannerFormat";

export type ChartMode = "candles" | "heikin-ashi";
const MAX_VISIBLE = 48;

function dimensions(chart: readonly ChartBar[], mode: ChartMode) {
  const bars = chart.slice(-MAX_VISIBLE).map((bar) => ({ ...bar, ...(mode === "heikin-ashi" ? bar.ha : {}) }));
  if (bars.length === 0) return null;
  const low = Math.min(...bars.map((bar) => bar.l));
  const high = Math.max(...bars.map((bar) => bar.h));
  const ticks = priceAxisTicks(low, high);
  const ceiling = ticks[0];
  const span = ceiling - ticks[ticks.length - 1];
  const y = (quote: number) => (100 * (ceiling - quote)) / span;
  return { bars, ticks, y };
}

export default function PlannerChart({ chart, mode, emptyMessage }: { chart: readonly ChartBar[]; mode: ChartMode; emptyMessage: string }) {
  const id = useId();
  const [selectedTime, select] = useState<number | null>(null);
  const frame = useMemo(() => dimensions(chart, mode), [chart, mode]);

  if (!frame) {
    return (
      <div className="mt-4 grid h-56 place-items-center rounded-xl border border-border bg-background/60 sm:h-64" role="status">
        <p className="text-sm text-muted-foreground">{emptyMessage}</p>
      </div>
    );
  }

  const { bars, ticks, y } = frame;
  const picked = bars.findIndex((bar) => bar.t === selectedTime);
  const cursor = picked >= 0 ? picked : bars.length - 1;
  const bar = bars[cursor];
  const axis = bars.length > 1 ? [bars[0], bars.at(-1)!] : [bar];

  return (
    <>
      <p id={id} className="sr-only">Use the left and right arrow keys to inspect a candle. Home and End jump to the first or last candle.</p>
      <div aria-label="Inspect MCX candles" aria-describedby={id} role="group" tabIndex={0}
        onKeyDown={(event) => {
          const next = event.key === "Home" ? 0 : event.key === "End" ? bars.length - 1
            : event.key === "ArrowLeft" ? Math.max(0, cursor - 1)
            : event.key === "ArrowRight" ? Math.min(bars.length - 1, cursor + 1) : null;
          if (next === null) return;
          event.preventDefault();
          select(bars[next].t);
        }}
        className={styles.chart + " mt-4 grid gap-x-2 rounded-xl border border-border bg-background/65 px-2 pt-4 pb-2 sm:px-3"}
      >
        <div className="relative h-40 min-w-0 sm:h-52 lg:h-57" aria-hidden="true">
          {ticks.map((tick) => <span key={tick} className="absolute inset-x-0 border-t border-border/65" style={{ top: y(tick) + "%" }} />)}
          {bars.map((candle, index) => {
            const direction = candle.c > candle.o ? "up" : candle.c < candle.o ? "down" : "flat";
            return (
              <span
                key={candle.t}
                data-direction={direction}
                data-forming={candle.forming}
                className={styles.candle + " " + (cursor === index ? "border-x border-accent/25 bg-accent/12" : "")}
                style={{ left: (index + 0.5) * 100 / bars.length + "%", width: 100 / bars.length + "%" }}
                onPointerEnter={(event) => { if (event.pointerType === "mouse") select(candle.t); }}
                onClick={() => select(candle.t)}
              >
                <span className={styles.wick} style={{ top: y(candle.h) + "%", height: y(candle.l) - y(candle.h) + "%" }} />
                <span className={styles.body} style={{ top: y(Math.max(candle.o, candle.c)) + "%", height: Math.abs(y(candle.o) - y(candle.c)) + "%" }} />
              </span>
            );
          })}
        </div>
        <div className="relative pl-1 text-right font-mono text-[11px] tabular-nums text-muted-foreground" aria-hidden="true">
          {ticks.map((tick) => <span key={tick} className="absolute right-0 -translate-y-1/2" style={{ top: y(tick) + "%" }}>{formatLevel(tick)}</span>)}
          <span className="invisible">{formatLevel(ticks[0])}</span>
        </div>
        <div className="mt-2 flex justify-between gap-2 font-mono text-[11px] text-muted-foreground" aria-hidden="true">
          {axis.map((candle) => <span key={candle.t}>{istStampLong(candle.t)}</span>)}
        </div>
        <span className="mt-2 text-right text-[11px] text-muted-foreground">IST</span>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <div className="flex gap-1">
            <button type="button" aria-label="Previous candle" disabled={cursor === 0} onClick={() => select(bars[cursor - 1].t)} className="grid size-11 cursor-pointer place-items-center rounded-lg border border-border text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-default disabled:opacity-40">
              <ChevronDownIcon className="size-4 rotate-90" />
            </button>
            <button type="button" aria-label="Next candle" disabled={cursor === bars.length - 1} onClick={() => select(bars[cursor + 1].t)} className="grid size-11 cursor-pointer place-items-center rounded-lg border border-border text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-default disabled:opacity-40">
              <ChevronDownIcon className="size-4 -rotate-90" />
            </button>
          </div>
          <p className="font-medium text-muted-foreground">{istStampLong(bar.t)} IST · {bar.forming ? "Forming" : "Completed"}</p>
        </div>
        <dl className="flex flex-wrap gap-x-3 gap-y-1 tabular-nums" aria-live="polite">
          {([["Open", bar.o], ["High", bar.h], ["Low", bar.l], ["Close", bar.c]] as const).map(([label, value]) => (
            <div key={label} className="flex items-baseline gap-1">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-mono font-semibold">{formatLevel(value)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </>
  );
}
