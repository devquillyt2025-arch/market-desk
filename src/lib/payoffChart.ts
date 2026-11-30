/** The chart maths shared by the payoff chart (Analysis) and the before/after chart (averaging): axis ticks, breakevens, height. */

const MIN_HEIGHT = 240;
const MAX_HEIGHT = 380;

/** Height for a payoff chart of a given width: wide-and-short on a big screen, taller (about 3:2) on a phone, never above 380px. */
export function payoffChartHeight(width: number): number {
  return Math.round(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, width * 0.4)));
}

/** "Nice" axis values (1, 2, 5 x a power of ten) between lo and hi, about `count` of them. */
export function niceTicks(lo: number, hi: number, count: number): number[] {
  const span = hi - lo || 1;
  const raw = span / count;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const frac = raw / pow;
  const step = (frac < 1.5 ? 1 : frac < 3.5 ? 2 : frac < 7.5 ? 5 : 10) * pow;
  const ticks: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) ticks.push(Math.abs(v) < step * 1e-6 ? 0 : v);
  return ticks;
}

/** The underlying levels where the expiry curve crosses zero (linear between the sampled points), left to right. */
export function curveBreakevens(points: { spot: number; expiry: number }[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (a.expiry < 0 !== b.expiry < 0 && b.expiry !== a.expiry) {
      out.push(a.spot + ((0 - a.expiry) * (b.spot - a.spot)) / (b.expiry - a.expiry));
    }
  }
  return out;
}
