// Inspects for the v0.0.38 garden knives (knives/carrotbayonet.ts, parsnip.ts, radish.ts, leek.ts, sprouts.ts): one
// trick of their own each (the chain's first, a tap of F), then a trick from an existing set that suits the shape.
//
//   bayonet  Present Arms -> Thorn Toss -> Double Toss    (bayonets.ts tosses)
//   parsnip  Needle Roll  -> Pinwheel -> Backspin          (bayonets.ts finger spins)
//   radish   Weight Check -> Hop Flip                      (carrot.ts)
//   leek     Salute       -> Twirl                         (daikon.ts)
//   sprouts  Tuning Fork  -> Pinwheel -> Backspin          (the twin points pinwheel)
//
// Grounded, original beats; no tosses above the hand except where the knife is light (the stiletto's roll is in the
// fingers). The quiet style plays the shared Quiet Check first (quiet.ts) for every one.

import { hands, presented, PRESENT, openFinger } from "./common";
import { bump, col, E, hop, pos, track, Xf, type V3 } from "./kit";
import { keys, put, REST, type Pose } from "./tools";
import type { InspectClip, InspectCtx } from "./types";

const X = new Xf();

function arm(W: Float32Array, ctx: InspectCtx, p: number, roll: number, pitch: number, yaw: number, shift: V3, flex: number, dev: number): void {
  const s = PRESENT.shift;
  ctx.arm.arm(W, PRESENT.roll * p + roll, PRESENT.pitch * p + pitch, PRESENT.yaw * p + yaw, [s[0] * p + shift[0], s[1] * p + shift[1], s[2] * p + shift[2]]);
  ctx.arm.wrist(W, flex, dev);
}

/** The held knife's long axis (z) in hand coordinates and a point at knife-local z on it. */
function knifeZ(W: Float32Array, ctx: InspectCtx, z: number): { z: V3; at: V3 } {
  const a = ctx.arm, f = a.frame(W);
  const kz = col(W, a.kb, 2), o = pos(W, a.kb);
  const d: V3 = [kz[0] * f.ax[0] + kz[1] * f.ax[1] + kz[2] * f.ax[2], kz[0] * f.w[0] + kz[1] * f.w[1] + kz[2] * f.w[2], kz[0] * f.n[0] + kz[1] * f.n[1] + kz[2] * f.n[2]];
  return { z: d, at: a.toHand(f, [o[0] + kz[0] * z, o[1] + kz[1] * z, o[2] + kz[2] * z]) };
}

// -------------------------------------------------------------------------------------------------
// Present Arms (Carrot Bayonet): the fist comes up square, the blade upright in front; the forearm turns the edge to
// you crisply, holds a beat, turns the flat back, and it returns. Drill-square: quick moves, still holds.

const PA = { len: 2.5, enter: 0.3, exit: 1.95, open: 0.5 };
export const presentArms: InspectClip = {
  id: "present-arms",
  name: "Present Arms",
  len: PA.len,
  enter: PA.enter,
  exit: PA.exit,
  open: PA.open,
  cues: [{ t: 0.62, type: "catch" }, { t: 1.42, type: "catch" }],
  apply(W, t, ctx) {
    const p = presented(t, PA.enter, PA.exit, PA.len);
    const edge = track([[0.45, 0], [0.62, -78, E.out], [1.25, -78], [1.42, 0, E.out]])(t);
    const tap = bump(t, 0.6, 0.85) + bump(t, 1.4, 1.65);
    arm(W, ctx, p, edge, -8 * p - 2 * tap, -6 * p, [0, 0, 0.4 * p], 2 * tap, 0);
  },
};

// -------------------------------------------------------------------------------------------------
// Needle Roll (Parsnip Stiletto): the fingers ease and the stiletto rolls once about its own length between the thumb
// and fingers (its four edges catching the light), then the wrist brings the point toward you for a look along it.

const NR = { len: 2.7, enter: 0.3, exit: 2.15, open: 0.55, r0: 0.5, r1: 1.05 };
export const needleRoll: InspectClip = {
  id: "needle-roll",
  name: "Needle Roll",
  len: NR.len,
  enter: NR.enter,
  exit: NR.exit,
  open: NR.open,
  cues: [{ t: NR.r0, type: "spin" }, { t: NR.r1, type: "catch" }],
  apply(W, t, ctx) {
    const p = presented(t, NR.enter, NR.exit, NR.len);
    const look = track([[1.25, 0], [1.6, 1, E.io], [1.85, 1], [2.1, 0, E.io]])(t);
    arm(W, ctx, p, 0, -4 * look, 10 * look, [0, 0, 0], 4 * look, -22 * look);
    // Fingers ease (not let go) for the roll.
    const ease = Math.sin(Math.PI * Math.min(1, Math.max(0, (t - NR.r0 + 0.08) / (NR.r1 - NR.r0 + 0.16)))) ** 2;
    if (ease > 0) {
      const hf = ctx.arm.frame(W);
      for (const f of ["middle", "ring", "pinky"] as const) openFinger(ctx, W, hf, f, 0.45 * ease, undefined, undefined, 0, t > (NR.r0 + NR.r1) / 2);
    }
    const roll = 360 * E.io(Math.min(1, Math.max(0, (t - NR.r0) / (NR.r1 - NR.r0))));
    if (roll > 0 && roll < 360) {
      const { z, at } = knifeZ(W, ctx, 0);
      X.reset().rot(z, roll, at);
      ctx.arm.knifeXf(W, X);
    }
  },
};

// -------------------------------------------------------------------------------------------------
// Weight Check (Radish Kukri): presented, the fingers open and the kukri hops a little out of the palm twice (no
// spin: it's heavy), landing with a dip each time; then the forearm turns it to show the bend and it settles.

const WC = { len: 2.8, enter: 0.3, exit: 2.25, open: 0.6, h1: [0.5, 0.78] as [number, number], h2: [0.98, 1.24] as [number, number] };
export const weightCheck: InspectClip = {
  id: "weight-check",
  name: "Weight Check",
  len: WC.len,
  enter: WC.enter,
  exit: WC.exit,
  open: WC.open,
  free: [WC.h1, WC.h2],
  cues: [{ t: WC.h1[1], type: "catch" }, { t: WC.h2[1], type: "catch" }],
  apply(W, t, ctx) {
    const p = presented(t, WC.enter, WC.exit, WC.len);
    const dip = bump(t, WC.h1[1] - 0.02, WC.h1[1] + 0.3) + bump(t, WC.h2[1] - 0.02, WC.h2[1] + 0.35);
    const lift = bump(t, WC.h1[0] - 0.1, WC.h1[0] + 0.05) + bump(t, WC.h2[0] - 0.1, WC.h2[0] + 0.05);
    const show = track([[1.45, 0], [1.75, -70, E.io], [1.95, -70], [2.2, 0, E.io]])(t);
    arm(W, ctx, p, show, -6 * dip + 3 * lift, 0, [0, 0, -0.5 * dip + 0.2 * lift], 6 * dip, 0);
    hands(W, ctx, t, WC.h1[0] - 0.05, WC.h2[1] + 0.02);
    const h = hop(t, WC.h1[0], WC.h1[1], 1.1) + hop(t, WC.h2[0], WC.h2[1], 0.8);
    if (h > 0) {
      const tilt = 6 * Math.sin(Math.PI * Math.min(1, Math.max(0, (t - WC.h1[0]) / (WC.h2[1] - WC.h1[0]))));
      const { z, at } = knifeZ(W, ctx, 0);
      // Up the palm normal (out of the palm), a slight nose-down tilt in the air from the forward weight.
      X.reset().rot([z[1], -z[0], 0], tilt, at).move([0, 0, h]);
      ctx.arm.knifeXf(W, X);
    }
  },
};

// -------------------------------------------------------------------------------------------------
// Salute (Leek Saber): the hilt comes up before the face, the blade upright; a beat; a breath in, and the forearm turns
// over and lowers the blade across, flat to you, where it stops; a beat; and back to the carry. (The arm used to go the
// other way at each step: the hilt sank out of sight for the raise, and the lowered blade stood up off the edge of the
// view.)

const SA = { len: 3.0, enter: 0.45, exit: 2.4, open: 0.6 };
const FACE: Pose = [-8, 0, 14, 0, 0, 1.4, 4, 18, 0];
const LOW: Pose = [-72, -2, 8, 1.4, 0.3, 2.3, 8, 19, 0];
const saluteTo = keys([[0, REST], [0.46, FACE], [0.96, FACE], [1.12, [4, 4, 13, -0.3, 0, 1.6, 2, 14, 0]], [1.42, [-77, -4, 7.5, 1.5, 0.3, 2.1, 8, 21, 0], E.whip], [1.58, LOW], [2.02, LOW], [SA.len, REST]]);
export const salute: InspectClip = {
  id: "salute",
  name: "Salute",
  len: SA.len,
  enter: SA.enter,
  exit: SA.exit,
  open: SA.open,
  cues: [{ t: 1.22, type: "spin" }],
  apply(W, t, ctx) {
    put(W, ctx, saluteTo(t));
  },
};

// -------------------------------------------------------------------------------------------------
// Tuning Fork (Twin Sprouts): the wrist cocks and raps the twin shoots on the air like a fork on a table; they ring, a
// quick tremble that dies away while the fist carries them in as if to hear it; the fingers roll the pair over, one point crossing the other, and home.

const TF = { len: 2.7, enter: 0.4, exit: 2.1, open: 0.75, rap: 0.52 };
const COCK: Pose = [6, 5, 5, -0.2, -0.2, 1.4, -14, 2, 0];
const RAP: Pose = [-30, -5, 11, 1.4, 0.4, 1.2, 20, 17, 0];
const RING: Pose = [-18, -3, 12, 0.7, 0.2, 1.7, 5, 12, 0];
const HEAR: Pose = [-20, -2, 17, -0.5, -0.9, 2.2, 3, 12, 0];
const SHOW: Pose = [-34, -3, 14, 0, -0.4, 2.2, 6, 14, -180];
const fork = keys([[0, REST], [0.34, COCK], [TF.rap, RAP, E.in], [0.7, RING, E.out], [1.2, HEAR], [1.38, HEAR], [1.8, SHOW], [2.0, SHOW], [2.58, [0, 0, 0, 0, 0, 0, 0, 0, -360]], [TF.len, [0, 0, 0, 0, 0, 0, 0, 0, -360]]]);
export const tuningFork: InspectClip = {
  id: "tuning-fork",
  name: "Tuning Fork",
  len: TF.len,
  enter: TF.enter,
  exit: TF.exit,
  open: TF.open,
  cues: [{ t: TF.rap, type: "catch" }],
  apply(W, t, ctx) {
    const p = fork(t), s = t - TF.rap;
    if (s > 0 && s < 1.3) {
      // 11 Hz, slow enough to read at 60 fps; faded out by the turn.
      const ring = Math.exp(-s * 3.2) * (1 - E.io((s - 0.6) / 0.4)) * Math.min(1, s / 0.03) * Math.sin(s * 2 * Math.PI * 11);
      p[7] += 3.4 * ring;
      p[8] += 9 * ring;
    }
    put(W, ctx, p, 0.8 * E.io((t - 1.32) / 0.12) * (1 - E.io((t - 2.5) / 0.14)));
  },
};
