/**
 * Upstox's trade-wise P&L across F&O, MCX and equity. `view=reports` requests trades since the Reports start date.
 * The Dashboard reads the current and previous two financial years. Upstox files closes on the next reporting day.
 */

import { NextResponse } from "next/server";

import { istDateString } from "@/lib/calculateStrategy";
import { REPORT_START_DATE } from "@/lib/reportDates";
import { isUpstoxGetError, upstoxErrorResponse, type UpstoxGetError } from "@/lib/upstox/api";
import { fyStartOf, getPnlReportRows, splitPnlRange } from "@/lib/upstox/pnlReport";
import { reportRowsToTrades } from "@/lib/upstox/reportTrades";
import { getUpstoxAccessToken } from "@/lib/upstox/token";
import { UPSTOX_PNL_SEGMENTS, type UpstoxPnlTradesSuccess, type UpstoxReportTrade } from "@/lib/upstox/types";

const YEARS_BACK = 2;

export async function GET(request: Request) {
  const reportsView = new URL(request.url).searchParams.get("view") === "reports";
  const today = istDateString(Date.now());
  const firstYear = fyStartOf(today) - YEARS_BACK;
  const from = reportsView ? REPORT_START_DATE : `${firstYear}-04-01`;
  if (from > today) return NextResponse.json({ from, trades: [], fetchedAt: Date.now() } satisfies UpstoxPnlTradesSuccess);

  let token: string | null;
  try {
    token = await getUpstoxAccessToken();
  } catch {
    return NextResponse.json({ error: "Couldn't read the Upstox token from the database." }, { status: 500 });
  }
  if (!token) {
    return NextResponse.json({ error: "token_expired" }, { status: 401 });
  }

  const windows = reportsView ? splitPnlRange({ from, to: today })
    : Array.from({ length: YEARS_BACK + 1 }, (_, i) => ({ fyStart: firstYear + i }));

  // A segment-year that can't be read fails the whole answer: a report with a year missing would read as the whole of it.
  const reads = await Promise.all(
    UPSTOX_PNL_SEGMENTS.flatMap((segment) =>
      windows.map(async (window): Promise<UpstoxReportTrade[] | UpstoxGetError> => {
        const result = await getPnlReportRows(token, { segment, ...window });
        return isUpstoxGetError(result) ? result : reportRowsToTrades(result.rows, segment);
      }),
    ),
  );

  const trades: UpstoxReportTrade[] = [];
  for (const read of reads) {
    if (isUpstoxGetError(read)) return upstoxErrorResponse(read);
    for (const trade of read) {
      if (!reportsView || (trade.closing_date >= from && trade.closing_date <= today)) trades.push(trade);
    }
  }
  trades.sort((a, b) => (a.closing_date !== b.closing_date ? (a.closing_date < b.closing_date ? -1 : 1) : a.created_at < b.created_at ? -1 : 1));

  const body: UpstoxPnlTradesSuccess = { from, trades, fetchedAt: Date.now() };
  return NextResponse.json(body);
}
