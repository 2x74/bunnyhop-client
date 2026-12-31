// Stall log (v0.0.44, after the v0.0.42 1–5 s stalls on Windows): every pointer-locked frame over STALL_MS is kept with
// when it happened and what had just happened before it, so a player's stall says what it was. The frame counters in
// mouse-filter.ts InputStats only say that one happened.
//
//   noteStall("ghost-show")        cheap hooks where something new may first be drawn or built (a Map write)
//   stalls.frame(now, dur, locked)  every frame (input.ts); a frame over STALL_MS records an entry
//   stalls.longTask(start, ms)      long tasks (input-debug.ts): a stall with no long task was the GPU's, not the page's
//   stalls.holder(start, ms, who)   long animation frames (input-debug.ts): what held the page
//   stalls.summary()                {n, recent} for the run diagnostics (selfcheck.ts) and feedback game info
//
// An entry: `t` seconds since the map was Ready, `ms` the frame, `lt` the longest long task inside it (Chromium only),
// `by` what held the page the longest in it (frameHolder; Chromium 123+), `p` shader programs made since the frame before
// (WebGLRenderer.info.programs), `tags` the hooks noted from
// STALL_LOOKBACK_MS before the frame began to its end. DOM-free (apps/api imports STALL_TAGS to sanitise).

/** A frame longer than this (ms) is a stall. */
export const STALL_MS = 250;
/** Entries kept (the newest). */
export const STALL_KEEP = 8;
/** A hook counts for a stall when noted this long (ms) before the frame began, or during it. */
export const STALL_LOOKBACK_MS = 1500;

/** What a stall can be tagged with (apps/api src/diagnostics.ts keeps only these). */
export const STALL_TAGS = [
  // The scene's hop-effect layer made or first drawn (player/hop-layer.ts).
  "hop-layer",
  // A ghost loaded (its programs compile and draw off screen), and a ghost first shown (ghost.ts).
  "ghost-load",
  "ghost-show",
  // The tutorial's demo ghosts drawn off screen for the first time, and one shown (tutorial/mode.ts).
  "tutorial-demo",
  // The first click into the game on this page (input.ts).
  "first-lock",
  // A player joined the room (their bunny starts building), and their bunny first drawn (net/players.ts).
  "player-join",
  "player-show",
  // An unlock card's 3D item started (notify/item3d.ts).
  "unlock-card",
  // A run finished (session.ts: upload, self-check, PB ghost).
  "run-finish",
  // The next map's download started (net/mp.ts, gauntlets).
  "prefetch",
  // A map vote opened in a room (net/mp.ts).
  "vote",
] as const;
export type StallTag = (typeof STALL_TAGS)[number];

/** What a stall's `by` may look like (frameHolder writes it, apps/api src/diagnostics.ts checks it). */
export const STALL_BY = /^(?:layout|browser|other|[\w.-]{1,24}:[\w$.]{0,24}@\d{1,8}) \d{1,6}$/;

/** A `long-animation-frame` entry's parts used here (not in lib.dom yet). */
export interface LongFrame {
  startTime: number;
  duration: number;
  styleAndLayoutStart?: number;
  blockingDuration?: number;
  scripts?: { duration: number; sourceURL?: string; sourceFunctionName?: string; sourceCharPosition?: number }[];
}

/**
 * What held the page the longest in a long frame, with its ms: the callback of ours the browser ran, as
 * "file:function@place" (the frame loop, a timer, a promise's then, a message: a source map of the build says which
 * line), "layout" for style and layout at the frame's end, "other" for a script from anywhere else, whose address stays
 * on the player's machine, "browser" for its own work outside all of those (layout for a mouse event's target, a garbage
 * collection between two tasks). Undefined when nothing held it for long: the frame waited for something else.
 */
export function frameHolder(f: LongFrame, origin: string): string | undefined {
  let ms = f.styleAndLayoutStart ? f.startTime + f.duration - f.styleAndLayoutStart : 0;
  let who = "layout";
  // (Not the frame's length less the scripts: a frame that waited for the graphics process is long and blocked nothing.)
  let own = (f.blockingDuration ?? 0) - ms;
  for (const s of f.scripts ?? []) {
    own -= s.duration;
    if (!(s.duration > ms)) continue;
    ms = s.duration;
    const url = s.sourceURL ?? "";
    // "/assets/main-B1x2.js?v=1" -> "main": the run says which build it was.
    const file = url.startsWith(`${origin}/`) ? url.replace(/[?#].*$/, "").replace(/^.*\//, "").replace(/(-[\w-]{8})?\.\w+$/, "") : "";
    const by = `${file.replace(/[^\w.-]/g, "").slice(0, 24)}:${(s.sourceFunctionName ?? "").replace(/[^\w$.]/g, "").slice(-24)}@${Math.max(0, s.sourceCharPosition ?? 0)}`;
    who = file && STALL_BY.test(`${by} 1`) ? by : "other";
  }
  if (own > ms) (ms = own), (who = "browser");
  return ms >= 50 ? `${who} ${Math.min(999_999, Math.round(ms))}` : undefined;
}

export interface Stall {
  /** Seconds since Ready (one decimal). */
  t: number;
  /** The frame (ms). */
  ms: number;
  /** Longest long task inside the frame (ms), once the browser reported one. */
  lt?: number;
  /** What held the page the longest in it, and for how long (frameHolder), once the browser reported it. */
  by?: string;
  /** Shader programs made since the previous frame. */
  p?: number;
  tags: StallTag[];
}

export interface StallSummary {
  /** Stalls since the page loaded. */
  n: number;
  /** The newest STALL_KEEP, oldest first. */
  recent: Stall[];
}

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

const heldMs = (by: string | undefined) => (by ? Number(by.slice(by.lastIndexOf(" ") + 1)) : 0);
/** Puts `by` on the stall that ended at `end` if they overlap, unless something held it longer. True: they overlap. */
function heldIn(s: Stall, end: number, start: number, ms: number, by: string): boolean {
  if (start >= end || start + ms <= end - s.ms) return false;
  if (heldMs(by) > heldMs(s.by)) s.by = by;
  return true;
}

export class StallLog {
  /** performance.now() at Ready: `t`'s origin (0: the page's start). */
  origin = 0;
  /** WebGLRenderer.info.programs.length (main.ts sets it; null: not counted). */
  programs: (() => number) | null = null;
  n = 0;
  private readonly recent: Stall[] = [];
  /** Each recent entry's frame end (performance clock), for long tasks reported after it. */
  private readonly ends: number[] = [];
  private readonly noted = new Map<StallTag, number>();
  private lastPrograms = -1;
  /** The last few long tasks [start, ms]: one can be reported before the frame it slowed. */
  private readonly tasks: [number, number][] = [];
  /** The last few long animation frames [start, ms, what held it]. */
  private readonly held: [number, number, string][] = [];

  note(tag: StallTag, at = now()): void {
    this.noted.set(tag, at);
  }

  /** What was noted in the last `ms`, the newest first: what a lost picture came after (main.ts). */
  latest(ms = 15_000, at = now()): StallTag[] {
    return [...this.noted].filter(([, t]) => at - t <= ms).sort((a, b) => b[1] - a[1]).map(([tag]) => tag);
  }

  /** `latest` with how long ago each was, for a loss report: "ghost-show 0.3s < ghost-load 1.2s". */
  latestAges(at = now()): string {
    return this.latest(15_000, at).map((tag) => `${tag} ${((at - this.noted.get(tag)!) / 1000).toFixed(1)}s`).join(" < ") || "nothing noted";
  }

  /** Every rendered frame: `at` its time, `dur` since the previous one (ms); only a `playing` (pointer-locked) frame counts. */
  frame(at: number, dur: number, playing: boolean): void {
    let made = 0;
    if (this.programs) {
      const count = this.programs();
      if (this.lastPrograms >= 0) made = count - this.lastPrograms;
      this.lastPrograms = count;
    }
    if (!playing || !(dur > STALL_MS)) return;
    const from = at - dur - STALL_LOOKBACK_MS;
    const tags = STALL_TAGS.filter((tag) => (this.noted.get(tag) ?? -Infinity) >= from);
    const s: Stall = { t: Math.round((at - this.origin) / 100) / 10, ms: Math.round(dur), tags };
    if (made > 0) s.p = made;
    for (const [start, ms] of this.tasks) if (start < at && start + ms > at - dur) s.lt = Math.max(s.lt ?? 0, Math.round(ms));
    for (const [start, ms, by] of this.held) heldIn(s, at, start, ms, by);
    this.n++;
    this.recent.push(s);
    this.ends.push(at);
    if (this.recent.length > STALL_KEEP) {
      this.recent.shift();
      this.ends.shift();
    }
  }

  /** A long task (PerformanceObserver; reported after its frame): kept on the stall whose frame it overlaps. */
  longTask(start: number, ms: number): void {
    this.tasks.push([start, ms]);
    if (this.tasks.length > 4) this.tasks.shift();
    for (let i = this.recent.length - 1; i >= 0; i--) {
      const end = this.ends[i], s = this.recent[i];
      if (start < end && start + ms > end - s.ms) {
        s.lt = Math.max(s.lt ?? 0, Math.round(ms));
        return;
      }
    }
  }

  /** A long animation frame (PerformanceObserver; before or after its stall is known): what held it (frameHolder). */
  holder(start: number, ms: number, by: string | undefined): void {
    if (!by) return;
    this.held.push([start, ms, by]);
    if (this.held.length > 4) this.held.shift();
    for (let i = this.recent.length - 1; i >= 0; i--) if (heldIn(this.recent[i], this.ends[i], start, ms, by)) return;
  }

  /** Null before the first stall. */
  summary(): StallSummary | null {
    return this.n ? { n: this.n, recent: this.recent.map((s) => ({ ...s, tags: [...s.tags] })) } : null;
  }
}

/** The page's stall log (input.ts feeds it frames). */
export const stalls = new StallLog();

/** Something that may make the next frames slow just happened (see STALL_TAGS). */
export function noteStall(tag: StallTag): void {
  stalls.note(tag);
}

/** A summary as one line for staff (admin Runs): the count, then the newest entries first. */
export function stallText(s: StallSummary): string {
  const entries = [...s.recent].reverse().map((e) => {
    const parts = [`${e.ms} ms at ${e.t} s`];
    if (e.tags.length) parts.push(`after ${e.tags.join(", ")}`);
    if (e.lt !== undefined) parts.push(`long task ${e.lt} ms`);
    if (e.by) parts.push(`mostly ${e.by} ms`);
    if (e.p) parts.push(`${e.p} new shader${e.p === 1 ? "" : "s"}`);
    return parts.join(", ");
  });
  return [`${s.n} over ${STALL_MS} ms`, ...entries].join(" · ");
}
