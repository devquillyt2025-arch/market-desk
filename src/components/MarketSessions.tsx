"use client";

import { useMemo } from "react";

import { useMcxClock } from "@/app/commodities/useMcxClock";
import { sessionsAt } from "@/lib/dashboardBrief";

/**
 * NSE, MCX and NYSE at a glance: a filled green dot while the exchange trades, a hollow one while it is shut. The minute it next
 * opens or closes is in the tooltip. Nothing is drawn until the page has a clock (the server has none), so it never claims a session.
 */
export default function MarketSessions({ className = "" }: { className?: string }) {
  const clock = useMcxClock();
  const sessions = useMemo(() => (clock === 0 ? null : sessionsAt(clock)), [clock]);
  if (!sessions) return null;

  return (
    <ul aria-label="Market sessions" className={`items-center gap-3 text-[11px] font-semibold tracking-wide text-muted-foreground ${className}`}>
      {sessions.map((s) => (
        <li key={s.id} title={`${s.id} ${s.open ? "open, closes" : "shut, opens"} ${s.clock} IST`} className="flex items-center gap-1.5">
          {s.open ? (
            <span role="img" aria-label="open" className="size-2 rounded-full bg-profit" />
          ) : (
            <span role="img" aria-label="shut" className="size-2 rounded-full border-[1.5px] border-muted-foreground/70" />
          )}
          <span className={s.open ? "text-foreground" : ""}>{s.id}</span>
        </li>
      ))}
    </ul>
  );
}
