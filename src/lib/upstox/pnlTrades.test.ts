/**
 * Upstox's trade-wise P&L report, index options and MCX. The crude fixtures are the real rows and fills
 * Upstox returned on 13 Nov 2026 for a 2-lot CRUDEOIL 17 Nov 7800 CE bought and sold on 12 Nov: two 1-lot buys
 * at 365.4 / 365.5, then one 2-lot sell at 440. MCX counts lots and bakes the multiplier (100) into amounts.
 */

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { getHistoricalFills, type HistoricalFill } from "@/lib/upstox/api";
import { addCharges, ZERO_CHARGES } from "@/lib/upstox/pnlReport";
import {
  datesNeedingFills,
  firstSideOf,
  groupReportRows,
  isUndatedFutureRow,
  parseScrip,
  reportQuantityInUnits,
  tradesFromGroups,
  withFutureExpiries,
} from "@/lib/upstox/pnlTrades";
import { JOURNAL_PNL_SEGMENTS, UPSTOX_PNL_SEGMENT_LABELS, UPSTOX_PNL_SEGMENTS } from "@/lib/upstox/types";

const CRUDE_ROWS = [
  { quantity: 1, isin: null, scrip_name: "CRUDEOIL 17 Nov 2026 CE 7800", trade_type: "OPT", buy_date: "12-11-2026", buy_average: 365.4, sell_date: "12-11-2026", sell_average: 440, buy_amount: 36540, sell_amount: 44000 },
  { quantity: 1, isin: null, scrip_name: "CRUDEOIL 17 Nov 2026 CE 7800", trade_type: "OPT", buy_date: "12-11-2026", buy_average: 365.5, sell_date: "12-11-2026", sell_average: 440, buy_amount: 36550, sell_amount: 44000 },
];

/** Index F&O counts units: a 2-lot Nifty trade at the current 65-unit lot is quantity 130. */
const NIFTY_ROW = { quantity: 130, scrip_name: "NIFTY 09 Nov 2026 PE 23400", trade_type: "OPT", buy_date: "05-11-2026", sell_date: "06-11-2026", buy_amount: 13000, sell_amount: 15600 };

function fill(over: Partial<HistoricalFill>): HistoricalFill {
  return { tradeId: "1", date: "2026-11-12", side: "BUY", symbol: "CRUDEOIL", optionType: "CE", strike: 7800, expiry: "2026-11-17", quantity: 1, price: 0, ...over };
}

const CRUDE_FILLS = [
  fill({ tradeId: "481572048", side: "BUY" }),
  fill({ tradeId: "481572050", side: "BUY" }),
  fill({ tradeId: "482123715", side: "SELL", quantity: 2 }),
];

describe("parseScrip", () => {
  it("reads an MCX option the way it reads an index one", () => {
    assert.deepEqual(parseScrip("CRUDEOIL 17 Nov 2026 CE 7800", "OPT"), {
      name: "CRUDEOIL",
      instrument: "CRUDEOIL",
      expiry: "2026-11-17",
      optionType: "CE",
      strike: 7800,
    });
  });

  it("knows the mini contracts, gold, silver and metals, and leaves other commodities as untracked", () => {
    assert.equal(parseScrip("CRUDEOILM 17 Nov 2026 PE 7700", "OPT")?.instrument, "CRUDEOILM");
    assert.equal(parseScrip("GOLD 26 Nov 2026 CE 150000", "OPT")?.instrument, "GOLD");
    assert.equal(parseScrip("GOLDM 26 Nov 2026 CE 150000", "OPT")?.instrument, "GOLDM");
    assert.equal(parseScrip("SILVER 27 Nov 2026 CE 180000", "OPT")?.instrument, "SILVER");
    assert.equal(parseScrip("COTTON 27 Nov 2026 CE 50000", "OPT")?.instrument, null);
  });
});

/**
 * A Nifty future, the real report row and fills Upstox returned on 20 Nov 2026: 2 lots (130 units) of the Dec
 * future sold on 17 Nov at 25,575 and bought back on 18 Nov at 25,400. The report calls it just "NIFTY" - no
 * expiry month, no strike - and (like every row) lists the buy date first, so a short reads sell date < buy date.
 */
const NIFTY_FUT_ROW = { quantity: 130, isin: null, scrip_name: "NIFTY", trade_type: "FUT", buy_date: "18-11-2026", buy_average: 25400, sell_date: "17-11-2026", sell_average: 25575, buy_amount: 3302000, sell_amount: 3324750 };

function futureFill(over: Partial<HistoricalFill>): HistoricalFill {
  return { tradeId: "1", date: "2026-11-18", side: "BUY", symbol: "NIFTY", optionType: "", strike: 0, expiry: "2026-12-29", quantity: 130, price: 25400, ...over };
}

const NIFTY_FUT_FILLS = [
  futureFill({ tradeId: "2992319", date: "2026-11-17", side: "SELL", price: 25575 }),
  futureFill({ tradeId: "601791", date: "2026-11-18", side: "BUY", price: 25400 }),
];

describe("index futures in the report", () => {
  it("reads a future named only by its underlying", () => {
    assert.deepEqual(parseScrip("NIFTY", "FUT", "2026-12-29"), {
      name: "NIFTY",
      instrument: "NIFTY",
      expiry: "2026-12-29",
      optionType: null,
      strike: null,
    });
    assert.equal(parseScrip("BANKNIFTY", "FUT")?.instrument, "BANKNIFTY");
    assert.equal(parseScrip("BANKNIFTY", "FUT")?.expiry, null);
    assert.equal(parseScrip("NIFTY FUT", "FUT")?.name, "NIFTY");
    // Still reads one that does name its month, and still leaves other underlyings untracked.
    assert.equal(parseScrip("NIFTY 29 Dec 2026", "FUT")?.expiry, "2026-12-29");
    assert.equal(parseScrip("RELIANCE", "FUT")?.instrument, null);
    // A bare name is only ever a future: an option row without its strike is unreadable, not a future.
    assert.equal(parseScrip("NIFTY", "OPT"), null);
  });

  it("works out the expiry from the contract bought on the buy date and sold on the sell date", () => {
    assert.equal(isUndatedFutureRow(NIFTY_FUT_ROW), true);
    assert.equal(isUndatedFutureRow(NIFTY_ROW), false);
    assert.deepEqual(datesNeedingFills([NIFTY_FUT_ROW, NIFTY_ROW]), ["2026-11-17", "2026-11-18"]);

    const [row] = withFutureExpiries([NIFTY_FUT_ROW], NIFTY_FUT_FILLS);
    assert.equal(row.contract_expiry, "2026-12-29");
    // Options rows and futures the history can't place come back untouched.
    assert.equal(withFutureExpiries([NIFTY_ROW], NIFTY_FUT_FILLS)[0], NIFTY_ROW);
    assert.equal(withFutureExpiries([NIFTY_FUT_ROW], [])[0], NIFTY_FUT_ROW);
  });

  it("turns the real row into a 2-lot short future closed for +22,750", () => {
    const { groups, otherCount, grossPnl } = groupReportRows(withFutureExpiries([NIFTY_FUT_ROW], NIFTY_FUT_FILLS));
    assert.equal(otherCount, 0, "it must not be dropped as an untracked underlying");
    const [trade, ...rest] = tradesFromGroups(groups, new Map());

    assert.equal(rest.length, 0);
    assert.equal(trade.instrument, "NIFTY");
    assert.equal(trade.strike, null);
    assert.equal(trade.optionType, null);
    assert.equal(trade.expiry, "2026-12-29");
    assert.equal(trade.side, "sell"); // sold 17 Nov, bought back 18 Nov
    assert.equal(trade.entryDate, "2026-11-17");
    assert.equal(trade.closingDate, "2026-11-18");
    assert.equal(trade.quantity, 130);
    assert.equal(trade.lots, 2);
    assert.equal(trade.sellPrice, 25575);
    assert.equal(trade.buyPrice, 25400);
    assert.equal(trade.pnl, 22750);
    assert.equal(grossPnl, 22750);
  });

  it("leaves untracked futures out of the journal and skips their trade history", () => {
    const row = { ...NIFTY_FUT_ROW, scrip_name: "RELIANCE" };
    assert.equal(parseScrip("RELIANCE 29 Dec 2026", "FUT")?.instrument, null);
    assert.equal(isUndatedFutureRow(row), false);
    assert.deepEqual(datesNeedingFills([row]), []);
    const { groups, otherCount, otherNames } = groupReportRows([row]);
    assert.equal(groups.size, 0);
    assert.equal(otherCount, 1);
    assert.deepEqual([...otherNames], ["RELIANCE"]);
  });

  it("needs the trade history for a same-day trade too, but only a tracked one, and asks for it once", () => {
    const sameDayOption = { ...NIFTY_ROW, buy_date: "10-11-2026", sell_date: "10-11-2026" };
    const sameDayStock = { quantity: 100, scrip_name: "RELIANCE 24 Nov 2026 CE 2500", trade_type: "OPT", buy_date: "12-11-2026", sell_date: "12-11-2026", buy_amount: 1000, sell_amount: 1200 };
    // The future's two dates and the option's one: a single list, so one call covers both.
    assert.deepEqual(datesNeedingFills([NIFTY_FUT_ROW, sameDayOption, sameDayStock, NIFTY_ROW]), ["2026-11-10", "2026-11-17", "2026-11-18"]);
    assert.deepEqual(datesNeedingFills([NIFTY_ROW]), []); // opened and closed on different days: nothing to order
    assert.deepEqual(datesNeedingFills([]), []);
  });

  it("still imports a future the history couldn't date, with no expiry", () => {
    const { groups, otherCount } = groupReportRows([NIFTY_FUT_ROW]);
    assert.equal(otherCount, 0);
    const [trade] = tradesFromGroups(groups, new Map());
    assert.equal(trade.expiry, null);
    assert.equal(trade.pnl, 22750);
  });

  it("tells two months' futures apart on a day the trader rolled", () => {
    const rollFills = [
      futureFill({ tradeId: "1", date: "2026-11-17", side: "SELL", expiry: "2026-12-29", price: 25575 }),
      futureFill({ tradeId: "2", date: "2026-11-17", side: "SELL", expiry: "2027-01-27", price: 25700 }),
      futureFill({ tradeId: "3", date: "2026-11-18", side: "BUY", expiry: "2026-12-29", price: 25400 }),
    ];
    assert.equal(withFutureExpiries([NIFTY_FUT_ROW], rollFills)[0].contract_expiry, "2026-12-29");
    // Bought and sold in two contracts with nothing to choose between them by price: no guess.
    const ambiguous = [
      futureFill({ tradeId: "1", date: "2026-11-17", side: "SELL", expiry: "2026-12-29" }),
      futureFill({ tradeId: "2", date: "2026-11-17", side: "SELL", expiry: "2027-01-27" }),
      futureFill({ tradeId: "3", date: "2026-11-18", side: "BUY", expiry: "2026-12-29", price: 1 }),
      futureFill({ tradeId: "4", date: "2026-11-18", side: "BUY", expiry: "2027-01-27", price: 2 }),
    ];
    assert.equal(withFutureExpiries([NIFTY_FUT_ROW], ambiguous)[0].contract_expiry, undefined);
  });

  it("dates a same-day future round trip from its own fills, not from the index's options", () => {
    const sameDay = { ...NIFTY_FUT_ROW, sell_date: "18-11-2026" };
    const { groups } = groupReportRows(withFutureExpiries([sameDay], NIFTY_FUT_FILLS.map((f) => ({ ...f, date: "2026-11-18" }))));
    const [[, group]] = [...groups];
    // A Nifty option filled earlier that day shares the symbol - it is not part of the future's trip.
    const optionFill = futureFill({ tradeId: "5", side: "SELL", optionType: "PE", strike: 25400, expiry: "2026-11-24" });
    assert.equal(firstSideOf(group, [optionFill]), null);
    assert.equal(firstSideOf(group, [optionFill, futureFill({ tradeId: "9", side: "SELL" }), futureFill({ tradeId: "8", side: "BUY" })]), "BUY");
    assert.equal(firstSideOf(group, [futureFill({ tradeId: "7", side: "SELL", expiry: "2027-01-27" })]), null);
  });
});

describe("MCX rows in the report", () => {
  it("imports a dated MCX future and leaves its strike and option type empty", () => {
    assert.deepEqual(parseScrip("CRUDEOIL 19 Nov 2026 FUT", "FUT"), {
      name: "CRUDEOIL",
      instrument: "CRUDEOIL",
      expiry: "2026-11-19",
      optionType: null,
      strike: null,
    });
  });

  it("imports an undated Natural Gas Mini future using the MCX fills and lot multiplier", () => {
    const row = {
      scrip_name: "NATGASMINI", trade_type: "FUT", quantity: 2,
      buy_date: "04-12-2026", buy_average: 320.2, buy_amount: 160100,
      sell_date: "04-12-2026", sell_average: 325.4, sell_amount: 162700,
    };
    const buy = futureFill({
      tradeId: "20", symbol: "NATGASMINI", date: "2026-12-04", expiry: "2026-12-28", quantity: 2, price: 320.2,
    });
    const sell = { ...buy, tradeId: "10", side: "SELL" as const, price: 325.4 };
    const fills = [buy, sell, { ...buy, tradeId: "1", optionType: "CE", strike: 320 }];

    assert.equal(isUndatedFutureRow(row), true);
    assert.deepEqual(datesNeedingFills([row]), ["2026-12-04", "2026-12-04"]);
    const { groups, otherCount, grossPnl } = groupReportRows(withFutureExpiries([row], fills));
    assert.equal(otherCount, 0);
    assert.equal(groups.size, 1);
    const [[key, group]] = groups;
    assert.equal(firstSideOf(group, fills), "SELL");
    assert.deepEqual(tradesFromGroups(groups, new Map([[key, "SELL"]])), [{
      key,
      instrument: "NATGASMINI",
      strike: null,
      optionType: null,
      expiry: "2026-12-28",
      side: "sell",
      entryDate: "2026-12-04",
      closingDate: "2026-12-04",
      quantity: 500,
      lots: 2,
      buyPrice: 320.2,
      sellPrice: 325.4,
      pnl: 2600,
    }]);
    assert.equal(grossPnl, 2600);
  });

  it("brings lots up to units - the indices already count units", () => {
    assert.equal(reportQuantityInUnits("CRUDEOIL", 2), 200);
    assert.equal(reportQuantityInUnits("CRUDEOILM", 2), 20);
    assert.equal(reportQuantityInUnits("GOLD", 1), 100);
    assert.equal(reportQuantityInUnits("NIFTY", 130), 130);
  });

  it("merges the real crude fills into one 2-lot trade at the 365.45 average", () => {
    const { groups, otherCount, grossPnl } = groupReportRows(CRUDE_ROWS);
    const [[key, group]] = [...groups];
    const firstSide = firstSideOf(group, CRUDE_FILLS);
    assert.equal(firstSide, "BUY"); // the two buys have the lower trade ids
    const [trade, ...rest] = tradesFromGroups(groups, new Map([[key, firstSide]] as [string, "BUY" | "SELL"][]));

    assert.equal(rest.length, 0);
    assert.equal(otherCount, 0);
    assert.equal(trade.instrument, "CRUDEOIL");
    assert.equal(trade.strike, 7800);
    assert.equal(trade.optionType, "CE");
    assert.equal(trade.expiry, "2026-11-17");
    assert.equal(trade.lots, 2);
    assert.equal(trade.quantity, 200);
    assert.equal(trade.buyPrice, 365.45);
    assert.equal(trade.sellPrice, 440);
    assert.equal(trade.side, "buy");
    assert.equal(trade.entryDate, "2026-11-12");
    assert.equal(trade.closingDate, "2026-11-12");
    // Exactly Upstox's own amounts, and exactly (sell - buy) x 100 x 2 lots from the stored prices.
    assert.equal(trade.pnl, 14910);
    assert.equal(grossPnl, 14910);
    assert.equal(Math.round((trade.sellPrice - trade.buyPrice) * 100 * trade.lots * 100) / 100, trade.pnl);
  });

  it("calls a same-day trade a sell when the history shows the sell filled first", () => {
    const sellFirst = [
      fill({ tradeId: "100", side: "SELL", quantity: 2 }),
      fill({ tradeId: "200", side: "BUY" }),
      fill({ tradeId: "201", side: "BUY" }),
    ];
    const { groups } = groupReportRows(CRUDE_ROWS);
    const [[key, group]] = [...groups];
    const [trade] = tradesFromGroups(groups, new Map([[key, firstSideOf(group, sellFirst) ?? "BUY"]]));
    assert.equal(trade.side, "sell");
  });

  it("falls back to buy when the history has nothing for the day", () => {
    const { groups } = groupReportRows(CRUDE_ROWS);
    const [[, group]] = [...groups];
    assert.equal(firstSideOf(group, []), null);
    assert.equal(tradesFromGroups(groups, new Map())[0].side, "buy");
  });

  it("matches a fill only to its own contract", () => {
    const { groups } = groupReportRows(CRUDE_ROWS);
    const [[, group]] = [...groups];
    assert.equal(firstSideOf(group, [fill({ strike: 7900, side: "SELL" })]), null);
    assert.equal(firstSideOf(group, [fill({ optionType: "PE", side: "SELL" })]), null);
    assert.equal(firstSideOf(group, [fill({ symbol: "GOLD", side: "SELL" })]), null);
    assert.equal(firstSideOf(group, [fill({ date: "2026-11-11", side: "SELL" })]), null);
  });

  it("sizes a mini contract in its own, smaller lot", () => {
    const [trade] = tradesFromGroups(
      groupReportRows([{ quantity: 3, scrip_name: "CRUDEOILM 17 Nov 2026 CE 7800", trade_type: "OPT", buy_date: "10-11-2026", sell_date: "11-11-2026", buy_amount: 3000, sell_amount: 3600 }]).groups,
      new Map(),
    );
    assert.equal(trade.lots, 3);
    assert.equal(trade.quantity, 30);
    assert.equal(trade.buyPrice, 100);
    assert.equal(trade.sellPrice, 120);
    assert.equal(trade.pnl, 600);
  });
});

describe("index rows keep working beside MCX ones", () => {
  it("leaves index quantities in units and works out their lots", () => {
    const [trade] = tradesFromGroups(groupReportRows([NIFTY_ROW]).groups, new Map());
    assert.equal(trade.instrument, "NIFTY");
    assert.equal(trade.lots, 2);
    assert.equal(trade.quantity, 130);
    assert.equal(trade.buyPrice, 100);
    assert.equal(trade.sellPrice, 120);
    assert.equal(trade.side, "buy");
    assert.equal(trade.entryDate, "2026-11-05");
    assert.equal(trade.closingDate, "2026-11-06");
  });

  it("reads a mixed F&O and MCX report: both become trades, the rest are counted, P&L covers every row", () => {
    const stockOption = { quantity: 500, scrip_name: "RELIANCE 24 Nov 2026 CE 1500", trade_type: "OPT", buy_date: "02-11-2026", sell_date: "03-11-2026", buy_amount: 5000, sell_amount: 4000 };
    const agri = { quantity: 1, scrip_name: "COTTON 27 Nov 2026 CE 50000", trade_type: "OPT", buy_date: "02-11-2026", sell_date: "03-11-2026", buy_amount: 20000, sell_amount: 21000 };
    const { groups, otherCount, otherNames, grossPnl } = groupReportRows([NIFTY_ROW, ...CRUDE_ROWS, stockOption, agri]);

    const trades = tradesFromGroups(groups, new Map());
    assert.deepEqual(trades.map((t) => t.instrument), ["NIFTY", "CRUDEOIL"]); // oldest entry first
    assert.equal(otherCount, 2);
    assert.deepEqual([...otherNames].sort(), ["COTTON", "RELIANCE"]);
    assert.equal(grossPnl, 2600 + 14910 - 1000 + 1000);
  });

  it("does not let one trade's dates merge into another's", () => {
    const later = { ...CRUDE_ROWS[0], buy_date: "13-11-2026", sell_date: "13-11-2026" };
    assert.equal(tradesFromGroups(groupReportRows([...CRUDE_ROWS, later]).groups, new Map()).length, 2);
  });
});

describe("MCX trade history", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  /** The rows exactly as Upstox sends them: an MCX fill leaves `symbol` empty and names the commodity in `scrip_name`. */
  const COM_API_ROWS = [
    { exchange: "MCX", segment: "COM", option_type: "CE", quantity: 1, amount: 36540, trade_id: "481572048", trade_date: "2026-11-12", transaction_type: "BUY", scrip_name: "CRUDEOIL", strike_price: "7800.0", expiry: "2026-11-17", price: 365.4, isin: "", symbol: "", instrument_token: "" },
    { exchange: "MCX", segment: "COM", option_type: "CE", quantity: 2, amount: 88000, trade_id: "482123715", trade_date: "2026-11-12", transaction_type: "SELL", scrip_name: "CRUDEOIL", strike_price: "7800.0", expiry: "2026-11-17", price: 440, isin: "", symbol: "", instrument_token: "" },
  ];

  function stubFetch(rows: unknown[]) {
    const urls: string[] = [];
    globalThis.fetch = (async (url: string | URL | Request) => {
      urls.push(String(url));
      return new Response(JSON.stringify({ status: "success", data: rows, metaData: { page: { total_records: rows.length } } }), { status: 200 });
    }) as typeof fetch;
    return urls;
  }

  it("takes the commodity from scrip_name when symbol is empty, so an MCX fill finds its contract", async () => {
    const urls = stubFetch(COM_API_ROWS);
    const result = await getHistoricalFills("token", "2026-11-12", "2026-11-13", "COM");
    assert.ok("fills" in result);
    assert.match(urls[0], /segment=COM/);
    assert.deepEqual(
      result.fills.map((f) => [f.symbol, f.side, f.strike, f.expiry, f.optionType]),
      [
        ["CRUDEOIL", "BUY", 7800, "2026-11-17", "CE"],
        ["CRUDEOIL", "SELL", 7800, "2026-11-17", "CE"],
      ],
    );
    const { groups } = groupReportRows(CRUDE_ROWS);
    assert.equal(firstSideOf([...groups.values()][0], result.fills), "BUY");
  });

  it("still prefers symbol for NSE and BSE fills", async () => {
    stubFetch([{ ...COM_API_ROWS[0], exchange: "NSE", segment: "FO", symbol: "NIFTY", scrip_name: "NIFTY 23400 PE 09 NOV 26" }]);
    const result = await getHistoricalFills("token", "2026-11-12", "2026-11-13");
    assert.ok("fills" in result);
    assert.equal(result.fills[0].symbol, "NIFTY");
  });
});

describe("report segments", () => {
  it("offers MCX in Reports and syncs it into the journal", () => {
    assert.ok((UPSTOX_PNL_SEGMENTS as readonly string[]).includes("COM"));
    assert.equal(UPSTOX_PNL_SEGMENT_LABELS.COM, "MCX");
    assert.deepEqual([...JOURNAL_PNL_SEGMENTS], ["FO", "COM"]);
  });

  it("adds charges line by line", () => {
    const fo = { ...ZERO_CHARGES, total: 100.1, brokerage: 40, gst: 18.1, stt: 30, stampDuty: 2, transactionAndSebi: 10 };
    // The real MCX charges for the crude trade above.
    const com = { ...ZERO_CHARGES, total: 196.64, brokerage: 60, gst: 22.95, stt: 44, stampDuty: 2.19, transactionAndSebi: 67.5 };
    const sum = addCharges(fo, com);
    assert.equal(sum.total, 296.74);
    assert.equal(sum.brokerage, 100);
    assert.equal(sum.stt, 74);
    assert.equal(sum.transactionAndSebi, 77.5);
    assert.deepEqual(addCharges(ZERO_CHARGES, com), com);
  });
});
