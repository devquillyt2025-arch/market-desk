/**
 * The app's pages, in one place (no icons, so it is plain logic): a desktop's top bar shows the first six and a phone's tab bar the
 * first four, and both put the rest under "More". This is the *default* list and order - navPrefs.ts lets each device hide pages and
 * reorder them. Dashboard, Commodities, Selling Strategy, Live Portfolio, Watchlist, and Heatmap start on the desktop bar.
 * Important Links and the other workflow tabs follow (Brokerage, Paper Trade, Analysis, Trade Entries, Reports, Payment), then
 * the reference utilities Notes and Logs. "More" sets them out in groups (NAV_GROUPS).
 */

export type NavPage = {
  href: string;
  label: string;
  /** What fits a slot of the phone's tab bar (five across), where the full name doesn't. */
  short?: string;
};

export const NAV_PAGES: readonly NavPage[] = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/commodities", label: "Commodities" },
  { href: "/strategies", label: "Selling Strategy", short: "Strategies" },
  { href: "/portfolio", label: "Live Portfolio", short: "Portfolio" },
  { href: "/watchlist", label: "Watchlist" },
  { href: "/heatmap", label: "Heatmap" },
  { href: "/links", label: "Important Links", short: "Links" },
  { href: "/", label: "Brokerage" },
  { href: "/paper-trade", label: "Paper Trade", short: "Paper" },
  { href: "/analysis", label: "Analysis" },
  { href: "/entries", label: "Trade Entries", short: "Entries" },
  { href: "/reports", label: "Reports" },
  { href: "/payment", label: "Payment" },
  { href: "/notes", label: "Notes" },
  { href: "/logs", label: "Logs" },
];

/** Pinned apart from the list - settings isn't a workflow tab, and is never hidden (it is how the list is edited). */
export const SETTINGS_PAGE: NavPage = { href: "/settings", label: "Settings" };

/** The headings "More" sets its pages out under, in this order. A group with nothing in it (every page on the bar, or hidden) is left out. */
export const NAV_GROUPS = ["Markets", "Trade", "Review", "Tools"] as const;
export type NavGroup = (typeof NAV_GROUPS)[number];

const GROUP_OF: Readonly<Record<string, NavGroup>> = {
  "/dashboard": "Markets",
  "/commodities": "Markets",
  "/strategies": "Trade",
  "/portfolio": "Markets",
  "/watchlist": "Markets",
  "/heatmap": "Markets",
  "/": "Trade",
  "/paper-trade": "Trade",
  "/analysis": "Trade",
  "/entries": "Review",
  "/reports": "Review",
  "/payment": "Review",
};

/** The group a page sits in under "More": the reference utilities (Links, Notes, Logs) and Settings are Tools. */
export function navGroup(href: string): NavGroup {
  return GROUP_OF[href] ?? "Tools";
}

const BY_HREF = new Map<string, NavPage>(NAV_PAGES.map((page) => [page.href, page]));

/** A page of the nav by its path, or undefined for one that isn't in it. */
export function navPage(href: string): NavPage | undefined {
  return BY_HREF.get(href);
}

/** How many pages a desktop's top bar holds, besides "More". */
export const TOP_BAR_SLOTS = 6;

/** How many pages the phone's tab bar holds, besides "More". */
export const TAB_BAR_SLOTS = 4;

/** A page as the tab bar labels it: the short name where there is one. */
export function tabBarPage(page: NavPage): NavPage {
  return { href: page.href, label: page.short ?? page.label };
}

/** The pages on a phone's tab bar until the device has chosen its own, in order; every other page is under "More". */
export const TAB_BAR: readonly NavPage[] = ["/portfolio", "/watchlist", "/heatmap", "/reports"].map((href) => tabBarPage(BY_HREF.get(href)!));

/** Whether `pathname` is on the page `href` - the home page by exact match, any other also for its sub-pages. */
export function isOnPage(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** What the phone's top bar calls the page: the nav's own name for it, Settings included - hidden pages too. */
export function pageTitle(pathname: string): string {
  const page = [...NAV_PAGES, SETTINGS_PAGE].find((p) => isOnPage(pathname, p.href));
  return page?.label ?? "MarketDesk";
}

/** The pages "More" lists until the device has chosen its own: all but the ones on the tab bar. */
export function morePages(): NavPage[] {
  const onBar = new Set(TAB_BAR.map((t) => t.href));
  return NAV_PAGES.filter((p) => !onBar.has(p.href));
}
