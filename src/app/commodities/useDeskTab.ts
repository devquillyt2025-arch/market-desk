/**
 * Which view the Commodities page shows: the contracts, the natural gas desk or the trade plan. It lives in the address
 * (`#natural-gas`, `#planner`). Shared links can use `?desk=natural-gas` or `?desk=planner`
 * so the choice survives a PIN redirect, which cannot read the fragment.
 */

import { useCallback, useSyncExternalStore } from "react";

export type DeskTab = "contracts" | "natural-gas" | "planner";

const HASH: Record<Exclude<DeskTab, "contracts">, string> = { "natural-gas": "#natural-gas", planner: "#planner" };
const CHANGED = "marketdesk:desk-tab";

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  window.addEventListener("popstate", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

function sharedDesk(search: URLSearchParams): Exclude<DeskTab, "contracts"> | null {
  const desk = search.get("desk");
  return desk === "natural-gas" || desk === "planner" ? desk : null;
}

function read(): DeskTab {
  if (window.location.hash === HASH["natural-gas"]) return "natural-gas";
  if (window.location.hash === HASH.planner) return "planner";
  return sharedDesk(new URLSearchParams(window.location.search)) ?? "contracts";
}
const readOnServer = (): DeskTab => "contracts";

export function useDeskTab(): [DeskTab, (tab: DeskTab) => void] {
  const tab = useSyncExternalStore(subscribe, read, readOnServer);
  const select = useCallback((next: DeskTab) => {
    // replaceState, not a new history entry: switching a tab shouldn't make Back step through them. Next.js folds it into its router.
    const url = new URL(window.location.href);
    if (sharedDesk(url.searchParams)) url.searchParams.delete("desk");
    url.hash = next === "contracts" ? "" : HASH[next];
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    window.dispatchEvent(new Event(CHANGED));
  }, []);
  return [tab, select];
}
