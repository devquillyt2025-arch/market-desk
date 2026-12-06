import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isOnPage, morePages, NAV_GROUPS, NAV_PAGES, navGroup, pageTitle, SETTINGS_PAGE, TAB_BAR, TOP_BAR_SLOTS } from "@/lib/navPages";

describe("which page is open", () => {
  it("matches the home page only exactly - every path starts with a slash", () => {
    assert.equal(isOnPage("/", "/"), true);
    assert.equal(isOnPage("/reports", "/"), false);
  });

  it("matches a page and its sub-pages, but not a page that merely starts with the same letters", () => {
    assert.equal(isOnPage("/reports", "/reports"), true);
    assert.equal(isOnPage("/reports/2026", "/reports"), true);
    assert.equal(isOnPage("/reports-old", "/reports"), false);
    assert.equal(isOnPage("/paper-trade", "/payment"), false);
  });
});

describe("the phone's top bar and tab bar", () => {
  it("names each page as the nav does, and an unknown one as the app", () => {
    assert.equal(pageTitle("/portfolio"), "Live Portfolio");
    assert.equal(pageTitle("/"), "Brokerage");
    assert.equal(pageTitle("/settings"), SETTINGS_PAGE.label);
    assert.equal(pageTitle("/entries"), "Trade Entries");
    assert.equal(pageTitle("/strategies"), "Selling Strategy");
    assert.equal(pageTitle("/nowhere"), "MarketDesk");
  });

  it("puts four pages on the bar, each a real page, leaving the fifth slot to More", () => {
    assert.equal(TAB_BAR.length, 4);
    for (const tab of TAB_BAR) assert.ok(NAV_PAGES.some((p) => p.href === tab.href), tab.href);
  });

  it("lists everything else under More - every page is reachable, none twice", () => {
    const more = morePages().map((p) => p.href);
    const onBar = TAB_BAR.map((t) => t.href);
    assert.equal(more.length + onBar.length, NAV_PAGES.length);
    assert.equal(new Set([...more, ...onBar]).size, NAV_PAGES.length);
    assert.ok(more.includes("/entries") && more.includes("/notes") && more.includes("/"));
  });

  it("includes Strategies next to Commodities on the desktop's top bar", () => {
    assert.equal(TOP_BAR_SLOTS, 6);
    assert.deepEqual(NAV_PAGES.slice(0, TOP_BAR_SLOTS).map((p) => p.href), ["/dashboard", "/commodities", "/strategies", "/portfolio", "/watchlist", "/heatmap"]);
  });

  it("puts every page in one of the groups More sets out, and Settings with the tools", () => {
    for (const page of NAV_PAGES) assert.ok(NAV_GROUPS.includes(navGroup(page.href)), page.href);
    assert.equal(navGroup("/settings"), "Tools");
    assert.deepEqual(NAV_PAGES.filter((p) => navGroup(p.href) === "Tools").map((p) => p.href), ["/links", "/notes", "/logs"]);
  });
});
