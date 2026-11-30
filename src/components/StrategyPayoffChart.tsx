"use client";

/**
 * Payoff chart for the Analysis tab — hand-drawn SVG rather than Recharts,
 * because the look needs things a chart lib makes awkward: one curve that
 * switches colour at the zero line, tinted profit/loss regions, ±1/2σ bands,
 * breakeven marks and a movable "target" marker.
 *
 * It is drawn at the pixel size of its box (measured, like the averaging chart), not scaled from a fixed viewBox: a
 * scaled drawing grows as tall as it is wide, so on a wide window it filled the screen and its labels grew with it.
 * The height follows the width but stops at 380px (payoffChartHeight), so the chart always fits on one screen and the
 * type stays 11px.
 */

import { useEffect, useId, useMemo, useRef, useState, type PointerEvent } from "react";

import { formatCompactINR } from "@/lib/format";
import type { CurvePoint } from "@/lib/calculateStrategy";
import { curveBreakevens, niceTicks, payoffChartHeight } from "@/lib/payoffChart";

const M = { l: 52, r: 14, t: 36, b: 26 };
/** Used for the box's height until it has been measured, so nothing jumps when the real width arrives. */
const FALLBACK_W = 720;

type Props = {
  points: CurvePoint[];
  spot: number;
  targetSpot: number;
  /** One-sigma move to expiry as a fraction of spot; 0 hides the bands. */
  sdPct: number;
  /** P&L at the target spot on the target date. */
  targetPnl: number;
  showTarget: boolean;
};

export default function StrategyPayoffChart({ points, spot, targetSpot, sdPct, targetPnl, showTarget }: Props) {
  const uid = useId().replace(/:/g, "");
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const W = width || FALLBACK_W;
  const H = payoffChartHeight(W);

  const geo = useMemo(() => {
    const xMin = points[0].spot;
    const xMax = points[points.length - 1].spot;
    let yMin = 0;
    let yMax = 0;
    for (const p of points) {
      yMin = Math.min(yMin, p.expiry, p.target);
      yMax = Math.max(yMax, p.expiry, p.target);
    }
    const pad = (yMax - yMin || 1) * 0.1;
    yMin -= pad;
    yMax += pad;
    const x = (v: number) => M.l + ((v - xMin) / (xMax - xMin)) * (W - M.l - M.r);
    const y = (v: number) => M.t + ((yMax - v) / (yMax - yMin)) * (H - M.t - M.b);
    const line = (key: "expiry" | "target") =>
      points.map((p, i) => `${i ? "L" : "M"}${x(p.spot).toFixed(1)},${y(p[key]).toFixed(1)}`).join("");
    const expiryLine = line("expiry");
    const area = `${expiryLine}L${x(xMax).toFixed(1)},${y(0).toFixed(1)}L${x(xMin).toFixed(1)},${y(0).toFixed(1)}Z`;
    return {
      xMin,
      xMax,
      yMin,
      yMax,
      x,
      y,
      expiryLine,
      area,
      targetLine: line("target"),
      xTicks: niceTicks(xMin, xMax, Math.min(9, Math.max(3, Math.floor(W / 150)))),
      yTicks: niceTicks(yMin, yMax, H > 300 ? 6 : 4),
      breakevens: curveBreakevens(points).slice(0, 3),
    };
  }, [points, W, H]);

  const { x, y } = geo;
  const zeroY = y(0);
  const plotBottom = H - M.b;
  const inRange = (v: number) => v >= geo.xMin && v <= geo.xMax;

  function handleMove(e: PointerEvent<SVGRectElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = (e.clientX - rect.left) / rect.width;
    setHover(geo.xMin + frac * (geo.xMax - geo.xMin));
  }

  const hoverPoint = useMemo(() => {
    if (hover === null) return null;
    let best = points[0];
    for (const p of points) if (Math.abs(p.spot - hover) < Math.abs(best.spot - hover)) best = p;
    return best;
  }, [hover, points]);

  const sdBands =
    sdPct > 0
      ? [
          { v: spot * (1 - 2 * sdPct), label: "−2σ" },
          { v: spot * (1 - sdPct), label: "−1σ" },
          { v: spot * (1 + sdPct), label: "+1σ" },
          { v: spot * (1 + 2 * sdPct), label: "+2σ" },
        ].filter((b) => inRange(b.v))
      : [];

  // The spot label is a pill centred on the spot line, kept inside the plot at either edge.
  const spotText = `Spot ${spot.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  const spotPillW = spotText.length * 6.4 + 16;
  const spotPillX = Math.min(Math.max(x(spot) - spotPillW / 2, M.l), W - M.r - spotPillW);

  const tooltipLeft = hoverPoint ? Math.min(Math.max(x(hoverPoint.spot), 84), W - 84) : 0;

  return (
    <div ref={wrap} className="relative w-full" style={{ height: H }}>
      {width > 0 && (
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block select-none" role="img" aria-label="Strategy payoff chart">
          <defs>
            <clipPath id={`${uid}-above`}>
              <rect x={0} y={0} width={W} height={Math.max(zeroY, 0)} />
            </clipPath>
            <clipPath id={`${uid}-below`}>
              <rect x={0} y={Math.max(zeroY, 0)} width={W} height={H} />
            </clipPath>
            {/* Fades toward the zero line, so the tint reads as depth, not as a flat block. */}
            <linearGradient id={`${uid}-gain`} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={M.t} y2={Math.max(zeroY, M.t + 1)}>
              <stop offset="0" style={{ stopColor: "var(--profit)", stopOpacity: 0.3 }} />
              <stop offset="1" style={{ stopColor: "var(--profit)", stopOpacity: 0.03 }} />
            </linearGradient>
            <linearGradient id={`${uid}-pain`} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={Math.min(zeroY, plotBottom - 1)} y2={plotBottom}>
              <stop offset="0" style={{ stopColor: "var(--loss)", stopOpacity: 0.04 }} />
              <stop offset="1" style={{ stopColor: "var(--loss)", stopOpacity: 0.34 }} />
            </linearGradient>
          </defs>

          {/* ±1/2σ bands */}
          {sdBands.length === 4 && (
            <>
              <rect x={x(sdBands[0].v)} y={M.t} width={x(sdBands[3].v) - x(sdBands[0].v)} height={plotBottom - M.t} className="fill-muted-foreground/5" />
              <rect x={x(sdBands[1].v)} y={M.t} width={x(sdBands[2].v) - x(sdBands[1].v)} height={plotBottom - M.t} className="fill-muted-foreground/5" />
            </>
          )}
          {sdBands.map((b) => (
            <g key={b.label}>
              <line x1={x(b.v)} x2={x(b.v)} y1={M.t} y2={plotBottom} className="stroke-border" strokeDasharray="2 4" />
              <text x={x(b.v)} y={M.t - 6} textAnchor="middle" className="fill-muted-foreground text-[10px]">
                {b.label}
              </text>
            </g>
          ))}

          {/* grid + axes */}
          {geo.yTicks.map((t) => (
            <g key={`y${t}`}>
              <line x1={M.l} x2={W - M.r} y1={y(t)} y2={y(t)} className="stroke-border/50" />
              <text x={M.l - 8} y={y(t) + 3.5} textAnchor="end" className="fill-muted-foreground font-mono text-[11px]">
                {formatCompactINR(t)}
              </text>
            </g>
          ))}
          {geo.xTicks.map((t) => (
            <text key={`x${t}`} x={x(t)} y={H - 8} textAnchor="middle" className="fill-muted-foreground font-mono text-[11px]">
              {Math.round(t).toLocaleString("en-IN")}
            </text>
          ))}

          {/* profit / loss tints and the expiry curve, split at zero */}
          <path d={geo.area} clipPath={`url(#${uid}-above)`} fill={`url(#${uid}-gain)`} />
          <path d={geo.area} clipPath={`url(#${uid}-below)`} fill={`url(#${uid}-pain)`} />
          <line x1={M.l} x2={W - M.r} y1={zeroY} y2={zeroY} className="stroke-muted-foreground/60" />
          <path d={geo.expiryLine} clipPath={`url(#${uid}-above)`} fill="none" strokeWidth={2.25} strokeLinejoin="round" className="stroke-profit" />
          <path d={geo.expiryLine} clipPath={`url(#${uid}-below)`} fill="none" strokeWidth={2.25} strokeLinejoin="round" className="stroke-danger-fg" />
          <path d={geo.targetLine} fill="none" strokeWidth={2.25} strokeLinejoin="round" className="stroke-accent" />

          {/* breakevens: where the expiry curve crosses zero */}
          {geo.breakevens.map((b) => (
            <g key={`be${b}`}>
              <title>{`Breakeven ${Math.round(b).toLocaleString("en-IN")}`}</title>
              <circle cx={x(b)} cy={zeroY} r={4} className="fill-background stroke-foreground" strokeWidth={1.75} />
            </g>
          ))}

          {/* current spot */}
          {inRange(spot) && (
            <g>
              <line x1={x(spot)} x2={x(spot)} y1={M.t} y2={plotBottom} className="stroke-foreground/60" />
              <rect x={spotPillX} y={2} width={spotPillW} height={17} rx={5} className="fill-card stroke-border" />
              <text x={spotPillX + spotPillW / 2} y={14} textAnchor="middle" className="fill-foreground text-[11px] font-semibold">
                {spotText}
              </text>
            </g>
          )}

          {/* target marker */}
          {showTarget && inRange(targetSpot) && (
            <g>
              <line x1={x(targetSpot)} x2={x(targetSpot)} y1={M.t} y2={plotBottom} className="stroke-accent/50" strokeDasharray="4 3" />
              <circle cx={x(targetSpot)} cy={y(targetPnl)} r={9} className="fill-accent/20" />
              <circle cx={x(targetSpot)} cy={y(targetPnl)} r={4.5} className="fill-accent stroke-background" strokeWidth={2} />
            </g>
          )}

          {/* hover crosshair */}
          {hoverPoint && (
            <g pointerEvents="none">
              <line x1={x(hoverPoint.spot)} x2={x(hoverPoint.spot)} y1={M.t} y2={plotBottom} className="stroke-muted-foreground/60" />
              <circle cx={x(hoverPoint.spot)} cy={y(hoverPoint.expiry)} r={3.5} className="fill-foreground" />
              <circle cx={x(hoverPoint.spot)} cy={y(hoverPoint.target)} r={3.5} className="fill-accent" />
            </g>
          )}
          <rect
            x={M.l}
            y={M.t}
            width={W - M.l - M.r}
            height={plotBottom - M.t}
            fill="transparent"
            onPointerMove={handleMove}
            onPointerLeave={() => setHover(null)}
          />
        </svg>
      )}

      {hoverPoint && (
        <div
          className="pointer-events-none absolute top-10 z-10 -translate-x-1/2 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs shadow-lg"
          style={{ left: tooltipLeft }}
        >
          <div className="font-medium">{hoverPoint.spot.toFixed(1)}</div>
          <div className="mt-0.5 flex items-center gap-1.5 whitespace-nowrap">
            <span className="size-2 rounded-full bg-foreground" />
            On expiry
            <span className={`font-mono tabular-nums ${hoverPoint.expiry >= 0 ? "text-profit" : "text-danger-fg"}`}>
              {formatCompactINR(hoverPoint.expiry)}
            </span>
          </div>
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <span className="size-2 rounded-full bg-accent-solid" />
            On target date
            <span className={`font-mono tabular-nums ${hoverPoint.target >= 0 ? "text-profit" : "text-danger-fg"}`}>
              {formatCompactINR(hoverPoint.target)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
