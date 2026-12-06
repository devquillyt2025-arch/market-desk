"use client";

import { commodityName, commodityUnit } from "@/lib/mcxCommodities";
import type { CommodityInstrument } from "@/lib/types";
import { moveDirection, type WatchQuote } from "@/lib/watchlist";

import DeskDialog from "./DeskDialog";
import styles from "./deskDialog.module.css";
import { ChangePill, CommodityDetails, DayRange, GlyphTile, MoveText, PriceFigure } from "./parts";
import Sparkline from "./Sparkline";
import { usePriceFlash } from "./usePriceFlash";

type Props = {
  symbol: CommodityInstrument;
  /** The contract's current quote - the pop-up stays live, so this changes while it is open. */
  quote: WatchQuote;
  /** The day's prices so far, oldest first - the trace. */
  spark: readonly number[];
  /** Whether a change in price is a live tick worth flashing. */
  live: boolean;
  onClose: () => void;
};

/**
 * One contract in a pop-up: the price and its move up top, then where it sits in the day, then the facts a trader sizes a
 * trade by - the open, yesterday's close, volume, and the lot (what it is, what it is worth, and what a ₹1 move does to it).
 * A bottom sheet on a phone, a centred card on a wider screen (the shared Modal).
 */
export default function CommodityDetailModal({ symbol, quote, spark, live, onClose }: Props) {
  const direction = moveDirection(quote.changePct);
  const flash = usePriceFlash(quote.price, live);
  const unit = commodityUnit(symbol);

  return (
    <DeskDialog
      title={commodityName(symbol)}
      icon={<GlyphTile symbol={symbol} size="sm" />}
      detail={quote.contract?.label ?? symbol}
      naturalGas={symbol === "NATURALGAS" || symbol === "NATGASMINI"}
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className={`${styles.well} p-3 sm:p-4`}>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="mb-1.5 text-xs font-medium text-muted-foreground">Last traded price</p>
              <PriceFigure price={quote.price} flash={flash} className="text-3xl leading-none tracking-tight sm:text-4xl" />
              <p className="mt-2 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                {quote.change !== null ? (
                  <>
                    <MoveText quote={quote} />
                    <span>today</span>
                  </>
                ) : (
                  <span>Move shows once it has traded</span>
                )}
                {unit && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{unit}</span>
                  </>
                )}
              </p>
            </div>
            <div className="flex flex-col items-end gap-2">
              <ChangePill quote={quote} />
              <Sparkline prices={spark} direction={direction} className="h-10 w-20 sm:w-28" />
            </div>
          </div>
          <div className="mt-4 border-t border-border pt-3">
            <DayRange quote={quote} />
          </div>
        </div>
        <section className={`${styles.well} p-3 sm:p-4`}>
          <h3 className="mb-3 text-sm font-semibold">Contract specifications</h3>
          <CommodityDetails symbol={symbol} quote={quote} />
        </section>
      </div>
    </DeskDialog>
  );
}
