/**
 * Server-side proxy for Upstox's positions endpoint — the account's open
 * F&O positions (and anything squared off today), feeding Live Portfolio's
 * sync. Same reasoning as option-chain/route.ts for living here: the token
 * stays server-side.
 *
 * Upstox only gives each position an opaque instrument token, so every one is
 * matched to its contract (see contracts.ts, mcx.ts for crude oil and gold,
 * and futures.ts for the index futures) and returned already reduced to the
 * instrument / strike / CE-PE / expiry this app stores - a future has no strike
 * or CE-PE, just its expiry. Anything that isn't a Nifty / Bank Nifty / Sensex
 * option or future, or an MCX crude oil / gold / natural gas option, is counted,
 * not returned.
 */

import { NextResponse } from "next/server";

import { addDays, istDateString } from "@/lib/calculateStrategy";
import {
  compareTradeIds,
  getHistoricalFills,
  isUpstoxGetError,
  upstoxData,
  upstoxErrorResponse,
  upstoxGet,
  type FillsSegment,
  type HistoricalFill,
} from "@/lib/upstox/api";
import { getOptionContracts, type PositionContract } from "@/lib/upstox/contracts";
import { futuresExchangeOfKey, getIndexFutures, type FuturesExchange } from "@/lib/upstox/futures";
import { getMcxContracts, isMcxError, MCX_KEY_PREFIX } from "@/lib/upstox/mcx";
import { getUpstoxAccessToken } from "@/lib/upstox/token";
import { normalizeUpstoxPositions } from "@/lib/upstox/positions";

/** How far back to look for when a carried position was opened — past the longest-dated monthly most people hold. */
const OPENED_ON_LOOKBACK_DAYS = 120;

/** Fills only change once a day (Upstox adds each day's the next morning), so they're fetched at most once per IST day - per segment. */
const fillsCache: Partial<Record<FillsSegment, { day: string; fills: HistoricalFill[] }>> = {};

/**
 * The date the oldest still-open lot was traded, walking back through this
 * contract's fills on the position's own side (FIFO: the other side's fills
 * closed the oldest lots first, so the open ones are the most recent).
 */
function openedOnFor(
  fills: HistoricalFill[],
  contract: PositionContract,
  overnightQuantity: number,
  /** Units one filled quantity stands for - see Totals.unitsPerQuantity. */
  fillUnit = 1,
): string | null {
  const side = overnightQuantity > 0 ? "BUY" : "SELL";
  const matching = fills
    .filter(
      (f) =>
        f.side === side &&
        f.symbol === contract.instrument &&
        f.expiry === contract.expiry &&
        // A future's fills carry no CE/PE and no strike. Upstox's history hasn't been seen holding one, so this is
        // a best guess at how it labels them - and a miss only leaves the position dated today.
        (contract.optionType === null
          ? f.optionType !== "CE" && f.optionType !== "PE"
          : f.optionType === contract.optionType && f.strike === contract.strike),
    )
    .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : compareTradeIds(b.tradeId, a.tradeId)));

  let remaining = Math.abs(overnightQuantity);
  let openedOn: string | null = null;
  for (const fill of matching) {
    openedOn = fill.date;
    remaining -= fill.quantity * fillUnit;
    if (remaining <= 0) break;
  }
  return openedOn;
}

export async function GET() {
  let token: string | null;
  try {
    token = await getUpstoxAccessToken();
  } catch {
    return NextResponse.json({ error: "Couldn't read the Upstox token from the database." }, { status: 500 });
  }
  if (!token) {
    return NextResponse.json({ error: "token_expired" }, { status: 401 });
  }

  const positionsResult = await upstoxGet(token, "/v2/portfolio/short-term-positions");
  if (isUpstoxGetError(positionsResult)) return upstoxErrorResponse(positionsResult);
  const rows = upstoxData(positionsResult.body);
  if (!Array.isArray(rows)) {
    return NextResponse.json({ error: "Upstox's positions response was missing the expected data." }, { status: 502 });
  }
  if (rows.length === 0) return NextResponse.json({ positions: [], otherCount: 0 });

  const contractsResult = await getOptionContracts(token);
  if (isUpstoxGetError(contractsResult)) return upstoxErrorResponse(contractsResult);
  const { contracts } = contractsResult;

  // The commodity list is a separate (and much bigger) download, so it is only
  // needed once the account actually holds something on MCX. All or nothing,
  // like the index contracts: a position left unmatched here would read as
  // "gone" to the sync and have its row squared off.
  const holdsMcx = (rows as Record<string, unknown>[]).some(
    (row) => typeof row.instrument_token === "string" && row.instrument_token.startsWith(MCX_KEY_PREFIX),
  );
  let mcxContracts: Map<string, PositionContract> | null = null;
  if (holdsMcx) {
    const mcxResult = await getMcxContracts();
    if (isMcxError(mcxResult)) return upstoxErrorResponse(mcxResult);
    mcxContracts = mcxResult.contracts;
  }
  // The same for an index future: its token is an NSE / BSE F&O key that the option contracts above don't list.
  // Only the exchange(s) actually held are downloaded.
  const futuresExchanges = new Set<FuturesExchange>();
  for (const row of rows as Record<string, unknown>[]) {
    const key = row.instrument_token;
    const exchange = typeof key === "string" && !contracts.has(key) ? futuresExchangeOfKey(key) : null;
    if (exchange) futuresExchanges.add(exchange);
  }
  let futureContracts: Map<string, PositionContract> | null = null;
  if (futuresExchanges.size > 0) {
    const futuresResult = await getIndexFutures(futuresExchanges);
    if (isUpstoxGetError(futuresResult)) return upstoxErrorResponse(futuresResult);
    futureContracts = futuresResult.contracts;
  }
  const contractFor = (key: string): PositionContract | undefined =>
    contracts.get(key) ?? mcxContracts?.get(key) ?? futureContracts?.get(key);

  const { positions, otherCount } = normalizeUpstoxPositions(rows, contractFor);

  // A position carried in from an earlier session started on some earlier
  // day the positions endpoint doesn't say — the trade history does. Best
  // effort: without it the sync just dates the position today.
  const carried = positions.filter((p) => p.quantity !== 0 && p.overnightQuantity !== 0);
  if (carried.length > 0) {
    const today = istDateString(Date.now());
    // Index F&O and MCX fills live in separate segments of the history.
    for (const segment of new Set<FillsSegment>(carried.map((p) => (p.instrumentKey.startsWith(MCX_KEY_PREFIX) ? "COM" : "FO")))) {
      if (fillsCache[segment]?.day === today) continue;
      const result = await getHistoricalFills(token, addDays(today, -OPENED_ON_LOOKBACK_DAYS), today, segment);
      if (!isUpstoxGetError(result)) fillsCache[segment] = { day: today, fills: result.fills };
    }
    for (const p of carried) {
      const mcx = p.instrumentKey.startsWith(MCX_KEY_PREFIX);
      const cache = fillsCache[mcx ? "COM" : "FO"];
      // MCX counts in lots, as its positions do; the commodity history had no trades to check that against, so
      // a miss here just leaves the position dated today, like any other position whose history can't be read.
      if (cache?.day === today) p.openedOn = openedOnFor(cache.fills, p, p.overnightQuantity, mcx ? p.lotSize : 1);
    }
  }

  // By expiry, then strike, then CE before PE. A future has neither strike nor CE/PE (null) and goes first in its month.
  positions.sort((a, b) =>
    a.expiry !== b.expiry
      ? a.expiry < b.expiry
        ? -1
        : 1
      : (a.strike ?? 0) !== (b.strike ?? 0)
        ? (a.strike ?? 0) - (b.strike ?? 0)
        : (a.optionType ?? "") < (b.optionType ?? "")
          ? -1
          : 1,
  );
  return NextResponse.json({ positions, otherCount });
}
