"use client";

import { useEffect, useMemo, useState } from "react";

import { ActivityIcon, BarChartIcon, FlaskIcon, ReceiptIcon, RefreshIcon, SettingsIcon, TargetIcon } from "@/components/icons";
import { expiryCloseMs, istDateString } from "@/lib/calculateStrategy";
import { BAR_MS, evaluate, lossLimitReason, type RiskContext, type SignalKind } from "@/lib/sellingStrategy/engine";
import { technical } from "@/lib/sellingStrategy/indicators";
import { buildLedger, orderFee, paperDayPnl } from "@/lib/sellingStrategy/ledger";
import { paperFill } from "@/lib/sellingStrategy/paper";
import { portfolioRisk, sensitivityKey, type Position } from "@/lib/sellingStrategy/risk";
import { contractId, entryUnits, unitsPerLot, type Fill, type Option } from "@/lib/sellingStrategy/types";
import { INSTRUMENT_LABELS, INSTRUMENTS, isCommodityInstrument, type Instrument } from "@/lib/types";
import { positionDayPnl } from "@/lib/upstoxSync";

import { chartColors, Empty, fmt, Metric, money, Panel, Plot, ReplayPanel, RulesPanel, stamp, tone } from "./DeskParts";
import { LedgerPanel, PortfolioPanels } from "./PortfolioPanels";
import { marginRequest, positionContract, useDeskData, useDeskMargin, withQuote } from "./useDeskData";
import { recordPaperFill, setStrategySettings, trackPortfolioMark, useStrategyStorage } from "./useStrategyStorage";
import styles from "./desk.module.css";

const tabs = [
  ["desk", "Decision desk", ActivityIcon], ["risk", "Portfolio & what-if", BarChartIcon], ["ledger", "Trade ledger", ReceiptIcon],
  ["replay", "Historical replay", FlaskIcon], ["rules", "Rules", SettingsIcon],
] as const;
type Tab = typeof tabs[number][0];
const signalColor: Record<SignalKind, string> = {
  SELL: styles.sell, "RE-SELL": styles.sell, WAIT: styles.wait, HOLD: styles.hold, "BOOK PROFIT": styles.sell,
  HEDGE: styles.exit, EXIT: styles.exit, "NO TRADE": styles.neutral,
};
const ageText = (age: number | null | undefined) => age == null ? "—" : age < 60 ? `${Math.floor(age)}s` : age < 3600 ? `${Math.floor(age / 60)}m` : `${Math.floor(age / 3600)}h`;
const splitName = (option: Option | null) => option ? `${fmt(option.strike)} ${option.type}` : "Select a contract";
const executionTime = () => Date.now();

export default function SellingDesk() {
  const { settings, paper, peaks, timelines } = useStrategyStorage();
  const { instrument, rules, mode } = settings;
  const [tab, setTab] = useState<Tab>("desk");
  const [now, setNow] = useState(0);
  const [expiryChoice, setExpiry] = useState("");
  const [optionChoice, setOption] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [pending, setPending] = useState<{ fill: Fill; quantity: number; orders: number } | null>(null);
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const update = () => setNow(Date.now());
    const start = setTimeout(update, 0);
    const interval = setInterval(update, 4000);
    return () => { clearTimeout(start); clearInterval(interval); };
  }, []);
  const today = now ? istDateString(now) : "";
  const paperLedger = useMemo(() => buildLedger(paper, rules), [paper, rules]);
  const paperOpen = useMemo(() => {
    const group = new Map<string, { fill: Fill; quantity: number; costs: number; turnover: number }>();
    for (const lot of paperLedger.positions) {
      const key = contractId(lot.fill), previous = group.get(key);
      const quantity = lot.remaining * (lot.fill.side === "buy" ? 1 : -1);
      group.set(key, { fill: lot.fill, quantity: (previous?.quantity ?? 0) + quantity, costs: (previous?.costs ?? 0) + lot.feePerUnit * lot.remaining,
        turnover: (previous?.turnover ?? 0) + lot.fill.price * lot.remaining });
    }
    return [...group.values()].map(p => ({ ...p, entry: p.turnover / Math.abs(p.quantity) }));
  }, [paperLedger]);
  const paperKeys = useMemo(() => paperOpen.map(p => ({ ...p.fill, key: p.fill.key ?? null, quantity: p.quantity })), [paperOpen]);
  const dayPaper = paper.filter(fill => fill.date === today);
  const desk = useDeskData(instrument, expiryChoice, optionChoice, paperKeys, dayPaper.flatMap(fill => fill.key ? [fill.key] : []), refresh, now);
  const { active, underlying, expiry, quotes, broker, journal, bars } = desk;
  const brokerLedger = useMemo(() => buildLedger(journal.data?.fills ?? [], rules), [journal.data, rules]);
  const ledger = mode === "paper" ? paperLedger : brokerLedger;
  const quoted = quotes.data?.quotes;
  const positions: Position[] = mode === "paper" ? paperOpen.map(p => {
    const option = desk.metadata.get(contractId(p.fill));
    const key = p.fill.key ?? null;
    return { ...p.fill, key, quantity: p.quantity, entry: p.entry, openFees: p.costs,
      mark: (key ? quoted?.[key]?.premium : null) ?? option?.quote.premium ?? null,
      spot: desk.spots.get(`${p.fill.instrument}|${p.fill.expiry}`) ?? null, delta: option?.delta ?? null, gamma: option?.gamma ?? null,
      theta: option?.theta ?? null, vega: option?.vega ?? null, iv: option?.iv ?? null, underlyingKey: option?.underlyingKey };
  }) : (broker.data?.positions ?? []).filter(p => p.quantity !== 0).map(p => {
    const c = positionContract(p);
    const meta = desk.metadata.get(contractId(c));
    const matches = brokerLedger.positions.filter(lot => contractId(lot.fill) === contractId(c) && (lot.fill.side === "buy") === (p.quantity > 0));
    const matchesUnits = matches.reduce((sum, lot) => sum + lot.remaining, 0);
    const openFees = matchesUnits === Math.abs(p.quantity) ? matches.reduce((sum, lot) => sum + lot.feePerUnit * lot.remaining, 0)
      : p.averagePrice === null ? null : orderFee(c, p.quantity < 0 ? "sell" : "buy", p.averagePrice, Math.abs(p.quantity), rules, p.openedOn ?? today);
    const mark = quoted?.[p.instrumentKey]?.premium ?? p.lastPrice ?? meta?.quote.premium ?? null;
    return { ...c, key: p.instrumentKey, quantity: p.quantity, entry: p.averagePrice, mark, openFees,
      underlyingKey: c.type === "FUT" ? p.instrumentKey : meta?.underlyingKey,
      spot: c.type === "FUT" ? mark : desk.spots.get(`${p.instrument}|${p.expiry}`) ?? null,
      delta: c.type === "FUT" ? 1 : meta?.delta ?? null, gamma: c.type === "FUT" ? 0 : meta?.gamma ?? null,
      theta: c.type === "FUT" ? 0 : meta?.theta ?? null, vega: c.type === "FUT" ? 0 : meta?.vega ?? null, iv: meta?.iv ?? null };
  });
  const currentPosition = active ? positions.find(p => contractId(p) === contractId(active)) : undefined;
  const units = active ? entryUnits(settings, active.type) : 0;
  const candidate = active ? marginRequest({ ...active, key: active.quote.key, quantity: -units }, unitsPerLot(settings)) : null;
  const paperMargins = paperKeys.map(p => marginRequest(p, unitsPerLot(settings, p.instrument))).filter(p => p !== null);
  const margin = useDeskMargin(candidate, mode === "paper" ? paperMargins : [], rules.capital, refresh);
  const funds = mode === "paper" ? (paperMargins.length === paperKeys.length ? margin.syntheticFunds : null)
    : journal.data?.funds[isCommodityInstrument(instrument) ? "commodity" : "equity"] ?? null;
  const journalComplete = mode === "paper" || (journal.data?.coverage === "complete" && now - journal.data.asOf < 90_000);
  const brokerComplete = mode === "paper" || (!!broker.data && broker.data.otherCount === 0 && now - broker.at < 90_000);
  const gross = journalComplete ? ledger.gross : null;
  const net = journalComplete ? ledger.net : null;
  const fees = journalComplete ? ledger.fees : null;
  const openFees = positions.every(p => p.openFees !== null) ? positions.reduce((n, p) => n + p.openFees!, 0) : null;
  const risk = portfolioRisk(positions, rules, now, net, openFees);
  const dayFees = ledger.rows.reduce((sum, row) => sum + (row.date === today ? row.charges : 0), 0);
  const brokerDay = (broker.data?.positions ?? []).map(p => positionDayPnl(p, quoted?.[p.instrumentKey]?.premium ?? null));
  const marks = new Map(positions.flatMap(p => p.mark === null ? [] : [[contractId(p), p.mark] as const]));
  const previous = new Map([...paperOpen.map(p => p.fill), ...dayPaper].flatMap(fill => {
    const price = (fill.key ? quoted?.[fill.key]?.previousClose : null) ?? desk.metadata.get(contractId(fill))?.quote.previousClose;
    return price == null ? [] : [[contractId(fill), price] as const];
  }));
  const daily = mode === "paper" ? paperDayPnl(paperLedger, today, marks, previous)
    : journalComplete && brokerComplete && brokerDay.every(value => value !== null) ? brokerDay.reduce<number>((sum, value) => sum + (value ?? 0), 0) - dayFees : null;
  const peakKey = mode === "paper" ? "paper" : journal.data?.from ? `broker|${journal.data.from}` : "";
  const peak = peaks.find(p => p.key === peakKey)?.peak ?? null;
  const observed = timelines.find(t => t.key === peakKey)?.marks;
  const marketReady = !!quotes.data && now - quotes.data.asOf < 40_000;
  const openSession = marketReady && quotes.data?.session === "NORMAL_OPEN";
  const marksCurrent = positions.every(p => {
    const quote = p.key ? quoted?.[p.key] : undefined;
    return !!quote?.lastTrade && quote.premium !== null && Math.abs(now - quote.lastTrade) <= rules.maxQuoteAge * 1000;
  });
  const scopedMarginCurrent = mode === "advisory" || !paperKeys.length || now - margin.paperMarginAt < 120_000;
  const coverage = journalComplete && brokerComplete && marksCurrent && risk.combined !== null && daily !== null && scopedMarginCurrent;
  const tracked = coverage && openSession ? risk.combined : null;
  const { running, call, put } = risk;
  useEffect(() => {
    if (peakKey && tracked !== null && net !== null && running !== null && call !== null && put !== null) {
      try {
        trackPortfolioMark(peakKey, { time: now, booked: net, running, net: tracked, call, put });
      } catch { /* Local storage can be disabled. */ }
    }
  }, [peakKey, tracked, net, running, call, put, now]);
  const fundTotal = funds ? funds.used + funds.available : 0;
  const usableCapital = mode === "advisory" && rules.capital > 0 ? Math.min(rules.capital, fundTotal) : fundTotal;
  const utilization = funds && usableCapital > 0 ? funds.used / usableCapital * 100 : null;
  const selectedSpot = desk.spots.get(`${instrument}|${expiry}`) ?? underlying?.premium ?? null;
  const candidateDelta = active?.delta != null && selectedSpot !== null ? -active.delta * units * selectedSpot * 0.01 : null;
  const selectedGreek = active ? risk.sensitivities.find(row => row.key === sensitivityKey(active)) : undefined;
  const projectedDelta = risk.deltaRisk !== null && candidateDelta !== null
    ? risk.deltaRisk - (selectedGreek?.deltaRisk ?? 0) + Math.abs((selectedGreek?.delta ?? 0) * (selectedGreek?.spot ?? selectedSpot ?? 0) * 0.01 + candidateDelta) : null;
  const riskContext: RiskContext = { combined: risk.combined, daily, peak, deltaRisk: risk.deltaRisk, complete: coverage,
    projectedDelta, funds, margin: now - margin.proposedAt < 120_000 ? margin.proposed : null };
  const warnings = [...risk.warnings];
  const lossLimit = lossLimitReason(riskContext, rules);
  if (lossLimit) warnings.unshift(lossLimit);
  if (utilization !== null && utilization >= rules.marginLimit) warnings.push("Margin usage meets or exceeds the configured ceiling.");
  if (ledger.rows.filter(row => row.reentryEdge !== null && row.reentryEdge <= 0).length >= 2) warnings.push("Multiple re-entries failed to cover their incremental transaction costs.");
  const recentMark = observed?.findLast(p => now - p.time >= 60_000 && now - p.time < 180_000);
  if (recentMark && call !== null && put !== null && openSession) {
    const callChange = call - recentMark.call, putChange = put - recentMark.put;
    if (callChange < -Math.max(0, putChange) && putChange > 0) warnings.push("Call losses are increasing faster than put profits across recent marks.");
    if (putChange < -Math.max(0, callChange) && callChange > 0) warnings.push("Put losses are increasing faster than call profits across recent marks.");
  }
  const issues = [...new Set([desk.issue, quotes.error, bars.error, ...(quotes.data?.issues ?? []), ...(bars.data?.issues ?? []),
    ...(mode === "advisory" ? [broker.error, journal.error, ...(journal.data?.issues ?? []), broker.data?.otherCount ? `${broker.data.otherCount} broker positions are outside the supported universe.` : null,
      journal.data && !funds ? "Upstox returned no funds snapshot for this segment." : null] : []),
  ].filter((item): item is string => !!item))];
  const futureBars = desk.futureKey ? bars.data?.series[desk.futureKey] ?? [] : [];
  const premiumBars = active ? bars.data?.series[active.quote.key] ?? [] : [];
  const indicators = technical(futureBars, rules, now, BAR_MS);
  const underlyingFresh = !!underlying?.lastTrade && Math.abs(now - underlying.lastTrade) <= rules.maxQuoteAge * 1000;
  const history = active ? ledger.histories.get(contractId(active)) : undefined;
  const signal = active && now ? evaluate({ option: active, bars: premiumBars, technical: indicators, history, rules, now, units, depthQuantity: candidate?.quantity ?? Infinity,
    risk: riskContext, session: openSession, underlyingFresh, exposure: currentPosition ? { quantity: currentPosition.quantity,
      entry: currentPosition.entry, fees: currentPosition.openFees } : undefined }) : null;
  const markerRows = active ? ledger.rows.filter(row => contractId(row) === contractId(active)) : [];
  const markers = markerRows.flatMap(row => row.time === null ? [] : [{ time: row.time, side: row.side, price: row.price }]);
  const sessionLabel = openSession ? "Market open" : quotes.data?.session ? "Market closed" : "Session unverified";
  const paperAction = (side: Fill["side"], closing: boolean) => {
    if (mode !== "paper" || !active || !signal) return;
    const quantity = currentPosition?.quantity ?? 0;
    const size = closing ? Math.abs(quantity) : units;
    const fill = paperFill({ option: active, signal, side, units: size, rules,
      depthQuantity: marginRequest({ ...active, key: active.quote.key, quantity: size }, unitsPerLot(settings))?.quantity ?? Infinity,
      now: executionTime(), session: openSession, closeLong: closing && quantity > 0 });
    if (fill && (closing || side === "sell" || (funds && riskContext.complete && (funds.used + fill.units * fill.price + (fill.fee ?? 0)) <= usableCapital * rules.marginLimit / 100))) {
      setPending({ fill, quantity, orders: paper.length });
      setNotice("");
    } else setNotice("Paper fill unavailable. Review current quote, entry rules and paper capital.");
  };
  const commit = async () => {
    if (!pending || !active || !signal || mode !== "paper") return;
    const fill = paperFill({ option: active, signal, side: pending.fill.side, units: pending.fill.units, rules, now: executionTime(),
      depthQuantity: marginRequest({ ...active, key: active.quote.key, quantity: pending.fill.units }, unitsPerLot(settings))?.quantity ?? Infinity,
      session: openSession, closeLong: pending.quantity > 0 && pending.fill.side === "sell" });
    if (!fill || fill.id !== pending.fill.id || fill.price !== pending.fill.price || fill.fee !== pending.fill.fee) {
      setPending(null);
      setNotice("The quote or setup changed. Review the updated paper fill.");
      return;
    }
    setSaving(true);
    try {
      const saved = await recordPaperFill(fill, pending.quantity, pending.orders);
      setNotice(saved ? "Paper fill recorded." : "Paper position changed or this fill was already recorded.");
    } catch {
      setNotice("Browser storage could not save the paper fill.");
    } finally {
      setPending(null);
      setSaving(false);
    }
  };
  const choice = (next: Instrument) => {
    setExpiry("");
    setOption("");
    setPending(null);
    setStrategySettings({ ...settings, instrument: next });
  };
  const pickOption = (key: string) => { setOption(key); setPending(null); setNotice(""); };

  return <section className={styles.desk} aria-labelledby="selling-title">
    <header className={styles.hero}>
      <div className={styles.heroTop}>
        <div className={styles.identity}><span className={styles.emblem}><TargetIcon className="size-6" /></span>
          <div><h1 id="selling-title">Selling Strategy</h1><p>{INSTRUMENT_LABELS[instrument]} <span>·</span> {isCommodityInstrument(instrument) ? "MCX options" : "Index options"}</p></div></div>
        <div className={styles.heroActions}>
          <span className={styles.session}><i className={openSession ? styles.online : ""} />{sessionLabel}</span>
          <div className={styles.mode} aria-label="Trading mode">{(["advisory", "paper"] as const).map(value =>
            <button key={value} type="button" aria-pressed={mode === value} onClick={() => { setPending(null); setNotice(""); setStrategySettings({ ...settings, mode: value }); }}>
              {value === "advisory" ? "Advisory" : "Paper"}</button>)}</div>
          <button className={styles.iconButton} aria-label="Refresh market data" title="Refresh market data" onClick={() => setRefresh(refresh + 1)}><RefreshIcon className="size-4" /></button>
        </div>
      </div>
      <div className={styles.heroFilters}>
        <label>Instrument<select value={instrument} onChange={event => choice(event.target.value as Instrument)}>
          {["NATURALGAS", ...INSTRUMENTS.filter(i => i !== "NATURALGAS")].map(i => <option key={i} value={i}>{INSTRUMENT_LABELS[i as Instrument]}</option>)}</select></label>
        <label>Expiry<select value={expiry} onChange={event => { setExpiry(event.target.value); pickOption(""); }}>
          {!desk.listed.length && <option value="">{desk.loading ? "Loading…" : "Unavailable"}</option>}
          {desk.listed.map(date => <option key={date} value={date}>{date}</option>)}</select></label>
        <label>Contract<select value={active?.quote.key ?? ""} onChange={event => pickOption(event.target.value)}>
          {!desk.all.length && <option value="">Unavailable</option>}
          {desk.all.map(option => <option key={option.quote.key} value={option.quote.key}>{splitName(option)}</option>)}</select></label>
        <div className={styles.futureReadout}><span>Underlying future</span><strong>{fmt(underlying?.premium)}</strong>
          <small>{indicators.bias ?? "Bias unavailable"}</small></div>
      </div>
    </header>

    <div className={styles.overview} aria-label="Portfolio summary">
      <Metric label="Gross booked" value={money(gross)} color={tone(gross)} note={mode === "paper" ? "Paper" : "Supported fills · 120 days"} />
      <Metric label="Net booked" value={money(net)} color={tone(net)} note="Fees on closed units" />
      <Metric label="Running P&L" value={brokerComplete ? money(risk.running) : "—"} color={tone(risk.running)} note="Open positions · Gross" />
      <Metric label="Combined net" value={brokerComplete ? money(risk.combined) : "—"} color={tone(risk.combined)} note={`Today ${money(daily)}`} />
      <Metric label="Charges" value={money(fees)} note={mode === "paper" ? "Simulated orders" : "Estimated fill charges"} />
      <Metric label="Margin in use" value={utilization === null ? "—" : `${fmt(utilization)}%`} color={utilization !== null && utilization >= rules.marginLimit ? styles.down : ""} note={`${money(funds?.available)} available`} />
    </div>

    <nav className={styles.nav} aria-label="Selling Strategy views">
      {tabs.map(([id, label, Icon]) => <button key={id} type="button" aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}><Icon className="size-4" />{label}</button>)}
    </nav>
    {!!issues.length && <details className={`${styles.details} ${styles.feedIssues}`}>
      <summary>Data coverage · {issues.length} {issues.length === 1 ? "notice" : "notices"}</summary>
      <ul>{issues.map(issue => <li key={issue}>{issue}</li>)}</ul>
    </details>}
    {tab === "desk" && <>
      <div className={styles.decisionGrid}>
        <section className={`${styles.panel} ${styles.decision} ${signalColor[signal?.kind ?? "NO TRADE"]}`} aria-labelledby="decision-title">
          <div className={styles.panelHead}><h2 id="decision-title">Decision</h2><span>{splitName(active)}</span></div>
          <div className={styles.decisionBody}>
            <div className={styles.decisionTop}><strong className={styles.signal}>{signal?.kind ?? "NO TRADE"}</strong>
              <div className={styles.score}><strong>{signal ? `${signal.score}/100` : "—"}</strong><span>Rule score</span></div></div>
            <p>{signal?.reason ?? (desk.loading ? "Reading listed expiries and contract data." : desk.issue ?? "Choose a listed contract with Upstox market data to evaluate the strategy.")}</p>
            <div className={styles.decisionQuote}><span>Last premium <b>{money(active?.quote.premium)}</b></span><span>Bid / Ask <b>{fmt(active?.quote.bid)} / {fmt(active?.quote.ask)}</b></span>
              <span>Quote age <b>{ageText(signal?.quoteAge)}</b></span><span>Evaluated <b>{signal ? `${stamp(signal.asOf)} IST` : "—"}</b></span></div>
          </div>
          {mode === "paper" && active && signal && <div className={styles.actions}>
            {currentPosition?.quantity ? <button type="button" className={styles.primary} disabled={!openSession} onClick={() => paperAction(currentPosition.quantity < 0 ? "buy" : "sell", true)}>
              {currentPosition.quantity < 0 ? "Paper buyback" : "Close paper hedge"}</button> : <>
              <button type="button" className={styles.primary} disabled={signal.kind !== "SELL" && signal.kind !== "RE-SELL"} onClick={() => paperAction("sell", false)}>Paper sell</button>
              <button type="button" className={styles.button} disabled={!openSession} onClick={() => paperAction("buy", false)}>Paper buy hedge</button>
            </>}
            {notice && <span role="status">{notice}</span>}
          </div>}
          {pending && <div className={styles.confirm} role="group" aria-label="Confirm paper fill">
            <strong>{pending.fill.side === "sell" ? "Sell" : "Buy"} {fmt(pending.fill.units)} units at {money(pending.fill.price)}</strong>
            <span>Estimated charges {money(pending.fill.fee)} · Paper book</span>
            <div><button className={styles.primary} type="button" disabled={saving} onClick={() => void commit()}>Confirm paper fill</button>
              <button className={styles.button} type="button" disabled={saving} onClick={() => setPending(null)}>Cancel</button></div>
          </div>}
        </section>
        <Panel title="Trade plan" detail={signal ? `${fmt(signal.units)} units` : undefined}>
          <div className={styles.plan}>
            <Metric label="Prior sale" value={money(signal?.previousEntry)} /><Metric label="Prior buyback" value={money(signal?.previousExit)} />
            <Metric label="Suggested entry range" value={signal?.entryLow == null ? "—" : `${fmt(signal.entryLow)}–${fmt(signal.entryHigh)}`} />
            <Metric label="Recovery threshold" value={money(signal?.threshold)} color={styles.amber} />
            <Metric label="Target premium" value={money(signal?.target)} /><Metric label="Stop premium" value={money(signal?.stop)} />
            <Metric label="Net reward at target" value={money(signal?.reward)} color={tone(signal?.reward)} />
            <Metric label="Est. stop loss" value={money(signal?.loss)} color={signal?.loss != null ? styles.down : ""} />
            <Metric label="Reward / risk" value={signal?.rr == null ? "—" : `${fmt(signal.rr)}×`} />
            <Metric label="Extra net at this bid" value={money(signal?.edge)} color={tone(signal?.edge)} />
          </div>
        </Panel>
      </div>
      {!!warnings.length && <ul className={styles.warningList}>{warnings.map(w => <li key={w}>{w}</li>)}</ul>}
      <div className={styles.two}>
        <Panel title="Option premium" detail={active ? `${splitName(active)} · 5m` : "5m candles"}>
          <Plot title="Option premium candlesticks and trade levels" candles={premiumBars} marks={markers}
            band={signal?.entryLow != null && signal.entryHigh != null ? { lower: signal.entryLow, upper: signal.entryHigh, color: chartColors.amber } : undefined} levels={[
            { name: "Re-entry", value: signal?.threshold ?? null, color: chartColors.amber }, { name: "Target", value: signal?.target ?? null, color: chartColors.up },
            { name: "Stop", value: signal?.stop ?? null, color: chartColors.down },
          ]} />
        </Panel>
        <Panel title="Underlying future" detail={indicators.volatility ?? "5m candles"}>
          <Plot title="Underlying futures price with VWAP, support and resistance" candles={futureBars} levels={[
            { name: "VWAP", value: indicators.vwap, color: chartColors.price }, { name: "Support", value: indicators.support, color: chartColors.up },
            { name: "Resistance", value: indicators.resistance, color: chartColors.amber },
          ]} />
        </Panel>
      </div>
      <div className={styles.two}>
        <Panel title="Market and option readings" detail={indicators.structure ?? "Completed bars"}>
          <div className={styles.plan}>
            <Metric label={`EMA ${rules.fastEma} / ${rules.mediumEma} / ${rules.slowEma}`} value={[indicators.fast, indicators.medium, indicators.slow].map(fmt).join(" / ")} />
            <Metric label="RSI / ATR" value={`${fmt(indicators.rsi)} / ${fmt(indicators.atr)}`} />
            <Metric label="Futures volume / relative" value={`${fmt(indicators.volume)} / ${fmt(indicators.relativeVolume)}×`} />
            <Metric label="Option volume / OI" value={`${fmt(active?.quote.volume)} / ${fmt(active?.quote.oi)}`} />
            <Metric label="OI change / IV" value={`${fmt(active?.quote.oiChange)} / ${fmt(active?.iv != null ? active.iv * 100 : null)}%`} />
            <Metric label="Delta / Gamma" value={`${fmt(active?.delta)} / ${active?.gamma?.toPrecision(3) ?? "—"}`} />
            <Metric label="Theta / Vega" value={`${fmt(active?.theta)} / ${fmt(active?.vega)}`} />
            <Metric label="Additional margin estimate" value={money(riskContext.margin)} />
            <Metric label="Time to expiry" value={active ? `${fmt(Math.max(0, (expiryCloseMs(active.expiry, active.instrument) - now) / 86_400_000))} d` : "—"} />
          </div>
        </Panel>
        <Panel title="Signal checks" detail="Equal-weight rules">
          {signal ? <ul className={styles.checks}>{signal.checks.map(check => <li key={check.label}>
            <span className={check.pass ? styles.up : styles.amber}>{check.pass ? "Pass" : "Blocked"}</span>
            <div><strong>{check.label}</strong><small>{check.detail}</small></div>
          </li>)}</ul> : <Empty>Checks appear when a contract can be evaluated.</Empty>}
        </Panel>
      </div>
      <Panel title="Nearby contracts" detail="Select a strike to evaluate">
        {desk.near.length ? <div className={styles.tableWrap}><table><thead><tr>{["Contract", "Expiry", "Premium", "Last sale", "Last buyback", "Signal"].map(v => <th key={v}>{v}</th>)}</tr></thead>
          <tbody>{desk.near.map(option => {
            const snapshot = ledger.histories.get(contractId(option));
            const selected = active?.quote.key === option.quote.key;
            return <tr key={option.quote.key} className={selected ? styles.selected : ""}>
              <th scope="row"><button className={styles.textButton} type="button" onClick={() => pickOption(option.quote.key)}>{splitName(option)}</button></th>
              <td>{option.expiry}</td><td>{money(option.quote.premium)}</td><td>{money(snapshot?.lastEntry)}</td><td>{money(snapshot?.exit?.price)}</td>
              <td>{selected ? signal?.kind ?? "—" : <button type="button" className={styles.textButton} onClick={() => pickOption(option.quote.key)}>Evaluate</button>}</td>
            </tr>;
          })}</tbody></table></div> : <Empty>No listed contracts to display.</Empty>}
      </Panel>
    </>}
    {tab === "risk" && <PortfolioPanels positions={positions} risk={risk} options={desk.all.map(o => withQuote(o, quotes.data))} active={active} settings={settings} now={now} issues={[...warnings, ...issues]}
      observed={observed ?? []} peak={peak} daily={daily} selectedSpot={selectedSpot} />}
    {tab === "ledger" && <LedgerPanel key={mode} ledger={ledger} broker={journal.data} paper={mode === "paper"} />}
    {tab === "replay" && now > 0 && <ReplayPanel key={`${instrument}|${active?.quote.key ?? ""}`} active={active} options={desk.all} futureKey={desk.futureKey} settings={settings} now={now} />}
    {tab === "rules" && <RulesPanel key={instrument} settings={settings} onSave={setStrategySettings} />}
  </section>;
}
