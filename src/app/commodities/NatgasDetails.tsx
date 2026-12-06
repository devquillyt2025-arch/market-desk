import type { ReactNode } from "react";

import { ACCURACY } from "@/components/ExpectedOpenPanel";
import { ChevronDownIcon } from "@/components/icons";
import { CLEAR_GAP_FROM_PCT, NO_GAP_BELOW_PCT, TYPICAL_MISS_PCT, windowRows } from "@/lib/natgasDesk";

export function OpeningMethod({ nymexSymbol }: { nymexSymbol?: string }) {
  return (
    <>
      <p>MCX&apos;s last trade is scaled by the change in its paired NYMEX future{nymexSymbol ? ` (${nymexSymbol})` : ""}. The reference is the last completed NYMEX candle at or before the MCX trade. USD/INR is held constant. The estimate rounds to the nearest ₹0.05 and the range rounds outward.</p>
      <p>The gap is graded by size. Below {NO_GAP_BELOW_PCT}% is flat, from {NO_GAP_BELOW_PCT}% to below {CLEAR_GAP_FROM_PCT}% is leaning, and {CLEAR_GAP_FROM_PCT}% or more is a clear gap. The indicative range uses a typical miss of {TYPICAL_MISS_PCT}%.</p>
      <p>{ACCURACY}</p>
    </>
  );
}

function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group border-t border-border first:border-t-0">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-2.5 text-sm font-semibold hover:text-accent [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="space-y-2 pb-4 text-xs leading-relaxed text-muted-foreground">{children}</div>
    </details>
  );
}

export default function NatgasDetails({ nowMs, nymexSymbol }: { nowMs: number; nymexSymbol?: string }) {
  return (
    <section aria-label="Natural gas reference" className="rounded-2xl border border-border bg-card px-4 sm:px-5">
      <Disclosure title="Weekly market schedule · IST">
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[22rem] text-left">
            <caption className="sr-only">Weekly MCX and NYMEX trading hours and estimate availability</caption>
            <thead className="bg-muted/60">
              <tr>
                <th scope="col" className="px-2.5 py-1.5 font-medium">When</th>
                <th scope="col" className="px-2.5 py-1.5 font-medium">MCX</th>
                <th scope="col" className="px-2.5 py-1.5 font-medium">NYMEX</th>
                <th scope="col" className="px-2.5 py-1.5 font-medium">Expected open</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {windowRows(nowMs).map((row) => (
                <tr key={row.when}>
                  <th scope="row" className="whitespace-nowrap px-2.5 py-1.5 font-medium text-foreground">{row.when}</th>
                  <td className="px-2.5 py-1.5">{row.mcx}</td>
                  <td className="px-2.5 py-1.5">{row.nymex}</td>
                  <td className="px-2.5 py-1.5">{row.estimate}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>Regular trading hours. Exchange holidays can change opening and closing times.</p>
      </Disclosure>
      <Disclosure title="How the opening estimate works">
        <OpeningMethod nymexSymbol={nymexSymbol} />
      </Disclosure>
    </section>
  );
}
