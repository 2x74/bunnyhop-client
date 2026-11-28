// The benchmark's numbers, from the frame-to-frame intervals (ms) a runner measured (bench/types.ts BenchRaw). The
// same definitions for every runner, and the ones the results screen states:
//
//   average FPS   frames / seconds (over a whole run: all its frames over all its seconds)
//   1% low        1000 / the average interval of the slowest 1% of frames (at least one frame); 0.1% low the same
//   stutter       a frame over max(2 x the median frame, the median + 4 ms): long enough to see. At 60 FPS that is a
//                 missed refresh (33 ms); at 500 FPS (2 ms frames) a 6 ms frame, not a 4.5 ms one.
//   graph         the slowest frame in each slice of the scene's time, so a single spike stays visible

import type { BenchSceneDef, BenchSceneResult, BenchStats } from "./types";

/** Stutter threshold: a frame this many times the median, and at least STUTTER_MS over it. */
export const STUTTER_RATIO = 2;
export const STUTTER_MS = 4;
/** Frame-time graph slices per scene. */
export const GRAPH_SLICES = 240;

const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

/** The interval (ms) at quantile q of an ascending list. */
function quantile(sorted: Float64Array, q: number): number {
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : 0;
}

/** FPS of the average of the slowest `share` of frames (at least one) of an ascending list. */
function low(sorted: Float64Array, share: number): number {
  const n = sorted.length;
  if (!n) return 0;
  const k = Math.max(1, Math.ceil(n * share));
  let sum = 0;
  for (let i = n - k; i < n; i++) sum += sorted[i];
  return sum > 0 ? 1000 / (sum / k) : 0;
}

/** The threshold over which a frame is a stutter, for a median frame of `median` ms. */
export const stutterThreshold = (median: number): number => Math.max(median * STUTTER_RATIO, median + STUTTER_MS);

/** The numbers for one list of intervals (ms). */
export function frameStats(intervals: ArrayLike<number>): BenchStats {
  const n = intervals.length;
  const sorted = Float64Array.from(intervals).sort();
  let total = 0;
  for (let i = 0; i < n; i++) total += sorted[i];
  const seconds = total / 1000;
  const median = quantile(sorted, 0.5);
  const over = stutterThreshold(median);
  let count = 0;
  let worst = 0;
  for (let i = 0; i < n; i++) {
    const v = intervals[i];
    if (v > over) {
      count++;
      worst = Math.max(worst, v);
    }
  }
  return {
    frames: n,
    seconds: round(seconds, 2),
    avgFps: seconds > 0 ? round(n / seconds) : 0,
    low1Fps: round(low(sorted, 0.01)),
    low01Fps: round(low(sorted, 0.001)),
    medianMs: round(median, 2),
    maxMs: round(n ? sorted[n - 1] : 0, 2),
    stutters: { count, worstMs: round(worst, 1), perMinute: seconds > 0 ? round((count / seconds) * 60) : 0 },
  };
}

/** The slowest frame (ms) in each of `slices` equal slices of the scene's time (frame end times). */
export function frameGraph(intervals: ArrayLike<number>, slices = GRAPH_SLICES): { step: number; ms: number[] } {
  let total = 0;
  for (let i = 0; i < intervals.length; i++) total += intervals[i];
  const step = total / 1000 / slices;
  const ms = new Array<number>(slices).fill(0);
  if (!(total > 0)) return { step: 0, ms };
  let t = 0;
  for (let i = 0; i < intervals.length; i++) {
    t += intervals[i];
    const k = Math.min(slices - 1, Math.floor((t / total) * slices));
    if (intervals[i] > ms[k]) ms[k] = intervals[i];
  }
  // A slice no frame ended in (a long frame spans it) shows that frame.
  for (let k = 1; k < slices; k++) if (!ms[k]) ms[k] = ms[k - 1];
  return { step: round(step, 4), ms: ms.map((v) => round(v, 2)) };
}

/** A scene's result: its numbers and graph. */
export function sceneResult(def: Pick<BenchSceneDef, "id" | "title" | "map">, intervals: ArrayLike<number>): BenchSceneResult {
  return { id: def.id, title: def.title, map: def.map, ...frameStats(intervals), graph: frameGraph(intervals) };
}

/** The whole run's numbers: every scene's frames together. */
export function overallStats(scenes: ArrayLike<number>[]): BenchStats {
  const all: number[] = [];
  for (const s of scenes) for (let i = 0; i < s.length; i++) all.push(s[i]);
  return frameStats(all);
}

/** Percent change from `before` to `after` (FPS), rounded; null without a before. */
export function percentChange(before: number, after: number): number | null {
  return before > 0 ? Math.round(((after - before) / before) * 100) : null;
}
