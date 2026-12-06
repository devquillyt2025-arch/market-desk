"use client";

/**
 * Your natural gas positions as they would stand if MCX opens at the expected price: the book's total first, then one line per
 * position - what it is, what it makes now, and what it would make then. Plain markup on purpose; there is nothing here to animate.
 */

import Link from "next/link";

import { ListIcon, WalletIcon } from "@/components/icons";
import { pnlColorClass } from "@/lib/format";
import type { PositionsAtOpen } from "@/lib/natgasDesk";

import { DialogFigures } from "./DeskDialog";
import dialogStyles from "./deskDialog.module.css";
import { rupees, signedMoney } from "./natgasFormat";
import styles from "./natgas.module.css";

export default function NatgasPositions({ result, held, onBreakdown }: { result: PositionsAtOpen | null; held: number; onBreakdown: () => void }) {
  return (
    <section aria-labelledby="gas-positions-title" className={styles.panel}>
      <div className={styles.panelHeader}>
        <span aria-hidden="true" className={styles.panelIcon}><WalletIcon className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <h3 id="gas-positions-title" className={styles.panelTitle}>Estimated P&amp;L at the open</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{held} {held === 1 ? "position" : "positions"} held</p>
        </div>
        <Link href="/portfolio" className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-accent underline-offset-2 hover:underline">
          Live Portfolio <span aria-hidden="true">→</span>
        </Link>
      </div>

      {result === null ? (
        <div className="mt-2 space-y-2" aria-busy="true">
          <p className="sr-only">Pricing your {held === 1 ? "position" : `${held} positions`}…</p>
          {Array.from({ length: Math.min(held, 3) }, (_, i) => (
            <div key={i} className="h-12 rounded-xl bg-muted/60 motion-safe:animate-pulse" />
          ))}
        </div>
      ) : result.rows.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">
          {result.skipped > 0 ? "Position prices are unavailable. See Live Portfolio for details." : "No natural gas positions to show."}
        </p>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
            <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className={`text-3xl font-semibold tracking-tight tabular-nums ${pnlColorClass(result.totalAtOpen)}`}>{signedMoney(result.totalAtOpen)}</span>
              <span className="text-xs tabular-nums text-muted-foreground">
                Current <span className={`font-semibold ${pnlColorClass(result.totalNow)}`}>{signedMoney(result.totalNow)}</span>
              </span>
              <span className="text-xs tabular-nums text-muted-foreground">
                Change <span className={`font-semibold ${pnlColorClass(result.totalChange)}`}>{signedMoney(result.totalChange)}</span>
              </span>
            </p>
            <button type="button" aria-haspopup="dialog" onClick={onBreakdown} className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border bg-background/60 px-3 text-xs font-semibold text-foreground transition-colors hover:border-accent/40 hover:bg-muted">
              <ListIcon className="size-4 text-muted-foreground" />
              Position breakdown
            </button>
          </div>
          {result.skipped > 0 && (
            <p className="mt-2 text-xs text-warning-strong">
              {result.skipped} {result.skipped === 1 ? "position omitted" : "positions omitted"} because prices were unavailable.
            </p>
          )}
        </>
      )}
    </section>
  );
}

export function PositionBreakdown({ result }: { result: PositionsAtOpen }) {
  return (
    <div className="space-y-4">
      <DialogFigures figures={[
        { label: "At the open", value: <span className={pnlColorClass(result.totalAtOpen)}>{signedMoney(result.totalAtOpen)}</span>, featured: true },
        { label: "Current P&L", value: <span className={pnlColorClass(result.totalNow)}>{signedMoney(result.totalNow)}</span> },
        { label: "Change", value: <span className={pnlColorClass(result.totalChange)}>{signedMoney(result.totalChange)}</span> },
      ]} />
      <ul aria-label="Estimated P&L by position" className="space-y-2">
        {result.rows.map((p) => (
          <li key={p.id} className={`${dialogStyles.well} p-3 sm:p-4`}>
            <p className="text-sm font-semibold wrap-anywhere">{p.label}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {p.side === "buy" ? "Bought" : "Sold"} {p.lots} {p.lots === 1 ? "lot" : "lots"} · Avg {rupees(p.entryPrice)}
            </p>
            <dl className="mt-2.5 grid grid-cols-3 gap-x-2 border-t border-border pt-2.5 text-xs tabular-nums">
              {([
                ["At the open", p.pnlAtOpen],
                ["Current", p.pnlNow],
                ["Change", p.change],
              ] as const).map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className={`mt-0.5 font-semibold wrap-anywhere ${pnlColorClass(value)}`}>{signedMoney(value)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      {result.skipped > 0 && (
        <p className="text-xs text-warning-strong">{result.skipped} {result.skipped === 1 ? "position omitted" : "positions omitted"} because prices were unavailable.</p>
      )}
      <p className="text-xs leading-relaxed text-muted-foreground">Applies the selected contract’s move to each position. Options use current implied volatility. P&amp;L is before charges.</p>
    </div>
  );
}
