"use client";

import { useId, useState, type ReactNode } from "react";

import { addDays, istDateString } from "@/lib/calculateStrategy";
import { backtest } from "@/lib/sellingStrategy/replay";
import { DEFAULT_RULES, entryUnits, type Bar, type Option, type RuleKey, type Rules, type Settings } from "@/lib/sellingStrategy/types";

import { strategyRead, type Candles } from "./useDeskData";
import styles from "./desk.module.css";

const number = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const exact = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const clock = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false });
const dateTime = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
export const fmt = (value: number | null | undefined) => value === null || value === undefined || !Number.isFinite(value) ? "—" : number.format(value);
export const money = (value: number | null | undefined) => value === null || value === undefined || !Number.isFinite(value) ? "—" : `${value < 0 ? "−" : ""}₹${exact.format(Math.abs(value))}`;
export const tone = (value: number | null | undefined) => value && value > 0 ? styles.up : value && value < 0 ? styles.down : "";
export const stamp = (time: number | null | undefined) => time ? dateTime.format(time) : "—";
export function Panel({ title, detail, children, className = "" }: { title: string; detail?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`${styles.panel} ${className}`}><div className={styles.panelHead}><h2>{title}</h2>{detail && <span>{detail}</span>}</div>{children}</section>;
}
export function Metric({ label, value, note, color = "" }: { label: string; value: ReactNode; note?: string; color?: string }) {
  return <div className={styles.metric}><span>{label}</span><strong className={color}>{value}</strong>{note && <small>{note}</small>}</div>;
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className={styles.empty}>{children}</div>;
}

type PlotPoint = { x: number; y: number };
type Line = { name: string; color: string; points: PlotPoint[] };
type Level = { name: string; value: number | null; color: string };
type Mark = { time: number; price: number; side: "buy" | "sell" };
const colors = { price: "var(--sd-cyan)", up: "var(--sd-up)", down: "var(--sd-down)", amber: "var(--sd-amber)", alt: "var(--sd-violet)" };
export const chartColors = colors;

export function Plot({ title, lines = [], candles = [], levels = [], marks = [], time = true, band }: {
  title: string; lines?: Line[]; candles?: Bar[]; levels?: Level[]; marks?: Mark[]; time?: boolean;
  band?: { lower: number; upper: number; color: string };
}) {
  const id = useId();
  const bars = candles.slice(-160);
  const values = lines.flatMap(line => line.points.map(p => p.y)).concat(bars.flatMap(b => [b.low, b.high]));
  if (!values.length) return <Empty>No chart data for this selection.</Empty>;
  const xValues = lines.flatMap(line => line.points.map(p => p.x)).concat(bars.map(b => b.time));
  const left = 18, right = 570, top = 22, bottom = 192;
  const low = Math.min(...values), high = Math.max(...values);
  const yMargin = Math.max((high - low) * 0.09, Math.abs(high) * 0.005, Number.EPSILON);
  const min = low - yMargin, max = high + yMargin;
  const xMin = Math.min(...xValues), xMax = Math.max(...xValues);
  const x = (value: number) => left + 6 + (value - xMin) / Math.max(1, xMax - xMin) * (right - left - 12);
  const y = (value: number) => bottom - ((value - min) / (max - min)) * (bottom - top);
  const width = Math.max(1, Math.min(16, (right - left) / bars.length * 0.55));
  const visible = levels.filter(level => level.value !== null);
  const bandLow = band ? Math.max(min, band.lower) : undefined, bandHigh = band ? Math.min(max, band.upper) : undefined;
  const toLabel = (value: number) => time ? (xMax - xMin > 12 * 60 * 60_000 ? dateTime.format(value) : clock.format(value)) : fmt(value);
  return <figure className={styles.plot}>
    <svg viewBox="0 0 660 228" role="img" aria-labelledby={id}>
      <title id={id}>{title}</title>
      {band && bandLow !== undefined && bandHigh !== undefined && bandHigh > bandLow &&
        <rect x={left} y={y(bandHigh)} width={right - left} height={y(bandLow) - y(bandHigh)} fill={band.color} opacity={0.15} />}
      {[0, 1, 2, 3, 4].map(i => {
        const value = min + (max - min) * i / 4;
        return <g key={i}><line x1={left} x2={right} y1={y(value)} y2={y(value)} className={styles.gridLine} />
          <text x={right + 8} y={y(value) + 4}>{fmt(value)}</text></g>;
      })}
      {[0, 1, 2].map(i => {
        const value = xMin + (xMax - xMin) * i / 2;
        return <text key={i} x={x(value)} y={214} textAnchor={i === 0 ? "start" : i === 1 ? "middle" : "end"}>{toLabel(value)}</text>;
      })}
      {visible.filter(level => level.value! >= min && level.value! <= max).map(level =>
        <line key={level.name} x1={left} x2={right} y1={y(level.value!)} y2={y(level.value!)} stroke={level.color} strokeDasharray="5 4" />)}
      {bars.map(bar => {
        const color = bar.close >= bar.open ? colors.up : colors.down;
        return <g key={bar.time} fill={color} stroke={color}>
          <title>{`${stamp(bar.time)} · O ${fmt(bar.open)} H ${fmt(bar.high)} L ${fmt(bar.low)} C ${fmt(bar.close)}`}</title>
          <line x1={x(bar.time)} x2={x(bar.time)} y1={y(bar.high)} y2={y(bar.low)} />
          <rect x={x(bar.time) - width / 2} y={y(Math.max(bar.close, bar.open))} width={width} height={Math.max(1, Math.abs(y(bar.open) - y(bar.close)))} />
        </g>;
      })}
      {lines.map(line => line.points.length === 1
        ? <circle key={line.name} cx={x(line.points[0].x)} cy={y(line.points[0].y)} r={3} fill={line.color} />
        : <polyline key={line.name} points={line.points.map(point => `${x(point.x)},${y(point.y)}`).join(" ")} fill="none" stroke={line.color} strokeWidth={2} strokeLinejoin="round" />)}
      {marks.filter(m => m.time >= xMin && m.time <= xMax && m.price >= min && m.price <= max).map((mark, i) =>
        <circle key={i} cx={x(mark.time)} cy={y(mark.price)} r={5} fill={mark.side === "sell" ? colors.amber : colors.price} stroke="var(--sd-panel)" strokeWidth={1.5}>
          <title>{`${mark.side === "sell" ? "Sell" : "Buy"} ${money(mark.price)} · ${stamp(mark.time)}`}</title>
        </circle>)}
    </svg>
    {(visible.length > 0 || lines.length > 1 || marks.length > 0) && <figcaption className={styles.legend}>
      {lines.map(l => <span key={l.name} style={{ color: l.color }}>{l.name}</span>)}
      {visible.map(l => <span key={l.name} style={{ color: l.color }}>{l.name} {fmt(l.value)}</span>)}
      {marks.length > 0 && <><span style={{ color: colors.amber }}>Sell</span><span style={{ color: colors.price }}>Buy</span></>}
    </figcaption>}
  </figure>;
}

type SettingField = [RuleKey, string, number, number, number?, string?];
const groups: { label: string; fields: SettingField[] }[] = [
  { label: "Sizing & limits", fields: [
    ["lotSize", "Units per lot override", 0, 100_000, 1, "0 uses instrument default"], ["callLots", "Call lots", 1, 100, 1], ["putLots", "Put lots", 1, 100, 1],
    ["capital", "Capital ₹", 0, 1e9, 1, "Required for paper margin and replay returns"], ["tradeLoss", "Maximum loss per trade ₹", 1, 1e8],
    ["dailyLoss", "Daily loss limit ₹", 1, 1e8], ["portfolioLoss", "Portfolio loss limit ₹", 1, 1e8],
    ["profitTrigger", "Activate profit protection at ₹", 1, 1e8], ["giveback", "Maximum profit giveback ₹", 1, 1e8],
    ["marginLimit", "Maximum margin utilisation %", 1, 100], ["deltaRisk", "Maximum delta risk per 1% move ₹", 1, 1e8],
  ] },
  { label: "Entry & management", fields: [
    ["minProfit", "Minimum net target ₹", 1, 1e8], ["minReentry", "Minimum extra re-entry profit ₹", 0, 1e8], ["minRewardRisk", "Minimum reward/risk", 0.1, 20, 0.05],
    ["targetPct", "Target premium decline %", 1, 95], ["stopPct", "Stop premium increase %", 1, 500], ["cooldown", "Re-entry cooldown (min)", 0, 10_080],
    ["maxReentries", "Re-entries per contract", 0, 50, 1], ["minExpiryDays", "Minimum days to expiry", 0.25, 120, 0.25],
    ["maxAbsDelta", "Maximum absolute entry delta", 0.01, 1, 0.01], ["maxSpreadPct", "Maximum bid/ask spread %", 0.1, 30, 0.1],
    ["minVolume", "Minimum session volume", 1, 1e8, 1], ["minOi", "Minimum open interest", 1, 1e8, 1],
  ] },
  { label: "Costs & data", fields: [
    ["brokerage", "Brokerage per order ₹", 0, 1000, 0.01], ["exchangePct", "Exchange charge override %", 0, 2, 0.00001, "0 uses the instrument tariff"],
    ["taxPct", "Transaction tax override %", 0, 2, 0.00001, "0 uses the instrument tariff"], ["stampPct", "Stamp duty override %", 0, 2, 0.00001, "0 uses the instrument tariff"],
    ["customFees", "Other charges per order ₹", 0, 1000, 0.01], ["slippageBps", "Extra slippage (bps)", 0, 1000, 1],
    ["maxQuoteAge", "Maximum quote age (seconds)", 15, 300, 1],
  ] },
  { label: "Futures indicators", fields: [
    ["fastEma", "Fast EMA bars", 2, 299, 1], ["mediumEma", "Medium EMA bars", 3, 300, 1], ["slowEma", "Slow EMA bars", 4, 301, 1],
    ["rsiPeriod", "RSI bars", 2, 100, 1], ["atrPeriod", "ATR bars", 2, 100, 1],
  ] },
];

export function RulesPanel({ settings, onSave }: { settings: Settings; onSave: (settings: Settings) => void }) {
  const [rules, setRules] = useState<Rules>(settings.rules);
  const [message, setMessage] = useState("");
  return <Panel title="Strategy rules" detail="Saved on this browser">
    <form onSubmit={event => {
      event.preventDefault();
      if (!(rules.fastEma < rules.mediumEma && rules.mediumEma < rules.slowEma)) {
        setMessage("Set EMA periods from shortest to longest.");
        return;
      }
      onSave({ ...settings, rules });
      setMessage("Strategy rules saved.");
    }}>
      <div className={styles.settingsGrid}>{groups.map(group => <fieldset key={group.label}><legend>{group.label}</legend>
        {group.fields.map(([key, label, min, max, step = 1, hint]) => <label className={styles.setting} key={key}>
          <span>{label}{hint && <small>{hint}</small>}</span>
          <input type="number" value={Number.isFinite(rules[key]) ? rules[key] : ""} min={min} max={max} step={step} required
            onChange={event => setRules({ ...rules, [key]: event.target.valueAsNumber })} />
        </label>)}</fieldset>)}</div>
      <div className={styles.actions}><button type="submit" className={styles.primary}>Save rules</button>
        <button type="button" className={styles.button} onClick={() => { setRules(DEFAULT_RULES); setMessage("Defaults loaded. Save to apply."); }}>Load defaults</button>
        <span role="status">{message}</span></div>
    </form>
  </Panel>;
}

export function ReplayPanel({ active, options, futureKey, settings, now }: { active: Option | null; options: Option[]; futureKey: string | undefined; settings: Settings; now: number }) {
  const today = istDateString(now);
  const [from, setFrom] = useState(addDays(today, -14));
  const [to, setTo] = useState(today);
  const [pair, setPair] = useState("");
  const [hedge, setHedge] = useState("");
  const [spread, setSpread] = useState(50);
  const [target, setTarget] = useState(settings.rules.profitTrigger);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ReturnType<typeof backtest> | null>(null);
  const pairOption = options.find(option => option.quote.key === pair);
  const hedgeOption = options.find(option => option.quote.key === hedge);
  const keys = [active?.quote.key, futureKey, pairOption?.quote.key, hedgeOption?.quote.key].filter((key): key is string => !!key);
  const run = async () => {
    if (!active || !futureKey) return;
    setRunning(true);
    setError("");
    setResult(null);
    try {
      const data = await strategyRead<Candles>(new URLSearchParams({ kind: "candles", keys: keys.join(","), from, to }).toString());
      if (data.issues.length) throw new Error(data.issues.join(" "));
      const stream = (option: Option) => ({ option, bars: data.series[option.quote.key] ?? [], units: entryUnits(settings, option.type) });
      const replay = backtest({ legs: [stream(active), ...(pairOption ? [stream(pairOption)] : [])], underlying: data.series[futureKey] ?? [],
        hedge: hedgeOption ? stream(hedgeOption) : undefined, rules: settings.rules, executionBps: spread + settings.rules.slippageBps, combinedTarget: target });
      setResult(replay);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Replay data unavailable.");
    } finally {
      setRunning(false);
    }
  };
  const chosen = result?.chosen;
  return <>
    <Panel title="Historical replay" detail={active ? `${active.strike} ${active.type} · 5-minute bars` : "Select a contract"}>
      <form className={styles.filters} onSubmit={event => { event.preventDefault(); void run(); }}>
        <label>From<input type="date" value={from} max={to} required onChange={e => setFrom(e.target.value)} /></label>
        <label>To<input type="date" value={to} min={from} max={today} required onChange={e => setTo(e.target.value)} /></label>
        <label>Second short<select value={pair} onChange={e => setPair(e.target.value)}><option value="">None</option>
          {options.filter(o => o.type !== active?.type && o.quote.key !== hedge).map(o => <option key={o.quote.key} value={o.quote.key}>{o.strike} {o.type}</option>)}</select></label>
        <label>Protective option<select value={hedge} onChange={e => setHedge(e.target.value)}><option value="">None</option>
          {options.filter(o => o.quote.key !== active?.quote.key && o.quote.key !== pair).map(o => <option key={o.quote.key} value={o.quote.key}>{o.strike} {o.type}</option>)}</select></label>
        <label>Half-spread estimate (bps)<input type="number" value={spread} min={1} max={1500} required onChange={e => setSpread(e.target.valueAsNumber)} /></label>
        <label>Combined target ₹<input type="number" value={target} min={1} required onChange={e => setTarget(e.target.valueAsNumber)} /></label>
        <button type="submit" className={styles.primary} disabled={!active || !futureKey || running}>{running ? "Loading candles…" : "Run replay"}</button>
      </form>
      <p className={styles.note}>Upstox candles for the listed instruments. The first 70% of aligned bars selects parameters. Results below use the final 30%, with decisions at bar close, fills at a later traded bar’s open, and adverse spread and slippage. Open positions are marked with estimated close fees. Historical depth and SPAN margin are unavailable.</p>
      {error && <p className={styles.error} role="alert">{error}</p>}
    </Panel>
    {result && <Panel title="Out-of-sample comparison" detail={`${result.count} aligned bars · Test starts ${stamp(result.split)} IST`}>
      {result.rows.every(row => !row.result) ? <Empty>Insufficient aligned bars in the test period. Try a wider window or more actively traded strikes.</Empty> : <>
        <Plot title="Out-of-sample net equity by strategy" lines={result.rows.flatMap(({ policy, result: r }, i) => r ? [{
          name: policy, color: Object.values(chartColors)[i], points: r.curve.map(p => ({ x: p.time, y: p.net })),
        }] : [])} />
        <div className={styles.tableWrap}><table><thead><tr>{["Policy", "Gross", "Net", "Fees¹", "Orders", "Max drawdown", "Win rate", "Profit factor", "Expectancy", "Avg win", "Avg loss", "Loss streak", "Bullish", "Bearish", "Sideways", "Return on capital", "Expiry risk²"].map(s => <th key={s}>{s}</th>)}</tr></thead>
          <tbody>{result.rows.map(({ policy, result: r }) => <tr key={policy}><th scope="row">{policy}</th>
            {r ? <><td>{money(r.gross)}</td><td className={tone(r.net)}>{money(r.net)}</td><td>{money(r.fees + r.valuationCosts)}</td>
              <td>{r.trades.length}</td><td>{money(r.drawdown)}</td><td>{r.winRate === null ? "—" : fmt(r.winRate * 100) + "%"}</td>
              <td>{fmt(r.profitFactor)}</td><td>{money(r.expectancy)}</td><td>{money(r.avgWin)}</td><td>{money(r.avgLoss)}</td><td>{r.maxStreak}</td>
              <td>{money(r.regime.Bullish)}</td><td>{money(r.regime.Bearish)}</td><td>{money(r.regime.Sideways)}</td>
              <td>{r.returnOnCapital === null ? "—" : fmt(r.returnOnCapital * 100) + "%"}</td><td>{r.unboundedAtEnd ? "Unbounded upside loss" : "Bounded upside"}</td></>
              : <td colSpan={16}>{policy === "Hedged short" ? "Choose a protective option for this comparison." : "Insufficient aligned data."}</td>}
          </tr>)}</tbody></table></div>
        <p className={styles.note}>¹ Includes estimated close fees on open test positions. ² Upside exposure at the final valuation. Historical capital use is unavailable. Return on capital uses the configured capital.</p>
      </>}
      {chosen && <p className={styles.note}>{result.selectedOnTraining ? "Selected on training data" : "Configured baseline used"} · Target {fmt(chosen.targetPct)}% · Stop {fmt(chosen.stopPct)}% · Re-entry {money(chosen.minReentry)} · Cooldown {chosen.cooldown} min</p>}
      <details className={styles.details}><summary>Training parameter results</summary>
        <div className={styles.tableWrap}><table><thead><tr><th>Target</th><th>Stop</th><th>Re-entry</th><th>Cooldown</th><th>Entries</th><th>Training net</th></tr></thead>
          <tbody>{result.candidates.map(({ rules, net, entries }, i) => <tr key={i}><td>{fmt(rules.targetPct)}%</td><td>{fmt(rules.stopPct)}%</td><td>{money(rules.minReentry)}</td><td>{rules.cooldown} min</td><td>{entries}</td><td>{money(net)}</td></tr>)}</tbody>
        </table></div></details>
    </Panel>}
  </>;
}
