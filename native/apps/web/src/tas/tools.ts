// The TAS style's clock (research/TAS.md): pause, one tick at a time, rewind while a key is held, and 0.1x to 1x. It sits
// where the frame loop would run its ticks (main.ts frame -> advance) and only for an attempt in the TAS style. The
// ticks themselves are the game's own, one by one and unchanged: a slow or stepped run records what a fast one would.
//
// Drawing. A frame shows the state `accumulator` of the way from the tick before to the newest. Paused it's all the way at
// the newest, so what you see is where the next tick starts from; a pause finishes the tick it's in and resuming starts
// the next, and neither jumps. A rewind moves the same point back along the recorded run (session.ts tasRewind) and
// leaves it wherever you let go.
//
// Rewinding starts at the run's own pace and speeds up while the key stays down. Letting go carries on, eased in over
// a third of a second so there's time to put your hands back; paused before, it stays paused.
//
// Rooms: others get a sample for every 10 ms of real time whatever the clock does here (HOST.others), so a paused player
// stands still in the air, a slowed one glides between two ticks and a rewinding one flies back, instead of a body that
// runs on and snaps. At full speed the ticks are the samples.
// DOM-free (test/tas-tools.test.ts).

import type { PlayerState } from "../core";
import { runTicks } from "../practice-mode/timescale";
import { nextSpeed, SPEED_MIN } from "./modes";

/** Rewind pace, in ticks of the run per tick of real time: at first, at most, and how fast it gets there. */
export const REWIND_FROM = 1;
export const REWIND_TO = 8;
/** Seconds at the first pace, then seconds per doubling. */
const REWIND_HOLD = 0.35;
const REWIND_DOUBLE = 0.6;
/** Back to speed after a rewind, ms. */
export const EASE_MS = 350;
/** A held step key repeats: after, then every, ms. */
const REPEAT_AFTER = 350;
const REPEAT_EVERY = 70;
/** After a finish the rewind key held shorter than this opens the last run, as it always did (session.ts watchLast). */
export const TAP_MS = 220;

export interface TasHost {
  /**
   * Runs one tick; `at`: its boundary on the frame clock (none for a single step). `real`: the real ms since the others
   * were last told (none before the first); 0 when `others` tells them instead: slowed, or a single step.
   */
  tick(at?: number, real?: number): void;
  /** The ticks a rewind can go between, or null when it can't. */
  range(): { from: number; to: number } | null;
  /** Takes the run back to `tick` commands. */
  rewind(tick: number): { prev: PlayerState; curr: PlayerState; view: { yaw: number; pitch: number }[] } | null;
  /** The rewind stopped. */
  rewound(): void;
  /** Draws from these states now, looking there. */
  show(prev: PlayerState, curr: PlayerState, view: { yaw: number; pitch: number } | null): void;
  /** A bound key is down. */
  held(a: "tasRewind" | "tasBack" | "tasStep"): boolean;
  /**
   * One 10 ms sample for the other players: the body as it is now, moving at `rate` of its speed. `ahead`: how much of the
   * next tick has passed (below 0: of the last one, still to come).
   */
  others(rate: number, ahead: number): void;
  finished(): boolean;
  /** V tapped after a finish. */
  watchLast(): void;
  say(line: string): void;
}

export class TasTools {
  paused = false;
  /** The chosen speed, 0.1 to 1. */
  speed = 1;
  private rewinding = false;
  private rewindMs = 0;
  /** Where the rewind is, in ticks with a fraction. */
  private at = 0;
  /** Real ms since the last rewind ended (EASE_MS: done). */
  private ease = EASE_MS;
  private stepMs = 0;
  private stepDir = 0;
  /** The rewind key went down after a finish: a tap opens the run. */
  private tap: number | null = null;
  /** Up to where on the frame clock the others have been told (a tick's boundary or a sample), none after the menu. */
  private told: number | null = null;
  /** How much of the next tick had passed when time stopped (HOST.others `ahead`). */
  private ahead = 0;

  constructor(private h: TasHost, private tickMs: number) {}

  /** Time stands still or runs backwards: the frame loop keeps the drawn point where it is. */
  get stopped(): boolean {
    return this.paused || this.rewinding;
  }

  get state(): "running" | "paused" | "rewinding" {
    return this.rewinding ? "rewinding" : this.paused ? "paused" : "running";
  }

  /** The speed the ticks run at this frame. */
  get scale(): number {
    const e = Math.min(1, this.ease / EASE_MS);
    return Math.max(SPEED_MIN * 0.5, this.speed * (this.ease >= EASE_MS ? 1 : 0.15 + 0.85 * e * e));
  }

  /** A restart, or another style: time runs. The speed you chose stays. */
  restarted(): void {
    this.paused = this.rewinding = false;
    this.ease = EASE_MS;
    this.tap = null;
    this.stepDir = 0;
  }

  /** A checkpoint load: the pause stays, a rewind ends. */
  loaded(): void {
    this.rewinding = false;
    this.tap = null;
    this.ease = this.paused ? EASE_MS : 0;
  }

  togglePause(): void {
    this.paused = !this.paused;
    if (!this.paused) this.ease = EASE_MS;
  }

  setSpeed(v: number): void {
    this.speed = Math.max(SPEED_MIN, Math.min(1, Math.round(v * 100) / 100));
  }

  /** A bound TAS key went down. */
  key(a: string): boolean {
    switch (a) {
      case "tasRewind":
        this.tap = this.h.finished() ? 0 : null;
        if (this.tap === null && !this.h.range()) this.h.say("Can't rewind here. Load a checkpoint or restart first.");
        return true;
      case "tasPause":
        this.togglePause();
        return true;
      case "tasBack":
      case "tasStep":
        this.stepDir = a === "tasStep" ? 1 : -1;
        this.stepMs = 0;
        this.step(this.stepDir);
        return true;
      case "tasSlower":
      case "tasFaster":
        this.setSpeed(nextSpeed(this.speed, a === "tasFaster" ? 1 : -1));
        return true;
    }
    return false;
  }

  /** One tick on or back, and time stops there. */
  step(dir: number): void {
    this.paused = true;
    if (this.rewinding) return;
    if (dir > 0) return this.h.tick(undefined, 0);
    const r = this.h.range();
    if (!r) return this.h.say("Can't go back here. Load a checkpoint or restart first.");
    if (r.to <= r.from) return;
    this.back(r.to - 1);
    this.h.rewound();
  }

  /**
   * A frame of `elapsed` real ms ending at `now`. `acc`: game ms towards the next tick, as the loop keeps it. Returns the
   * new one, which is also how far between the last two states the frame is drawn.
   */
  advance(acc: number, elapsed: number, now: number): number {
    elapsed = Math.min(elapsed, 250);
    if (this.tap !== null) {
      if (!this.h.held("tasRewind")) {
        this.tap = null;
        this.h.watchLast();
        return acc;
      }
      if ((this.tap += elapsed) >= TAP_MS) this.tap = null;
    }
    const range = this.tap === null && this.h.held("tasRewind") ? this.h.range() : null;
    // (A stall counts as 250 ms at most, here as in runTicks.)
    if (this.told !== null) this.told = Math.max(this.told, now - 250);
    if (range) return this.rewind(range, acc, elapsed, now);
    if (this.rewinding) this.release();
    if (this.paused) {
      // The tick it stopped in is drawn to its end; then it holds.
      this.others(elapsed, now, 0, () => this.ahead);
      this.repeat(elapsed);
      return acc < this.tickMs ? Math.min(this.tickMs, acc + elapsed * this.speed) : acc;
    }
    const scale = this.scale;
    this.ease = Math.min(EASE_MS, this.ease + elapsed);
    acc = runTicks(acc, elapsed, now, scale, this.tickMs, (at) => {
      if (scale < 1) return this.h.tick(at, 0);
      const real = this.told === null ? undefined : Math.max(0, at - this.told);
      this.told = at;
      this.h.tick(at, real);
    });
    this.ahead = acc / this.tickMs;
    if (scale < 1) this.others(elapsed, now, scale, (at) => (acc - (now - at) * scale) / this.tickMs);
    return acc;
  }

  /** The frame loop didn't run (the menu, the viewer): nothing carries over. */
  idle(): void {
    if (this.rewinding) this.release();
    this.tap = null;
    this.stepDir = 0;
    this.told = null;
  }

  private rewind(range: { from: number; to: number }, acc: number, elapsed: number, now: number): number {
    if (!this.rewinding) {
      this.rewinding = true;
      this.rewindMs = 0;
      this.at = range.to - 1 + Math.min(1, acc / this.tickMs);
    }
    this.rewindMs += elapsed;
    const rate = Math.min(REWIND_TO, REWIND_FROM * 2 ** (Math.max(0, this.rewindMs / 1000 - REWIND_HOLD) / REWIND_DOUBLE));
    this.at = Math.max(range.from, this.at - (elapsed / this.tickMs) * rate);
    const n = Math.max(range.from, Math.ceil(this.at));
    const frac = n > range.from ? this.at - (n - 1) : 1;
    // (`n` over the end of the run: only the drawn point moves inside the newest tick.)
    this.back(Math.min(n, range.to), frac);
    this.ahead = 0;
    this.others(elapsed, now, this.at > range.from ? -rate : 0, () => 0);
    return frac * this.tickMs;
  }

  private back(n: number, frac = 1): void {
    const s = this.h.rewind(n);
    if (!s) return;
    const [a, b] = [s.view[0], s.view[s.view.length - 1]];
    this.h.show(s.prev, s.curr, a && b ? { yaw: a.yaw + wrap(b.yaw - a.yaw) * frac, pitch: a.pitch + (b.pitch - a.pitch) * frac } : null);
  }

  private release(): void {
    this.rewinding = false;
    this.ease = this.paused ? EASE_MS : 0;
    this.h.rewound();
  }

  private repeat(elapsed: number): void {
    if (!this.stepDir) return;
    if (!this.h.held(this.stepDir > 0 ? "tasStep" : "tasBack")) return void (this.stepDir = 0);
    const before = this.stepMs;
    this.stepMs += elapsed;
    const n = (t: number) => (t < REPEAT_AFTER ? 0 : 1 + Math.floor((t - REPEAT_AFTER) / REPEAT_EVERY));
    if (n(this.stepMs) > n(before)) this.step(this.stepDir);
  }

  private others(elapsed: number, now: number, rate: number, ahead: (at: number) => number): void {
    this.told ??= now - elapsed;
    // (1e-6: the clock's own rounding never costs a sample.)
    while (now - this.told >= this.tickMs - 1e-6) this.h.others(rate, ahead((this.told += this.tickMs)));
  }
}

const wrap = (d: number): number => (d > 180 ? d - 360 : d < -180 ? d + 360 : d);
