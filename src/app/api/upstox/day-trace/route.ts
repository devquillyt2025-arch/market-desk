/**
 * Server-side proxy behind the small price traces on the Commodities cards and the Watchlist rows: each instrument's day so far, from
 * the session's open to now, so a refreshed page draws the whole day instead of starting its trace again. Same reasoning as the
 * watchlist route - the token stays server-side.
 *
 * `POST { items: [{ itemKey, kind, symbol }] }` (the same body the watchlist route takes) -> `{ traces, asOf }`, `traces` keyed by
 * the item's `itemKey` and each `{ prices, from, to, session }` (see lib/dayTrace.ts). An item with no instrument key (a commodity
 * with no current-month future) or no candles is left out rather than sent as an empty trace.
 */

import { NextResponse } from "next/server";

import { getDayTraces, type TraceTarget } from "@/lib/dayTraceFeed";
import { getMcxContracts, isMcxError, type McxFuture } from "@/lib/upstox/mcx";
import { getUpstoxAccessToken } from "@/lib/upstox/token";
import { parseWatchRequest, resolveQuoteKey } from "@/lib/upstox/watchQuotes";

export async function POST(request: Request) {
  const items = parseWatchRequest(await request.json().catch(() => null));
  if (!items) return NextResponse.json({ error: "Body must be { items: [{ itemKey, kind, symbol }] }, valid and at most 60." }, { status: 400 });
  if (items.length === 0) return NextResponse.json({ traces: {}, asOf: Date.now() });

  let token: string | null;
  try {
    token = await getUpstoxAccessToken();
  } catch {
    return NextResponse.json({ error: "Couldn't read the Upstox token from the database." }, { status: 500 });
  }
  if (!token) return NextResponse.json({ error: "token_expired" }, { status: 401 });

  // The commodity contract list is only needed when the list holds a commodity.
  let futures = new Map<string, McxFuture>();
  if (items.some((item) => item.kind === "commodity")) {
    const mcx = await getMcxContracts();
    if (isMcxError(mcx)) return NextResponse.json({ error: mcx.error }, { status: mcx.status });
    futures = mcx.futures;
  }

  const targets: TraceTarget[] = [];
  for (const item of items) {
    const resolved = resolveQuoteKey(item, futures);
    if (resolved) targets.push({ id: item.itemKey, key: resolved.key, commodity: item.kind === "commodity" });
  }

  const result = await getDayTraces(token, targets);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result);
}
