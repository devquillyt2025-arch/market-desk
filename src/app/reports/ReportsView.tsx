"use client";

import { AnimatePresence } from "framer-motion";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import CustomRangePanel from "@/components/CustomRangePanel";
import { AlertCircleIcon, BarChartIcon, CalendarIcon, ClockIcon, DownloadIcon, RefreshIcon } from "@/components/icons";
import LoadingState from "@/components/LoadingState";
import PnlCalendarHeatmap from "@/components/PnlCalendarHeatmap";
import Select from "@/components/Select";
import UpstoxTradeSummary from "@/components/UpstoxTradeSummary";
import {
  buildReportCsv, computeAccountGrowthSeries, computeCumulativeSeries, computeDailyPnlMap,
  computePnlByDayOfWeek, computePnlByInstrument, computePnlByMonth, computePnlByOptionType, computePnlBySide,
  computeReturnPct, CUMULATIVE_RANGE_LABELS, CUMULATIVE_RANGES, DATE_RANGE_LABELS, DATE_RANGES,
  reportWindow, summarizeTrades, type CumulativeRange, type CustomRange, type DateRange, type ReportSummary,
} from "@/lib/calculateReports";
import { addDays, istDateString } from "@/lib/calculateStrategy";
import { formatINR, formatINRExact, formatPct } from "@/lib/format";
import { getCachedPayments, getPayments, subscribeToPaymentChanges, type Payment } from "@/lib/paymentStore";
import { segmentsOfScope, UPSTOX_SUMMARY_SCOPE_LABELS, UPSTOX_SUMMARY_SCOPES, type UpstoxSummaryScope } from "@/lib/upstox/types";
import { usePnlCharges, usePnlSession, useUpstoxReport } from "@/lib/useUpstoxReport";

import { amountValue, BreakdownChart, CumulativeChart, EmptyChart, fullReportDate, GrowthChart, reportTone, shortReportDate, UnitSwitch, type ValueMode } from "./ReportCharts";
import ReportSessionSummary from "./ReportSessionSummary";
import styles from "./reports.module.css";

const SCOPE_OPTIONS = UPSTOX_SUMMARY_SCOPES.map(value => ({ value, label: UPSTOX_SUMMARY_SCOPE_LABELS[value] }));
const PERIOD_OPTIONS = [
  { value: "report", label: "Report period" },
  ...CUMULATIVE_RANGES.map(value => ({ value, label: CUMULATIVE_RANGE_LABELS[value] })),
] satisfies { value: ChartPeriod; label: string }[];
const DAYS = { "7d": 7, "15d": 15, "30d": 30, "90d": 90 } as const;
const BREAKDOWNS = {
  Instrument: computePnlByInstrument, Weekday: computePnlByDayOfWeek, Side: computePnlBySide,
  "Option type": computePnlByOptionType, Month: computePnlByMonth,
};
const BREAKDOWN_OPTIONS = Object.keys(BREAKDOWNS).map(label => ({ label, value: label as keyof typeof BREAKDOWNS }));
type ChartPeriod = "report" | CumulativeRange;

const todayISODate = () => istDateString(Date.now());
const updateFormat = new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
const scopeLabel = (scope: UpstoxSummaryScope) => UPSTOX_SUMMARY_SCOPE_LABELS[scope];

function saveCsv(csv: string, filename: string) {
  const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function Performance({ summary, capitalReturn }: { summary: ReportSummary; capitalReturn: number | null }) {
  const { currentStreak, bestTrade, worstTrade } = summary;
  const stats = [
    { label: "Return on capital", value: capitalReturn === null ? "—" : formatPct(capitalReturn, 2), color: capitalReturn ?? 0, detail: "After charges" },
    { label: "Average P&L / trade", value: formatINR(summary.avgPnl), color: summary.avgPnl, detail: "Gross" },
    { label: "Best trade", value: bestTrade ? formatINR(bestTrade.pnl) : "—", color: bestTrade?.pnl ?? 0, detail: bestTrade?.label },
    { label: "Worst trade", value: worstTrade ? formatINR(worstTrade.pnl) : "—", color: worstTrade?.pnl ?? 0, detail: worstTrade?.label },
    { label: "Max drawdown", value: formatINR(-summary.maxDrawdown), color: -summary.maxDrawdown, detail: "From filed P&L" },
    { label: "Current streak", value: currentStreak.type === "none" ? "—" : String(currentStreak.count),
      color: currentStreak.type === "win" ? 1 : currentStreak.type === "loss" ? -1 : 0,
      detail: currentStreak.type === "win" ? "Wins" : currentStreak.type === "loss" ? "Losses" : undefined },
  ];
  return <section className={styles.panel} aria-labelledby="report-performance">
    <header className={styles.panelHead}><h2 id="report-performance">Performance</h2></header>
    <dl className={styles.performanceGrid}>{stats.map(stat => <div key={stat.label}>
      <dt>{stat.label}</dt><dd className={reportTone(stat.color)}>{stat.value}</dd>{stat.detail && <small>{stat.detail}</small>}
    </div>)}</dl>
  </section>;
}

export default function ReportsView() {
  const report = useUpstoxReport();
  const [scope, setScope] = useState<UpstoxSummaryScope>("ALL");
  const [range, setRange] = useState<DateRange>("30d");
  const [custom, setCustom] = useState<CustomRange>({ from: "", to: "" });
  const [customOpen, setCustomOpen] = useState(false);
  const [period, setPeriod] = useState<ChartPeriod>("report");
  const [breakdown, setBreakdown] = useState<keyof typeof BREAKDOWNS>("Instrument");
  const [trendMode, setTrendMode] = useState<ValueMode>("amount");
  const [breakdownMode, setBreakdownMode] = useState<ValueMode>("amount");
  const [payments, setPayments] = useState<Payment[] | null>(getCachedPayments);
  const [paymentsFailed, setPaymentsFailed] = useState(false);
  const today = todayISODate();

  useEffect(() => {
    let mounted = true;
    async function load() {
      try {
        const data = await getPayments();
        if (mounted) { setPayments(data); setPaymentsFailed(false); }
      } catch {
        if (mounted) setPaymentsFailed(true);
      }
    }
    void load();
    const unsubscribe = subscribeToPaymentChanges(load);
    return () => { mounted = false; unsubscribe(); };
  }, []);

  const scoped = useMemo(() => {
    const segments = segmentsOfScope(scope);
    return report.trades?.filter(trade => segments.includes(trade.segment)) ?? null;
  }, [report.trades, scope]);
  const span = useMemo(() => reportWindow(range, custom, new Date(`${today}T12:00:00`)), [range, custom, today]);
  const rangeValid = span.from <= span.to;
  const dateLabel = rangeValid ? (span.from === span.to ? fullReportDate(span.to) : `${fullReportDate(span.from)} – ${fullReportDate(span.to)}`) : "";
  const compactDates = rangeValid && span.from.slice(0, 4) === span.to.slice(0, 4)
    ? (span.from === span.to ? shortReportDate(span.to) : `${shortReportDate(span.from)} – ${shortReportDate(span.to)}`) : dateLabel;
  const filtered = useMemo(() => {
    if (!scoped || !rangeValid) return null;
    return scoped.filter(trade => trade.closing_date >= span.from && trade.closing_date <= span.to);
  }, [scoped, rangeValid, span.from, span.to]);
  const reportCurrent = report.trades !== null && !report.error;
  const charges = usePnlCharges(scope, span.from, span.to, reportCurrent && rangeValid, report.fetchedAt);
  const pending = segmentsOfScope(scope).filter(segment => !scoped?.some(trade => trade.segment === segment && trade.closing_date === today));
  const session = usePnlSession(reportCurrent && rangeValid && span.to === today && pending.length > 0, today, report.fetchedAt);
  const summary = useMemo(() => filtered ? summarizeTrades(filtered, charges.charges?.total ?? 0) : null, [filtered, charges.charges]);
  const buyValue = useMemo(() => (filtered ?? []).reduce((total, trade) => total + trade.buy_amount, 0), [filtered]);
  const latestFiled = scoped?.reduce<string>((latest, trade) => trade.closing_date > latest ? trade.closing_date : latest, "");

  const growth = useMemo(() => payments?.some(p => p.type === "payin" && p.status === "paid")
    ? computeAccountGrowthSeries(scoped ?? [], payments) : [], [scoped, payments]);
  const capital = growth.at(-1)?.capital ?? 0;
  const net = summary && charges.charges ? summary.netPnl : null;
  const capitalReturn = net === null ? null : computeReturnPct(net, capital);
  const initialCalendarDay = latestFiled || today;
  const daily = useMemo(() => computeDailyPnlMap(scoped ?? []), [scoped]);
  const categories = useMemo(() => BREAKDOWNS[breakdown](filtered ?? []), [breakdown, filtered]);

  const trend = useMemo(() => {
    const fixed = period !== "report" && period !== "all";
    const start = fixed ? addDays(today, -DAYS[period]) : span.from;
    const end = period === "report" ? span.to : today;
    const trades = period === "report" ? filtered ?? [] : (scoped ?? []).filter(t => (!fixed || t.closing_date >= start) && t.closing_date <= end);
    const points = computeCumulativeSeries(trades);
    const fullHistory = period === "all" || (period === "report" && range === "all");
    return { points, from: fullHistory && points.length ? points[0].date : start, to: end };
  }, [period, range, span.from, span.to, today, filtered, scoped]);
  const chartMode = capital > 0 ? trendMode : "amount";
  const chartGross = trend.points.at(-1)?.cumulativePnl;
  const chartValue = chartGross === undefined ? null : chartMode === "percent" ? computeReturnPct(chartGross, capital) : chartGross;
  const wins = summary?.winCount ?? 0, losses = summary?.lossCount ?? 0;
  const flat = (summary?.totalTrades ?? 0) - wins - losses;

  function pickRange(value: DateRange) {
    if (value === "custom") setCustomOpen(true);
    else setRange(value);
  }
  function exportCsv() {
    if (!filtered?.length) return;
    saveCsv(buildReportCsv(filtered), `reports-${scope.toLowerCase()}-${span.from}-${span.to}.csv`);
  }

  return (
    <div className={styles.desk}>
      <header className={styles.hero}>
        <div className={styles.heroTop}>
          <div className={styles.heroIdentity}>
            <span className={styles.heroIcon}><BarChartIcon className="size-6" /></span>
            <div>
              <h1>Reports</h1>
              <div className={styles.meta}>
                <span className={styles.date}>{scopeLabel(scope)}</span>
                {latestFiled && <span>Latest filed close {fullReportDate(latestFiled)}</span>}
                {report.fetchedAt !== null && !report.error && <span><ClockIcon className="size-3.5" />{updateFormat.format(report.fetchedAt)} IST</span>}
              </div>
            </div>
          </div>
          <div className={styles.heroActions}>
            <button type="button" aria-label="Refresh from Upstox" onClick={() => void report.refresh()} disabled={report.refreshing || report.loading}>
              <RefreshIcon className={`size-4 ${report.refreshing ? "animate-spin" : ""}`} />{report.refreshing ? "Refreshing…" : "Refresh"}
            </button>
            <button type="button" onClick={exportCsv} disabled={!filtered?.length}><DownloadIcon className="size-4" />Export CSV</button>
          </div>
        </div>
        <dl className={styles.heroStats}>
          <div className={styles.heroNet}><dt>Filed net P&L</dt><dd className={reportTone(net ?? 0)}>{net === null ? "—" : formatINRExact(net)}</dd></div>
          <div className={styles.heroStat}><dt>Gross P&L</dt><dd className={reportTone(summary?.totalPnl ?? 0)}>{summary ? formatINRExact(summary.totalPnl) : "—"}</dd></div>
          <div className={styles.heroStat}><dt>Win rate</dt><dd>{summary?.totalTrades ? `${summary.winRatePct.toFixed(0)}%` : "—"}</dd>
            {!!summary?.totalTrades && <small>{wins}W · {losses}L{flat > 0 ? ` · ${flat}F` : ""}</small>}</div>
          <div className={styles.heroStat}><dt>Reported trades</dt><dd>{summary ? summary.totalTrades.toLocaleString("en-IN") : "—"}</dd></div>
        </dl>
      </header>

      <div className={styles.filters}>
        <div className={styles.filterRow}>
          <div className={styles.filterControls}>
            <span className={`${styles.filterLabel} ${styles.filterLabelRange}`}>Date range</span>
            <div className={styles.segments} role="group" aria-label="Report date range">
              {DATE_RANGES.map(value => <button key={value} type="button" aria-pressed={range === value}
                aria-haspopup={value === "custom" ? "dialog" : undefined}
                aria-expanded={value === "custom" ? customOpen : undefined}
                onClick={() => pickRange(value)}>{DATE_RANGE_LABELS[value]}</button>)}
            </div>
            <div className={styles.scope}>
              <label htmlFor="report-scope" className={styles.filterLabel}>Segment</label>
              <Select id="report-scope" value={scope} options={SCOPE_OPTIONS} onChange={setScope} triggerClassName={styles.selectTrigger} />
            </div>
          </div>
          {rangeValid && <span className={styles.filterDates} title={dateLabel}><CalendarIcon className="size-4 shrink-0" />
            <span className={styles.datesFull}>{dateLabel}</span><span className={styles.datesCompact}>{compactDates}</span>
          </span>}
        </div>
      </div>
      <AnimatePresence>
        {customOpen && <CustomRangePanel initial={custom} today={today} onCancel={() => setCustomOpen(false)}
          onApply={value => { setCustom(value); setRange("custom"); setPeriod("report"); setCustomOpen(false); }} />}
      </AnimatePresence>

      {report.loading && <LoadingState className="h-40" label="Loading your Upstox report…" />}
      {report.error && <div role="status" className={`${styles.notice} ${styles.noticeError}`}>
        <AlertCircleIcon className="size-4" />
        {report.error === "token_expired" ? <>Your Upstox token has expired. <Link href="/settings">Update the token</Link></>
          : <>Upstox report unavailable. {report.error === "network_error" ? "Check your connection." : report.error}</>}
        {!!report.fetchedAt && <span>Showing the copy saved {updateFormat.format(report.fetchedAt)} IST.</span>}
        <button type="button" disabled={report.refreshing} onClick={() => void report.refresh()}>Try again</button>
      </div>}
      {!rangeValid && <p role="alert" className={`${styles.notice} ${styles.noticeError}`}>Choose a start date on or before the end date.</p>}
      {session.report && <ReportSessionSummary report={session.report} pending={pending} />}
      {session.unavailable && <p className={styles.notice}>Today’s activity is unavailable. Use Refresh to try again.</p>}

      {scoped && <>
        <div className={styles.overview}>
          <section className={styles.panel} aria-labelledby="report-cumulative">
            <header className={styles.panelHead}>
              <div><h2 id="report-cumulative">Cumulative P&L</h2><p className={styles.panelNote}>Gross P&L by closing date</p></div>
              <div className={styles.chartTools}>
                <Select value={period} options={PERIOD_OPTIONS} onChange={setPeriod} triggerClassName={styles.selectTrigger} />
                <UnitSwitch label="Cumulative P&L units" value={chartMode} onChange={setTrendMode} disablePercent={capital <= 0} />
              </div>
            </header>
            {chartValue !== null && <div className={styles.chartHeadline}>
              <strong className={reportTone(chartValue)}>{amountValue(chartValue, chartMode)}</strong>
              <span>{fullReportDate(trend.from)} – {fullReportDate(trend.to)}</span>
            </div>}
            <CumulativeChart points={trend.points} from={trend.from} to={trend.to} capital={capital} mode={chartMode} />
          </section>
          {summary && <UpstoxTradeSummary scope={scope} from={span.from} to={span.to} summary={summary} buyValue={buyValue} charges={charges} />}
        </div>
        {summary && summary.totalTrades > 0 && <Performance summary={summary} capitalReturn={capitalReturn} />}
        <div className={styles.pair}>
          <section className={styles.panel} aria-labelledby="report-breakdown">
            <header className={styles.panelHead}>
              <div><h2 id="report-breakdown">P&L breakdown</h2><p className={styles.panelNote}>{breakdownMode === "amount" ? "Gross P&L by category" : "Signed share of total gross P&L"}</p></div>
              <div className={styles.chartTools}>
                <Select value={breakdown} options={BREAKDOWN_OPTIONS} onChange={setBreakdown} triggerClassName={styles.selectTrigger} />
                <UnitSwitch label="Breakdown units" value={breakdownMode} onChange={setBreakdownMode} />
              </div>
            </header>
            <BreakdownChart data={categories} mode={breakdownMode} />
          </section>
          <section className={styles.panel} aria-labelledby="report-growth">
            <header className={styles.panelHead}><div><h2 id="report-growth">Account Growth</h2>
              <p className={styles.panelNote}>Full history · Capital and filed gross P&L</p></div></header>
            {growth.length ? <>
              <div className={styles.legend}>
                <span><i className={`${styles.key} ${styles.keyCapital}`} /> Capital</span>
                <span><i className={styles.key} /> Estimated equity</span>
              </div>
              <GrowthChart points={growth} />
            </> : paymentsFailed ? <EmptyChart>Payment data is unavailable.</EmptyChart>
              : payments === null ? <EmptyChart>Loading payment history…</EmptyChart>
              : <GrowthChart points={growth} />}
          </section>
        </div>
        <section className={styles.panel} aria-labelledby="report-calendar">
          <header className={styles.panelHead}><div><h2 id="report-calendar">Daily P&L Calendar</h2>
            <p className={styles.panelNote}>Full history · Select a day to see its filed gross P&L</p></div></header>
          <PnlCalendarHeatmap key={`${scope}|${initialCalendarDay.slice(0, 7)}`} dailyPnl={daily} initialDay={initialCalendarDay} today={today} />
        </section>
      </>}
    </div>
  );
}
