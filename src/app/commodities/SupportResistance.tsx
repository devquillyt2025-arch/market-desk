"use client";

/**
 * Support and resistance for the selected timeframe: the classic pivot levels (R1-R3 above, S1-S3 below) from the latest completed
 * candle's high, low and close - once for the plain candle and once for the same bar as Heikin Ashi draws it (see lib/natgasPlanner/pivots.ts).
 * The nearest resistance above the price and the nearest support below it are shaded. Reference levels, not a forecast or a signal.
 */

import { formatLevel } from "@/lib/format";
import type { Timeframe } from "@/lib/natgasPlanner/config";
import { pivotLevels, type PivotLevels } from "@/lib/natgasPlanner/pivots";
import type { TfOverview } from "@/lib/natgasPlanner/signals";

import { price as formatPrice, tfWords } from "./plannerFormat";

/** The levels, top to bottom: three resistances, the pivot, three supports. */
const LEVELS: readonly { key: keyof PivotLevels; label: string; tone: string }[] = [
  { key: "r3", label: "R3", tone: "text-danger-fg" },
  { key: "r2", label: "R2", tone: "text-danger-fg" },
  { key: "r1", label: "R1", tone: "text-danger-fg" },
  { key: "p", label: "Pivot", tone: "text-foreground" },
  { key: "s1", label: "S1", tone: "text-profit" },
  { key: "s2", label: "S2", tone: "text-profit" },
  { key: "s3", label: "S3", tone: "text-profit" },
];

type Ohlc = { o: number; h: number; l: number; c: number };

/** One column of the table: where the levels come from, the bar they were worked out from, and the two levels the price is between. */
function columnOf(name: string, bar: Ohlc | null, price: number | null) {
  const levels = bar ? pivotLevels(bar) : null;
  const values = levels ? Object.values(levels) : [];
  // The first level above the price and the first below it: where the price is likely to meet something next.
  const above = price === null ? null : Math.min(...values.filter((v) => v > price), Infinity);
  const below = price === null ? null : Math.max(...values.filter((v) => v < price), -Infinity);
  return { name, bar, levels, above, below };
}

export default function SupportResistance({ tf, overview, price }: { tf: Timeframe; overview: TfOverview | null; price: number | null }) {
  const candle: Ohlc | null =
    overview && overview.lastOpen !== null && overview.lastHigh !== null && overview.lastLow !== null && overview.lastClose !== null
      ? { o: overview.lastOpen, h: overview.lastHigh, l: overview.lastLow, c: overview.lastClose }
      : null;
  const columns = [columnOf("Candles", candle, price), columnOf("Heikin Ashi", overview?.lastHa ?? null, price)];
  const [plain] = columns;
  const above = plain.above !== null && Number.isFinite(plain.above) ? formatPrice(plain.above) : "—";
  const below = plain.below !== null && Number.isFinite(plain.below) ? formatPrice(plain.below) : "—";

  return (
    <section aria-labelledby="plan-levels-title" className="min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5">
      <h3 id="plan-levels-title" className="text-base font-semibold tracking-tight">Support &amp; resistance</h3>
      <p className="mt-0.5 text-xs text-muted-foreground">Pivots from the latest completed {tfWords(tf)} bar</p>
      <dl className="mt-3 grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-danger-fg/20 bg-danger-fg/5 px-3 py-2">
          <dt className="text-xs text-muted-foreground">Nearest above</dt><dd className="font-mono text-base font-semibold tabular-nums text-danger-fg">{above}</dd>
        </div>
        <div className="rounded-xl border border-profit/20 bg-profit/5 px-3 py-2">
          <dt className="text-xs text-muted-foreground">Nearest below</dt><dd className="font-mono text-base font-semibold tabular-nums text-profit">{below}</dd>
        </div>
      </dl>
      <table className="mt-4 w-full table-fixed text-sm">
        <caption className="sr-only">Support and resistance levels from the latest completed {tfWords(tf)} candle, worked out from the candle and from its Heikin Ashi bar</caption>
        <colgroup>
          <col className="w-[24%]" />
          <col />
          <col />
        </colgroup>
        <thead>
          <tr>
            <th scope="col" className="pb-2 text-left align-bottom text-xs font-medium text-muted-foreground">
              Level
            </th>
            {columns.map(({ name }) => (
              <th key={name} scope="col" className="px-2 pb-2 text-center align-bottom font-semibold">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60 border-t border-border/60">
          {LEVELS.map(({ key, label, tone }) => (
            <tr key={key} className={key === "p" ? "bg-muted/40" : ""}>
              <th scope="row" className={`py-2 text-left text-sm font-semibold ${tone}`}>
                {label}
              </th>
              {columns.map(({ name, levels, above, below }) => {
                const value = levels ? levels[key] : null;
                const shade = value !== null && value === above ? "bg-danger-fg/10" : value !== null && value === below ? "bg-profit/10" : "";
                return (
                  <td key={name} className={`px-1 py-1.5 text-center font-mono font-medium tabular-nums ${tone}`}>
                    <span className={`inline-block rounded-md px-1.5 py-0.5 ${shade}`}>
                      {value === null ? "—" : formatLevel(value)}
                      {shade && <span className="sr-only"> {value === above ? "nearest above" : "nearest below"}</span>}
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-muted-foreground">Highlights mark the closest level on either side of the last price. The cards above use regular candles.</p>
    </section>
  );
}
