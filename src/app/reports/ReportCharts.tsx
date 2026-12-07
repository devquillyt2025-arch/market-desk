"use client";

import { useId, useState, type PointerEvent, type ReactNode } from "react";
import {
  Area, AreaChart, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
  DefaultZIndexes, ZIndexLayer, usePlotArea, useXAxisInverseScale, useYAxisScale,
} from "recharts";

import { LineChartIcon } from "@/components/icons";
import { accountGrowthInRange, type AccountGrowthPoint, type CategoryPnl, type CumulativePoint, type CustomRange } from "@/lib/calculateReports";
import { formatINRExact, formatPct } from "@/lib/format";

import styles from "./reports.module.css";

const DAY = 86_400_000;
const dateLabel = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", day: "2-digit", month: "short" });
const monthLabel = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", month: "short", year: "2-digit" });
const fullDate = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", day: "2-digit", month: "short", year: "numeric" });
export const reportDay = (day: string) => Date.parse(`${day}T00:00:00Z`);
export const fullReportDate = (day: string) => fullDate.format(reportDay(day));
export const shortReportDate = (day: string) => dateLabel.format(reportDay(day));
export const reportTone = (value: number) => value > 0 ? styles.positive : value < 0 ? styles.negative : "";

const shortNumber = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });
export function compactRupees(amount: number) {
  const absolute = Math.abs(amount);
  const sign = amount < 0 ? "−" : "";
  if (absolute >= 1e7) return `${sign}₹${shortNumber.format(absolute / 1e7)}Cr`;
  if (absolute >= 1e5) return `${sign}₹${shortNumber.format(absolute / 1e5)}L`;
  if (absolute >= 1e3) return `${sign}₹${shortNumber.format(absolute / 1e3)}k`;
  return `${sign}₹${shortNumber.format(absolute)}`;
}

export type ValueMode = "amount" | "percent";
export const amountValue = (value: number, mode: ValueMode) => mode === "amount" ? formatINRExact(value) : formatPct(value, 1);

export function UnitSwitch({ value, onChange, label, disablePercent }: {
  value: ValueMode; onChange: (mode: ValueMode) => void; label: string; disablePercent?: boolean;
}) {
  return (
    <div className={styles.unitSwitch} role="group" aria-label={label}>
      <button type="button" aria-pressed={value === "amount"} onClick={() => onChange("amount")} aria-label="Rupees">₹</button>
      <button type="button" aria-pressed={value === "percent"} onClick={() => onChange("percent")} aria-label="Percent"
        disabled={disablePercent} title={disablePercent ? "Add paid capital on Payment to show returns." : undefined}>%</button>
    </div>
  );
}

export function EmptyChart({ children }: { children: React.ReactNode }) {
  return <div className={styles.emptyChart}><LineChartIcon className="size-6" /><p>{children}</p></div>;
}

type TrendPoint = { date: string; time: number; value: number; boundary?: boolean };

/** Place closing P&L at the end of its calendar day, with a zero at the selected period's opening. */
function trendPoints(points: CumulativePoint[], from: string, to: string, divisor: number): TrendPoint[] {
  if (!points.length) return [];
  const result: TrendPoint[] = [{ date: from, time: reportDay(from), value: 0, boundary: true }];
  for (const { date, cumulativePnl } of points) {
    const time = reportDay(date) + DAY - 1;
    result.push({ date, time, value: cumulativePnl / divisor });
  }
  const last = result[result.length - 1];
  if (last.date < to) result.push({ date: to, time: reportDay(to) + DAY - 1, value: last.value, boundary: true });
  return result;
}

function reportTicks(start: number, end: number) {
  const days = Math.round((end - start) / DAY);
  const format = days > 180 ? monthLabel : dateLabel;
  const indices = new Set(Array.from({ length: Math.min(5, days + 1) }, (_, i) => Math.round(days * i / Math.max(1, Math.min(4, days)))));
  const ticks = [...indices].map(i => start + i * DAY);
  return { ticks, tickFormatter: (value: number) => format.format(value) };
}

const tick = { fill: "var(--rp-muted)", fontSize: 11 };
const axis = { stroke: "var(--rp-edge)" };
const hoverGuide = { stroke: "var(--rp-baseline)", strokeDasharray: "3 4" };

function ReportChartHover<Point extends { time: number }>({ data, series, renderTooltip }: {
  data: Point[];
  series: { key: keyof Point; color: string }[];
  renderTooltip: (point: Point) => ReactNode;
}) {
  const [progress, setProgress] = useState<number | null>(null);
  const plot = usePlotArea();
  const timeAt = useXAxisInverseScale();
  const yScale = useYAxisScale();

  function trackPointer(event: PointerEvent<SVGRectElement>) {
    if (!event.isPrimary) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (bounds.width > 0) setProgress(Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width)));
  }

  const x = plot && progress !== null ? plot.x + progress * plot.width : null;
  // Allow the last step to be selected when its endpoint is within one pixel of the pointer.
  const right = plot ? plot.x + plot.width : 0;
  const time = x === null ? undefined : timeAt?.(right - x <= 1 ? right : x);
  const point = typeof time === "number" ? data.findLast(entry => entry.time <= time) ?? data[0] : undefined;
  const percent = (progress ?? 0) * 100;

  return <>
    <Tooltip active={progress === null ? undefined : false} cursor={hoverGuide}
      content={({ active, payload }) => {
        const selected = payload[0]?.payload as Point | undefined;
        return active && selected ? renderTooltip(selected) : null;
      }} />
    {plot && plot.width > 0 && plot.height > 0 && <ZIndexLayer zIndex={DefaultZIndexes.activeDot}>
      <g aria-hidden="true">
        {x !== null && point && <g pointerEvents="none">
          <line x1={x} x2={x} y1={plot.y} y2={plot.y + plot.height} {...hoverGuide} />
          {data.length > 1 && series.map(({ key, color }) => {
            const y = yScale?.(point[key]);
            return y === undefined ? null : <circle key={String(key)} cx={x} cy={y} r={4} fill={color}
              stroke="var(--rp-surface)" strokeWidth={2} />;
          })}
          <foreignObject x={plot.x} y={plot.y + 8} width={plot.width} height={Math.max(0, plot.height - 8)}>
            <div className={styles.hoverTooltip} style={{ left: `${percent}%`, transform: `translateX(${-percent}%)` }}>
              {renderTooltip(point)}
            </div>
          </foreignObject>
        </g>}
        <rect x={plot.x} y={plot.y} width={plot.width} height={plot.height} fill="transparent"
          onPointerEnter={trackPointer} onPointerMove={trackPointer} onPointerLeave={() => setProgress(null)}
          onPointerCancel={() => setProgress(null)} onPointerUp={event => {
            if (event.pointerType === "touch") setProgress(null);
          }}
          onMouseMove={event => event.stopPropagation()} onTouchMove={event => event.stopPropagation()} />
      </g>
    </ZIndexLayer>}
  </>;
}

function TrendTooltip({ point, mode }: { point: TrendPoint; mode: ValueMode }) {
  return <div className={styles.tooltip}>
    <span>{fullReportDate(point.date)}</span>
    <strong className={reportTone(point.value)}>{amountValue(point.value, mode)}</strong>
    {point.boundary && <small>Period boundary</small>}
  </div>;
}

export function CumulativeChart({ points, from, to, capital, mode }: {
  points: CumulativePoint[]; from: string; to: string; capital: number; mode: ValueMode;
}) {
  const fillId = useId();
  const data = trendPoints(points, from, to, mode === "percent" && capital > 0 ? capital / 100 : 1);
  if (!data.length) return <EmptyChart>No filed trades closed in this chart period.</EmptyChart>;
  const low = data.reduce((min, p) => Math.min(min, p.value), 0);
  const high = data.reduce((max, p) => Math.max(max, p.value), 0);
  const padding = Math.max(mode === "percent" ? 0.05 : 1, (high - low) * 0.13);
  const min = low - padding, max = high + padding;
  const zero = (max / (max - min)) * 100;
  const domain = [reportDay(from), reportDay(to) + DAY - 1];
  return (
    <div className={styles.trendPlot}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <AreaChart data={data} margin={{ left: 2, right: 17, top: 12, bottom: 5 }} accessibilityLayer>
          <defs>
            <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" className={styles.positive} stopColor="currentColor" stopOpacity={0.31} />
              <stop offset={`${zero}%`} className={styles.positive} stopColor="currentColor" stopOpacity={0.055} />
              <stop offset={`${zero}%`} className={styles.negative} stopColor="currentColor" stopOpacity={0.05} />
              <stop offset="100%" className={styles.negative} stopColor="currentColor" stopOpacity={0.24} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--rp-edge)" strokeDasharray="3 5" />
          <XAxis dataKey="time" type="number" domain={domain} {...reportTicks(domain[0], reportDay(to))}
            tick={tick} minTickGap={17} tickMargin={10} axisLine={axis} tickLine={false} />
          <YAxis domain={[min, max]} tick={tick} tickCount={5} width={56} tickMargin={7} tickLine={false} axisLine={false}
            tickFormatter={mode === "amount" ? compactRupees : value => `${shortNumber.format(value)}%`} />
          <ReferenceLine y={0} stroke="var(--rp-baseline)" />
          <Area dataKey="value" name="Cumulative gross P&L" type="stepAfter" stroke="var(--rp-plot)" strokeWidth={2.4}
            fill={`url(#${fillId})`} isAnimationActive={false} dot={false}
            activeDot={{ r: 4, fill: "var(--rp-plot)", stroke: "var(--rp-surface)", strokeWidth: 2 }} />
          <ReportChartHover data={data} series={[{ key: "value", color: "var(--rp-plot)" }]}
            renderTooltip={point => <TrendTooltip point={point} mode={mode} />} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function GrowthTooltip({ point }: { point: AccountGrowthPoint }) {
  return <div className={styles.tooltip}>
    <span>{fullReportDate(point.date)}</span>
    <div><span>Capital</span><strong>{formatINRExact(point.capital)}</strong></div>
    <div><span>Estimated equity</span><strong>{formatINRExact(point.equity)}</strong></div>
  </div>;
}

export function GrowthChart({ points, range }: { points: AccountGrowthPoint[]; range: CustomRange }) {
  const fillId = useId();
  const data = accountGrowthInRange(points, range).map(point => ({ ...point, time: reportDay(point.date) }));
  if (!data.length) return <EmptyChart>Add a paid transaction in Payment to start the account growth chart.</EmptyChart>;
  const left = reportDay(range.from);
  const end = reportDay(range.to);
  const right = Math.max(left + DAY - 1, end);
  const low = data.reduce((min, p) => Math.min(min, p.capital, p.equity), data[0].capital);
  const high = data.reduce((max, p) => Math.max(max, p.capital, p.equity), data[0].capital);
  const padding = Math.max(1, (high - low) * 0.15, Math.abs(high) * 0.004);
  return <div className={styles.growthPlot}>
    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
      <ComposedChart data={data} margin={{ left: 2, right: 17, top: 12, bottom: 5 }} accessibilityLayer>
        <defs><linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--rp-plot)" stopOpacity={0.29} />
          <stop offset="100%" stopColor="var(--rp-plot)" stopOpacity={0.035} />
        </linearGradient></defs>
        <CartesianGrid vertical={false} stroke="var(--rp-edge)" strokeDasharray="3 5" />
        <XAxis dataKey="time" type="number" domain={[left, right]} {...reportTicks(left, end)}
          tick={tick} interval="preserveStartEnd" minTickGap={17} tickMargin={10} axisLine={axis} tickLine={false} />
        <YAxis domain={[low - padding, high + padding]} tickCount={5} tick={tick} tickFormatter={compactRupees}
          width={56} tickMargin={7} axisLine={false} tickLine={false} />
        <Area dataKey="equity" name="Estimated equity" type="stepAfter" stroke="var(--rp-plot)" strokeWidth={2.3}
          fill={`url(#${fillId})`} isAnimationActive={false} dot={data.length === 1 ? { r: 4, fill: "var(--rp-plot)" } : false} />
        <Line dataKey="capital" name="Capital" type="stepAfter" stroke="var(--rp-capital)" strokeWidth={2}
          strokeDasharray="5 4" dot={data.length === 1 ? { r: 3, fill: "var(--rp-capital)" } : false} isAnimationActive={false} />
        <ReportChartHover data={data} series={[{ key: "capital", color: "var(--rp-capital)" }, { key: "equity", color: "var(--rp-plot)" }]}
          renderTooltip={point => <GrowthTooltip point={point} />} />
      </ComposedChart>
    </ResponsiveContainer>
  </div>;
}

export function BreakdownChart({ data, mode }: { data: CategoryPnl[]; mode: ValueMode }) {
  if (!data.length) return <EmptyChart>No filed trades match this breakdown.</EmptyChart>;
  const value = (entry: CategoryPnl) => mode === "amount" ? entry.pnl : entry.pct;
  const position = data.reduce((max, entry) => Math.max(max, Math.abs(value(entry))), 1);
  const label = mode === "amount" ? compactRupees : (n: number) => `${shortNumber.format(n)}%`;
  return (
    <div className={styles.breakdownChart}>
      <div className={styles.barAxis} aria-hidden="true"><div /><div><span>{label(-position)}</span><span>0</span><span>{label(position)}</span></div><div /></div>
      <ul className={styles.barList}>
        {data.map(entry => {
          const amount = value(entry);
          const size = (Math.abs(amount) / position) * 50;
          return <li className={styles.barRow} key={entry.label}>
            <span className={styles.barLabel} title={entry.label}>{entry.label}</span>
            <div className={styles.barTrack} aria-hidden="true"><span className={reportTone(entry.pnl)}
              style={{ left: `${amount < 0 ? 50 - size : 50}%`, width: `${size}%` }} /></div>
            <strong className={`${styles.barValue} ${reportTone(entry.pnl)}`}>{amountValue(amount, mode)}</strong>
          </li>;
        })}
      </ul>
    </div>
  );
}
