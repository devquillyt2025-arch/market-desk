/**
 * The Commodities traces' server side against a fake Upstox: today's session is what is drawn, the last session stands in before the
 * first trade, reads are kept for a while, one contract's failure leaves the others alone, and a lapsed token is reported.
 */

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { TRACE_POINTS } from "@/lib/dayTrace";
import { getDayTraces, resetDayTraceFeed, type TraceTarget } from "@/lib/dayTraceFeed";
import type { Candle } from "@/lib/natgasPlanner/types";

const at = (iso: string) => Date.parse(iso);
const iso = (t: number) => new Date(t + 19_800_000).toISOString().replace(".000Z", "+05:30");
const row = (c: Candle) => [iso(c.t), c.o, c.h, c.l, c.c, c.v, 0];

/** The one-minute candles of an IST date between two minutes-of-day, each closing a rupee above its open. */
function session(date: string, fromMin: number, toMin: number, base = 100): Candle[] {
  const start = at(`${date}T00:00:00+05:30`);
  return Array.from({ length: toMin - fromMin }, (_, i) => {
    const o = base + i;
    return { t: start + (fromMin + i) * 60_000, o, h: o + 1, l: o, c: o + 1, v: 5 };
  });
}

const TARGETS: Record<string, TraceTarget> = {
  CRUDEOIL: { id: "CRUDEOIL", key: "MCX_FO|111", commodity: true },
  GOLD: { id: "GOLD", key: "MCX_FO|222", commodity: true },
  NIFTY: { id: "NSE_INDEX|Nifty 50", key: "NSE_INDEX|Nifty 50", commodity: false },
};
const pick = (...names: string[]) => names.map((n) => TARGETS[n]);

type Served = { intraday?: Candle[]; days?: Record<string, Candle[]>; status?: number };

/** Upstox as a fake: per instrument key, what the intraday route and the history route hold - newest first, as Upstox serves them. */
function fakeUpstox(byKey: Record<string, Served>) {
  const calls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    let m = url.match(/historical-candle\/intraday\/([^/]+)\/minutes\/1/);
    if (m) {
      const held = byKey[decodeURIComponent(m[1])];
      if (held?.status) return new Response("no", { status: held.status });
      return Response.json({ data: { candles: [...(held?.intraday ?? [])].reverse().map(row) } });
    }
    m = url.match(/historical-candle\/([^/]+)\/minutes\/1\/(\d{4}-\d{2}-\d{2})\/(\d{4}-\d{2}-\d{2})/);
    if (m) {
      const held = byKey[decodeURIComponent(m[1])];
      const days = Object.entries(held?.days ?? {}).filter(([d]) => d >= m![3] && d <= m![2]);
      return Response.json({ data: { candles: days.flatMap(([, c]) => c).reverse().map(row) } });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

const sleeps: number[] = [];
const deps = (now: number, fetchImpl: typeof fetch) => ({ now: () => now, fetchImpl, sleep: async (ms: number) => void sleeps.push(ms) });

const MORNING = at("2026-11-18T10:07:30+05:30"); // MCX trading
const BEFORE_OPEN = at("2026-11-18T08:30:00+05:30"); // shut, nothing traded yet today

beforeEach(() => {
  resetDayTraceFeed();
  sleeps.length = 0;
});

describe("getDayTraces", () => {
  it("draws today from the open: the opening price first, the latest close last", async () => {
    const { fetchImpl } = fakeUpstox({ "MCX_FO|111": { intraday: session("2026-11-18", 9 * 60, 9 * 60 + 67) } });
    const r = await getDayTraces("t", pick("CRUDEOIL"), deps(MORNING, fetchImpl));
    assert.ok(!("error" in r));
    const trace = r.traces.CRUDEOIL;
    assert.equal(trace.session, "today");
    assert.equal(trace.from, at("2026-11-18T09:00:00+05:30"));
    assert.equal(trace.to, at("2026-11-18T10:06:00+05:30"));
    assert.equal(trace.prices[0], 100); // the 09:00 candle's open
    assert.equal(trace.prices.at(-1), 167); // the 10:06 candle's close
    assert.equal(r.asOf, MORNING);
  });

  it("keeps a whole day to the point limit", async () => {
    const { fetchImpl } = fakeUpstox({ "MCX_FO|111": { intraday: session("2026-11-18", 9 * 60, 23 * 60 + 30) } });
    const r = await getDayTraces("t", pick("CRUDEOIL"), deps(at("2026-11-18T23:31:00+05:30"), fetchImpl));
    assert.ok(!("error" in r));
    assert.ok(r.traces.CRUDEOIL.prices.length <= TRACE_POINTS);
  });

  it("asks Upstox for each contract by its own key", async () => {
    const { fetchImpl, calls } = fakeUpstox({ "MCX_FO|111": { intraday: session("2026-11-18", 540, 560) }, "MCX_FO|222": { intraday: session("2026-11-18", 540, 560) } });
    await getDayTraces("t", pick("CRUDEOIL", "GOLD"), deps(MORNING, fetchImpl));
    assert.equal(calls.length, 2);
    assert.match(calls[0], /intraday\/MCX_FO%7C111\/minutes\/1$/);
    assert.match(calls[1], /intraday\/MCX_FO%7C222\/minutes\/1$/);
  });

  it("reads gently but faster than the planner: requests are spaced 150 ms, not 450", async () => {
    const { fetchImpl } = fakeUpstox({ "MCX_FO|111": { intraday: session("2026-11-18", 540, 560) }, "MCX_FO|222": { intraday: session("2026-11-18", 540, 560) } });
    await getDayTraces("t", pick("CRUDEOIL", "GOLD"), deps(MORNING, fetchImpl));
    assert.ok(sleeps.every((ms) => ms <= 150), sleeps.join(","));
  });

  it("before the first trade of the day it is the latest session that traded, not an empty trace", async () => {
    const { fetchImpl } = fakeUpstox({
      "MCX_FO|111": { intraday: [], days: { "2026-11-16": session("2026-11-16", 540, 600, 50), "2026-11-17": session("2026-11-17", 540, 600, 200) } },
    });
    const r = await getDayTraces("t", pick("CRUDEOIL"), deps(BEFORE_OPEN, fetchImpl));
    assert.ok(!("error" in r));
    const trace = r.traces.CRUDEOIL;
    assert.equal(trace.session, "last");
    assert.equal(trace.prices[0], 200); // 17 Nov's open - nothing of the 16th
    assert.equal(trace.from, at("2026-11-17T09:00:00+05:30"));
  });

  it("leaves out a contract with no candles anywhere", async () => {
    const { fetchImpl } = fakeUpstox({ "MCX_FO|111": { intraday: [], days: {} }, "MCX_FO|222": { intraday: session("2026-11-18", 540, 560) } });
    const r = await getDayTraces("t", pick("CRUDEOIL", "GOLD"), deps(MORNING, fetchImpl));
    assert.ok(!("error" in r));
    assert.deepEqual(Object.keys(r.traces), ["GOLD"]);
  });

  it("keeps what it read for 45 seconds while the market is open, then reads again", async () => {
    const { fetchImpl, calls } = fakeUpstox({ "MCX_FO|111": { intraday: session("2026-11-18", 540, 560) } });
    await getDayTraces("t", pick("CRUDEOIL"), deps(MORNING, fetchImpl));
    await getDayTraces("t", pick("CRUDEOIL"), deps(MORNING + 44_000, fetchImpl));
    assert.equal(calls.length, 1);
    await getDayTraces("t", pick("CRUDEOIL"), deps(MORNING + 46_000, fetchImpl));
    assert.equal(calls.length, 2);
  });

  it("keeps it for ten minutes once the market is shut: nothing will change", async () => {
    const shut = at("2026-11-18T23:50:00+05:30") + 7 * 3_600_000; // 07:00 next day IST, before the open
    const { fetchImpl, calls } = fakeUpstox({ "MCX_FO|111": { intraday: [], days: { "2026-11-18": session("2026-11-18", 540, 600) } } });
    await getDayTraces("t", pick("CRUDEOIL"), deps(shut, fetchImpl));
    const first = calls.length;
    await getDayTraces("t", pick("CRUDEOIL"), deps(shut + 9 * 60_000, fetchImpl));
    assert.equal(calls.length, first);
  });

  it("answers token_expired when Upstox refuses the token", async () => {
    const { fetchImpl } = fakeUpstox({ "MCX_FO|111": { status: 401 } });
    const r = await getDayTraces("t", pick("CRUDEOIL"), deps(MORNING, fetchImpl));
    assert.deepEqual(r, { error: "token_expired", status: 401 });
  });

  it("does not let one contract's failure take the others down", async () => {
    const { fetchImpl } = fakeUpstox({ "MCX_FO|111": { status: 500 }, "MCX_FO|222": { intraday: session("2026-11-18", 540, 560) } });
    const r = await getDayTraces("t", pick("CRUDEOIL", "GOLD"), deps(MORNING, fetchImpl));
    assert.ok(!("error" in r));
    assert.deepEqual(Object.keys(r.traces), ["GOLD"]);
  });

  it("traces an index by its own key, under the name the page gave it", async () => {
    const { fetchImpl, calls } = fakeUpstox({ "NSE_INDEX|Nifty 50": { intraday: session("2026-11-18", 9 * 60 + 15, 9 * 60 + 60) } });
    const r = await getDayTraces("t", pick("NIFTY"), deps(MORNING, fetchImpl));
    assert.ok(!("error" in r));
    assert.deepEqual(Object.keys(r.traces), ["NSE_INDEX|Nifty 50"]);
    assert.match(calls[0], /intraday\/NSE_INDEX%7CNifty%2050\/minutes\/1$/);
  });

  it("keeps each exchange's reads by its own hours: at 16:00 MCX still trades, the NSE has shut", async () => {
    const afternoon = at("2026-11-18T16:00:00+05:30");
    const nifty = { intraday: session("2026-11-18", 9 * 60 + 15, 15 * 60 + 30) };
    const crude = { intraday: session("2026-11-18", 9 * 60, 15 * 60 + 59) };
    const { fetchImpl, calls } = fakeUpstox({ "NSE_INDEX|Nifty 50": nifty, "MCX_FO|111": crude });
    await getDayTraces("t", pick("NIFTY", "CRUDEOIL"), deps(afternoon, fetchImpl));
    assert.equal(calls.length, 2);
    // A minute later: the shut NSE read is kept, the live MCX one is read again.
    await getDayTraces("t", pick("NIFTY", "CRUDEOIL"), deps(afternoon + 60_000, fetchImpl));
    assert.equal(calls.length, 3);
    assert.match(calls[2], /MCX_FO/);
  });

  it("two reads at once share one request to Upstox", async () => {
    const { fetchImpl, calls } = fakeUpstox({ "MCX_FO|111": { intraday: session("2026-11-18", 540, 560) } });
    const [a, b] = await Promise.all([getDayTraces("t", pick("CRUDEOIL"), deps(MORNING, fetchImpl)), getDayTraces("t", pick("CRUDEOIL"), deps(MORNING, fetchImpl))]);
    assert.ok(!("error" in a) && !("error" in b));
    assert.equal(calls.length, 1);
    assert.deepEqual(a.traces, b.traces);
  });
});
