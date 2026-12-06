"use client";

import { ChevronDownIcon } from "@/components/icons";
import { formatLevel } from "@/lib/format";
import { DEFAULT_ATR_MULT, TIMEFRAMES, type Timeframe } from "@/lib/natgasPlanner/config";
import { makePlan } from "@/lib/natgasPlanner/plan";
import type { TfOverview } from "@/lib/natgasPlanner/signals";

import { DIRECTION, MoveArrow } from "./direction";
import { istStampLong, tfLabel } from "./plannerFormat";

const CELL = "whitespace-nowrap px-2.5 py-2 text-right tabular-nums";
const number = (value: number | null | undefined) => value == null ? "—" : formatLevel(value);

function ReadingTable({ title, readings, selected, entry }: {
  title: string;
  readings: readonly TfOverview[];
  selected: Timeframe;
  /** A reference price enables the original candle stop and target comparison. */
  entry?: number | null;
}) {
  const plain = entry !== undefined;
  return (
    <div role="region" aria-label={title} tabIndex={0} className="overflow-x-auto rounded-xl border border-border focus-visible:outline-2 focus-visible:outline-accent">
      <table className="w-full text-xs">
        <caption className="px-2.5 py-2 text-left text-sm font-semibold">{title}</caption>
        <thead className="bg-muted/60 text-muted-foreground">
          <tr>
            <th scope="col" className="px-2.5 py-2 text-left font-medium">Timeframe</th>
            <th scope="col" className="whitespace-nowrap px-2.5 py-2 text-left font-medium">Completed · IST</th>
            {(plain ? ["Open", "High", "Low", "Close", "ATR", "Bars since flip", "Signal", "Stop", "Target"] : ["ATR", "Bars since flip", "Signal"]).map((label) => (
              <th key={label} scope="col" className={CELL + " font-medium"}>{label}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/70">
          {TIMEFRAMES.map((tf) => {
            const reading = readings.find((item) => item.tf === tf);
            const plan = entry != null && reading?.direction
              ? makePlan({ side: reading.direction, entry, atr: reading.atr, atrMult: DEFAULT_ATR_MULT, ratio: 2, riskBudget: 0 })
              : null;
            const signal = reading?.direction === "long" ? "Long" : reading?.direction === "short" ? "Short" : "—";
            const tone = DIRECTION[reading?.green == null ? "flat" : reading.green ? "up" : "down"].text;
            return (
              <tr key={tf} className={tf === selected ? "bg-accent/8" : undefined}>
                <th scope="row" className="px-2.5 py-2 text-left font-mono font-semibold">{tfLabel(tf)}</th>
                <td className="whitespace-nowrap px-2.5 py-2 text-muted-foreground">{reading?.lastBarEnd == null ? "—" : istStampLong(reading.lastBarEnd)}</td>
                {plain && (
                  <>
                    <td className={CELL}>{number(reading?.lastOpen)}</td>
                    <td className={CELL}>{number(reading?.lastHigh)}</td>
                    <td className={CELL}>{number(reading?.lastLow)}</td>
                    <td className={CELL + " " + tone}>{number(reading?.lastClose)}</td>
                  </>
                )}
                <td className={CELL}>{number(reading?.atr)}</td>
                <td className={CELL}>{reading?.barsSinceFlip ?? "—"}</td>
                <td className={CELL + " font-semibold " + tone}>{signal}</td>
                {plain && (
                  <>
                    <td className={CELL}>{number(plan?.stop)}</td>
                    <td className={CELL}>{number(plan?.target)}</td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Reading({ label, overview }: { label: string; overview: TfOverview | undefined }) {
  const green = overview?.green;
  const direction = green == null ? "flat" : green ? "up" : "down";
  return (
    <span className="flex items-center justify-between gap-1">
      <span className="sr-only text-muted-foreground sm:not-sr-only">{label}</span>
      <span className={"flex items-center gap-1 font-medium " + DIRECTION[direction].text}>
        <span className={"grid size-4 place-items-center rounded-sm " + (overview?.fresh ? "bg-current/12 ring-1 ring-inset ring-current sm:bg-transparent sm:ring-0" : "")}>
          <MoveArrow direction={direction} className="size-2" />
        </span>
        <span className="sr-only sm:not-sr-only">{green == null ? "—" : overview?.fresh ? "Flip" : green ? "Up" : "Down"}</span>
        {green != null && overview?.fresh && <span className="sr-only">{green ? "up" : "down"}</span>}
      </span>
    </span>
  );
}

export function TimeframeGrid({ heikinAshi, candles, selected, entry, onSelect }: {
  heikinAshi: readonly TfOverview[];
  candles: readonly TfOverview[];
  selected: Timeframe;
  entry: number | null;
  onSelect: (tf: Timeframe) => void;
}) {
  return (
    <section aria-labelledby="plan-timeframes-title" className="min-w-0 rounded-2xl border border-border bg-card p-3 sm:p-5">
      <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 id="plan-timeframes-title" className="text-base font-semibold tracking-tight">Timeframe signals</h3>
        <p className="text-xs text-muted-foreground"><span className="sm:hidden">Left Heikin Ashi · Right candles · Box = flip</span><span className="hidden sm:inline">HA = Heikin Ashi · OHLC = Candles</span></p>
      </div>
      <div role="group" aria-label="Select a chart timeframe" className="grid grid-cols-5 gap-1.5 sm:gap-2 xl:grid-cols-9">
        {TIMEFRAMES.map((tf) => (
          <button
            key={tf}
            type="button"
            aria-pressed={selected === tf}
            onClick={() => onSelect(tf)}
            className={"min-h-11 min-w-0 cursor-pointer rounded-lg border px-1 py-1.5 text-center transition-colors motion-reduce:transition-none sm:rounded-xl sm:px-3 sm:py-2 sm:text-left " +
              (selected === tf ? "border-accent bg-accent/10 ring-1 ring-inset ring-accent/30" : "border-border bg-background/55 hover:border-accent/60 hover:bg-muted/60")}
          >
            <span className="block font-mono text-sm font-semibold tabular-nums">{tfLabel(tf)}</span>
            <span className="mt-0.5 flex justify-center gap-1 text-xs sm:mt-1.5 sm:block sm:space-y-0.5">
              <Reading label="HA" overview={heikinAshi.find((entry) => entry.tf === tf)} />
              <Reading label="OHLC" overview={candles.find((entry) => entry.tf === tf)} />
            </span>
          </button>
        ))}
      </div>
      <details className="group mt-3 border-t border-border pt-1">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold hover:text-accent [&::-webkit-details-marker]:hidden">
          Compare timeframe details
          <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="space-y-3 pt-1">
          {candles.length > 0 && <ReadingTable title="Candles" readings={candles} selected={selected} entry={entry} />}
          <ReadingTable title="Heikin Ashi" readings={heikinAshi} selected={selected} />
          {candles.length > 0 && <p className="text-xs text-muted-foreground">Stops and targets show the illustrative 1:2 scenario for fresh candle flips.</p>}
        </div>
      </details>
    </section>
  );
}
