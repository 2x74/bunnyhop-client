// The maths of the touch controls, DOM-free: what a thumb on the stick means as movement values, and how far a swipe
// turns. Angles are degrees from straight ahead, right positive.
//
// On the ground the stick is analog: any direction, and a half push walks. In the air it is a keyboard: each axis is 0 or
// +-450. Analog air directions could strafe perfectly without turning the view, which would ruin a leaderboard, so the
// phone's style refuses them too (styles.ts); what is sent here already keeps to that. AirStick below is the A and D of a
// strafe: the left thumb rocks from side to side with the swings of the view, as fingers do on the keys.

import { IN_BACK, IN_FORWARD, IN_MOVELEFT, IN_MOVERIGHT } from "../input";

/** A full key press (cl_forwardspeed / cl_sidespeed, input.ts). The sim clamps it to the run speed. */
export const KEY_MOVE = 450;
/** The highest run speed (the sim's cap): a wish of this much and a key press run the same. */
export const RUN_SPEED = 260;
/** The slowest walk, just past the dead zone. Much less doesn't overcome the ground's friction. */
export const WALK_SPEED = 85;
/** This much of a push is a full one: the thumb needn't reach the very edge. */
export const FULL_PUSH = 0.95;
/** Forward stays held in the air under this speed: it carries a hop from a standstill onto a step. */
export const AIR_FORWARD = 100;
export interface Stick {
  /** Degrees from forward, right positive, -180 to 180. */
  angle: number;
  /** 0 (dead zone) to 1 (the edge). */
  push: number;
}

/** The thumb `dx`, `dy` px (screen: right, down) from the stick's middle; `radius`: the px of a full push. */
export function readStick(dx: number, dy: number, radius: number, deadZone: number): Stick | null {
  const r = Math.min(1, Math.hypot(dx, dy) / radius);
  if (!(r > deadZone)) return null;
  return { angle: (Math.atan2(dx, -dy) * 180) / Math.PI, push: (r - deadZone) / (1 - deadZone) };
}

/** The wish speed of a push on the ground (u/s). */
export const groundSpeed = (push: number): number => (push >= FULL_PUSH ? RUN_SPEED : WALK_SPEED + ((RUN_SPEED - WALK_SPEED) * push) / FULL_PUSH);

/** The nearest of the eight keyboard directions: [forward, side], each -1, 0 or 1. */
export function keys8(angle: number): [number, number] {
  const a = Math.abs(angle);
  return [a < 67.5 ? 1 : a > 112.5 ? -1 : 0, a > 22.5 && a < 157.5 ? Math.sign(angle) : 0];
}

/** On the ground: the stick's own direction, at the speed of its push. */
export function groundMove(s: Stick): [number, number] {
  const v = s.push >= FULL_PUSH ? KEY_MOVE : groundSpeed(s.push);
  const a = (s.angle * Math.PI) / 180;
  return [Math.round(v * Math.cos(a)) + 0, Math.round(v * Math.sin(a)) + 0]; // (+ 0: no -0)
}

/** px the air stick's middle trails the thumb by at most, so a push from anywhere on the pad is a short one. */
export const AIR_TRAIL = 16;
/** The stick within this of straight ahead (degrees) is forward, which leaves A and D to the style... */
export const AIR_AHEAD = 30;
/** ...and, once forward, stays it to here: a thumb that leans on the way up isn't strafing yet. */
export const AIR_AHEAD_KEEP = 45;
/** This far round it is back (S, the brake). Narrow, as a thumb rocking from its corner swings down on one side. */
export const AIR_BACK = 148;
/** ...and only this many px under where the thumb went down: relaxing it after a run-up must never brake. */
export const BRAKE_PX = 42;
/** The px a reversal takes follow the dead zone between these: under the first a resting thumb flickers. */
export const FLIP_MIN = 4;
export const FLIP_MAX = 12;

/**
 * The stick in the air, fed every position of the thumb. Its middle follows the thumb at AIR_TRAIL px, and a side key
 * flips straight to the other as soon as the thumb comes back `dead` px from the furthest it went, wherever it is on the
 * pad: no way back to a middle first, no gap without a key. Holding still holds the key.
 */
export class AirStick {
  /** -1 A, 1 D, 0 neither. */
  side = 0;
  /** 1 forward, -1 back, with no side key. */
  lead = 0;
  /** The thumb leans forward too (W with A or D, at a standstill's speed). */
  private leans = false;
  private x = 0;
  private y = 0;
  /** Where the thumb went down (up and down only), and whether it is now above that. */
  private home = 0;
  private above = false;
  /** The furthest the thumb went the way of `side`. */
  private far = 0;

  /** The thumb is down, the middle at x, y (px). */
  start(x: number, y: number): void {
    this.x = x;
    this.y = this.home = y;
    this.above = false;
    this.side = this.lead = 0;
    this.leans = false;
  }

  /** The thumb at x, y; `dead`: px that do nothing. */
  move(x: number, y: number, dead: number): void {
    const flip = Math.min(FLIP_MAX, Math.max(FLIP_MIN, dead));
    this.above = this.home - y >= flip;
    // Up out of a pull: the brake is off as soon as the thumb is.
    if (this.lead < 0 && y - this.home < BRAKE_PX) this.lead = 0;
    if (this.side) {
      if ((x - this.far) * this.side > 0) this.far = x;
      else if ((this.far - x) * this.side >= flip) {
        this.side = -this.side;
        this.far = x;
        this.leans = false;
        // The middle goes to the other side of the thumb with it.
        this.x = x - this.side * flip;
        this.y = y;
        return;
      }
    }
    let dx = x - this.x, dy = y - this.y;
    const r = Math.hypot(dx, dy);
    if (r > AIR_TRAIL) {
      const k = AIR_TRAIL / r;
      this.x = x - (dx *= k);
      this.y = y - (dy *= k);
    }
    if (r < flip) return;
    const angle = (Math.atan2(dx, -dy) * 180) / Math.PI;
    const a = Math.abs(angle);
    this.leans = a < 67.5;
    if (a <= (this.lead > 0 ? AIR_AHEAD_KEEP : AIR_AHEAD)) (this.lead = 1), (this.side = 0);
    else if (a >= AIR_BACK) {
      // Down, but not under where it started: a thumb coming back from forward. A side key it holds stays held.
      if (y - this.home >= BRAKE_PX) (this.lead = -1), (this.side = 0);
      else if (!this.side) this.lead = 0;
    }
    else {
      const side = Math.sign(angle);
      if (side !== this.side) (this.side = side), (this.far = x);
      this.lead = 0;
    }
  }

  /** The keys: [forward, side], each -1, 0 or 1. W only while `slow`: at speed it costs gain, and does nothing else. */
  keys(slow: boolean): [number, number] {
    if (this.side) return [slow && this.leans ? 1 : 0, this.side];
    return [this.lead > 0 ? (slow && this.above ? 1 : 0) : this.lead, 0];
  }
}

/** The view counts as turning this long after a finger last turned it: over the still moment where a swing turns back. */
export const TURNING_MS = 150;

/** The movement buttons of a [forward, side] pair of signs. */
export const moveBits = (f: number, s: number): number => (f > 0 ? IN_FORWARD : f < 0 ? IN_BACK : 0) | (s > 0 ? IN_MOVERIGHT : s < 0 ? IN_MOVELEFT : 0);

/** Swipe acceleration: nothing under ACCEL_FROM px/s, all of it at ACCEL_FULL, where setting 1 turns 1 + ACCEL_MOST as far. */
export const ACCEL_FROM = 150;
export const ACCEL_FULL = 1500;
export const ACCEL_MOST = 2;

/** How much further a swipe at `speed` px/s turns; exactly 1 with acceleration off. */
export function accelGain(accel: number, speed: number): number {
  if (!(accel > 0)) return 1;
  return 1 + accel * ACCEL_MOST * Math.min(1, Math.max(0, (speed - ACCEL_FROM) / (ACCEL_FULL - ACCEL_FROM)));
}

/** A finger's speed (px/s), smoothed over a few reports: their time stamps are coarse, and some share one. */
export class SwipeSpeed {
  private v = 0;
  private owed = 0;
  constructor(private t: number) {}
  move(dist: number, t: number): number {
    this.owed += dist;
    const dt = t - this.t;
    if (dt >= 1) {
      this.v += ((this.owed * 1000) / dt - this.v) * (1 - Math.exp(-dt / 25));
      this.t = t;
      this.owed = 0;
    }
    return this.v;
  }
}
