"use client";

import { useId, useState } from "react";

import { AlertCircleIcon, FlaskIcon } from "@/components/icons";
import { istStamp, type DeskFigures } from "@/lib/natgasDesk";
import { formatMovePct, moveDirection } from "@/lib/watchlist";

import { DialogFigures } from "./DeskDialog";
import styles from "./deskDialog.module.css";
import { DIRECTION } from "./direction";
import { OpeningMethod } from "./NatgasDetails";
import { dollars, rupees, signedDollars, signedRupees } from "./natgasFormat";

const HEAD = "px-1.5 py-2 align-top font-semibold first:pl-2 last:pr-2 sm:px-3 sm:first:pl-4 sm:last:pr-4";
const CELL = "px-1.5 py-2.5 align-top tabular-nums first:pl-2 last:pr-2 sm:px-3 sm:first:pl-4 sm:last:pr-4";
const META = "mt-0.5 block text-[11px] leading-tight font-normal text-muted-foreground sm:text-xs";

export function MarketTable({ figures: f, nowMs }: { figures: DeskFigures; nowMs: number }) {
  const direction = DIRECTION[moveDirection(f.nymexMovePct)];
  const changeInr = f.nymexNowInr !== null && f.nymexAtCloseInr !== null ? f.nymexNowInr - f.nymexAtCloseInr : null;
  return (
    <div className="space-y-4">
      <DialogFigures figures={[
        { label: "Expected MCX open", value: rupees(f.expectedOpen), featured: true },
        { label: "Opening gap", value: <span className={DIRECTION[moveDirection(f.movePct)].text}>{signedRupees(f.changeRupees)} · {formatMovePct(f.movePct)}</span> },
      ]} />
      <div className={`${styles.well} overflow-hidden`}>
        <table className="w-full table-fixed text-right text-xs wrap-anywhere sm:text-sm">
          <caption className="sr-only">MCX and NYMEX opening estimate inputs. Times are in IST.</caption>
          <colgroup><col className="w-[26%] sm:w-[25%]" /><col /><col /><col /></colgroup>
          <thead className="border-b border-border bg-muted/50 text-muted-foreground">
            <tr>
              <th scope="col" className={HEAD + " text-left"}>Price</th>
              <th scope="col" className={HEAD + " text-right"}>MCX</th>
              <th scope="col" className={HEAD + " text-right"}>NYMEX <span className={META}>{f.nymexSymbol}</span></th>
              <th scope="col" className={HEAD + " text-right"}>NYMEX ₹</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            <tr>
              <th scope="row" className={CELL + " text-left font-medium"}>At last MCX trade</th>
              <td className={CELL}>
                <strong>{rupees(f.mcxClose)}</strong>
                {f.mcxClosedAt !== null && <span className={META}>{istStamp(f.mcxClosedAt, nowMs)}</span>}
              </td>
              <td className={CELL}>
                <strong>{dollars(f.nymexAtClose)}</strong>
                <span className={META}>{istStamp(f.nymexAtCloseAsOf, nowMs)}</span>
              </td>
              <td className={CELL}>{f.nymexAtCloseInr === null ? "—" : rupees(f.nymexAtCloseInr)}</td>
            </tr>
            <tr>
              <th scope="row" className={CELL + " text-left font-medium"}>Latest quote</th>
              <td className={CELL + " text-muted-foreground"}>Closed</td>
              <td className={CELL}>
                <strong>{dollars(f.nymexNow)}</strong>
                <span className={META}>{istStamp(f.nymexAsOf, nowMs)}{f.typed ? " · Custom" : f.nymexStale ? " · Stale" : ""}</span>
              </td>
              <td className={CELL}>{f.nymexNowInr === null ? "—" : rupees(f.nymexNowInr)}</td>
            </tr>
            <tr className="bg-muted/25">
              <th scope="row" className={CELL + " text-left font-medium"}>Move</th>
              <td className={CELL + " text-muted-foreground"}>—</td>
              <td className={CELL + " font-semibold " + direction.text}>
                {signedDollars(f.nymexNow - f.nymexAtClose)}
                <span className={META}>{formatMovePct(f.nymexMovePct)}</span>
              </td>
              <td className={CELL + " font-semibold " + direction.text}>{changeInr === null ? "—" : signedRupees(changeInr)}</td>
            </tr>
          </tbody>
        </table>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-border px-3 py-2.5 text-xs tabular-nums text-muted-foreground sm:px-4">
          {f.rate !== null && f.rateAsOf !== null ? <span>USD/INR <strong className="text-foreground">{rupees(f.rate)}</strong> · {istStamp(f.rateAsOf, nowMs)}</span> : <span>USD/INR unavailable</span>}
          {f.premiumPct !== null && <span>MCX vs converted reference <strong className="text-foreground">{formatMovePct(f.premiumPct)}</strong></span>}
          <span>Times in IST</span>
        </div>
      </div>
      <section aria-label="Opening estimate method" className={`${styles.well} space-y-2 p-3 text-xs leading-relaxed text-muted-foreground sm:p-4 sm:text-sm`}>
        <h3 className="text-sm font-semibold text-foreground">How the opening estimate works</h3>
        <OpeningMethod nymexSymbol={f.nymexSymbol} />
      </section>
    </div>
  );
}

type OwnPriceProps = {
  active: { price: number; at: number } | null;
  nowMs: number;
  feedPrice: number;
  onUse: (text: string) => string | null;
  onClear: () => void;
  pending: boolean;
};

export function OwnPrice({ active, nowMs, feedPrice, onUse, onClear, pending }: OwnPriceProps) {
  const id = useId();
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <DialogFigures figures={[
        { label: "Feed price · USD / MMBtu", value: dollars(feedPrice), featured: !active },
        ...(active ? [{ label: "Custom price", value: dollars(active.price), featured: true }] : []),
      ]} />
      <form className={`${styles.well} p-3 sm:p-4`} onSubmit={(event) => {
        event.preventDefault();
        const message = onUse(draft);
        setProblem(message);
      }}>
        <label htmlFor={id} className="text-sm font-semibold">Custom NYMEX price</label>
        <p id={id + "-hint"} className="mt-0.5 text-xs text-muted-foreground">Recalculates the opening estimate and projected position P&amp;L.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <div className="relative min-w-28 flex-1">
            <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">$</span>
            <input
              id={id}
              inputMode="decimal"
              autoComplete="off"
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value);
                if (problem !== null) setProblem(null);
              }}
              placeholder={(active?.price ?? feedPrice).toFixed(3)}
              aria-invalid={problem !== null}
              aria-describedby={problem ? id + "-hint " + id + "-problem" : id + "-hint"}
              className="min-h-11 w-full rounded-xl border border-border-strong bg-card py-2 pr-3 pl-7 text-base tabular-nums placeholder:text-muted-foreground focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40"
            />
          </div>
          <button type="submit" disabled={!draft.trim() || pending} className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-accent-solid px-3 text-sm font-semibold text-accent-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-50">
            <FlaskIcon className="size-4 shrink-0" />
            Apply price
          </button>
        </div>
        {problem && (
          <p id={id + "-problem"} role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-danger-fg/25 bg-loss/8 px-2.5 py-2 text-xs text-danger-fg">
            <AlertCircleIcon className="size-4 shrink-0" />
            {problem}
          </p>
        )}
        {pending && <p role="status" className="mt-2 text-xs text-muted-foreground">Waiting for the selected contract.</p>}
      </form>
      {active && (
        <div className="flex flex-wrap items-center justify-between gap-x-2 rounded-xl border border-accent/25 bg-accent/10 px-3">
          <p className="text-xs text-muted-foreground">Custom price entered {istStamp(active.at, nowMs)} IST</p>
          <button type="button" onClick={onClear} className="min-h-11 cursor-pointer text-xs font-semibold text-accent underline-offset-2 hover:underline">Reset to feed</button>
        </div>
      )}
    </div>
  );
}
