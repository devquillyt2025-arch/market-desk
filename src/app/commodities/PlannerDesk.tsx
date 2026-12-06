"use client";

import Link from "next/link";
import { useState } from "react";

import { AlertCircleIcon, RefreshIcon } from "@/components/icons";
import { contractMonthLabel } from "@/lib/mcxCommodities";
import { shownContract } from "@/lib/natgasContract";
import { DEFAULT_ATR_MULT, THIN_TRADING_PCT } from "@/lib/natgasPlanner/config";
import { makePlan } from "@/lib/natgasPlanner/plan";
import type { ChartBar, TfOverview } from "@/lib/natgasPlanner/signals";
import { formatMovePct, moveDirection } from "@/lib/watchlist";

import ContractSelect from "./ContractSelect";
import { DeskHeader, DeskStatus } from "./DeskHeader";
import { DIRECTION } from "./direction";
import NatgasSkeleton from "./NatgasSkeleton";
import PlannerBias from "./PlannerBias";
import PlannerChart, { type ChartMode } from "./PlannerChart";
import { TimeframeGrid } from "./PlannerOverview";
import SupportResistance from "./SupportResistance";
import { agoText, istStampLong, price, signedInr, tfLabel } from "./plannerFormat";
import { useNatgasPlanner } from "./useNatgasPlanner";
import { usePlannerPrefs } from "./usePlannerPrefs";
import { useSecondClock } from "./useSecondClock";

const NO_BARS: readonly ChartBar[] = [];
const NO_READINGS: readonly TfOverview[] = [];
const MODES: readonly { label: string; value: ChartMode }[] = [
  { label: "Candles", value: "candles" },
  { label: "Heikin Ashi", value: "heikin-ashi" },
];

function CandleFeedAge({ asOf }: { asOf: number }) {
  const now = useSecondClock();
  return <span className="text-xs tabular-nums text-muted-foreground">Updated {now ? agoText(now - asOf) : "just now"}</span>;
}

function CandleReading({ label, reading }: { label: string; reading: TfOverview | undefined }) {
  const state = reading?.green == null ? "—" : reading.green ? "Up" : "Down";
  const direction = reading?.green == null ? "flat" : reading.green ? "up" : "down";
  return (
    <div className="rounded-xl border border-border bg-background/55 px-3 py-2.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
        <strong className={DIRECTION[direction].text}>{reading?.fresh ? state + " flip" : state}</strong>
        {reading?.barsSinceFlip != null && reading.barsSinceFlip > 0 && (
          <span className="text-xs text-muted-foreground">{reading.barsSinceFlip} {reading.barsSinceFlip === 1 ? "bar" : "bars"} since flip</span>
        )}
      </dd>
    </div>
  );
}

export default function PlannerDesk({ nowMs }: { nowMs: number }) {
  const [prefs, update] = usePlannerPrefs();
  const [mode, setMode] = useState<ChartMode>("candles");
  const { data, tokenExpired, failing, contractPending, refresh } = useNatgasPlanner(prefs.tf, prefs.contract, nowMs !== 0);

  if (nowMs === 0 || !data && !failing && !tokenExpired) return <NatgasSkeleton label="Loading trade plan" />;

  if (tokenExpired || !data) {
    return (
      <div className="space-y-4">
        <DeskHeader kind="plan" detail={<span>MCX Natural Gas futures</span>} />
        <section className="rounded-2xl border border-border bg-card p-5 sm:p-6" role="status">
          <h3 className="text-lg font-semibold">{tokenExpired ? "Upstox needs a fresh token" : "Couldn’t load the candles"}</h3>
          {tokenExpired ? (
            <p className="mt-2 text-sm text-muted-foreground">Update the <Link href="/settings" className="font-semibold text-accent underline underline-offset-2">Upstox token in Settings</Link> to restore the planner.</p>
          ) : (
            <button type="button" onClick={refresh} className="mt-2 min-h-11 cursor-pointer rounded-lg px-2 text-sm font-semibold text-accent hover:bg-accent/10">Try again</button>
          )}
        </section>
      </div>
    );
  }

  const expiryLabel = contractMonthLabel(data.contract.expiry);
  const live = data.market.open && data.mode === "live";
  const refPrice = data.ltp?.price ?? data.lastClose;
  const changePct = refPrice !== null && data.prevClose !== null && data.prevClose > 0 ? ((refPrice - data.prevClose) / data.prevClose) * 100 : null;
  const thin = data.thinPct !== null && data.thinPct > THIN_TRADING_PCT;
  const candles = data.candleTimeframes ?? NO_READINGS;
  const heikin = data.timeframes.find((row) => row.tf === prefs.tf);
  const candle = candles.find((row) => row.tf === prefs.tf);
  const showChart = data.selected.tf === prefs.tf;
  const emptyMessage = showChart ? "No candles for this timeframe" : failing ? "Couldn’t load this timeframe" : "Loading candles…";
  const reading = mode === "candles" ? candle : heikin;
  const atr = reading?.atr ?? null;
  const plan = candle?.direction && refPrice !== null ? makePlan({ side: candle.direction, entry: refPrice, atr: candle.atr, atrMult: DEFAULT_ATR_MULT, ratio: 2, riskBudget: 0 }) : null;

  return (
    <div className="space-y-4 sm:space-y-5">
      <DeskHeader
        kind="plan"
        detail={
          <>
            <span>MCX Natural Gas · {expiryLabel}</span>
            <DeskStatus tone={live ? "live" : "quiet"}>{live ? "Live session" : "Last session"}</DeskStatus>
            <CandleFeedAge asOf={data.asOf} />
          </>
        }
        controls={
          <ContractSelect id="plan-contract" contracts={data.contracts} value={shownContract(prefs.contract, data.contracts, data.contract.key)} onChange={(contract) => update({ contract })} hint={data.contract.reason} />
        }
      />

      {(contractPending || failing || thin) && (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-warning/30 bg-warning/10 px-4 py-2 text-sm text-warning-strong">
          <AlertCircleIcon className="size-4 shrink-0" />
          {contractPending ? <span>Loading the selected contract. Showing {expiryLabel} data.</span>
            : failing ? <span>Couldn’t refresh. Showing the last available readings.</span>
            : <span>Thin trading · {Math.round(data.thinPct ?? 0)}% of the last hour had no trades</span>}
          {failing && <button type="button" onClick={refresh} className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md px-2 font-semibold hover:bg-warning/10"><RefreshIcon className="size-4" /> Retry</button>}
        </div>
      )}

      <TimeframeGrid heikinAshi={data.timeframes} candles={candles} selected={prefs.tf} entry={refPrice} onSelect={(tf) => update({ tf })} />

      <div className="grid items-start gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]" aria-busy={contractPending}>
        <div className="min-w-0 space-y-4 sm:space-y-5">
          <section aria-labelledby="plan-chart-title" className="min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-x-5 gap-y-3">
              <div>
                <h3 id="plan-chart-title" className="text-lg font-semibold tracking-tight">MCX price chart <span className="ml-1 rounded-md bg-accent/10 px-1.5 py-0.5 font-mono text-xs text-accent">{tfLabel(prefs.tf)}</span></h3>
                <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <p className="text-3xl leading-none font-semibold tracking-[-0.055em] tabular-nums">{refPrice === null ? "—" : price(refPrice)}</p>
                  {changePct !== null && <span className={"font-mono text-xs font-semibold " + DIRECTION[moveDirection(changePct)].text}>{formatMovePct(changePct)} <span className="font-sans font-normal text-muted-foreground">vs prev. close</span></span>}
                </div>
              </div>
              <div role="group" aria-label="Chart style" className="inline-flex gap-1 rounded-xl border border-border bg-background p-0.5">
                {MODES.map(({ label, value }) => (
                  <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)} className={"min-h-11 cursor-pointer rounded-lg px-2.5 text-xs font-semibold transition-colors motion-reduce:transition-none sm:px-3 " + (mode === value ? "bg-accent/10 text-accent" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>{label}</button>
                ))}
              </div>
            </div>
            <PlannerChart key={data.contract.key + "-" + prefs.tf} chart={showChart ? data.selected.chart : NO_BARS} mode={mode} emptyMessage={emptyMessage} />
            <div className="mt-4 border-t border-border pt-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h4 className="text-sm font-semibold">Latest completed {tfLabel(prefs.tf)} bar</h4>
                <p className="text-xs text-muted-foreground">{reading?.lastBarEnd != null ? istStampLong(reading.lastBarEnd) + " IST · " : ""}ATR(14) <strong className="text-foreground">{atr === null ? "—" : price(atr)}</strong></p>
              </div>
              <dl className="mt-2 grid gap-2 sm:grid-cols-2">
                <CandleReading label="Candles" reading={candle} />
                <CandleReading label="Heikin Ashi" reading={heikin} />
              </dl>
            </div>
          </section>

          {plan && (
            <section className="min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5" aria-labelledby="flip-scenario">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 id="flip-scenario" className="text-base font-semibold tracking-tight">Fresh candle flip · 1:2 scenario</h3>
                <span className="text-xs text-muted-foreground">Illustrative · Per lot after costs</span>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
                {([["Entry", price(plan.entry)], ["Stop", price(plan.stop)], ["Target", price(plan.target)], ["Risk / reward", signedInr(-plan.netRisk) + " / " + signedInr(plan.netReward)]] as const).map(([label, value]) => (
                  <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-0.5 text-sm font-semibold tabular-nums">{value}</dd></div>
                ))}
              </dl>
            </section>
          )}
        </div>

        <div className="min-w-0 space-y-4 sm:space-y-5">
          <PlannerBias heikinAshi={data.timeframes} candles={candles} />
          <SupportResistance tf={prefs.tf} overview={heikin ?? null} price={refPrice} />
        </div>
      </div>
    </div>
  );
}
