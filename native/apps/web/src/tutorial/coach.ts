// The tutorial's coach: watches the strafe meter tick by tick and names the one thing going wrong, if anything
// ("let go of W", "mouse and key the same way", ...). A nudge needs its condition to hold for a moment (no flicker on
// a single bad tick) and stays up for a moment after it clears, so it can be read. DOM-free, from sim state only.

import type { LessonId } from "./data";
import { EVENT_TELEPORTED, type StrafeMeter, type TickInfo } from "./goals";

export type Nudge = "forward" | "opposite" | "mouse-left" | "mouse-right" | "key-left" | "key-right" | "slower" | "keep-holding" | "scroll-on-land" | "edge" | "jump-first" | "run-first";

/** Ticks a condition must hold before its nudge shows, and ticks a nudge stays up after. */
const HOLD: Partial<Record<Nudge, number>> = { forward: 20, opposite: 25, "mouse-left": 45, "mouse-right": 45, "key-left": 45, "key-right": 45, slower: 60, "jump-first": 30 };
const LINGER = 160;
/** Event nudges (a broken hop chain, a fall) stay this long. */
const EVENT_TICKS = 260;
const TURNING = 25; // degrees per second of smoothed mouse turn that counts as turning
/** A phone hopping on the spot for this many ticks is told how to get going. */
const SPOT_TICKS = 150;
const SPOT_SPEED = 60;

export class Coach {
  nudge: Nudge | null = null;
  /** Ticks standing about (on the ground, slow): the lesson's instruction comes back. */
  idleTicks = 0;
  /** The condition seen this tick (the first that holds, in order of importance) and for how many ticks in a row. */
  private candidate: Nudge | null = null;
  private count = 0;
  private left = 0;
  /** A phone: ticks hopping without going anywhere. */
  private spot = 0;

  /** `touch`: thumbs on a phone (touch/controls.ts). The style strafes with the swipe, so nothing here is about keys. */
  constructor(
    private legit = false,
    private touch = false,
  ) {}

  reset(): void {
    this.nudge = null;
    this.candidate = null;
    this.count = this.left = this.idleTicks = this.spot = 0;
  }

  /** Shows `n` for `ticks` (replaces a lingering one). */
  private show(n: Nudge, ticks = LINGER): void {
    this.nudge = n;
    this.left = ticks;
  }

  /** `breaksBefore`: the meter's broken-chain count before this tick; `done`: the lesson's goal is met. */
  update(lesson: LessonId, t: TickInfo, m: StrafeMeter, breaksBefore: number, done: boolean): void {
    this.idleTicks = m.grounded && m.speed < 40 ? this.idleTicks + 1 : 0;
    if (this.left > 0 && --this.left === 0) this.nudge = null;
    if (t.events & EVENT_TELEPORTED) {
      // A fall on the final course: one tip about take-off. Anywhere else a teleport is a restart.
      if (lesson === "final" && t.pre.position[2] < -8) this.show("edge", EVENT_TICKS);
      else this.reset();
      return;
    }
    if (lesson === "jump") {
      // (A phone that stopped hopping on the spot did the right thing: Jump off, to run.)
      if (!done && m.breaks > breaksBefore && m.jumps > 1 && (!this.touch || m.speed > SPOT_SPEED)) this.show(this.legit ? "scroll-on-land" : "keep-holding", EVENT_TICKS);
      if (!this.touch) return;
    }
    const c = this.touch ? this.touchCondition(lesson, m, done) : this.condition(lesson, m, done);
    this.count = c && c === this.candidate ? this.count + 1 : c ? 1 : 0;
    this.candidate = c;
    if (c && this.count >= (HOLD[c] ?? 1)) this.show(c);
  }

  /** A phone: swiping on the ground does nothing (the hopping is off), and a swipe can be too fast to gain. */
  private touchCondition(lesson: LessonId, m: StrafeMeter, done: boolean): Nudge | null {
    // With Jump on, the stick can't run (touch/go.ts): hopping on the spot is stuck until it is off. Any lesson, done or not.
    this.spot = m.speed < SPOT_SPEED && (!m.grounded || m.chain > 0) ? this.spot + 1 : 0;
    if (this.spot > SPOT_TICKS) return "run-first";
    // Done as told: the line goes at once (it would otherwise stand over the run it asked for).
    if ((this.nudge === "run-first" && this.spot === 0) || (this.nudge === "jump-first" && !m.grounded)) this.nudge = null;
    if (done || lesson === "final" || lesson === "jump") return null;
    if (m.grounded) return m.groundTicks > 30 && Math.abs(m.turnRate) > TURNING / 2 ? "jump-first" : null;
    if (m.airborne && m.key !== 0 && m.band > 1.4 && m.gain < 0) return "slower";
    return null;
  }

  private condition(lesson: LessonId, m: StrafeMeter, done: boolean): Nudge | null {
    if (!m.airborne) return null;
    // On the final course, W-only hops are fine for the gaps: only W with a strafe key costs speed.
    if (m.forwardInAir && (lesson !== "final" || m.key !== 0)) return "forward";
    if (done || lesson === "final") return null;
    const turning = Math.abs(m.turnRate) > TURNING ? Math.sign(m.turnRate) : 0; // + = left
    if (m.key !== 0 && turning !== 0 && Math.sign(-m.key) !== turning) return "opposite";
    if (m.key !== 0 && Math.abs(m.turnRate) < 8) return m.key < 0 ? "mouse-left" : "mouse-right";
    if (m.key === 0 && turning !== 0) return turning > 0 ? "key-left" : "key-right";
    if (m.key !== 0 && m.band > 1.4 && m.gain < 0) return "slower";
    return null;
  }
}
