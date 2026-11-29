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
const str = (v: unknown) => typeof v === "string";
const bool = (v: unknown) => typeof v === "boolean";
type Obj = Record<string, unknown>;
const obj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** A scene's or the whole run's numbers (types.ts BenchStats), every field the results and the card read. */
function validStats(v: unknown): boolean {
  if (!obj(v) || !obj(v.stutters)) return false;
  const st = v.stutters;
  return num(v.frames) && num(v.seconds) && num(v.avgFps) && num(v.low1Fps) && num(v.low01Fps) && num(v.medianMs) && num(v.maxMs) && num(st.count) && num(st.worstMs) && num(st.perMinute);
}

function validScene(v: unknown): boolean {
  if (!obj(v) || !validStats(v) || !str(v.id) || !str(v.title) || !str(v.map) || !obj(v.graph)) return false;
  const g = v.graph;
  return num(g.step) && Array.isArray(g.ms) && g.ms.every(num);
}

function validEnv(v: unknown): boolean {
  if (!obj(v)) return false;
  return (
    (v.renderer === "web" || v.renderer === "native") && str(v.gpu) && str(v.browser) && num(v.width) && num(v.height) && str(v.look) && str(v.quality) &&
    bool(v.potato) && num(v.msaa) && num(v.hdrMsaa) && bool(v.waterReflections) && num(v.pixelRatio) && (v.pacing === "vsync" || v.pacing === "uncapped" || v.pacing === "browser") && num(v.fpsLimit)
  );
}

/** A stored run with everything the results screen reads (anything else in storage is dropped, never shown). */
export function validRun(v: unknown): v is BenchRun {
  if (!obj(v)) return false;
  return v.version === 1 && num(v.at) && validStats(v.overall) && Array.isArray(v.scenes) && v.scenes.length > 0 && v.scenes.every(validScene) && validEnv(v.env);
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
