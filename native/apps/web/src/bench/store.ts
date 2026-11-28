// Benchmark results kept in this browser (localStorage), newest first, so a player can compare a run with the ones
// before a settings change. Nothing is uploaded.

import type { BenchRun } from "./types";

const KEY = "bunnyhop:benchmarks";
/** Runs kept. */
export const KEEP_RUNS = 10;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const local = (): Store | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);

/** A stored run that has what the results screen reads. */
export function validRun(v: unknown): v is BenchRun {
  const r = v as BenchRun;
  return (
    !!r && r.version === 1 && num(r.at) && !!r.overall && num(r.overall.avgFps) && num(r.overall.low1Fps) && num(r.overall.low01Fps) &&
    Array.isArray(r.scenes) && r.scenes.every((s) => s && typeof s.id === "string" && num(s.avgFps) && Array.isArray(s.graph?.ms)) &&
    !!r.env && typeof r.env.gpu === "string"
  );
}

/** Kept runs, newest first (malformed entries dropped). */
export function loadRuns(store: Store | null = local()): BenchRun[] {
  try {
    const raw = store?.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter(validRun).sort((a, b) => b.at - a.at).slice(0, KEEP_RUNS) : [];
  } catch {
    return [];
  }
}

/** Keeps `run` (the oldest beyond KEEP_RUNS go). Returns the list as kept; storage blocked: just this run. */
export function saveRun(run: BenchRun, store: Store | null = local()): BenchRun[] {
  const list = [run, ...loadRuns(store).filter((r) => r.at !== run.at)].slice(0, KEEP_RUNS);
  try {
    store?.setItem(KEY, JSON.stringify(list));
  } catch {
    return [run];
  }
  return list;
}

/** Forgets one run (by its time) or all. */
export function forgetRuns(at: number | null, store: Store | null = local()): BenchRun[] {
  const list = at === null ? [] : loadRuns(store).filter((r) => r.at !== at);
  try {
    if (list.length) store?.setItem(KEY, JSON.stringify(list));
    else store?.removeItem(KEY);
  } catch {
    /* storage blocked */
  }
  return list;
}
