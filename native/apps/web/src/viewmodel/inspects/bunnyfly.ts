// Bunnyfly (balisong) inspects: Flip Check -> Flip Flops -> Aerial (tap F, re-press to chain; hold F during the Flip
// Flops to keep flipping). The Quiet inspect style plays the shared blade check (quiet.ts) first: latched, no flips.
// Original motion built on the real object's mechanism (knives/balisong.ts): every trick starts and ends open and
// latched, knocks the latch off first, and the handles only ever swing away from each other.
//
// Rig contract (knives/bunnyfly.ts, rig.ts EXTRA_BONES): Knife_Handle is the SAFE handle (the one the fist keeps),
// state.angles = [blade (pin A, relative to the safe handle), bite (pin B, relative to the blade), latch] in degrees,
// all in [0, 180]: 0 open / latched open, 180 closed / latched closed, latch 90 hanging free. The clips write those
// angles (the viewmodel solves the bones after them) and re-centre the closed bundle in the fist like the hold does
// (state.offset y = -2 pinY when closed). Without the extra bones (state null) the clips still play the arm, finger
// and whole-knife motion: the balisong just doesn't open.
//
// Hand (knives/balisong.ts handFor): the fingers keep the safe handle and make way for the bite handle as it passes,
// the thumb lifts off both while anything swings, the wrist throws every swing a little ahead of it. Closing turns the
// parts one way round the pins, opening the other way.

import { concat } from "../../player/bunny/rig";
import { biteTurn, ease, flipClear, flipHand, handFor, latchFree, swing, type Flip } from "../knives/balisong";
import { palmNormalLocal } from "../knives/bayonet";
import { BFLY } from "../rig";
import { openFinger, openThumb, presented, PRESENT, squeeze } from "./common";
import { rotAbout } from "../math";
import { bump, col, D2R, E, hop, track, Xf, type V3 } from "./kit";
import { inspectSet, type InspectClip, type InspectCtx } from "./types";

const X = new Xf();
const BUNDLE = 2 * BFLY.pinY;
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const hump = (t: number, a: number, b: number) => Math.sin(Math.PI * clamp01((t - a) / (b - a))) ** 2;

/**
 * Sets the balisong angles, and moves the knife by the closed bundle's re-centring for that closedness (relative to
 * what the hold layer applied this frame: knives/bunnyfly.ts keeps the closed bundle centred in the fist).
 */
function balisong(W: Float32Array, ctx: InspectCtx, blade: number, bite: number, latch: number): void {
  const st = ctx.state;
  if (!st || st.angles.length < 3) return;
  st.angles[0] = blade;
  // (What the hold has there is the idle's play on its way out: the trick takes over from it.)
  st.angles[1] = Math.min(180, bite + st.angles[1]);
  st.angles[2] = Math.min(180, latch + st.angles[2]);
  const closed = clamp01(blade / 180);
  const d = -BUNDLE * closed * closed * (3 - 2 * closed) - st.offset[1];
  if (Math.abs(d) > 1e-4) {
    const k = ctx.arm.kb * 12;
    const dx = W[k + 1] * d, dy = W[k + 5] * d, dz = W[k + 9] * d;
    for (const i of ctx.arm.knife) (W[i * 12 + 3] += dx), (W[i * 12 + 7] += dy), (W[i * 12 + 11] += dz);
  }
}

/**
 * Held in the thumb and index while the other fingers are open, the knife turns flat to the palm and rides a little
 * off it (knives/balisong.ts flipClear): the parts swinging round the heel of the hand clear the palm.
 */
const CLEAR = new Float32Array(12), KM = new Float32Array(12);
function lift(W: Float32Array, ctx: InspectCtx, k: number, off: number): void {
  if (k <= 0 || !ctx.knife) return;
  flipClear(k, palmNormalLocal(ctx.knife), CLEAR, off);
  for (const i of ctx.arm.knife) {
    concat(W, i * 12, CLEAR, 0, KM, 0);
    W.set(KM, i * 12);
  }
}

/** How far each finger opens to let the bite handle by, and the thumb to let everything by (of common.ts's open hand). */
const WAY = { index: 0.78, middle: 0.82, ring: 0.92, pinky: 0.84, thumb: 0.68 };
const HAND = flipHand();
/**
 * The hand through a flip: fingers, thumb and the knife's place in them. `free` (0..1): everything lets go as well, for
 * a toss.
 */
function carry(W: Float32Array, ctx: InspectCtx, f: Flip, t: number, free = 0, closing = false): void {
  const h = handFor(f, t, HAND);
  if (h.lift < 1e-3 && h.thumb < 1e-3 && !free) return;
  const hf = ctx.arm.frame(W);
  lift(W, ctx, h.lift * (1 - free), 0.2 * h.lift * (1 - free) + 0.25 * h.open);
  for (const k of ["index", "middle", "ring", "pinky"] as const) openFinger(ctx, W, hf, k, Math.max(h[k] * WAY[k], h.open * UNDER[k], free * AIR[k]), undefined, undefined, 0, closing);
  openThumb(ctx, W, hf, Math.max(h.thumb * WAY.thumb, free * 0.62), closing);
}
/** The open hand under a toss: loose and a little cupped, ready to catch. */
/** Under a roll: flat enough to pass over, the index still behind the pins. */
const UNDER = { index: 0.7, middle: 0.95, ring: 0.98, pinky: 1 };
const AIR = { index: 0.72, middle: 0.66, ring: 0.62, pinky: 0.64 };

/** The presented arm, plus a roll / pitch, and the wrist: flex, and `turn` about the pin axis (deg, + = the opening way round). */
function arm(W: Float32Array, ctx: InspectCtx, p: number, roll: number, pitch: number, flex: number, turn: number, shift: V3 = [0, 0, 0]): void {
  const s = PRESENT.shift;
  // (Lower than the other knives' tricks: the parts swing a handle's length above the fist and stay in the picture.)
  ctx.arm.arm(W, PRESENT.roll * 0.7 * p + roll, (PRESENT.pitch - 5) * p + pitch, PRESENT.yaw * p, [s[0] * p + shift[0], s[1] * p + shift[1], (s[2] - 0.9) * p + shift[2]]);
  // Wrist deviation turns the knife about its pin axis (~0.82 deg per deg on this hold).
  ctx.arm.wrist(W, flex, turn / 0.82);
}

/** The whole knife turns about the pinch, thumb and index on the pins (deg, + = the opening way round). */
const PINCH: V3 = [0, 0, BFLY.pinZ - 1.9];
const RM = new Float32Array(12);
function rollAbout(W: Float32Array, ctx: InspectCtx, deg: number): void {
  if (!(deg % 360)) return;
  rotAbout([1, 0, 0], deg * D2R, PINCH, RM);
  for (const i of ctx.arm.knife) {
    concat(W, i * 12, RM, 0, KM, 0);
    W.set(KM, i * 12);
  }
}

/** A latch track: locked open until `off` (knocked off over 0.06 s), hanging free, swung home over [home, home + 0.08]. */
function latchTrack(t: number, off: number, home: number, turn: (t: number) => number): number {
  if (t < off) return 0;
  if (t < off + 0.06) return ease(t, off, off + 0.06, 0, latchFree(t, turn));
  if (t < home) return latchFree(t, turn);
  if (t < home + 0.08) return ease(t, home, home + 0.08, latchFree(t, turn), 0);
  return swing(t, home, home + 0.08, 90, 0, 5);
}

// -------------------------------------------------------------------------------------------------
// Flip Check (base): the latch knocked off, a closing (the blade swings down into the safe handle with the bite handle
// riding on it, the bite handle wraps round onto it), the closed bundle rolls once round the thumb and index, and the end
// of the roll throws it open again; the latch home, and the hand turns the open knife to show its face.

const FC = { len: 3.1, enter: 0.32, exit: 2.55, open: 0.55 };
const FC_FLIP: Flip = {
  len: 2,
  blade: (t) => (t < 1.2 ? swing(t, 0.42, 0.58, 0, 180) : swing(t, 1.52, 1.7, 180, 0)),
  bite: (t) => (t < 1.0 ? swing(t, 0.53, 0.7, 0, 180) : swing(t, 1.38, 1.56, 180, 0)),
  roll: (t) => 360 * E.io((t - 0.94) / 0.44),
};
const fcTurn = (t: number) => biteTurn(FC_FLIP.blade(t), FC_FLIP.bite(t)) + FC_FLIP.roll!(t);

export const flipCheck: InspectClip = {
  id: "flip-check",
  name: "Flip Check",
  len: FC.len,
  enter: FC.enter,
  exit: FC.exit,
  open: FC.open,
  cues: [
    { t: 0.42, type: "flip" },
    { t: 0.58, type: "catch" },
    { t: 0.7, type: "catch" },
    { t: 1.0, type: "flip" },
    { t: 1.56, type: "catch" },
    { t: 1.7, type: "catch" },
  ],
  apply(W, t, ctx) {
    const p = presented(t, FC.enter, FC.exit, FC.len);
    const roll = track([[0.4, 0], [0.62, 8, E.io], [0.9, -14, E.io], [1.2, 10, E.io], [1.62, -4, E.io], [1.95, 0, E.io], [2.22, -68, E.io], [2.42, -72, E.io], [2.72, 0, E.io]])(t);
    // The weight of it: the hand gives as the parts land, and rides up under the roll.
    const land = bump(t, 0.68, 0.94) + 1.2 * bump(t, 1.68, 2.0), ride = hump(t, 0.9, 1.5);
    arm(W, ctx, p, roll, -3.5 * land + 3 * ride, 6 * land - 5 * ride, handFor(FC_FLIP, t, HAND).throw, [0, 0, 0.5 * ride - 0.45 * land]);
    carry(W, ctx, FC_FLIP, t);
    balisong(W, ctx, FC_FLIP.blade(t), FC_FLIP.bite(t), latchTrack(t, 0.32, 1.78, fcTurn));
    rollAbout(W, ctx, FC_FLIP.roll!(t));
  },
};

// -------------------------------------------------------------------------------------------------
// Flip Flops (chain 1): closings and openings back to back, each throw picking up as the last one lands (hold F: it
// keeps flipping); then the latch home.

const FF = { len: 2.85, enter: 0.32, exit: 2.22, open: 0.6, t0: 0.44, P: 183 / 240, n: 2 };
const ffEnd = FF.t0 + FF.P * FF.n;
/**
 * One cycle's phase (s into it), or -1 outside the cycles. A cycle starts and ends at rest, open (every throw and its
 * bounces fit inside it), so the hold loop's seam is invisible.
 */
const ffPh = (t: number) => (t >= FF.t0 && t <= ffEnd ? (t - FF.t0) % FF.P : -1);
const FF_FLIP: Flip = {
  len: ffEnd + 0.2,
  blade(t) {
    const u = ffPh(t);
    return u < 0 ? 0 : u < 0.4 ? swing(u, 0.03, 0.18, 0, 180) : swing(u, 0.47, 0.63, 180, 0);
  },
  bite(t) {
    const u = ffPh(t);
    return u < 0 ? 0 : u < 0.33 ? swing(u, 0.14, 0.3, 0, 180) : swing(u, 0.34, 0.5, 180, 0);
  },
};
const ffTurn = (t: number) => biteTurn(FF_FLIP.blade(t), FF_FLIP.bite(t));
/** The latch of a cycle: the same swing in each, from what the cycle before it left (the loop's seam). */
const ffLatch = (t: number) => latchTrack(t, FF.t0 - 0.1, ffEnd + 0.04, ffTurn);

export const flipFlops: InspectClip = {
  id: "flip-flops",
  name: "Flip Flops",
  len: FF.len,
  enter: FF.enter,
  exit: FF.exit,
  open: FF.open,
  // (From rest to rest: past a cycle's last throw, before the hand starts on the next.)
  loop: [FF.t0 + 0.61, FF.t0 + FF.P + 0.61],
  cues: Array.from({ length: FF.n }, (_, i) => FF.t0 + i * FF.P).flatMap((c) => [
    { t: c + 0.03, type: "flip" as const },
    { t: c + 0.18, type: "catch" as const },
    { t: c + 0.3, type: "catch" as const },
    { t: c + 0.5, type: "catch" as const },
    { t: c + 0.63, type: "catch" as const },
  ]),
  apply(W, t, ctx) {
    const p = presented(t, FF.enter, FF.exit, FF.len);
    const u = Math.max(0, ffPh(t)) / FF.P;
    // The arm keeps time: it rolls into the closing and out of the opening, once a cycle.
    const beat = Math.sin(2 * Math.PI * u) * Math.sin(Math.PI * u), sink = Math.sin(Math.PI * u) ** 2;
    const end = bump(t, ffEnd - 0.1, ffEnd + 0.32);
    arm(W, ctx, p, 9 * beat - 8 * end, 2.5 * beat - 3 * end, 5 * end - 4 * beat, handFor(FF_FLIP, t, HAND).throw, [0, 0, 0.35 * sink - 0.5 * end]);
    carry(W, ctx, FF_FLIP, t);
    balisong(W, ctx, FF_FLIP.blade(t), FF_FLIP.bite(t), ffLatch(t));
  },
};

// -------------------------------------------------------------------------------------------------
// Aerial (chain 2, the cap): a quick closing in the hand, the closed bundle tossed up turning end over end; the
// handles swing open in the air, and the hand gives under it as it lands, open, and closes on both handles.

const AE = { len: 2.9, enter: 0.32, exit: 2.3, open: 9, toss: 0.76, catch: 1.36 };
const AE_FLIP: Flip = {
  len: 2,
  blade: (t) => (t < AE.toss ? swing(t, 0.4, 0.54, 0, 180) : ease(t, 0.92, 1.2, 180, 0)),
  bite: (t) => (t < AE.toss ? swing(t, 0.5, 0.65, 0, 180) : ease(t, 0.88, 1.14, 180, 0)),
};
/** In the hand only the closing: what the parts do in the air is not in its way. */
const AE_HAND: Flip = { len: 1, blade: (t) => swing(t, 0.4, 0.54, 0, 180), bite: (t) => swing(t, 0.5, 0.65, 0, 180) };
/** One turn end over end, the opening way round, as it left the hand: even, a little slower into the catch. */
const aeTumble = (t: number) => {
  const x = clamp01((t - AE.toss) / (AE.catch - AE.toss - 0.03));
  return 360 * (x + 0.16 * Math.sin(Math.PI * x) * x * (1 - x) * 4 * 0.5);
};
const aeTurn = (t: number) => biteTurn(AE_FLIP.blade(t), AE_FLIP.bite(t)) + (t > AE.toss && t < AE.catch ? aeTumble(t) : t >= AE.catch ? 360 : 0);
const aeUp = (t: number) => hop(t, AE.toss, AE.catch, 6.2);
const aeOut = (t: number) => (t <= AE.toss || t >= AE.catch ? 0 : 2.4 * Math.sin((Math.PI * (t - AE.toss)) / (AE.catch - AE.toss)) ** 0.7);

export const aerial: InspectClip = {
  id: "aerial",
  name: "Aerial",
  len: AE.len,
  enter: AE.enter,
  exit: AE.exit,
  open: AE.open,
  free: [[AE.toss, AE.catch]],
  cues: [
    { t: 0.4, type: "flip" },
    { t: 0.54, type: "catch" },
    { t: 0.65, type: "catch" },
    { t: AE.toss, type: "spin" },
    { t: AE.catch, type: "catch" },
  ],
  apply(W, t, ctx) {
    const p = presented(t, AE.enter, AE.exit, AE.len);
    // Down to load, up through the release, and the hand waits under it, then gives with it and comes back.
    const load = track([[0.64, 0], [0.73, 1, E.io], [0.8, -0.8, E.out], [1.06, 0, E.io], [1.3, -0.3, E.io], [AE.catch, -0.2]])(Math.min(t, AE.catch)) * (t > AE.catch ? Math.max(0, 1 - (t - AE.catch) / 0.12) : 1);
    const dip = t > AE.catch ? Math.exp(-(t - AE.catch) / 0.13) * Math.sin(Math.PI * clamp01((t - AE.catch) / 0.26)) * 1.5 : 0;
    const roll = track([[1.66, 0], [1.9, -64, E.io], [2.06, -68, E.io], [2.36, 0, E.io]])(t);
    arm(W, ctx, p, roll, 5 * load - 7 * dip, 10 * load + 9 * dip, t < AE.toss ? handFor(AE_HAND, t, HAND).throw : 0, [0, 0, -0.7 * load - 1.0 * dip]);
    const free = t < AE.toss - 0.05 ? 0 : t < AE.catch - 0.02 ? E.io((t - AE.toss + 0.05) / 0.08) : 1 - squeeze((t - AE.catch + 0.02) / 0.17);
    carry(W, ctx, AE_HAND, t < AE.toss ? t : 9, free, t > AE.catch - 0.02);
    balisong(W, ctx, AE_FLIP.blade(t), AE_FLIP.bite(t), latchTrack(t, 0.32, AE.catch + 0.12, aeTurn));
    const up = aeUp(t), out = aeOut(t), a = t > AE.toss && t < AE.catch ? aeTumble(t) : 0;
    if (up || a) {
      // Turn about the knife's own pin axis (in hand coordinates), through the bundle.
      const f = ctx.arm.frame(W);
      const kx = col(W, ctx.arm.kb, 0);
      const ax: V3 = [kx[0] * f.ax[0] + kx[1] * f.ax[1] + kx[2] * f.ax[2], kx[0] * f.w[0] + kx[1] * f.w[1] + kx[2] * f.w[2], kx[0] * f.n[0] + kx[1] * f.n[1] + kx[2] * f.n[2]];
      X.reset().rot(ax, a).move([0, up, out]);
      ctx.arm.knifeXf(W, X, f);
    }
  },
};

export const BUNNYFLY_INSPECTS = inspectSet("bunnyfly", [flipCheck, flipFlops, aerial], 8);
