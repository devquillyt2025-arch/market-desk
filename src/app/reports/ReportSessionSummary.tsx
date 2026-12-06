import { round2 } from "@/lib/calculateTrade";
import type { UpstoxSessionReport } from "@/lib/upstox/sessionReport";
import { UPSTOX_PNL_SEGMENT_LABELS, type UpstoxPnlSegment } from "@/lib/upstox/types";

import { reportTone } from "./ReportCharts";
import styles from "./reports.module.css";

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 });

export default function ReportSessionSummary({ report, pending }: { report: UpstoxSessionReport; pending: UpstoxPnlSegment[] }) {
  const active = pending.filter(segment => report.segments[segment].fills > 0);
  if (!active.length) return null;
  const rows = active.map(segment => report.segments[segment]);
  const total = (field: "bookedGross" | "estimatedCharges") => rows.some(row => row[field] === null)
    ? null : round2(rows.reduce((sum, row) => sum + (row[field] ?? 0), 0));
  const gross = total("bookedGross");
  const charges = total("estimatedCharges");
  const net = gross === null || charges === null ? null : round2(gross - charges);
  const fills = rows.reduce((sum, row) => sum + row.fills, 0);
  const orders = rows.some(row => row.orders === null) ? null : rows.reduce((sum, row) => sum + (row.orders ?? 0), 0);
  const date = new Date(`${report.date}T12:00:00+05:30`).toLocaleDateString("en-IN", { month: "short", day: "numeric", timeZone: "Asia/Kolkata" });
  const time = new Date(report.fetchedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

  return (
    <section aria-labelledby="report-session-title" className={styles.session}>
      <div className={styles.sessionHead}>
        <h2 id="report-session-title">Today’s activity · {date}</h2>
        <span>
          {active.map(segment => UPSTOX_PNL_SEGMENT_LABELS[segment]).join(" + ")} · {fills} {fills === 1 ? "fill" : "fills"}
          {orders !== null && orders !== fills ? ` across ${orders} ${orders === 1 ? "order" : "orders"}` : ""} · {time} IST
        </span>
      </div>
      <dl className={styles.sessionGrid}>
        {[
          { label: "Booked gross P&L", amount: gross, color: reportTone(gross ?? 0) },
          { label: "Estimated order charges", amount: charges, color: "" },
          { label: "After today’s charges", amount: net, color: reportTone(net ?? 0) },
        ].map(({ label, amount, color }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className={color}>{amount === null ? "—" : inr.format(amount)}</dd>
          </div>
        ))}
      </dl>
      <p className={styles.sessionNote}>
        Pending Upstox filing. Net reflects estimated charges for all orders filled today in these segments.
        {gross === null ? " Booked P&L is pending reconciliation with Upstox positions." : ""}
        {charges === null ? " Upstox hasn’t returned estimates for every order yet." : ""}
      </p>
    </section>
  );
}
