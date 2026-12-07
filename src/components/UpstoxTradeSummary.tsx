"use client";

import { AnimatePresence } from "framer-motion";
import { useState, type ReactNode } from "react";

import { fullReportDate, reportTone } from "@/app/reports/ReportCharts";
import styles from "@/app/reports/reports.module.css";
import { XIcon } from "@/components/icons";
import Modal from "@/components/Modal";
import type { ReportSummary } from "@/lib/calculateReports";
import { formatINRExact } from "@/lib/format";
import type { PnlChargesState } from "@/lib/useUpstoxReport";
import { segmentsOfScope, UPSTOX_SUMMARY_SCOPE_LABELS, type UpstoxChargesBreakdown, type UpstoxSummaryScope } from "@/lib/upstox/types";

const CHARGE_LINES: [keyof UpstoxChargesBreakdown, string][] = [
  ["brokerage", "Brokerage"], ["gst", "GST"], ["stt", "Securities transaction tax"], ["stampDuty", "Stamp duty"],
  ["transactionAndSebi", "Exchange charges and SEBI fees"], ["clearing", "Clearing charges"], ["ipft", "IPFT"], ["demat", "Demat charges"],
];

function SummaryRow({ label, value, color = 0, net }: { label: ReactNode; value: string; color?: number; net?: boolean }) {
  return <div className={`${styles.resultRow} ${net ? styles.netRow : ""}`}>
    <dt>{label}</dt><dd className={reportTone(color)}>{value}</dd>
  </div>;
}

function ChargesDialog({ charges, scope, caption, onClose }: {
  charges: UpstoxChargesBreakdown; scope: UpstoxSummaryScope; caption: string; onClose: () => void;
}) {
  const includesCommodities = segmentsOfScope(scope).includes("COM");
  const taxLabel = scope === "COM" ? "Commodities transaction tax" : "Securities and commodities tax";
  return <Modal onClose={onClose} ariaLabelledBy="charges-dialog-title" className={styles.reportModal}>
    <header className={styles.modalHead}>
      <div><h2 id="charges-dialog-title">Charges and Breakdown</h2><p className={styles.panelNote}>{caption}</p></div>
      <button type="button" onClick={onClose} className={styles.calendarButton} aria-label="Close"><XIcon className="size-4" /></button>
    </header>
    <div className={styles.modalBody}>
      <dl className={styles.resultRows}>
        {CHARGE_LINES.map(([key, label], i) => i < 5 || charges[key] !== 0 ? <SummaryRow key={key}
          label={key === "stt" && includesCommodities ? taxLabel : label}
          value={formatINRExact(charges[key])} /> : null)}
      </dl>
      <dl className={styles.modalTotal}><SummaryRow label="Total charges" value={formatINRExact(charges.total)} net /></dl>
    </div>
  </Modal>;
}

export default function UpstoxTradeSummary({ scope, from, to, summary, buyValue, charges }: {
  scope: UpstoxSummaryScope; from: string; to: string; summary: ReportSummary; buyValue: number; charges: PnlChargesState;
}) {
  const [showCharges, setShowCharges] = useState(false);
  const total = charges.charges?.total ?? null;
  const net = total === null ? null : summary.netPnl;
  const roi = buyValue > 0 ? `${(summary.totalPnl / buyValue * 100).toFixed(2)}%` : "—";
  const profitFactor = summary.profitFactor === null ? summary.grossProfit > 0 ? "∞" : "—" : summary.profitFactor.toFixed(2);
  const scopeName = UPSTOX_SUMMARY_SCOPE_LABELS[scope];
  const pendingAmount = charges.loading ? "…" : "—";

  return (
    <section className={styles.panel} aria-labelledby="upstox-trade-summary">
      <header className={styles.panelHead}><div>
        <h2 id="upstox-trade-summary">Upstox Trade Summary</h2>
        <p className={styles.panelNote}>Filed closes · {scopeName}</p>
      </div></header>
      {summary.totalTrades === 0 && !total ? <div className={styles.emptyChart}>
        <p>{scope === "ALL" ? "No trades closed on Upstox in this range." : `No ${scopeName} trades closed on Upstox in this range.`}</p>
      </div> : <>
        <dl className={styles.resultRows}>
          <SummaryRow label="Gross P&L" value={formatINRExact(summary.totalPnl)} color={summary.totalPnl} />
          <SummaryRow label={charges.charges ? <button type="button" onClick={() => setShowCharges(true)}
            aria-haspopup="dialog" className={styles.chargeLink}>Charges &amp; taxes</button> : "Charges & taxes"}
            value={total === null ? pendingAmount : formatINRExact(total)} />
        </dl>
        <dl className={styles.modalTotal}><SummaryRow label="Net P&L" value={net === null ? pendingAmount : formatINRExact(net)} color={net ?? 0} net /></dl>
        <dl className={styles.extraStats}>
          <div><dt title="Gross P&L over total bought">Gross ROI</dt><dd>{roi}</dd></div>
          <div><dt>Profit factor</dt><dd>{profitFactor}</dd></div>
          <div><dt>Winning trades</dt><dd className={reportTone(summary.grossProfit)}>{formatINRExact(summary.grossProfit)}</dd></div>
          <div><dt>Losing trades</dt><dd className={reportTone(summary.grossLoss)}>{formatINRExact(summary.grossLoss)}</dd></div>
        </dl>
        <p className={styles.panelNote}>Each Upstox report row counts as a trade. Gross ROI uses the total buy value.</p>
      </>}
      {charges.error && <p className={styles.panelNote}>
        Charges are unavailable. <button type="button" className={styles.chargeLink} onClick={charges.retry}>Try again</button>
      </p>}
      <AnimatePresence>
        {showCharges && charges.charges && <ChargesDialog key="charges" charges={charges.charges} scope={scope}
          caption={`${scopeName} · ${fullReportDate(from)} – ${fullReportDate(to)}`} onClose={() => setShowCharges(false)} />}
      </AnimatePresence>
    </section>
  );
}
