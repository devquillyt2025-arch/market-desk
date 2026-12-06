"use client";

import { useSyncExternalStore } from "react";

import { contractId, DEFAULT_SETTINGS, DEFAULT_RULES, validInstrument, type Fill, type Settings } from "@/lib/sellingStrategy/types";
import { validPaperFill } from "@/lib/sellingStrategy/paper";

const KEY = "marketdesk.selling-strategy.v1";
const CHANGE = "marketdesk:selling-strategy";
export type PortfolioMark = { time: number; booked: number; running: number; net: number; call: number; put: number };
type Stored = { settings: Settings; paper: Fill[]; peaks: { key: string; peak: number }[]; timelines: { key: string; marks: PortfolioMark[] }[] };
const initial: Stored = { settings: DEFAULT_SETTINGS, paper: [], peaks: [], timelines: [] };
let cachedRaw: string | null = null;
let cached = initial;

function snapshot() {
  let raw: string | null;
  try { raw = localStorage.getItem(KEY); } catch { return initial; }
  if (raw === cachedRaw) return cached;
  cachedRaw = raw;
  try {
    const data = JSON.parse(raw ?? "{}") as Partial<Stored>;
    const instrument = validInstrument(data.settings?.instrument) ? data.settings.instrument : initial.settings.instrument;
    const rules = { ...DEFAULT_RULES };
    for (const key of Object.keys(rules) as (keyof typeof rules)[]) {
      const value = data.settings?.rules?.[key];
      if (typeof value === "number" && Number.isFinite(value) && value >= 0) rules[key] = value;
    }
    const paper = Array.isArray(data.paper) ? data.paper.filter(validPaperFill) : [];
    const peaks = Array.isArray(data.peaks) ? data.peaks.filter(p => p && typeof p.key === "string" && Number.isFinite(p.peak)) : [];
    const timelines = Array.isArray(data.timelines) ? data.timelines.filter(t => t && typeof t.key === "string" && Array.isArray(t.marks))
      .slice(-4).map(t => ({ key: t.key, marks: t.marks.filter(m => m && [m.time, m.booked, m.running, m.net, m.call, m.put].every(Number.isFinite)).slice(-500) })) : [];
    cached = { settings: { instrument, mode: data.settings?.mode === "paper" ? "paper" : "advisory", rules }, paper, peaks, timelines };
  } catch {
    cached = initial;
  }
  return cached;
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE, onChange);
  };
}

function write(state: Stored) {
  localStorage.setItem(KEY, JSON.stringify(state));
  window.dispatchEvent(new Event(CHANGE));
}

export function setStrategySettings(settings: Settings) {
  write({ ...snapshot(), settings });
}

export function trackPortfolioMark(key: string, mark: PortfolioMark) {
  const state = snapshot();
  const previous = state.peaks.find(p => p.key === key);
  const marks = state.timelines.find(t => t.key === key)?.marks ?? [];
  const append = !marks.length || mark.time - marks.at(-1)!.time >= 60_000;
  if (!append && previous && previous.peak >= mark.net) return;
  write({ ...state, peaks: [...state.peaks.filter(p => p.key !== key).slice(-15), { key, peak: Math.max(previous?.peak ?? 0, mark.net) }],
    timelines: append ? [...state.timelines.filter(t => t.key !== key).slice(-3), { key, marks: [...marks.slice(-499), mark] }] : state.timelines });
}

export async function recordPaperFill(fill: Fill, expectedQuantity: number, expectedOrders: number): Promise<boolean> {
  const commit = () => {
    const state = snapshot();
    const quantity = state.paper.reduce((n, row) => contractId(row) === contractId(fill) ? n + (row.side === "buy" ? row.units : -row.units) : n, 0);
    if (state.settings.mode !== "paper" || state.paper.length !== expectedOrders || quantity !== expectedQuantity || state.paper.some(row => row.id === fill.id)) return false;
    write({ ...state, paper: [...state.paper, fill] });
    return true;
  };
  // Lock around the read, validation and write for multiple tabs on the same origin.
  return navigator.locks ? navigator.locks.request(KEY, commit) : commit();
}

export function useStrategyStorage() {
  return useSyncExternalStore(subscribe, snapshot, () => initial);
}
