// A player's finishes on one board as a chart (ui/run-history.ts draws it): where each dot sits, the line of bests stepping
// down, the days along the bottom, and which two runs to put side by side. Pure, so it is tested without a page.

import type { RunHistory } from "./api";
import { nextMedal, medalFor, MEDAL_IDS, type Medal, type MedalTimes } from "./medals";
import { isFunStyle, styleDef } from "./styles";

type Run = RunHistory["runs"][number];

export interface Dot {
  run: Run;
  /** 0 to 1 from the left. */
  x: number;
  /** 0 (best) at the bottom to 1 at the top. */
  y: number;
  /** It was the best so far. */
  best: boolean;
}
export interface Chart {
  dots: Dot[];
  /** The slowest time the chart reaches to: slower ones sit on its top edge. */
  top: number;
  /** The fastest time on it (the best, or the next medal just under it). */
  low: number;
  /** Some are slower than `top`. */
  over: boolean;
  medals: { medal: Medal; ms: number; y: number }[];
  /** The two dots' x around the finishes that were left out (RunHistory.apart), or null. */
  gap: [number, number] | null;
}

/** A medal line this far under the best is still worth seeing (it's the next thing to go for). */
const NEXT_MEDAL_WITHIN = 0.08;

/**
 * Along the bottom every finish takes the same room: by the clock, an evening of fifty finishes would be one upright
 * stroke. The height is by the square root of what a time is behind the best, so the last tenths, which are the hard
 * ones, still show next to a first run twice as slow. A walk through the map in ten minutes doesn't get to flatten the
 * rest: past twice the best (or the slowest tenth, if those are slower) dots sit on the top edge.
 */
export function chartOf(h: Pick<RunHistory, "runs" | "apart">, medals: MedalTimes | null = null): Chart {
  const { runs } = h;
  const times = runs.map((r) => r.ms).sort((a, b) => a - b);
  const best = times[0] ?? 0;
  const slowest = times[times.length - 1] ?? 0;
  const top = Math.min(slowest, Math.max(best * 2, times[Math.floor(times.length * 0.9)] ?? 0));
  const next = medals && best ? nextMedal(medalFor(best, medals), medals) : null;
  const low = next && next.ms >= best * (1 - NEXT_MEDAL_WITHIN) ? next.ms : best;
  const height = (ms: number) => (top <= low ? 0.5 : Math.sqrt(Math.min(1, Math.max(0, (ms - low) / (top - low)))));

  // Finishes left out: a tenth of the width with nothing where they were, so on a phone too it shows beside its dots.
  const hole = h.apart ? Math.max(3, runs.length / 9) : 0;
  const last = runs.length - 1 + hole;
  const at = (i: number) => (last > 0 ? (i + (h.apart && i >= h.apart ? hole : 0)) / last : 0.5);
  let record = Infinity;
  const dots = runs.map((run, i): Dot => {
    const better = run.ms < record;
    if (better) record = run.ms;
    return { run, x: at(i), y: height(run.ms), best: better };
  });
  return {
    dots,
    top,
    low,
    over: slowest > top,
    medals: medals ? MEDAL_IDS.flatMap((medal) => (medals[medal] !== null && medals[medal] >= low && medals[medal] <= top ? [{ medal, ms: medals[medal], y: height(medals[medal]) }] : [])) : [],
    gap: h.apart ? [at(h.apart - 1), at(h.apart)] : null,
  };
}

/** The line of bests: level until a better time, then down to it. In a box `w` by `h`, `pad` left free above and below. */
export function bestLine(c: Chart, w: number, h: number, pad: number): string {
  const y = (v: number) => (h - pad - v * (h - 2 * pad)).toFixed(1);
  let d = "";
  for (const p of c.dots) if (p.best) d += d ? `H${(p.x * w).toFixed(1)}V${y(p.y)}` : `M${(p.x * w).toFixed(1)},${y(p.y)}`;
  return d && `${d}H${w}`;
}

export interface DayMark {
  x: number;
  at: number;
}
/** Where a new day starts, as many as fit `room` apart (a share of the width). The first finish is always one. */
export function dayMarks(dots: readonly Dot[], room: number): DayMark[] {
  const day = (at: number) => new Date(at).toDateString();
  const out: DayMark[] = [];
  for (const [i, d] of dots.entries()) {
    if (i && day(d.run.at) === day(dots[i - 1]!.run.at)) continue;
    if (!out.length || (d.x - out[out.length - 1]!.x >= room && 1 - d.x >= room / 2)) out.push({ x: d.x, at: d.run.at });
  }
  return out;
}

/** The dot nearest to a spot, in the chart's own proportions (`w` by `h` pixels). */
export function nearestDot(c: Chart, x: number, y: number, w: number, h: number): number {
  let at = -1;
  let close = Infinity;
  for (const [i, d] of c.dots.entries()) {
    // Sideways counts for more: the pointer moves along the chart, and reaches for a dot when two share the spot.
    const far = ((d.x - x) * w * 2) ** 2 + ((d.y - y) * h) ** 2;
    if (far < close) (close = far), (at = i);
  }
  return at;
}

/**
 * The first finish and the best one, to watch side by side; null when they are the same run, or in a style where that
 * shows nothing: a segmented or tool-assisted run is built, not run, and Slow-Mo plays at its own speed.
 */
export function firstAndBest(h: Pick<RunHistory, "runs" | "style">): { first: Run; best: Run } | null {
  const first = h.runs[0];
  if (!first || styleDef(h.style)?.segmented || isFunStyle(h.style)) return null;
  const best = h.runs.reduce((a, b) => (b.ms < a.ms ? b : a));
  return best.id === first.id ? null : { first, best };
}
