import type { ReactNode } from "react";

import { FlameIcon, TargetIcon } from "@/components/icons";

export function DeskHeader({ kind, detail, controls }: { kind: "gas" | "plan"; detail: ReactNode; controls?: ReactNode }) {
  const gas = kind === "gas";
  const Icon = gas ? FlameIcon : TargetIcon;
  return (
    <header className={"flex flex-wrap justify-between " + (gas ? "items-center gap-x-4 gap-y-2.5" : "items-end gap-x-8 gap-y-4")}>
      <div className={"flex min-w-0 items-center " + (gas ? "gap-2.5" : "gap-3.5")}>
        <span className={"grid shrink-0 place-items-center border border-accent/25 bg-accent/10 text-accent " + (gas ? "size-9 rounded-xl" : "size-12 rounded-2xl sm:size-14")}>
          <Icon className={gas ? "size-4.5" : "size-6"} />
        </span>
        <div className="min-w-0">
          <h2 className={"leading-tight font-semibold " + (gas ? "text-xl tracking-tight sm:text-2xl" : "text-[1.75rem] tracking-[-0.045em] sm:text-4xl")}>{gas ? "Natural gas" : "Trade plan"}</h2>
          <div className={"flex flex-wrap items-center gap-y-1 text-muted-foreground " + (gas ? "mt-0.5 gap-x-2 text-xs" : "mt-1 gap-x-2.5 text-sm")}>{detail}</div>
        </div>
      </div>
      {controls && <div className="flex min-w-0 flex-wrap items-end gap-2.5">{controls}</div>}
    </header>
  );
}

export function DeskStatus({ tone, children }: { tone: "live" | "quiet" | "warn"; children: ReactNode }) {
  const dot = tone === "live" ? "bg-profit" : tone === "warn" ? "bg-warning" : "bg-muted-foreground";
  return (
    <span className="inline-flex min-w-0 items-center gap-2 rounded-full border border-border bg-background/70 px-2.5 py-1 text-xs font-medium text-foreground">
      <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${dot}`} />
      {children}
    </span>
  );
}
