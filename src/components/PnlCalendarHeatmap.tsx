"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";

import { compactRupees, fullReportDate, reportDay, reportTone } from "@/app/reports/ReportCharts";
import styles from "@/app/reports/reports.module.css";
import { ChevronDownIcon } from "@/components/icons";
import { addDays } from "@/lib/calculateStrategy";
import { round2 } from "@/lib/calculateTrade";
import { formatINRExact } from "@/lib/format";
import type { UpstoxSummaryScope } from "@/lib/upstox/types";
import { usePnlCharges, type PnlChargesState } from "@/lib/useUpstoxReport";

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const monthFormat = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", month: "long", year: "numeric" });
const directions: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

function moveMonth(day: string, change: number): string {
  const [year, month] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 + change, 1)).toISOString().slice(0, 10);
}

function DayAmounts({ gross, charges }: { gross: number | undefined; charges: PnlChargesState }) {
  if (gross === undefined) return <p>No filed closes</p>;
  const net = charges.charges ? round2(gross - charges.charges.total) : null;

  return <dl className={styles.calendarAmounts}>
    <div><dt>Gross P&L</dt><dd><strong className={reportTone(gross)}>{formatINRExact(gross)}</strong></dd></div>
    <div><dt>Net P&L</dt><dd>
      {net === null ? <span>{charges.loading ? "Loading charges…" : "Charges unavailable"}</span>
        : <strong className={reportTone(net)}>{formatINRExact(net)}</strong>}
    </dd></div>
  </dl>;
}

export default function PnlCalendarHeatmap({ dailyPnl, initialDay, minDate, today, scope, reportFetchedAt }: {
  dailyPnl: Map<string, number>; initialDay: string; minDate: string; today: string;
  scope: UpstoxSummaryScope; reportFetchedAt: number | null;
}) {
  const [selected, setSelected] = useState(initialDay);
  const [hovered, setHovered] = useState<string | null>(null);
  const tooltipId = useId();
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const month = selected.slice(0, 7);
  const monthStart = `${month}-01`;
  const monthDate = new Date(reportDay(monthStart));
  const days = new Date(reportDay(moveMonth(selected, 1)) - 86_400_000).getUTCDate();
  const leading = monthDate.getUTCDay();
  const slots = Math.ceil((leading + days) / 7) * 7;
  const monthValues = [...dailyPnl].filter(([day]) => day.startsWith(month)).map(([, pnl]) => pnl);
  const monthPnl = monthValues.reduce((sum, pnl) => sum + pnl, 0);
  const maxPnl = monthValues.reduce((max, pnl) => Math.max(max, Math.abs(pnl)), 0);
  const gross = dailyPnl.get(selected);
  const charges = usePnlCharges(scope, selected, selected, gross !== undefined, reportFetchedAt);
  const previewDay = hovered ?? selected;
  const previewCharges = usePnlCharges(scope, previewDay, previewDay, previewDay !== selected && dailyPnl.has(previewDay), reportFetchedAt);
  const upDays = monthValues.filter(pnl => pnl > 0).length;
  const downDays = monthValues.filter(pnl => pnl < 0).length;

  useEffect(() => () => clearTimeout(hoverTimer.current), []);

  function preview(day: string) {
    clearTimeout(hoverTimer.current);
    // A short delay keeps the pointer from fetching charges for every cell it crosses.
    hoverTimer.current = setTimeout(() => setHovered(day), 150);
  }

  function clearPreview() {
    clearTimeout(hoverTimer.current);
    setHovered(null);
  }

  function selectDay(day: string) {
    clearPreview();
    setSelected(day);
  }

  function navigateMonth(change: number) {
    const next = moveMonth(selected, change);
    if (next <= today) selectDay(next < minDate ? minDate : next);
  }

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, day: string) {
    if (event.key === "Escape") {
      clearPreview();
      return;
    }
    const change = directions[event.key];
    if (change === undefined) return;
    event.preventDefault();
    const next = addDays(day, change);
    if (next < minDate || next > today) return;
    selectDay(next);
    requestAnimationFrame(() => buttons.current.get(next)?.focus());
  }

  return <div className={styles.calendarLayout}>
    <div>
      <div className={styles.calendarNav}>
        <button type="button" className={styles.calendarButton} disabled={monthStart <= minDate} onClick={() => navigateMonth(-1)} aria-label="Previous month">
          <ChevronDownIcon className="size-4 rotate-90" />
        </button>
        <strong aria-live="polite">{monthFormat.format(monthDate)}</strong>
        <button type="button" className={styles.calendarButton} onClick={() => navigateMonth(1)} disabled={month >= today.slice(0, 7)} aria-label="Next month">
          <ChevronDownIcon className="size-4 -rotate-90" />
        </button>
      </div>
      <div className={styles.calendarWeek} aria-hidden="true">{weekdays.map(day => <span key={day}>{day}</span>)}</div>
      <div className={styles.calendarGrid} role="group" aria-label="Daily P&L dates">
        {Array.from({ length: slots }, (_, index) => {
          const dayNumber = index - leading + 1;
          if (dayNumber < 1 || dayNumber > days) return <span key={index} aria-hidden="true" />;
          const day = `${month}-${String(dayNumber).padStart(2, "0")}`;
          if (day < minDate || day > today) return <span key={day} aria-hidden="true">{dayNumber}</span>;
          const pnl = dailyPnl.get(day);
          const strength = maxPnl && pnl !== undefined ? 13 + Math.abs(pnl) / maxPnl * 21 : 0;
          const column = index % 7;
          return (
            <div key={day} className={styles.calendarDay} onPointerLeave={clearPreview}>
              <button type="button" ref={node => {
                if (node) buttons.current.set(day, node);
                else buttons.current.delete(day);
              }} className={`${styles.calendarCell} ${reportTone(pnl ?? 0)}`}
                style={{ "--calendar-strength": `${strength}%` } as CSSProperties}
                aria-label={`${fullReportDate(day)}, ${pnl === undefined ? "no filed P&L" : `gross P&L ${formatINRExact(pnl)}`}`}
                aria-pressed={day === selected} aria-current={day === today ? "date" : undefined}
                aria-describedby={hovered === day ? tooltipId : undefined}
                tabIndex={day === selected ? 0 : -1}
                onPointerEnter={event => { if (event.pointerType === "mouse") preview(day); }}
                onClick={() => selectDay(day)} onKeyDown={event => moveFocus(event, day)}>
                <span>{dayNumber}</span>
                {pnl !== undefined && <strong>{compactRupees(pnl)}</strong>}
              </button>
              {hovered === day && <div id={tooltipId} role="tooltip" className={styles.calendarTooltip}
                data-align={column < 2 ? "start" : column > 4 ? "end" : undefined}
                data-below={index < 14 || undefined}>
                <p>{fullReportDate(day)}</p>
                <DayAmounts gross={pnl} charges={day === selected ? charges : previewCharges} />
              </div>}
            </div>
          );
        })}
      </div>
    </div>
    <div className={styles.calendarAside}>
      <div className={styles.calendarDetail}>
        <p>Month gross P&L</p>
        <strong className={reportTone(monthPnl)}>{monthValues.length ? formatINRExact(monthPnl) : "—"}</strong>
        {!!monthValues.length && <p>{upDays} up · {downDays} down{monthValues.length > upDays + downDays ? ` · ${monthValues.length - upDays - downDays} flat` : ""}</p>}
      </div>
      <div className={styles.calendarDetail} aria-live="polite">
        <p>{fullReportDate(selected)}</p>
        <DayAmounts gross={gross} charges={charges} />
        {charges.error === "token_expired"
          ? <Link href="/settings" className={styles.calendarRetry}>Update Upstox token</Link>
          : charges.error && <button type="button" className={styles.calendarRetry} onClick={charges.retry}>Retry charges</button>}
      </div>
    </div>
  </div>;
}
