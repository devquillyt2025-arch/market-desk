"use client";

import { useRef, useState, type CSSProperties, type KeyboardEvent } from "react";

import { compactRupees, fullReportDate, reportDay, reportTone } from "@/app/reports/ReportCharts";
import styles from "@/app/reports/reports.module.css";
import { ChevronDownIcon } from "@/components/icons";
import { addDays } from "@/lib/calculateStrategy";
import { formatINRExact } from "@/lib/format";

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const monthFormat = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", month: "long", year: "numeric" });
const directions: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

function moveMonth(day: string, change: number): string {
  const [year, month] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 + change, 1)).toISOString().slice(0, 10);
}

export default function PnlCalendarHeatmap({ dailyPnl, initialDay, minDate, today }: {
  dailyPnl: Map<string, number>; initialDay: string; minDate: string; today: string;
}) {
  const [selected, setSelected] = useState(initialDay);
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
  const selectedPnl = dailyPnl.get(selected);
  const upDays = monthValues.filter(pnl => pnl > 0).length;
  const downDays = monthValues.filter(pnl => pnl < 0).length;

  function navigateMonth(change: number) {
    const next = moveMonth(selected, change);
    if (next <= today) setSelected(next < minDate ? minDate : next);
  }

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, day: string) {
    const change = directions[event.key];
    if (change === undefined) return;
    event.preventDefault();
    const next = addDays(day, change);
    if (next < minDate || next > today) return;
    setSelected(next);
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
          return (
            <button type="button" key={day} ref={node => {
              if (node) buttons.current.set(day, node);
              else buttons.current.delete(day);
            }} className={`${styles.calendarCell} ${reportTone(pnl ?? 0)}`}
              style={{ "--calendar-strength": `${strength}%` } as CSSProperties}
              aria-label={`${fullReportDate(day)}, ${pnl === undefined ? "no filed P&L" : formatINRExact(pnl)}`}
              aria-pressed={day === selected} aria-current={day === today ? "date" : undefined}
              tabIndex={day === selected ? 0 : -1} onClick={() => setSelected(day)} onKeyDown={event => moveFocus(event, day)}>
              <span>{dayNumber}</span>
              {pnl !== undefined && <strong>{compactRupees(pnl)}</strong>}
            </button>
          );
        })}
      </div>
    </div>
    <div className={styles.calendarAside}>
      <div className={styles.calendarDetail}>
        <p>Month total</p>
        <strong className={reportTone(monthPnl)}>{monthValues.length ? formatINRExact(monthPnl) : "—"}</strong>
        {!!monthValues.length && <p>{upDays} up · {downDays} down{monthValues.length > upDays + downDays ? ` · ${monthValues.length - upDays - downDays} flat` : ""}</p>}
      </div>
      <div className={styles.calendarDetail} aria-live="polite">
        <p>{fullReportDate(selected)}</p>
        {selectedPnl === undefined ? <p>No filed closes</p> : <strong className={reportTone(selectedPnl)}>{formatINRExact(selectedPnl)}</strong>}
      </div>
    </div>
  </div>;
}
