"use client";

import { useState } from "react";

import { istDateString } from "@/lib/calculateStrategy";
import { orderFee, type buildLedger } from "@/lib/sellingStrategy/ledger";
import { expiryPayoff, runningPnl, shockPortfolio, type portfolioRisk, type Position, type Shock } from "@/lib/sellingStrategy/risk";
import { contractId, entryUnits, type Journal, type Option, type Settings } from "@/lib/sellingStrategy/types";
import { INSTRUMENT_LABELS } from "@/lib/types";

import { chartColors, Empty, fmt, Metric, money, Panel, Plot, stamp, tone } from "./DeskParts";
import type { PortfolioMark } from "./useStrategyStorage";
import styles from "./desk.module.css";

export const positionLabel = (p: Position) => `${INSTRUMENT_LABELS[p.instrument]} ${p.type === "FUT" ? "FUT" : `${p.strike} ${p.type}`}`;
const shockFields = [
  ["underlyingPct", "Underlying move %", -95, 100], ["premiumPct", "Extra premium move %", -100, 200],
  ["ivPoints", "IV points", -100, 100], ["days", "Days forward", 0, 365],
] as const;

export function PortfolioPanels({ positions, risk, options, active, settings, now, issues, observed, peak, daily, selectedSpot }: {
  positions: Position[]; risk: ReturnType<typeof portfolioRisk>; options: Option[]; active: Option | null; settings: Settings; now: number; issues: string[];
  observed: PortfolioMark[]; peak: number | null; daily: number | null; selectedSpot: number | null;
}) {
  const [groupChoice, setGroup] = useState("");
  const [shock, setShock] = useState<Shock>({ underlyingPct: 0, premiumPct: 0, ivPoints: 0, days: 0 });
  const [adjustment, setAdjustment] = useState<"none" | "close" | "hedge" | "resell">("none");
  const [closeKey, setCloseKey] = useState("");
  const [hedgeKey, setHedgeKey] = useState("");
  const [premium, setPremium] = useState<number | null>(null);
  const group = risk.payoffs.find(p => p.key === groupChoice) ?? risk.payoffs[0];
  const close = positions.find(p => contractId(p) === closeKey) ?? positions[0];
  const candidate = adjustment === "hedge" ? options.find(o => o.quote.key === hedgeKey) ?? active : active;
  const price = premium ?? (adjustment === "close" ? close?.mark : candidate?.quote.premium) ?? null;
  const copy = adjustment === "close" && close ? positions.filter(p => p !== close) : [...positions];
  let tradeImpact: number | null = 0;
  if (adjustment === "close") {
    tradeImpact = close && price !== null && close.mark !== null
      ? (price - close.mark) * close.quantity - orderFee(close, close.quantity < 0 ? "buy" : "sell", price, Math.abs(close.quantity), settings.rules, istDateString(now))
      : null;
  } else if (adjustment === "hedge" || adjustment === "resell") {
    if (candidate && price !== null && candidate.quote.premium !== null) {
      const size = entryUnits(settings, candidate.type), side = adjustment === "hedge" ? "buy" : "sell", qty = size * (side === "buy" ? 1 : -1);
      const fee = orderFee(candidate, side, price, size, settings.rules, istDateString(now));
      copy.push({ ...candidate, key: candidate.quote.key, mark: candidate.quote.premium, entry: price, quantity: qty, openFees: fee,
        spot: positions.find(p => p.instrument === candidate.instrument && p.expiry === candidate.expiry)?.spot ?? selectedSpot });
      tradeImpact = (candidate.quote.premium - price) * qty - fee;
    } else tradeImpact = null;
  }
  const stressed = shockPortfolio(copy, shock, now);
  const effect = stressed.change !== null && tradeImpact !== null ? stressed.change + tradeImpact : null;
  const groupCopy = group ? copy.filter(p => `${p.instrument}|${p.expiry}` === group.key) : [];
  const adjustedPayoff = groupCopy.length ? expiryPayoff(groupCopy, groupCopy[0].spot) : null;
  const adjusted = effect !== null && risk.combined !== null ? risk.combined + effect : null;
  return <>
    <Panel title="Portfolio P&L" detail="Observed market marks">
      <div className={styles.metricsThree}>
        <Metric label="Today's net P&L" value={money(daily)} color={tone(daily)} />
        <Metric label="Tracked peak" value={money(peak)} />
        <Metric label="Giveback from peak" value={peak !== null && risk.combined !== null ? money(Math.max(0, peak - risk.combined)) : "—"} />
      </div>
      {observed.length ? <Plot title="Observed net, running and booked portfolio P&L" lines={[
        { name: "Combined net", color: chartColors.price, points: observed.map(p => ({ x: p.time, y: p.net })) },
        { name: "Booked net", color: chartColors.up, points: observed.map(p => ({ x: p.time, y: p.booked })) },
        { name: "Running gross", color: chartColors.alt, points: observed.map(p => ({ x: p.time, y: p.running })) },
      ]} /> : <Empty>The timeline builds from complete, in-session marks while the desk is open.</Empty>}
    </Panel>
    <Panel title="Open positions" detail={settings.mode === "paper" ? "Paper ledger" : "Upstox derivatives"}>
      {!!issues.length && <ul className={styles.warningList}>{issues.map(issue => <li key={issue}>{issue}</li>)}</ul>}
      {positions.length ? <div className={styles.tableWrap}><table><thead><tr>{["Contract", "Expiry", "Net units", "Average", "Mark", "Running P&L", "Delta", "Gamma", "Theta", "Vega", "IV"].map(s => <th key={s}>{s}</th>)}</tr></thead>
        <tbody>{positions.map(p => <tr key={contractId(p)}>
          <th scope="row">{positionLabel(p)}</th><td>{p.expiry}</td><td>{fmt(p.quantity)}</td><td>{money(p.entry)}</td><td>{money(p.mark)}</td>
          <td className={tone(runningPnl(p))}>{money(runningPnl(p))}</td><td>{fmt(p.delta)}</td><td>{p.gamma?.toPrecision(3) ?? "—"}</td>
          <td>{fmt(p.theta)}</td><td>{fmt(p.vega)}</td><td>{p.iv === null ? "—" : `${fmt(p.iv * 100)}%`}</td>
        </tr>)}</tbody></table></div> : <Empty>No open positions to display.</Empty>}
    </Panel>
    <div className={styles.two}>
      <Panel title="Net sensitivities" detail="Quantity weighted">
        {risk.sensitivities.length ? <div className={styles.tableWrap}><table><thead><tr><th>Underlying</th><th>Delta</th><th>Gamma</th><th>Theta</th><th>Vega</th></tr></thead>
          <tbody>{risk.sensitivities.map(row => <tr key={row.key}><th scope="row">{INSTRUMENT_LABELS[row.instrument]} {row.expiry && <small>{row.expiry}</small>}</th>
            <td>{fmt(row.delta)}</td><td>{row.gamma?.toPrecision(3) ?? "—"}</td><td>{fmt(row.theta)}</td><td>{fmt(row.vega)}</td></tr>)}</tbody></table></div> : <Empty>No open exposure.</Empty>}
        <p className={styles.note}>Estimated absolute delta exposure for a 1% move across underlying groups · {money(risk.deltaRisk)}</p>
      </Panel>
      <Panel title="Expiry payoff" detail="Open legs · Entry fees included">
        {group && <label className={styles.inline}>Settlement group<select value={group.key} onChange={e => setGroup(e.target.value)}>
          {risk.payoffs.map(p => <option key={p.key} value={p.key}>{p.key.replace("|", " · ")}</option>)}</select></label>}
        {group?.payoff ? <>
          <div className={styles.compactStats}><Metric label="Maximum expiry loss" value={group.payoff.unlimited ? "Unbounded" : money(group.payoff.loss)} color={group.payoff.unlimited ? styles.down : ""} />
            <Metric label="Breakeven" value={group.payoff.breakevens.length ? group.payoff.breakevens.map(fmt).join(" / ") : "None"} /></div>
          <Plot title="Position payoff at expiry" time={false} lines={[
            { name: "Current", color: chartColors.price, points: group.payoff.points.map(p => ({ x: p.spot, y: p.pnl })) },
            ...(adjustment !== "none" && adjustedPayoff ? [{ name: "Adjusted open legs", color: chartColors.alt, points: adjustedPayoff.points.map(p => ({ x: p.spot, y: p.pnl })) }] : []),
          ]} levels={[{ name: "Breakeven P&L", value: 0, color: chartColors.amber }]} />
        </> : <Empty>Payoff requires open legs with a known entry in the same settlement group.</Empty>}
        <p className={styles.note}>Payoff uses the selected instrument and expiry. Cross-expiry offsets and settlement charges are excluded.</p>
      </Panel>
    </div>
    <Panel title="Portfolio what-if" detail="Hypothetical mark-to-market">
      <div className={styles.filters}>
        {shockFields.map(([key, label, min, max]) => <label key={key}>{label}<input type="number" value={shock[key]} min={min} max={max}
          onChange={e => setShock({ ...shock, [key]: Math.min(max, Math.max(min, e.target.valueAsNumber || 0)) })} /></label>)}
        <label>Position change<select value={adjustment} onChange={e => { setAdjustment(e.target.value as typeof adjustment); setPremium(null); }}>
          <option value="none">None</option><option value="close">Close one position</option><option value="hedge">Buy a hedge</option><option value="resell">Sell selected contract</option>
        </select></label>
        {adjustment === "close" && <label>Position<select value={close ? contractId(close) : ""} onChange={e => { setCloseKey(e.target.value); setPremium(null); }}>
          {positions.map(p => <option key={contractId(p)} value={contractId(p)}>{positionLabel(p)} · {p.expiry}</option>)}</select></label>}
        {adjustment === "hedge" && <label>Hedge contract<select value={candidate?.quote.key ?? ""} onChange={e => { setHedgeKey(e.target.value); setPremium(null); }}>
          {options.map(o => <option key={o.quote.key} value={o.quote.key}>{o.strike} {o.type}</option>)}</select></label>}
        {adjustment !== "none" && <label>Execution premium ₹<input type="number" step="0.01" min="0.01" value={price ?? ""}
          onChange={e => setPremium(e.target.valueAsNumber > 0 ? e.target.valueAsNumber : null)} /></label>}
      </div>
      <div className={styles.metricsThree}>
        <Metric label="Scenario change" value={money(effect)} color={tone(effect)} /><Metric label="Estimated combined P&L" value={money(adjusted)} color={tone(adjusted)} />
        <Metric label="Immediate trade impact" value={money(tradeImpact)} color={tone(tradeImpact)} />
      </div>
      <p className={styles.note}>Shocks use current marks and calibrated option values. IV changes are in percentage points. Options use intrinsic value after expiry. A dash means a required price, underlying or volatility estimate is unavailable.</p>
    </Panel>
  </>;
}

export function LedgerPanel({ ledger, broker, paper }: { ledger: ReturnType<typeof buildLedger>; broker: Journal | null; paper: boolean }) {
  const [side, setSide] = useState("all");
  const [page, setPage] = useState(0);
  const rows = ledger.rows.filter(row => side === "all" || row.type === side).reverse();
  const visible = rows.slice(page * 25, page * 25 + 25);
  const cumulative = ledger.rows.map((row, i) => ({ x: i + 1, y: row.cumulativeNet }));
  const matched = ledger.rows.filter(row => row.actualAtReentry !== null && row.continuousAtReentry !== null);
  return <>
    <div className={styles.two}>
      <Panel title="Booked P&L over fills" detail={paper ? "Paper activity" : "FIFO · Estimated fill charges"}>
        <Plot title="Ledger cumulative closed P&L" time={false} lines={[{ name: "Net booked", color: chartColors.price, points: cumulative }]} />
      </Panel>
      <Panel title="Re-entry vs continuous short" detail="Matched units · Same later mark">
        <div className={styles.metricsThree}>
          <Metric label="Additional net P&L" value={ledger.rows.length ? money(ledger.edge) : "—"} color={tone(ledger.edge)} />
          <Metric label="Re-entries" value={ledger.rows.filter(r => r.reentryEdge !== null).length} />
          <Metric label="Booked drawdown" value={ledger.rows.length ? money(ledger.drawdown) : "—"} />
        </div>
        <p className={styles.note}>For matched units, subtract the buyback premium and both extra orders’ fees from the re-sell proceeds. Both positions have identical exposure after re-entry, so their later mark cancels.</p>
        {matched.length > 0 && <Plot title="Actual and continuous short at each matched re-entry" time={false} lines={[
          { name: "Actual", color: chartColors.price, points: matched.map((row, i) => ({ x: i + 1, y: row.actualAtReentry! })) },
          { name: "Continuous short", color: chartColors.alt, points: matched.map((row, i) => ({ x: i + 1, y: row.continuousAtReentry! })) },
        ]} />}
        {broker && !paper && <p className={styles.note}>Filed through {broker.filedThrough} · Gross {money(broker.filedGross)} · Charges {money(broker.filedCharges)} · All reported F&O and MCX.</p>}
      </Panel>
    </div>
    <Panel title={paper ? "Paper trade ledger" : "Broker trade ledger"} detail={`${rows.length} fills · Latest first`}>
      <div className={styles.actions}>
        <label className={styles.inline}>Type<select value={side} onChange={e => { setSide(e.target.value); setPage(0); }}>
          <option value="all">All contracts</option><option value="CE">Calls</option><option value="PE">Puts</option><option value="FUT">Futures</option>
        </select></label>
        <button className={styles.button} type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
        <button className={styles.button} type="button" disabled={(page + 1) * 25 >= rows.length} onClick={() => setPage(page + 1)}>Next</button>
      </div>
      {visible.length ? <div className={styles.tableWrap}><table><thead><tr>{["When", "Contract", "Expiry", "Activity", "Units", "Premium", "Charges", "Net booked", "Extra re-entry P&L"].map(s => <th key={s}>{s}</th>)}</tr></thead>
        <tbody>{visible.map(row => <tr key={row.id}><td>{row.time === null ? row.date : `${stamp(row.time)} IST`}</td>
          <th scope="row">{INSTRUMENT_LABELS[row.instrument]} {row.strike} {row.type}</th><td>{row.expiry}</td><td>{row.kind}</td><td>{fmt(row.units)}</td>
          <td>{money(row.price)}</td><td>{money(row.charges)}</td><td className={tone(row.realizedNet)}>{money(row.realizedNet)}</td>
          <td className={tone(row.reentryEdge)}>{money(row.reentryEdge)}</td></tr>)}</tbody></table></div> : <Empty>No fills for this selection.</Empty>}
        <p className={styles.note}>{paper ? "Simulated fills use observed bid or ask plus the configured slippage." : `Upstox fill coverage starts ${broker?.from ?? "when available"}. Historical rows use trade-ID sequence when time is absent. Fees are estimated per order when an order ID is available, and per fill otherwise.`}</p>
    </Panel>
  </>;
}
