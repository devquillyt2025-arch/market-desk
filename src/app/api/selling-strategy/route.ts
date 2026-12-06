import { daysBetween, istDateString } from "@/lib/calculateStrategy";
import { brokerJournal } from "@/lib/sellingStrategy/journal";
import { marketBars, marketSnapshot } from "@/lib/sellingStrategy/market";
import { validDate, validInstrument } from "@/lib/sellingStrategy/types";
import { getUpstoxAccessToken } from "@/lib/upstox/token";

export async function GET(request: Request) {
  const p = new URL(request.url).searchParams;
  const kind = p.get("kind");
  const keys = [...new Set((p.get("keys") ?? "").split(",").filter(Boolean))];
  const now = Date.now(), today = istDateString(now);
  const from = p.get("from"), to = p.get("to");
  const instrument = p.get("instrument"), expiry = p.get("expiry");
  if (!["journal", "quotes", "candles"].includes(kind ?? "") || keys.length > 100 ||
    keys.some(key => !/^(MCX|NSE|BSE)_FO\|\d+$/.test(key))) return Response.json({ error: "Invalid market data request." }, { status: 400 });
  if (kind === "quotes" && (!validInstrument(instrument) || !validDate(expiry))) {
    return Response.json({ error: "Choose a supported instrument and expiry." }, { status: 400 });
  }
  if (kind === "candles" && (!validDate(from) || !validDate(to) || !keys.length || keys.length > 4 || from > to || to > today || daysBetween(from, to) > 30)) {
    return Response.json({ error: "Choose a candle window of up to 31 calendar days ending by today." }, { status: 400 });
  }
  const token = await getUpstoxAccessToken().catch(() => null);
  if (!token) return Response.json({ error: "Connect Upstox to read broker and market data." }, { status: 401 });
  const headers = { "Cache-Control": "private, no-store" };
  try {
    if (kind === "quotes" && validInstrument(instrument) && validDate(expiry)) return Response.json(await marketSnapshot(token, instrument, expiry, keys), { headers });
    if (kind === "candles" && validDate(from) && validDate(to)) return Response.json(await marketBars(token, keys, from, to, now), { headers });
    return Response.json(await brokerJournal(token, now), { headers });
  } catch {
    return Response.json({ error: "Upstox data could not be read. Retry shortly." }, { status: 502, headers });
  }
}
