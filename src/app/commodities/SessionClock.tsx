"use client";

/**
 * Today in IST on one line each: when MCX trades, when NYMEX trades or is on its break, and a pin for now on both, so "who is
 * awake" is one glance. Every figure is also written out beside its bar - the bars are never the only way to read it.
 */

import { useMemo, type ReactNode } from "react";

import { ClockIcon } from "@/components/icons";
import { dayBars, istStamp, nymexOutlook, sessionHours, type DaySegment } from "@/lib/natgasDesk";

import { clockText, until } from "./natgasFormat";
import styles from "./natgas.module.css";

const DAY = 1440;
const pct = (minutes: number) => `${(minutes / DAY) * 100}%`;
const HATCH = "bg-[repeating-linear-gradient(135deg,transparent_0_3px,var(--border-strong)_3px_5px)]";

function Segments({ segments, className }: { segments: readonly DaySegment[]; className: string }) {
  return segments.map((s) => <span key={s.from} aria-hidden="true" className={`absolute inset-y-0 ${className}`} style={{ left: pct(s.from), width: pct(s.to - s.from) }} />);
}

function Row({ title, hours, status, active, nowLeft, children }: { title: string; hours: string; status: string; active: boolean; nowLeft: number; children: ReactNode }) {
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="font-mono font-semibold">{title}</span>
          <span className="tabular-nums text-muted-foreground">{hours}</span>
        </div>
        <span className={"flex items-center gap-1.5 font-medium " + (active ? "text-profit" : "text-muted-foreground")}>
          <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
          {status}
        </span>
      </div>
      <div className="relative h-2.5 rounded-full bg-muted ring-1 ring-inset ring-border">
        <div className="absolute inset-0 overflow-hidden rounded-full">{children}</div>
        <span aria-hidden="true" className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-foreground shadow-[0_0_0_2px_var(--card)]" style={{ left: `${nowLeft}%` }} />
      </div>
    </div>
  );
}

export default function SessionClock({ nowMs, mcxOpen, reopensAt }: { nowMs: number; mcxOpen: boolean; reopensAt: number | null }) {
  const bars = useMemo(() => dayBars(nowMs), [nowMs]);
  const hours = useMemo(() => sessionHours(nowMs), [nowMs]);
  const outlook = useMemo(() => nymexOutlook(nowMs), [nowMs]);
  const weekend = bars.mcx.length === 0;
  const nymexStatus = outlook.state === "trading" ? "Trading" : outlook.state === "break" ? "On break" : "Closed";
  const day = new Date(`${bars.date}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const nowLeft = (bars.nowMinute / DAY) * 100;
  const first = bars.nymexTrading[0];
  const nymexHours =
    bars.nymexBreak.length > 0 ? `break ${hours.nymex.breakFrom} – ${hours.nymex.breakTo}` : !first ? "closed today" : first.from === 0 ? `trades until ${clockText(first.to)}` : `opens ${clockText(first.from)}`;

  return (
    <section aria-labelledby="gas-hours-title" className={styles.panel}>
      <div className={styles.panelHeader}>
        <span aria-hidden="true" className={styles.panelIcon}><ClockIcon className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <h3 id="gas-hours-title" className={styles.panelTitle}>Trading hours</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{day}</p>
        </div>
        <span className={styles.symbol}>{clockText(bars.nowMinute)} IST</span>
      </div>
      <div className="mt-5">
        <div className="space-y-4">
          <Row title="MCX" hours={weekend ? "Closed today" : `${hours.mcx.opens} – ${hours.mcx.closes}`} status={mcxOpen ? "Trading" : "Closed"} active={mcxOpen} nowLeft={nowLeft}>
            <Segments segments={bars.mcx} className="rounded-full bg-linear-to-r from-accent/65 to-accent" />
          </Row>
          <Row title="NYMEX" hours={nymexHours} status={nymexStatus} active={outlook.state === "trading"} nowLeft={nowLeft}>
            <Segments segments={bars.nymexTrading} className="bg-linear-to-r from-info/55 to-info" />
            <Segments segments={bars.nymexBreak} className={HATCH} />
          </Row>
        </div>

        <div aria-hidden="true" className="relative mt-1.5 h-4 text-[11px] tabular-nums text-muted-foreground">
          {[0, 6, 12, 18, 24].map((h) => (
            <span key={h} className="absolute -translate-x-1/2 first:translate-x-0 last:-translate-x-full" style={{ left: `${(h / 24) * 100}%` }}>
              {String(h).padStart(2, "0")}
            </span>
          ))}
        </div>

      </div>
      <div className="mt-auto pt-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-xl border border-border bg-background/60 px-3 py-2.5 text-xs text-muted-foreground">
          {reopensAt !== null && reopensAt > nowMs ? (
            <>
              <span>MCX reopens in <strong className="tabular-nums text-foreground">{until(reopensAt - nowMs)}</strong></span>
              <time dateTime={new Date(reopensAt).toISOString()} className="tabular-nums">{istStamp(reopensAt, nowMs)} IST</time>
            </>
          ) : (
            <span>{outlook.at !== null ? `NYMEX ${outlook.state === "trading" ? "next pause" : "reopens"} at ${istStamp(outlook.at, nowMs)} IST` : "Times shown in IST"}</span>
          )}
        </div>
      </div>
    </section>
  );
}
