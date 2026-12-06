"use client";

import { AnimatePresence } from "framer-motion";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";

import { UNAVAILABLE_TEXT } from "@/components/ExpectedOpenPanel";
import { ActivityIcon, AlertCircleIcon, FlameIcon, FlaskIcon, ListIcon, ReceiptIcon } from "@/components/icons";
import { isExpectedOpenItem, lastScheduledCloseMs, mcxState, nymexContractFor, NYMEX_CLOSE_REFERENCE_WARNING_MS } from "@/lib/expectedOpen";
import { shownContract, type ContractPref } from "@/lib/natgasContract";
import { deskFigures, istStamp, oldPriceNote, parseNymexInput, positionsAtOpen, type DeskFigures } from "@/lib/natgasDesk";
import type { ExpectedOpenState } from "@/lib/useExpectedOpen";
import { formatMovePct, moveDirection, type WatchQuote } from "@/lib/watchlist";

import ContractSelect from "./ContractSelect";
import DeskDialog from "./DeskDialog";
import { DIRECTION, MoveArrow } from "./direction";
import NatgasDetails from "./NatgasDetails";
import NatgasPositions, { PositionBreakdown } from "./NatgasPositions";
import NatgasSkeleton from "./NatgasSkeleton";
import { MarketTable, OwnPrice } from "./NatgasTables";
import styles from "./natgas.module.css";
import { dollars, rupees, signedRupees } from "./natgasFormat";
import SessionClock from "./SessionClock";
import { useNatgasBook } from "./useNatgasBook";

function Figure({ label, children, note, className = "" }: { label: string; children: ReactNode; note?: string; className?: string }) {
  return (
    <div className={styles.metric}>
      <dt className={styles.eyebrow}>{label}</dt>
      <dd className="mt-1.5 tabular-nums">
        <div className={`text-xl font-semibold tracking-tight ${className}`}>{children}</div>
        {note && <div className="mt-0.5 text-xs text-slate-300">{note}</div>}
      </dd>
    </div>
  );
}

type DeskProps = {
  state: ExpectedOpenState;
  nowMs: number;
  liveQuote: WatchQuote | undefined;
  contract: ContractPref;
  onContract: (next: ContractPref) => void;
};

const DIALOG = {
  inputs: { title: "Inputs and calculation", Icon: ReceiptIcon },
  scenario: { title: "Price scenario", Icon: FlaskIcon },
  positions: { title: "Position breakdown", Icon: ListIcon },
};
const expiryFormat = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const toolButton = "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:px-4 sm:text-sm";

function OpeningRange({ figures }: { figures: DeskFigures }) {
  const position = (figures.expectedOpen - figures.low) / (figures.high - figures.low);
  return (
    <div className={`${styles.metric} ${styles.range}`}>
      <dt className={styles.eyebrow}>Indicative range</dt>
      <dd>
        <div className={styles.rangeTrack} aria-hidden="true">
          <span className={styles.rangeMarker} style={{ left: `${position * 100}%` }} />
        </div>
        <div className="flex justify-between gap-2 text-xs font-semibold tabular-nums">
          <span><span className="sr-only">Low </span>{rupees(figures.low)}</span>
          <span><span className="sr-only">High </span>{rupees(figures.high)}</span>
        </div>
      </dd>
    </div>
  );
}

export default function NatgasDesk({ state, nowMs, liveQuote, contract, onContract }: DeskProps) {
  const result = state.result;
  const gas = result?.items.find((item) => item.market === "NATURALGAS");
  const choice = result?.natgas ?? null;
  const ready = gas && isExpectedOpenItem(gas) ? gas : null;
  const unavailable = gas && !isExpectedOpenItem(gas) ? gas : null;
  const mcxOpen = result ? !gas : mcxState(nowMs, liveQuote?.asOf ?? null, "NATURALGAS") === "open";
  const book = useNatgasBook(ready !== null);
  const [dialog, setDialog] = useState<keyof typeof DIALOG | null>(null);
  const [typed, setTyped] = useState<{ price: number; at: number; symbol: string } | null>(null);
  const own = ready && typed?.symbol === ready.nymex.symbol ? typed : null;
  const usdInr = result?.usdInr ?? null;
  const figures = useMemo(() => (ready ? deskFigures(ready, own, usdInr) : null), [ready, own, usdInr]);
  const reopen = result?.reopensAt ?? null;
  const positions = useMemo(
    () => figures && book.rows ? positionsAtOpen(book.rows, figures.movePct, nowMs, Math.max(reopen ?? nowMs, nowMs)) : null,
    [figures, book.rows, nowMs, reopen],
  );

  if (nowMs === 0) return <NatgasSkeleton />;

  // The board quote belongs to the front month. Other expiries use their own quote.
  const boardQuote = liveQuote && (!choice || liveQuote.contract?.expiry === choice.contract.expiry) ? liveQuote : undefined;
  const livePrice = boardQuote?.price ?? choice?.last?.price ?? null;
  const liveAsOf = boardQuote?.asOf ?? choice?.last?.lastTradeMs ?? null;
  const expiry = choice?.contract.expiry ?? ready?.contract.expiry ?? boardQuote?.contract?.expiry;
  const expiryLabel = expiry ? expiryFormat.format(new Date(`${expiry}T00:00:00Z`)) : null;
  const title = result && mcxOpen ? "MCX last price" : "Expected MCX open";
  const awaiting = !result && !state.tokenExpired && !state.failing;
  const level = figures?.expectedOpen ?? (result && mcxOpen ? livePrice : null);
  const noPrice = state.tokenExpired || state.failing && !result ? "Price unavailable" : awaiting ? "Loading prices…" : mcxOpen ? "Waiting for a trade" : "Awaiting estimate";
  const movePct = figures?.movePct ?? boardQuote?.changePct ?? null;
  const direction = moveDirection(movePct);
  const nymexDirection = moveDirection(figures?.nymexMovePct ?? null);
  const oldReference = ready && (ready.mcxClosedAt ?? lastScheduledCloseMs(nowMs)) - ready.nymex.atCloseAsOf > NYMEX_CLOSE_REFERENCE_WARNING_MS;
  const oldTrade = ready ? oldPriceNote(ready.mcxClosedAt, nowMs) : null;
  const pairedSymbol = expiry ? nymexContractFor("NATURALGAS", expiry)?.symbol : undefined;
  const dialogInfo = dialog ? DIALOG[dialog] : null;
  const dialogUnavailable = dialog === "positions" ? !positions?.rows.length : !ready;
  const dialogDetail = dialog === "scenario" ? ready?.nymex.symbol : ready?.contract.label;
  const closeDialog = () => setDialog(null);

  let priceNote: ReactNode = null;
  if (state.tokenExpired) {
    priceNote = <>Update the <Link href="/settings" className="font-semibold text-indigo-200 underline underline-offset-2">Upstox token in Settings</Link> to restore prices.</>;
  } else if (unavailable) {
    priceNote = UNAVAILABLE_TEXT[unavailable.reason];
  } else if (state.failing) {
    priceNote = "Couldn’t refresh prices. Retrying automatically.";
  } else if (result && mcxOpen) {
    if (liveAsOf === null) priceNote = "The opening estimate appears after MCX closes.";
    else if (movePct !== null) priceNote = "Change vs previous close.";
  } else if (awaiting) {
    priceNote = "Fetching MCX and NYMEX data.";
  }

  function clearOwnPrice() {
    setTyped(null);
    closeDialog();
  }

  function applyOwnPrice(text: string): string | null {
    if (!ready || state.pending) return "Wait for the selected contract to load.";
    const parsed = parseNymexInput(text, ready.nymex.now, ready.nymex.label);
    if (!parsed.ok) return parsed.message;
    setTyped({ price: parsed.price, at: Date.now(), symbol: ready.nymex.symbol });
    closeDialog();
    return null;
  }

  return (
    <div className="space-y-3 sm:space-y-4">
      {(state.pending || state.failing && result) && (
        <p role="status" className={"flex items-center gap-2 rounded-xl border px-4 py-2 text-sm " + (state.failing ? "border-warning/30 bg-warning/10 text-warning-strong" : "border-border bg-card text-muted-foreground")}>
          {state.failing && <AlertCircleIcon className="size-4 shrink-0" />}
          {state.failing ? "Couldn’t refresh prices. Showing the last available data." : expiryLabel ? `Loading the selected contract. Showing the ${expiryLabel} expiry.` : "Loading the selected contract."}
        </p>
      )}

      <section aria-labelledby="gas-desk-title" aria-busy={state.pending || awaiting} className={styles.hero}>
        <div className={styles.heroMain}>
          <header className={styles.heroHeader}>
            <div>
              <p className={styles.exchange}><FlameIcon className="size-4" /> MCX futures</p>
              <h2 id="gas-desk-title" className={styles.title}>Natural gas</h2>
            </div>
            <div className={styles.heroControls}>
              <span data-tone={awaiting ? "quiet" : state.tokenExpired || state.failing ? "warn" : mcxOpen ? "live" : "quiet"} className={styles.status}>
                {awaiting ? "Loading" : state.tokenExpired || state.failing ? "Feed unavailable" : mcxOpen ? "MCX open" : "MCX closed"}
              </span>
              {choice && choice.contracts.length > 0 && (
                <div className={styles.contractControl}>
                  <ContractSelect
                    id="gas-contract"
                    contracts={choice.contracts}
                    value={shownContract(contract, choice.contracts, choice.contract.key)}
                    onChange={onContract}
                    hint="This choice also applies to Trade Plan."
                  />
                </div>
              )}
            </div>
          </header>

          <div className={styles.quote}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h3 className={styles.eyebrow}>{title}</h3>
              {own && <span className={styles.scenario}>Custom scenario</span>}
            </div>
            <div className={styles.quoteLine}>
              <p className={level === null ? styles.emptyPrice : styles.price}>{level === null ? noPrice : rupees(level)}</p>
              {movePct !== null && level !== null && (
                <p data-direction={direction} className={styles.move}>
                  <MoveArrow direction={direction} />
                  {figures && <span>{figures.signal.headline}</span>}
                  <span>{formatMovePct(movePct)}</span>
                </p>
              )}
            </div>
            <div className={styles.quoteMeta}>
              {expiry && <span>Expires <time dateTime={expiry}>{expiryLabel}</time></span>}
              {level !== null && <span>INR / MMBtu</span>}
              {result && mcxOpen && liveAsOf !== null && (
                <span>Last traded {istStamp(liveAsOf, nowMs)} IST</span>
              )}
            </div>
            {!figures && priceNote && <p className="mt-2 max-w-md text-sm text-slate-300">{priceNote}</p>}
          </div>
        </div>

        {figures ? (
          <dl className={`${styles.metrics} ${styles.openingMetrics}`}>
            <Figure label="Last MCX trade" note={figures.mcxClosedAt !== null ? istStamp(figures.mcxClosedAt, nowMs) + " IST" : undefined}>
              {rupees(figures.mcxClose)}
            </Figure>
            <Figure label="Opening gap" className={styles.gap}>
              <span data-direction={direction}>{signedRupees(figures.changeRupees)}</span>
            </Figure>
            <OpeningRange figures={figures} />
          </dl>
        ) : unavailable ? (
          <dl className={styles.metrics}>
            <Figure label="Last MCX trade">{livePrice === null ? "—" : rupees(livePrice)}</Figure>
            {pairedSymbol && <Figure label="Paired NYMEX future">{pairedSymbol}</Figure>}
          </dl>
        ) : result && mcxOpen && boardQuote && (
          <dl className={styles.metrics}>
            <Figure label="Session open">{boardQuote.open == null ? "—" : rupees(boardQuote.open)}</Figure>
            <Figure label="Session low">{boardQuote.low == null ? "—" : rupees(boardQuote.low)}</Figure>
            <Figure label="Session high">{boardQuote.high == null ? "—" : rupees(boardQuote.high)}</Figure>
          </dl>
        )}
      </section>

      <div className={figures ? styles.detailGrid : undefined}>
        {figures && (
          <section aria-labelledby="gas-comparison-title" className={styles.panel}>
            <div className={styles.panelHeader}>
              <span aria-hidden="true" className={styles.panelIcon}><ActivityIcon className="size-4" /></span>
              <div className="min-w-0 flex-1">
                <h3 id="gas-comparison-title" className={styles.panelTitle}>NYMEX movement</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">Since the last MCX trade</p>
              </div>
              <span className={styles.symbol}>{figures.nymexSymbol}</span>
            </div>

            <div className={styles.comparison}>
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Reference</p>
                <p className={styles.nymexPrice + " text-muted-foreground"}>{dollars(figures.nymexAtClose)}</p>
              </div>
              <span aria-hidden="true" className={styles.comparisonArrow}>→</span>
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">{figures.typed ? "Custom quote" : "Latest quote"}</p>
                <p className={styles.nymexPrice}>{dollars(figures.nymexNow)}</p>
              </div>
              <span className={"inline-flex w-fit items-center gap-1.5 justify-self-end rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ring-1 ring-inset " + DIRECTION[nymexDirection].pill}>
                <MoveArrow direction={nymexDirection} />
                {formatMovePct(figures.nymexMovePct)}
              </span>
            </div>
            <p className={`${styles.quoteTime} ${figures.nymexStale ? "text-warning-strong" : "text-muted-foreground"}`}>
              {figures.typed ? "Entered" : figures.nymexStale ? "Stale quote as of" : "Delayed quote as of"} {istStamp(figures.nymexAsOf, nowMs)} IST
            </p>
            {figures.nymexNowInr !== null && (
              <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-2 border-t border-border pt-2.5 text-xs tabular-nums">
                <div>
                  <dt className="text-muted-foreground">Latest NYMEX in INR</dt>
                  <dd className="mt-0.5 font-semibold">{rupees(figures.nymexNowInr)}</dd>
                </div>
                {figures.premiumPct !== null && (
                  <div>
                    <dt className="text-muted-foreground">MCX vs NYMEX at last MCX trade</dt>
                    <dd className="mt-0.5 font-semibold">{formatMovePct(figures.premiumPct)}</dd>
                  </div>
                )}
              </dl>
            )}

            {(oldReference || oldTrade) && (
              <div className={styles.referenceWarning}>
                <AlertCircleIcon className="mt-px size-4 shrink-0" />
                <div className="space-y-1">
                  {oldReference && <p>The NYMEX reference is more than five minutes older than the last MCX trade.</p>}
                  {oldTrade && <p>{oldTrade}</p>}
                </div>
              </div>
            )}

            <div className={styles.actions}>
              <button type="button" aria-haspopup="dialog" onClick={() => setDialog("inputs")} className={toolButton + " border-border bg-background/60 text-foreground hover:border-accent/40 hover:bg-muted"}>
                <ReceiptIcon className="size-4 shrink-0 text-muted-foreground" />
                Price inputs
              </button>
              <button type="button" aria-haspopup="dialog" onClick={() => setDialog("scenario")} className={toolButton + " border-accent/25 bg-accent/10 text-accent hover:border-accent/50 hover:bg-accent/15"}>
                <FlaskIcon className="size-4 shrink-0" />
                Price scenario
              </button>
            </div>
          </section>
        )}
        <SessionClock nowMs={nowMs} mcxOpen={mcxOpen} reopensAt={reopen} />
      </div>

      {figures && book.held !== null && book.held > 0 && (
        <NatgasPositions result={positions} held={book.held} onBreakdown={() => setDialog("positions")} />
      )}

      <NatgasDetails nowMs={nowMs} nymexSymbol={figures?.nymexSymbol ?? pairedSymbol} />

      <AnimatePresence>
        {dialogInfo && (
          <DeskDialog
            key={dialog}
            title={dialogInfo.title}
            icon={<dialogInfo.Icon className="size-5" />}
            detail={dialogDetail}
            onClose={closeDialog}
            wide={dialog === "inputs" || dialog === "positions"}
            naturalGas
          >
            {dialog === "inputs" && figures && <MarketTable figures={figures} nowMs={nowMs} />}
            {dialog === "scenario" && ready && (
              <OwnPrice key={ready.nymex.symbol} active={own} nowMs={nowMs} feedPrice={ready.nymex.now} onUse={applyOwnPrice} onClear={clearOwnPrice} pending={state.pending} />
            )}
            {dialog === "positions" && !!positions?.rows.length && <PositionBreakdown result={positions} />}
            {dialogUnavailable && <p role="status" className="text-sm text-muted-foreground">Prices are currently unavailable.</p>}
          </DeskDialog>
        )}
      </AnimatePresence>
    </div>
  );
}
