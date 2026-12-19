# MarketDesk overview

MarketDesk is an Indian markets workspace for tracking prices and positions, planning trades, recording executions, and reviewing P&L. This overview reflects the working tree on **19 December 2026**.

## Where to start

Run `git status --short` to identify work already in progress. Use the route map to find the view, then follow its imports into the relevant hook, API handler, store, or calculation. [AGENTS.md](AGENTS.md) points to the bundled Next.js guides for framework changes. This document reflects the current app and setup. The README describes an earlier version.

## Pages and code

Page views live under `src/app/`. The last column gives the first source files to open for each workflow.

| Route | What it does | Where to start |
| --- | --- | --- |
| `/dashboard` | Markets, open positions, recent results, account activity, upcoming expiries, and the expected MCX open. | `dashboard/DashboardView.tsx`, `src/lib/dashboardBrief.ts` |
| `/commodities` | MCX contracts board with quotes and day traces, Natural Gas desk with expected open and projected position P&L, and a Trade Plan with signals, levels, sizing, and replay. | `commodities/CommoditiesView.tsx`, `NatgasDesk.tsx`, `PlannerDesk.tsx` in the same directory |
| `/strategies` | Options-selling decision desk, portfolio risk and what-if views, trade ledger, replay, and rules. Advisory mode reads broker data. Paper mode records simulated fills on the device. | `strategies/SellingDesk.tsx`, `strategies/useDeskData.ts`, `src/lib/sellingStrategy/` |
| `/portfolio` | Syncs supported Upstox positions into Live Portfolio and shows live and closed P&L, margin, risk, and exports. | `portfolio/PortfolioView.tsx`, `src/lib/useUpstoxPositions.ts`, `src/lib/useLivePricing.ts` |
| `/watchlist` | Custom Indian index, equity, and commodity watchlist, plus global markets and indices. | `watchlist/WatchlistView.tsx`, `src/lib/watchlistStore.ts`, `src/lib/useWatchlistQuotes.ts` |
| `/heatmap` | Nifty, Bank Nifty, and Sensex constituent moves, plus an MCX commodities view. | `heatmap/HeatmapView.tsx`, `src/lib/useHeatmap.ts`, `src/lib/heatmap/` |
| `/` | Brokerage, taxes, and net P&L estimates for delivery, intraday, futures, and options. | `src/components/BrokerageCalculator.tsx`, `src/lib/calculateBrokerage.ts` |
| `/analysis` | Multi-leg strategy builder, payoff, P&L, Greeks, averaging, and futures analysis. | `analysis/AnalysisView.tsx`, `src/lib/calculateTrade.ts`, `src/lib/calculateStrategy.ts`, `src/lib/calculateRisk.ts` |
| `/paper-trade` | Separate Supabase-backed journal for simulated trades, with live pricing for supported open contracts. | `paper-trade/PaperTradeView.tsx`, `src/lib/paperTradeEntriesStore.ts` |
| `/entries` | Manual trade journal, JSON import and export, and Upstox sync for closed index and MCX options and futures. | `entries/TradeEntriesView.tsx`, `src/components/TradeEntryModal.tsx`, `src/components/UpstoxTradeSyncModal.tsx`, `src/lib/tradeEntriesStore.ts` |
| `/reports` | Filed broker P&L, charges, today's activity, breakdowns, calendar, capital growth, and CSV export. | `reports/ReportsView.tsx`, `src/lib/useUpstoxReport.ts`, `src/lib/calculateReports.ts` |
| `/payment` | Pay-ins and payouts, with payment status. Recorded capital feeds the Reports growth calculation. | `payment/PaymentView.tsx`, `src/lib/paymentStore.ts` |
| `/links` | Grouped reference links and site logos. | `links/LinksView.tsx`, `src/lib/linksStore.ts` |
| `/notes` | Notes with colors, tags, and pinning. | `src/components/NotesView.tsx`, `src/lib/notesStore.ts` |
| `/logs` | Activity history for changes across MarketDesk. | `logs/LogsView.tsx`, `src/lib/activityLog.ts` |
| `/settings` | Upstox access token and device preferences for navigation and the market ticker. | `settings/SettingsView.tsx`, `src/lib/upstoxConfigStore.ts`, `src/lib/navPrefs.ts`, `src/lib/tickerPrefs.ts` |
| `/lock` | PIN unlock and redirect back to the requested page. | `lock/actions.ts`, `src/lib/pinAuth.ts`, `src/proxy.ts` |

The app shell is in `src/app/layout.tsx`. Shared styles are in `src/app/globals.css`, with local CSS modules for the larger desks. `src/app/error.tsx` catches page crashes, records the path and stack in Activity Logs, and offers a full reload if retrying cannot repair the page. `src/lib/navPages.ts` defines navigation. Desktop gets six primary slots, mobile gets four, and the remaining pages live under More. Share `/commodities?desk=natural-gas` or `/commodities?desk=planner` to carry the subtab through the PIN redirect.

## Data and API map

- **Supabase** stores trade entries, Live Portfolio, the Paper Trade journal, payments, links, notes, watchlist, activity logs, and the Upstox configuration. Typed tables live in `src/lib/types.ts`, schema changes in `supabase/migrations/`, and browser and server clients in `src/lib/supabase/`. The shared subscription helper is `src/lib/supabase/realtime.ts`.
- **Browser storage** holds theme, navigation and ticker preferences, planner controls, analysis drafts, cached report data, and Selling Strategy settings and paper fills. The `/strategies` paper ledger and the `/paper-trade` journal are independent.
- **Upstox** supplies Indian market quotes, chains and expiries, risk inputs, margin, positions, trades, and charges. Client calls are in `src/lib/upstox/client.ts`. Route handlers are in `src/app/api/upstox/`. Shared server requests, token lookup, and instrument mappings live in `src/lib/upstox/`. The strategy desk reads quotes, candles, and broker history through `/api/selling-strategy`.
- **Yahoo Finance** supplies global prices and indices and the NYMEX and USD/INR feeds. Start with `/api/global-markets`, `/api/world-indices`, and `src/lib/globalMarketsFeed.ts`. `/api/expected-open` combines Yahoo with Upstox quotes. `/api/natgas-planner` uses MCX futures candles from Upstox. `/api/logo` supplies site logos for Important Links.
- **Access** uses a signed app PIN session. `src/proxy.ts` redirects locked pages to `/lock` and returns HTTP 401 for locked API requests. The Supabase schema uses shared access grants. Inspect the migrations for database access rules.

## Rules that affect trade calculations

- **Contracts and units.** `src/lib/types.ts` owns supported instruments, lot multipliers, and strike steps. The universe includes three Indian indices and MCX energy, precious metals, base metals, and electricity, including supported mini and micro contracts. Entries use lots and per-unit prices. Upstox index quantities generally arrive in units and MCX quantities in lots. Use the existing conversions for each endpoint. Futures have an expiry and empty strike and option type. An imported expiry can be unknown when Upstox's fill history cannot resolve it.
- **Trade Entries.** `/api/upstox/pnl-report` reads FO and COM for the selected financial year. `src/lib/upstox/pnlTrades.ts` merges matching report fills into journal trades, resolves futures expiries from history where available, and uses broker amounts for realized P&L. `src/lib/upstoxSync.ts` reconciles those trades with saved entries.
- **Reports.** `/api/upstox/pnl-trades?view=reports` reads filed trades closed from 1 September 2026 onward. The date presets, custom picker, calendar, and account growth use the same start date. The segment filter applies to trades, filed charges, and today's activity and accepts Equity, MCX, and F&O individually, in any pair, or together. Filed trades appear on the next reporting day. Hovering over a calendar date opens an in-grid tooltip with gross and net P&L. Selecting the date shows those figures in the side panel. The calendar looks up filed charges through `/api/upstox/pnl-charges` even when Reports is showing saved trades. `/api/upstox/pnl-session` uses the day book, positions, and estimated order charges. The Dashboard keeps a separate report cache and its existing date and segment scope.
- **Live Portfolio.** `/api/upstox/positions` maps broker tokens to option and futures contracts and normalizes quantities and prices in `src/lib/upstox/positions.ts`. The reconciliation in `src/lib/upstoxSync.ts` writes to `live_portfolio_entries`. Market dates use IST for sync. The Dashboard reads and prices the resulting ledger.
- **Expected MCX open.** `src/lib/expectedOpen.ts` applies `MCX last price × (latest NYMEX price ÷ NYMEX price at the last MCX trade)`. The estimate uses the same NYMEX contract for both prices, normally the month following the MCX expiry. A December MCX natural gas future pairs with January NYMEX. The NYMEX daily percentage uses its prior settlement, so it can be down while the estimated MCX gap is up. `src/lib/expectedOpenFeed.ts` implements quote timing and caching. `src/lib/natgasDesk.ts` rounds the Natural Gas estimate to its display grid and projects position P&L.

## Setup and verification

- Install the locked dependencies with `npm ci`. The checked-in package uses Next.js 16.3.4 and React 19.2.8. Recent local checks used Node 24.
- Copy [`.env.local.example`](.env.local.example) to `.env.local` and fill in `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and the server-only `SUPABASE_SERVICE_ROLE_KEY`. Set `APP_PIN` for the install. Apply the migrations in order to the target Supabase database. The all-MCX migration widens the instrument checks for all three trade ledgers.
- Run `npm run dev` and open `http://localhost:3000`. Add the Upstox access token through **Settings** for broker-backed features. The integration uses the pasted token. `NEXT_PUBLIC_SITE_URL` can set the public base URL for deployed metadata.
- Use `npm test` for the suite, `npm run lint` for ESLint, and `npm run build` for the production and TypeScript checks. The test preload resolves `@/` imports and supplies placeholder Supabase settings. To check one file, substitute its path in the command below.

```text
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --import ./scripts/test-register.mjs --test src/lib/upstox/pnlTrades.test.ts
```

## Recent changes

- **Heikin Ashi research** in `research/ha-study-2026-12-19/STRATEGY.md` compares six intraday futures configurations on saved October–December broker candles, with a chronological training/test split, estimated costs and reproducible scripts. The selected colour-flip candidate failed on Nifty; Natural Gas had a positive 15-session test but weak training and a confidence interval including losses. It remains a paper-trading candidate, not an app signal or a validated live strategy.
- **Page errors** on the deployed app have repeatedly logged browser DOM `insertBefore` and `removeChild` exceptions, including while switching Commodities tabs; the precise source is still unconfirmed. The Commodities panel now stays mounted across tab switches. The page error boundary logs the route and stack and offers Reload page so the next occurrence can be diagnosed.
- **Trade Entries** now imports supported MCX futures as well as options and offers an **MCX Commodities** filter. Matching prioritizes known expiries and looks only at candidates with the same instrument, lot count, strike, and option type. The database assigns IDs for new rows so JSON import and Upstox sync work on local HTTP.
- **Natural Gas and Trade Plan** share the selected MCX contract and use dedicated desk layouts. The gap waits for a post-close NYMEX quote, refreshes provisional close references, controls retries for stale history, and discards old cached answers on remount. The desk and tab preview share the rounded gap calculation.
- **Live Portfolio** uses broker-supplied MCX averages when available and preserves an existing open row when its average is missing. Manual and scheduled syncs share one in-flight operation per view. Hidden tabs pause scheduled position and Strategy polling. Shared Upstox GET requests have timeouts.
- **Reports** starts on 1 September 2026 and supports all three two-segment combinations. Account Growth has its own 7D, 30D, 90D, All, and Custom controls. It carries balances into the selected window, and All starts on 1 September. The cumulative P&L and Account Growth charts track the pointer continuously. **Selling Strategy** adds a broker-backed advisory view, local paper mode, and replay with a desktop navigation slot. Watchlist and Important Links have updated page headers.
- **Verification** on 6 December 2026 included the full test suite, lint, production build, local HTTP smoke checks, and mocked Supabase import requests.
