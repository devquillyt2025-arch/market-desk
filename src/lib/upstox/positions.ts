import { round2 } from "@/lib/calculateTrade";

import { num } from "@/lib/upstox/api";
import type { PositionContract } from "@/lib/upstox/contracts";
import { MCX_KEY_PREFIX } from "@/lib/upstox/mcx";
import type { UpstoxPositionsSuccess } from "@/lib/upstox/types";

type OpenSide = { units: number; pricedUnits: number; value: number };

type Totals = {
  contract: PositionContract;
  unitsPerQuantity: number;
  overnightBuyQty: number;
  overnightSellQty: number;
  overnightBuyValue: number;
  overnightSellValue: number;
  dayBuyQty: number;
  daySellQty: number;
  dayBuyValue: number;
  daySellValue: number;
  openBuy: OpenSide;
  openSell: OpenSide;
  lastPrice: number | null;
  closePrice: number | null;
};

function positivePrice(value: unknown): number | null {
  const price = num(value);
  return price > 0 ? price : null;
}

/** Converts quantities to units and merges delivery and intraday products by contract. */
export function normalizeUpstoxPositions(
  rows: readonly Record<string, unknown>[],
  contractFor: (key: string) => PositionContract | undefined,
): UpstoxPositionsSuccess {
  const totalsByKey = new Map<string, Totals>();
  let otherCount = 0;

  for (const row of rows) {
    const key = row.instrument_token;
    const contract = typeof key === "string" ? contractFor(key) : undefined;
    if (typeof key !== "string" || !contract) {
      otherCount++;
      continue;
    }

    const mcx = key.startsWith(MCX_KEY_PREFIX);
    const unit = mcx ? positivePrice(row.multiplier) ?? contract.lotSize : 1;
    const totals = totalsByKey.get(key) ?? {
      contract,
      unitsPerQuantity: unit,
      overnightBuyQty: 0,
      overnightSellQty: 0,
      overnightBuyValue: 0,
      overnightSellValue: 0,
      dayBuyQty: 0,
      daySellQty: 0,
      dayBuyValue: 0,
      daySellValue: 0,
      openBuy: { units: 0, pricedUnits: 0, value: 0 },
      openSell: { units: 0, pricedUnits: 0, value: 0 },
      lastPrice: null,
      closePrice: null,
    };
    const overnightBuyQty = num(row.overnight_buy_quantity) * unit;
    const overnightSellQty = num(row.overnight_sell_quantity) * unit;
    const dayBuyQty = num(row.day_buy_quantity) * unit;
    const daySellQty = num(row.day_sell_quantity) * unit;
    totals.overnightBuyQty += overnightBuyQty;
    totals.overnightSellQty += overnightSellQty;
    totals.dayBuyQty += dayBuyQty;
    totals.daySellQty += daySellQty;
    // MCX carry amounts sum price per lot. Today's values already include the lot multiplier.
    totals.overnightBuyValue += num(row.overnight_buy_amount) * unit;
    totals.overnightSellValue += num(row.overnight_sell_amount) * unit;
    totals.dayBuyValue += num(row.day_buy_value);
    totals.daySellValue += num(row.day_sell_value);
    totals.lastPrice = positivePrice(row.last_price) ?? totals.lastPrice;
    totals.closePrice = positivePrice(row.close_price) ?? totals.closePrice;

    const netQty = overnightBuyQty + dayBuyQty - overnightSellQty - daySellQty;
    if (mcx && netQty !== 0) {
      const side = netQty > 0 ? totals.openBuy : totals.openSell;
      const openUnits = Math.abs(netQty);
      const brokerAverage = positivePrice(row.average_price);
      side.units += openUnits;
      if (brokerAverage !== null) {
        side.pricedUnits += openUnits;
        side.value += brokerAverage * openUnits;
      }
    }
    totalsByKey.set(key, totals);
  }

  const positions = [...totalsByKey].map(([instrumentKey, t]) => {
    const buyQuantity = t.overnightBuyQty + t.dayBuyQty;
    const sellQuantity = t.overnightSellQty + t.daySellQty;
    const buyValue = t.overnightBuyValue + t.dayBuyValue;
    const sellValue = t.overnightSellValue + t.daySellValue;
    const quantity = buyQuantity - sellQuantity;
    const side = quantity > 0 ? t.openBuy : t.openSell;
    const brokerAverage = quantity !== 0 && side.units > 0 && side.pricedUnits === side.units ? side.value / side.units : null;
    const turnoverAverage = quantity > 0 ? buyValue / buyQuantity : quantity < 0 ? sellValue / sellQuantity : 0;
    const averagePrice = brokerAverage ?? positivePrice(turnoverAverage);
    return {
      instrumentKey,
      ...t.contract,
      lotSize: t.unitsPerQuantity > 1 ? t.unitsPerQuantity : t.contract.lotSize,
      quantity,
      overnightQuantity: t.overnightBuyQty - t.overnightSellQty,
      averagePrice: averagePrice === null ? null : round2(averagePrice),
      averagePriceFromBroker: brokerAverage !== null,
      buyQuantity,
      buyValue: round2(buyValue),
      sellQuantity,
      sellValue: round2(sellValue),
      dayBuyQuantity: t.dayBuyQty,
      dayBuyValue: round2(t.dayBuyValue),
      daySellQuantity: t.daySellQty,
      daySellValue: round2(t.daySellValue),
      lastPrice: t.lastPrice,
      closePrice: t.closePrice,
      openedOn: null,
    };
  });

  return { positions, otherCount };
}
