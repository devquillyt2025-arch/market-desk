"use client";

import { CheckIcon, PencilIcon, PlusIcon } from "@/components/icons";

type LinksHeroProps = {
  /** Null while the first load is still in flight. */
  linkCount: number | null;
  groupCount: number | null;
  editMode: boolean;
  onToggleEdit: () => void;
  onAdd: () => void;
};

export function LinksHero({ linkCount, groupCount, editMode, onToggleEdit, onAdd }: LinksHeroProps) {
  return (
    <section aria-labelledby="links-heading" className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-3 py-2 sm:px-4">
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-0.5">
        <h1 id="links-heading" className="text-xl font-semibold tracking-tight sm:text-2xl">
          Important Links
        </h1>
        {linkCount !== null && groupCount !== null && (
          <p className="text-xs tabular-nums text-muted-foreground">
            {linkCount} {linkCount === 1 ? "link" : "links"} · {groupCount} {groupCount === 1 ? "group" : "groups"}
          </p>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={onToggleEdit}
          aria-pressed={editMode}
          aria-label={editMode ? "Done editing links" : "Edit links"}
          title={editMode ? "Done editing links" : "Edit links"}
          className={`flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-[background-color,color,border-color,transform] active:scale-95 sm:min-h-9 ${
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
          aria-haspopup="dialog"
          aria-label="Add link"
          title="Add link"
          className="flex min-h-11 items-center gap-2 rounded-lg bg-accent-solid px-3 text-sm font-semibold text-accent-foreground transition-[filter,transform] hover:brightness-110 active:scale-95 sm:min-h-9"
        >
          <PlusIcon className="size-4" />
          <span className="hidden sm:inline">Add link</span>
        </button>
      </div>
    </section>
  );
}
