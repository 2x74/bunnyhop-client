// The Bunnyfly's balisong mechanism (knives/bunnyfly.ts mesh, inspects/bunnyfly.ts tricks): three rigid parts on pins,
// driven by KnifeState.angles = [blade, bite, latch] (degrees; rig.ts EXTRA_BONES, each turns by -angle about its
// local x, the pin axis):
//
//   blade  Bfly_Blade about pin A relative to the SAFE handle (Knife_Handle, the one the fist keeps): 0 open, 180 closed
//   bite   Bfly_Bite about pin B relative to the blade: 0 open, 180 closed over the edge
//   latch  Bfly_Latch about its hinge on the bite handle's butt: 0 locked across the butts with the knife open, 90
//          hanging free, 180 locked across them with the knife closed
//
// Why every angle stays in [0, 180]: in the blade's frame the safe handle hangs from pin A (y = +pinY) and the bite
// handle from pin B (y = -pinY), each a pair of liners no wider than its pin's distance from the centre line, with the
// pin end rounded about the pin. Turning blade in [0, 180] swings the safe handle through the +y side, bite in
// [0, 180] the bite handle through the -y side: they never cross y = 0, so they can't touch each other, whatever the
// two angles are (and any blend of two valid poses is valid: the box is convex). The blade turns between the liners
// (|x| < LINER_IN), and its tip never reaches the spacer at the far end of either handle. The latch hangs below the
// butts at every angle. Past 0 / 180 the handles would pass through each other (the old Fan Flips did): the stops
// (the tang's kicker, the handles meeting) are where the swings bounce. tests: apps/api/test/balisong.test.ts.
//
// Motion: everything here is a pure function of time (no springs, no state), so a seek, a replay or an export poses
// the same frame every time, at any frame rate.

import { BFLY } from "../rig";

/** Joint order in KnifeState.angles (bunnyfly.joints). */
export const BJ = { blade: 0, bite: 1, latch: 2 } as const;

/** Liner inner / outer face (|x|), handle half width (y, about its pin's line), handle ends (z). */
export const LINER_IN = 0.135, LINER_OUT = 0.33, HANDLE_HW = BFLY.pinY * 0.94, HANDLE_BOT = -2.8, HANDLE_TOP = BFLY.pinZ;
/** The latch hinge under the bite handle's butt (knife-local z) and the arm's reach across both butts. */
export const LATCH_Z = BFLY.latchZ, LATCH_REACH = 4 * BFLY.pinY - 0.2;

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

/** How long a stop's bounces last (s). */
export const BOUNCE_END = 0.13;

/**
 * A hinged part flung from `a` to `b` over [t0, t1]: it leaves at rest, gathers speed (constant angular acceleration:
 * the flick / its own weight), arrives at full speed against its stop and bounces back off it a few degrees (two
 * quick, damped bounces, more for a faster swing), then rests on it. Pure in t.
 */
export function swing(t: number, t0: number, t1: number, a: number, b: number, bounce?: number): number {
  if (t <= t0) return a;
  if (t < t1) {
    const x = (t - t0) / (t1 - t0);
    return a + (b - a) * x * x;
  }
  const speed = (2 * Math.abs(b - a)) / Math.max(1e-3, t1 - t0);
  const amp = bounce ?? clamp(0.0024 * speed, 0, 7);
  const u = t - t1;
  // (Faded out by BOUNCE_END: after it the part rests exactly on its stop, so a loop can start from there.)
  if (u >= BOUNCE_END || amp <= 0) return b;
  const fade = 1 - (u / BOUNCE_END) ** 2;
  return b + Math.sign(a - b) * amp * fade * Math.exp(-u / 0.035) * Math.abs(Math.sin((Math.PI * u) / 0.055));
}

/** Eased move (no impact): for the latch being pushed home and parts guided by a finger. */
export function ease(t: number, t0: number, t1: number, a: number, b: number): number {
  const x = clamp((t - t0) / (t1 - t0), 0, 1);
  return a + (b - a) * x * x * (3 - 2 * x);
}

/** The bite handle's turn in the safe handle's frame (deg about the pin axis) for these joint angles. */
export const biteTurn = (blade: number, bite: number) => -(blade + bite);

/** Impulse response of the hanging latch (a damped pendulum, ~6 Hz, half-damped) to its handle's turning. */
const LP = { w: 2 * Math.PI * 6, z: 0.5, span: 0.36, h: 1 / 240, gain: 0.55, max: 55 };

/**
 * The free latch: hangs at 90 and swings behind its handle when the handle turns (a damped pendulum driven by the
 * handle's angular acceleration), within +-LP.max so it never reaches the butts. `turn(t)` = the bite handle's turn
 * (biteTurn) at time t. Pure in t: it convolves the handle's recent motion (the last LP.span s) with the pendulum's
 * response.
 */
export function latchFree(t: number, turn: (t: number) => number): number {
  const { w, z, span, h, gain } = LP;
  const wd = w * Math.sqrt(1 - z * z);
  // phi(t) = -int g'(s) turn'(t - s) ds, g(s) = e^{-z w s} sin(wd s) / wd (g(0) = 0).
  let phi = 0;
  let prev = turn(t);
  for (let s = h; s <= span; s += h) {
    const cur = turn(t - s);
    const vel = (prev - cur) / h; // turn'(t - s + h/2)
    const sm = s - h / 2;
    const g1 = Math.exp(-z * w * sm) * (Math.cos(wd * sm) - ((z * w) / wd) * Math.sin(wd * sm));
    phi -= g1 * vel * h;
    prev = cur;
  }
  // The latch lags (turns the other way relative to the handle): its bone angle goes up as the handle turns positive.
  return 90 + clamp(-gain * phi, -LP.max, LP.max);
}

/** Valid joint angles (the stops): what any authored pose is clamped to. */
export function clampJoints(a: number[]): void {
  for (let i = 0; i < 3 && i < a.length; i++) a[i] = clamp(a[i], 0, 180);
}

/**
 * While the fingers are open for a flip (k 0..1), the thumb and index roll the knife about its long axis so the plane
 * the handles swing in lies flat to the palm (on this hold the pin axis is ~35 deg off the palm normal, so a part
 * swinging round the heel of the hand would climb into the palm), and hold it a little off the palm. Knife-local
 * transform (KnifeState.local / post-multiplied onto Knife_Handle). `n`: the palm normal, knife-local; `off`: further off
 * the palm still (units).
 */
export function flipClear(k: number, n: readonly number[], out: Float32Array, off = 0): Float32Array {
  const a = Math.atan2(n[1], n[0]) * k, c = Math.cos(a), s = Math.sin(a), d = FLIP_LIFT * k + off;
  out[0] = c, out[1] = -s, out[2] = 0, out[3] = n[0] * d;
  out[4] = s, out[5] = c, out[6] = 0, out[7] = n[1] * d;
  out[8] = 0, out[9] = 0, out[10] = 1, out[11] = n[2] * d;
  return out;
}
/** How far off the palm (units) the knife rides while the fingers are open for a flip. */
export const FLIP_LIFT = 0.45;

// -------------------------------------------------------------------------------------------------
// The hand. The fingers keep the safe handle through every flip: they only make way while the bite handle passes them,
// a little ahead of it, little finger first, and take the handle again behind it. The thumb lies across both handles, so
// it stays up while anything swings. All of it comes from the joints, so a hand always fits the flip it is doing.

/** A flip, as functions of time (s): the blade's and the bite handle's joints, and a turn of the whole knife about its pins. */
export interface Flip {
  /** Everything is at rest by then (s). */
  len: number;
  blade(t: number): number;
  bite(t: number): number;
  /** Whole turns about the pinch (deg, + the opening way round; 360 = home). */
  roll?(t: number): number;
}

/** What the hand does at a moment of a flip: how far each finger and the thumb are open (0..1), how far the knife is off the palm (0..1), the wrist's throw (deg, + the opening way round). */
export interface FlipHand {
  index: number;
  middle: number;
  ring: number;
  pinky: number;
  thumb: number;
  /** All the way open under a roll. */
  open: number;
  lift: number;
  throw: number;
}
export const flipHand = (): FlipHand => ({ index: 0, middle: 0, ring: 0, pinky: 0, thumb: 0, open: 0, lift: 0, throw: 0 });

const s01 = (x: number) => ((x = clamp(x, 0, 1)), x * x * (3 - 2 * x));
/** How far the bite handle is in the fingers' way (leaving them, or coming back). */
function crossing(f: Flip, t: number): number {
  const turn = f.blade(t) + f.bite(t);
  return s01((turn - 1) / 8) * (1 - s01((turn - 70) / 50));
}
/** The knife rolling over the fingers. */
function rolling(f: Flip, t: number): number {
  const roll = f.roll ? f.roll(t) % 360 : 0;
  return s01((roll - 20) / 90) * (1 - s01((roll - 325) / 35));
}
/** Anything out of its place at all. */
function moving(f: Flip, t: number): number {
  const b = f.blade(t), turn = b + f.bite(t), roll = f.roll ? f.roll(t) % 360 : 0;
  return Math.max(s01(Math.min(turn, 360 - turn) / 6), s01(Math.min(b, 180 - b) / 6), s01(Math.min(roll, 360 - roll) / 10));
}
/** The fingers' grip on the safe handle while the knife rides off the palm: not quite the fist. */
const RIDE = { index: 0.24, middle: 0.25, ring: 0.2, pinky: 0.19 };
const CHANNELS = ["index", "middle", "ring", "pinky", "thumb", "open", "lift", "throw"] as const;
/** Baked hands: samples per second, and the rest before a flip's start that is baked with it (s). */
const RATE = 240, PRE = 0.25;
const baked = new WeakMap<Flip, Float32Array>();

/** A flip's hand over its whole length, once (well under a millisecond): what handFor reads. */
function bake(f: Flip): Float32Array {
  const n = Math.ceil((f.len + 2 * PRE) * RATE) + 1;
  const time = (i: number) => i / RATE - PRE;
  const of = (g: (f: Flip, t: number) => number) => Float64Array.from({ length: n }, (_, i) => g(f, time(i)));
  const cross = of(crossing), move = of(moving), roll = of(rolling), turn = of((q, t) => (q.roll ? q.roll(t) : 0) - q.blade(t) - q.bite(t));
  // `g` averaged round i + lead under a bell this wide (s): the hand moves smoothly and starts before the handle does.
  const eased = (g: Float64Array, i: number, lead: number, width: number): number => {
    const c = i + lead * RATE, h = (width * RATE) / 2;
    let sum = 0, w = 0;
    for (let j = Math.ceil(c - h); j <= c + h; j++) {
      const k = 1 + Math.cos((Math.PI * (j - c)) / h);
      sum += k * g[j < 0 ? 0 : j >= n ? n - 1 : j], w += k;
    }
    return sum / w;
  };
  const out = new Float32Array(n * CHANNELS.length);
  for (let i = 0; i < n; i++) {
    const o = i * CHANNELS.length, up = Math.max(eased(move, i, 0.05, 0.17), eased(move, i, -0.06, 0.17));
    const way = (ride: number, lead: number) => ride * up + (1 - ride * up) * Math.max(eased(cross, i, lead, 0.15), eased(cross, i, -0.012, 0.1));
    out[o] = way(RIDE.index, 0.052);
    out[o + 1] = way(RIDE.middle, 0.058);
    out[o + 2] = way(RIDE.ring, 0.064);
    out[o + 3] = way(RIDE.pinky, 0.07);
    // (Up before anything moves, down only when it has landed: the parts come round through where it lies.)
    out[o + 4] = Math.max(eased(move, i, 0.05, 0.17), eased(move, i, -0.035, 0.17));
    out[o + 5] = f.roll ? eased(roll, i, 0.03, 0.16) : 0;
    out[o + 6] = up;
    // The wrist throws ahead of the parts, and gives back as they land.
    const throwing = eased(turn, i, 0.1, 0.12) - eased(turn, i, 0.04, 0.12), landing = eased(turn, i, -0.02, 0.12) - eased(turn, i, -0.08, 0.12);
    out[o + 7] = clamp(0.24 * throwing - 0.09 * landing, -24, 24);
  }
  return out;
}

export function handFor(f: Flip, t: number, out: FlipHand): FlipHand {
  let b = baked.get(f);
  if (!b) baked.set(f, (b = bake(f)));
  const n = b.length / CHANNELS.length, x = clamp((t + PRE) * RATE, 0, n - 1), i = Math.min(n - 2, Math.floor(x)), k = x - i;
  const o = i * CHANNELS.length, p = o + CHANNELS.length;
  for (let c = 0; c < CHANNELS.length; c++) out[CHANNELS[c]] = b[o + c] + (b[p + c] - b[o + c]) * k;
  return out;
}
