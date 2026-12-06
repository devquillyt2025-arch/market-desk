"use client";

/**
 * Natural Gas and Trade Plan use the same saved contract choice.
 */

import { AnimatePresence } from "framer-motion";
import { useState, type ReactNode } from "react";

import { CalendarIcon, CheckIcon, ChevronDownIcon } from "@/components/icons";
import { contractMonthLabel } from "@/lib/mcxCommodities";
import { parseContractPref, type ContractPref, type NatgasFuture } from "@/lib/natgasContract";

import DeskDialog from "./DeskDialog";

const expiryFormat = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

function ContractOption({ label, detail, selected, onSelect }: { label: string; detail: ReactNode; selected: boolean; onSelect: () => void }) {
  return (
    <li>
      <button
        type="button"
        aria-current={selected || undefined}
        onClick={onSelect}
        className={`flex min-h-13 w-full cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${selected ? "border-accent/45 bg-accent/10" : "border-border bg-background/60 hover:border-accent/40 hover:bg-muted"}`}
      >
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">{label}</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">{detail}</span>
        </span>
        {selected && <CheckIcon className="size-4 shrink-0 text-accent" />}
      </button>
    </li>
  );
}

export default function ContractSelect({ id, contracts, value, onChange, hint }: { id: string; contracts: readonly NatgasFuture[]; value: string; onChange: (next: ContractPref) => void; hint?: string }) {
  const [open, setOpen] = useState(false);
  const selected = contracts.find((item) => item.key === value);
  const current = value === "auto" ? "Most active (auto)" : selected ? contractMonthLabel(selected.expiry) : "Choose expiry";

  function choose(next: string) {
    const preference = parseContractPref(next);
    if (preference === null) return;
    onChange(preference);
    setOpen(false);
  }

  return (
    <div className="grid min-w-0 gap-1">
      <label id={`${id}-label`} htmlFor={id} className="shrink-0 text-xs font-medium text-muted-foreground">
        MCX contract
      </label>
      <button
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-labelledby={`${id}-label ${id}-value`}
        title={hint}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onClick={() => setOpen(true)}
        className="flex min-h-11 w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-1.5 text-sm font-semibold outline-none transition-colors hover:border-border-strong focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        <span id={`${id}-value`}>{current}</span>
        <ChevronDownIcon className="size-3.5 shrink-0 opacity-75" />
      </button>
      {hint && (
        <span id={`${id}-hint`} className="sr-only">
          {hint}
        </span>
      )}
      <AnimatePresence>
        {open && (
          <DeskDialog title="MCX contract" icon={<CalendarIcon className="size-5" />} detail="Natural Gas futures" naturalGas onClose={() => setOpen(false)}>
            <ul className="space-y-2">
              <ContractOption label="Most active (auto)" detail="Selects by trading volume" selected={value === "auto"} onSelect={() => choose("auto")} />
              {contracts.map(({ key, expiry }) => (
                <ContractOption
                  key={key}
                  label={contractMonthLabel(expiry)}
                  detail={<>Expires <time dateTime={expiry}>{expiryFormat.format(new Date(`${expiry}T00:00:00Z`))}</time></>}
                  selected={value === key}
                  onSelect={() => choose(key)}
                />
              ))}
            </ul>
          </DeskDialog>
        )}
      </AnimatePresence>
    </div>
  );
}
