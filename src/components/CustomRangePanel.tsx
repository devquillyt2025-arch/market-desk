"use client";

import { useRef, useState, type KeyboardEvent } from "react";

import { fullReportDate } from "@/app/reports/ReportCharts";
import styles from "@/app/reports/reports.module.css";
import { ChevronDownIcon, XIcon } from "@/components/icons";
import Modal from "@/components/Modal";
import type { CustomRange } from "@/lib/calculateReports";
import { addDays } from "@/lib/calculateStrategy";

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const monthLabel = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
const directions: Partial<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

const dateAt = (date: string) => new Date(`${date}T00:00:00Z`);

function startOfMonth(date: string, offset = 0): string {
  const [year, month] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 10);
}

export default function CustomRangePanel({ initial, minDate, today, onApply, onCancel }: {
  initial: CustomRange; minDate: string; today: string; onApply: (range: CustomRange) => void; onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [editing, setEditing] = useState<keyof CustomRange>("from");
  const [activeDay, setActiveDay] = useState(initial.from || today);
  const days = useRef(new Map<string, HTMLButtonElement>());
  const start = startOfMonth(activeDay);
  const firstWeekday = dateAt(start).getUTCDay();
  const lastDay = addDays(startOfMonth(start, 1), -1);
  const daysInMonth = Number(lastDay.slice(-2));
  const slots = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;
  const ready = draft.from >= minDate && draft.from <= draft.to && draft.to <= today;

  function edit(field: keyof CustomRange) {
    setEditing(field);
    if (draft[field]) setActiveDay(draft[field]);
  }

  function selectDate(day: string) {
    setActiveDay(day);
    if (editing === "from" || (draft.from !== "" && day < draft.from)) {
      setDraft({ from: day, to: draft.to >= day && editing === "from" ? draft.to : "" });
      setEditing("to");
      return;
    }
    setDraft({ ...draft, to: day });
    setEditing("from");
  }

  function moveDay(event: KeyboardEvent<HTMLButtonElement>, date: string) {
    const offset = directions[event.key];
    if (offset === undefined) return;
    event.preventDefault();
    const next = addDays(date, offset);
    if (next < minDate || next > today) return;
    setActiveDay(next);
    requestAnimationFrame(() => days.current.get(next)?.focus({ preventScroll: true }));
  }

  return (
    <Modal onClose={onCancel} ariaLabelledBy="report-date-range-title" className={`${styles.reportModal} ${styles.rangeModal}`}>
      <form onSubmit={event => { event.preventDefault(); if (ready) onApply(draft); }}>
        <header className={styles.modalHead}>
          <h2 id="report-date-range-title">Custom date range</h2>
          <button type="button" className={styles.calendarButton} onClick={onCancel} aria-label="Close date range"><XIcon className="size-4" /></button>
        </header>
        <div className={styles.rangeBody}>
          <div className={styles.rangeFields} role="group" aria-label="Date range endpoints">
            {(["from", "to"] as const).map(field => (
              <button type="button" key={field} aria-pressed={editing === field} onClick={() => edit(field)}>
                <span>{field === "from" ? "Start date" : "End date"}</span>
                <strong>{draft[field] ? fullReportDate(draft[field]) : "Select a date"}</strong>
              </button>
            ))}
          </div>
          <div className={styles.calendarNav}>
            <button type="button" className={styles.calendarButton} disabled={start <= minDate} aria-label="Previous month"
              onClick={() => {
                const previous = startOfMonth(start, -1);
                setActiveDay(previous < minDate ? minDate : previous);
              }}>
              <ChevronDownIcon className="size-4 rotate-90" />
            </button>
            <strong aria-live="polite">{monthLabel.format(dateAt(start))}</strong>
            <button type="button" className={styles.calendarButton} onClick={() => setActiveDay(startOfMonth(start, 1))} disabled={startOfMonth(start, 1) > today}
              aria-label="Next month"><ChevronDownIcon className="size-4 -rotate-90" /></button>
          </div>
          <div className={styles.rangeWeek} aria-hidden="true">{weekdays.map(day => <span key={day}>{day}</span>)}</div>
          <div className={styles.rangeDates} role="group" aria-label="Calendar dates">
            {Array.from({ length: slots }, (_, index) => {
              const number = index - firstWeekday + 1;
              if (number < 1 || number > daysInMonth) return <span key={index} aria-hidden="true" />;
              const day = `${start.slice(0, 7)}-${String(number).padStart(2, "0")}`;
              const endpoint = day === draft.from || day === draft.to;
              return <button type="button" key={day} ref={node => {
                if (node) days.current.set(day, node);
                else days.current.delete(day);
              }} className={styles.rangeDay} disabled={day < minDate || day > today}
                aria-label={fullReportDate(day)} aria-current={day === today ? "date" : undefined}
                aria-pressed={endpoint} data-in-range={ready && day > draft.from && day < draft.to ? true : undefined}
                tabIndex={day === activeDay ? 0 : -1} onClick={() => selectDate(day)} onKeyDown={event => moveDay(event, day)}>
                {number}
              </button>;
            })}
          </div>
        </div>
        <footer className={styles.rangeFooter}>
          <button type="button" className={styles.plainButton} onClick={onCancel}>Cancel</button>
          <button type="submit" className={styles.rangeApply} disabled={!ready}>Apply dates</button>
        </footer>
      </form>
    </Modal>
  );
}
