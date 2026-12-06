"use client";

import type { ReactNode } from "react";

import { CheckIcon, PencilIcon, PlusIcon } from "@/components/icons";
import type { WatchTab } from "@/lib/watchlist";

type WatchlistHeroProps = {
  /** Which part of the page is showing: the Edit and Add buttons belong to the saved list, so the global prices and indices don't get them. */
  tab: WatchTab;
  /** The list can't be changed yet (its table doesn't exist). */
  readOnly: boolean;
  editMode: boolean;
  onToggleEdit: () => void;
  onAdd: () => void;
  /** Market status, update time and refresh control. */
  children?: ReactNode;
};

export function WatchlistHero({ tab, readOnly, editMode, onToggleEdit, onAdd, children }: WatchlistHeroProps) {
  const isIndia = tab === "india";

  return (
    <section aria-labelledby="watchlist-heading" className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-border bg-card px-3 py-2 sm:px-4">
      <div className={`flex items-center justify-between gap-3 ${isIndia ? "w-full" : "shrink-0"}`}>
        <h1 id="watchlist-heading" className="text-xl font-semibold tracking-tight sm:text-2xl">
          Watchlist
        </h1>

        {isIndia && (
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onToggleEdit}
              disabled={readOnly}
              aria-pressed={editMode}
              aria-label={editMode ? "Done editing" : "Edit the list"}
              title={editMode ? "Done editing" : "Edit the list"}
              className={`flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-[background-color,color,border-color,transform] active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9 ${
                editMode
                  ? "border-foreground bg-foreground text-background hover:opacity-90"
                  : "border-border bg-background/60 text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              {editMode ? <CheckIcon className="size-4" /> : <PencilIcon className="size-4" />}
              <span className="hidden sm:inline">{editMode ? "Done" : "Edit"}</span>
            </button>
            <button
              type="button"
              onClick={onAdd}
              disabled={readOnly}
              aria-haspopup="dialog"
              aria-label="Add an instrument"
              title="Add an instrument"
              className="flex min-h-11 items-center gap-2 rounded-lg bg-accent-solid px-3 text-sm font-semibold text-accent-foreground transition-[filter,transform] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 active:scale-95 sm:min-h-9"
            >
              <PlusIcon className="size-4" />
              <span className="hidden sm:inline">Add</span>
            </button>
          </div>
        )}
      </div>

      {children && <div className={isIndia ? "w-full border-t border-border/70 pt-1" : "min-w-0 flex-[1_1_23rem]"}>{children}</div>}
    </section>
  );
}
