// Bunnyfly (knife-bunnyfly, Heirloom): a balisong. A slim carrot blade on an accent tang, two leaf-green handles (the
// SAFE handle on the spine side, the BITE handle on the edge side), each a pair of liners the blade folds in between,
// joined by a spacer at the butt, accent pin bolts, and a bunny-ear latch hinged on the bite handle's butt that swings
// across both butts to lock them together. Original design: a real balisong's mechanism, our garden look.
//
// Rig (first person; rig.ts EXTRA_BONES, BFLY pins): Knife_Handle = the safe handle (the one the fist holds),
// v_weapon.Bfly_Blade turns about pin A relative to it, v_weapon.Bfly_Bite about pin B relative to the blade,
// v_weapon.Bfly_Latch about its hinge under the bite handle's butt: KnifeState.angles = [blade, bite, latch], degrees,
// all in [0, 180] (knives/balisong.ts says why: the handles then never pass through each other). The mesh is authored
// open and latched (the bind pose, also the third-person knife).
//
//   draw    comes up closed and latched, the palm toward you; the latch knocked off, a flick of the wrist throws the bite
//           handle out and round (about pin B), the blade follows up out of the fist as the bite handle comes round into
//           the palm (about pin A), the fingers close on both handles and the latch swings home. The real "basic
//           opening": the bite handle goes once round the safe one.
//   idle    open and latched; now and then the fingers fan the bite handle out and click it home, or the thumb rubs
//           over the pin bolt
//   swings  latched open: a light, quick wrist (it's a slim blade on a long grip)
//
// For inspects: set state.angles inside the inspect's apply (KnifeHold.solve poses the bones after it). To keep the
// BITE handle in the fist instead, put bunnyflyHeldByBite(blade, bite) into state.local. Pivots: pinA / pinB / latch.

import { ring, type Paint } from "../../player/bunny/builder";
import { concat, invert34, type V3 } from "../../player/bunny/rig";
import { rotAbout, smooth } from "../math";
import { BFLY } from "../rig";
import { ease, flipClear, HANDLE_BOT, HANDLE_HW, LATCH_REACH, LATCH_Z, LINER_IN, LINER_OUT, latchFree, swing, biteTurn, flipHand, handFor, type Flip } from "./balisong";
import { attackFlavour, palmNormalLocal, reducedMotion } from "./bayonet";
import { ACCENT, CARROT_DARK, LEAF, LEAF_DARK, withHilt, type KnifeCtx } from "./ctx";
import { THUMB, tweak } from "./hold";
import { PART, type KnifeDef, type KnifeState } from "./types";

const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1];
const A = BFLY.pinY, PZ = BFLY.pinZ;
/** Blade from just above the pins to the tip: its tip stays short of the butt spacers at any angle (balisong.ts). */
const B0 = PZ + 0.28, B1 = PZ + 4.66;
const D2R = Math.PI / 180;
/** The liners' centre (|x|) and half thickness. */
const LX = (LINER_IN + LINER_OUT) / 2, LT = (LINER_OUT - LINER_IN) / 2;

/** One handle (side +1 safe, -1 bite): two liners, rounded about the pin at the top, a spacer at the butt. */
function handle(k: KnifeCtx, side: 1 | -1, bone?: string): void {
  const fp = k.view === "fp";
  const c = side * A;
  // Profile along z: [z, half width]. The pin end is a half circle about the pin (so the handle can turn about it
  // without its end sweeping past the centre line); the butt end has rounded corners; a slight waist under the
  // fingers and finger ridges (every third row a lighter green).
  const prof: [number, number][] = [];
  const nb = fp ? 4 : 2;
  for (let i = 0; i <= nb; i++) {
    const a = (i / nb) * (Math.PI / 2);
    prof.push([HANDLE_BOT + 0.16 * (1 - Math.sin(a)), HANDLE_HW * (0.55 + 0.45 * Math.sin(a))]);
  }
  const nm = fp ? 14 : 6;
  for (let i = 1; i < nm; i++) {
    const t = i / nm;
    const z = HANDLE_BOT + 0.16 + (PZ - HANDLE_BOT - 0.16) * t;
    prof.push([z, HANDLE_HW * (1 - 0.05 * Math.sin(t * Math.PI) ** 2)]);
  }
  const nt = fp ? 6 : 3;
  for (let i = 0; i <= nt; i++) {
    const a = (i / nt) * (Math.PI / 2);
    prof.push([PZ + HANDLE_HW * Math.sin(a), Math.max(0.03, HANDLE_HW * Math.cos(a))]);
  }
  const ridge = (i: number) => fp && i > nb + 1 && i < nb + nm - 1 && (i - nb) % 3 === 0;
  for (const xs of [-1, 1]) {
    // (Ridges bulge outward only: the inner face stays at LINER_IN, clear of the blade between the liners.)
    const rows = prof.map(([z, hw], i) => {
      const g = ridge(i) ? 1.12 : 1;
      return ring([xs * (LX + (g - 1) * LT), c, z], X, Y, LT * g, hw, fp ? 12 : 8, 3.4);
    });
    const paint = (i: number): Paint => (ridge(i) ? LEAF : LEAF_DARK);
    k.hilt("handle", () => k.surface(rows, { paint, bone, part: PART.grip, capStart: LEAF_DARK, capEnd: LEAF_DARK, name: "liner" }));
    // Pin bolt on the liner's outer face (accent), and a rivet at the butt (the spacer's screw).
    for (const [z, r] of [[PZ, 0.13], [HANDLE_BOT + 0.2, 0.075]] as const) {
      const x0 = xs * (LINER_OUT - 0.02), x1 = xs * (LINER_OUT + 0.045);
      k.hilt("fitting", () => k.surface([ring([x0, c, z], Y, Z, r, r, fp ? 10 : 6), ring([x1, c, z], Y, Z, r * 0.9, r * 0.9, fp ? 10 : 6)], { paint: () => ACCENT, bone, part: PART.guard, capStart: ACCENT, capEnd: ACCENT, name: "bolt" }));
    }
  }
  // The butt spacer between the liners (the blade's tip folds in just above it).
  {
    const zs = [HANDLE_BOT + 0.04, HANDLE_BOT + 0.1, HANDLE_BOT + 0.28, HANDLE_BOT + 0.33];
    const rows = zs.map((z, i) => ring([0, c, z], X, Y, LINER_IN + 0.01, HANDLE_HW * [0.62, 0.8, 0.8, 0.7][i], fp ? 10 : 6, 3));
    k.hilt("handle", () => k.surface(rows, { paint: () => LEAF_DARK, bone, part: PART.grip, capStart: LEAF_DARK, capEnd: LEAF_DARK, name: "spacer" }));
  }
  if (side < 0) {
    // The latch lug: a tab down from the bite handle's butt to the latch hinge (accent).
    const zs = [HANDLE_BOT + 0.12, HANDLE_BOT - 0.02, LATCH_Z - 0.02, LATCH_Z - 0.09];
    const rows = zs.map((z, i) => ring([0, c, z], X, Y, [0.12, 0.11, 0.1, 0.06][i], [0.14, 0.13, 0.12, 0.07][i], fp ? 10 : 6, 2.6));
    k.hilt("pommel", () => k.surface(rows, { paint: () => ACCENT, bone, part: PART.guard, capStart: ACCENT, capEnd: ACCENT, name: "latch" }));
  }
}

/** The latch (its own bone): authored locked open, its arm along +y under both butts, two bunny-ear tabs at its end. */
function latch(k: KnifeCtx): void {
  const fp = k.view === "fp";
  const bone = "Bfly_Latch";
  const y0 = -A, n = fp ? 7 : 4;
  // Hinge barrel (along x, through the lug).
  k.surface([ring([-0.15, y0, LATCH_Z], Y, Z, 0.07, 0.07, fp ? 10 : 6), ring([0.15, y0, LATCH_Z], Y, Z, 0.07, 0.07, fp ? 10 : 6)], { paint: () => ACCENT, bone, part: PART.guard, capStart: ACCENT, capEnd: ACCENT, name: "latch" });
  // Arm: a flat bar, thinner toward its tip.
  const rows: V3[][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    rows.push(ring([0, y0 + 0.02 + LATCH_REACH * t, LATCH_Z - 0.01 * t], X, Z, 0.1 - 0.02 * t, 0.05 - 0.01 * t, fp ? 10 : 6, 3));
  }
  k.surface(rows, { paint: () => ACCENT, bone, part: PART.guard, capStart: ACCENT, capEnd: ACCENT, name: "latch" });
  // Bunny ears off the tip, out and down (they hang clear of both butts at every latch angle).
  const tip = y0 + LATCH_REACH;
  for (const e of [-1, 1]) {
    const path: V3[] = [];
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      path.push([e * (0.04 + 0.1 * t), tip - 0.04 + 0.18 * t, LATCH_Z - 0.04 - 0.36 * t + 0.06 * t * t]);
    }
    k.leaf(path, (i) => 0.08 * Math.sin(((i + 0.4) / 4.8) * Math.PI) + 0.018, 0.045, [1, 0, 0], () => ACCENT, { bone, part: PART.guard, name: "latch" });
  }
}

function build(k: KnifeCtx): void {
  const fp = k.view === "fp";
  const blade = "Bfly_Blade";
  // Blade: a slim carrot, single-edged (edge toward the bite handle, -y), straight back then a gentle spear point.
  k.blade({
    n: 18,
    m: 12,
    center: (s) => [0, 0.06 * s * s, B0 + (B1 - B0) * s],
    width: (s) => 0.4 * Math.pow(Math.min(1, (1 - s) / 0.42), 0.75) + 0.015,
    thick: (s) => 0.1 * (1 - 0.6 * s) + 0.015,
    edge: -1,
    ex: 2.6,
    bone: blade,
    capStart: CARROT_DARK,
  });
  // Tang (accent) round both pins, between the liners: a rounded plate with the kicker on the edge side.
  {
    const rows = [PZ - 0.36, PZ - 0.26, PZ + 0.22, PZ + 0.3].map((z, i) => ring([0, -0.02 * (i < 2 ? 1 : 0), z], X, Y, [0.07, 0.1, 0.1, 0.09][i], [0.34, 0.44, 0.44, 0.38][i], fp ? 12 : 8, 3));
    k.surface(rows, { paint: () => ACCENT, bone: blade, part: PART.guard, capStart: ACCENT, capEnd: ACCENT, name: "tang" });
  }
  handle(k, 1);
  handle(k, -1, "Bfly_Bite");
  k.hilt("pommel", () => latch(k));
}

/**
 * Knife-local transform for Knife_Handle that keeps the BITE handle where the fist holds the knife (for flips that let
 * the safe handle swing): put it in KnifeState.local. Identity when open (both handles in the fist).
 */
export function bunnyflyHeldByBite(blade: number, bite: number, out = new Float32Array(12)): Float32Array {
  // Bite handle relative to the safe handle: T(pinA) Rx(-blade) T(pinB - pinA) Rx(-bite) T(-pinB).
  const a = new Float32Array(12), b = new Float32Array(12), m = new Float32Array(12);
  rotAbout(X, -blade * D2R, [0, A, PZ], a);
  rotAbout(X, -bite * D2R, [0, -A, PZ], b);
  concat(a, 0, b, 0, m, 0);
  // The bite handle stays where it is when open: Knife_Handle (safe) moves by the inverse.
  invert34(m, 0, out, 0);
  return out;
}

/** Wrist turn about the knife's pin axis (deg, + turns the blade from the knuckles' side toward the wrist's), as view-space wrist pitch / roll on the bunnyfly's hold. */
function flick(s: KnifeState, deg: number): void {
  s.wrist[2] += -0.89 * deg;
  s.wrist[0] += 0.54 * deg;
}

/** The draw's flip: up closed, the bite handle thrown out round pin B, the blade after it round pin A before it lands. */
const DRAW: Flip = {
  len: 0.7,
  blade: (t) => swing(t, 0.26, 0.42, 180, 0),
  bite: (t) => swing(t, 0.13, 0.285, 180, 0),
};
const drawTurn = (t: number) => biteTurn(DRAW.blade(t), DRAW.bite(t));
/** The draw's joint angles at t (s): [blade, bite, latch]. Held by the safe handle. */
export function bunnyflyDraw(t: number, out: number[] = [0, 0, 0]): number[] {
  // 1) the latch knocked off on the way up, 2) the bite handle thrown out, 3) the blade up out of the fist as the bite
  // handle comes round into the palm, 4) the latch swings home across the butts and clicks.
  out[0] = DRAW.blade(t);
  out[1] = DRAW.bite(t);
  out[2] = drawLatch(t);
  return out;
}
function drawLatch(t: number): number {
  if (t < 0.06) return 180;
  const free = latchFree(t, drawTurn);
  if (t < 0.12) return ease(t, 0.06, 0.12, 180, free);
  if (t < 0.45) return free;
  return t < 0.52 ? ease(t, 0.45, 0.52, free, 0) : swing(t, 0.45, 0.52, 90, 0, 6);
}

/**
 * The idle's play (KnifeState.rest): some seconds after the hand comes to rest the fingers fan the bite handle out and
 * pull it home with a click, some seconds later the thumb rubs over the pin bolt, and round again. Small on purpose:
 * it stays where the knife already is.
 */
const PLAY = { every: 17, fan: 4.5, fanLen: 1.05, thumb: 12.5, thumbLen: 1.25, out: 34 };
function idlePlay(s: KnifeState): void {
  const u = s.rest % PLAY.every, w = s.play;
  const f = u - PLAY.fan;
  if (f > 0 && f < PLAY.fanLen) {
    // The latch off, the handle out with the fingers, a breath, and the fingers bring it back against the other one.
    const open = f < 0.56 ? smooth(clamp01((f - 0.1) / 0.34)) : swing(f, 0.56, 0.7, 1, 0, 0.11);
    s.angles[1] = PLAY.out * w * open;
    s.angles[2] = w * (f < 0.8 ? 58 * smooth(clamp01((f - 0.02) / 0.16)) * (1 - 0.25 * open) : swing(f, 0.8, 0.9, 58, 0, 5));
    // (The fingers go a little ahead of the handle and stay behind it on the way back, little finger widest.)
    const fan = w * smooth(clamp01((f - 0.02) / 0.27)) * (1 - smooth(clamp01((f - 0.6) / 0.2)));
    for (let i = 0; i < 4; i++) s.fingers[i] = fan * FAN[i];
    const tick = Math.sin(Math.PI * clamp01((f - 0.5) / 0.4)) * w;
    s.thumb[0] -= 3 * fan;
    flick(s, 2.6 * fan - 3 * tick);
    s.arm.o[2] -= 0.5 * fan;
    return;
  }
  const q = (u - PLAY.thumb) / PLAY.thumbLen;
  if (q > 0 && q < 1) {
    const lift = w * Math.sin(Math.PI * q) ** 2, stroke = w * Math.sin(2 * Math.PI * q) * Math.sin(Math.PI * q);
    s.thumb[0] += -7 * lift + 3 * stroke;
    s.thumb[1] += -9 * lift;
    s.thumb[2] += -6 * lift + 4 * stroke;
  }
}
const FAN = [0.42, 0.68, 0.76, 0.8];
const HAND = flipHand();
/** The draw's arm (x w): up from below with the wrist cocked, the palm turned to you for the opening, then over into the hold with a small give. */
function drawArm(s: KnifeState, t: number, w: number): void {
  const k = reducedMotion() ? 0.4 : 1;
  const below = (1 - clamp01(t / 0.2)) ** 3, over = Math.sin(Math.PI * clamp01((t - 0.12) / 0.2)) ** 2;
  const show = 1 - smooth(clamp01((t - 0.44) / 0.34)), land = k * bump(t, 0.41, 0.66), left = 1 - smooth(clamp01((t - 0.12) / 0.36));
  s.arm.o[0] += w * (0.6 * show - 2.5 * below);
  s.arm.o[1] += w * (1.7 * show - 2 * below);
  s.arm.o[2] += w * (0.7 * show - 11.5 * below + 0.36 * over - 0.7 * land);
  s.arm.a[0] += w * (-7 * show + 3 * land);
  s.arm.a[1] += w * 13 * show;
  s.arm.a[2] += w * 40 * show;
  s.left[0] -= w * 2 * left, s.left[1] += w * left, s.left[2] -= w * 7.5 * left;
  flick(s, -14 * k * w * below);
}
const LOCAL = new Float32Array(12);

export const bunnyfly: KnifeDef = withHilt({
  id: "bunnyfly",
  cosmeticId: "knife-bunnyfly",
  name: "Bunnyfly",
  rarity: 4,
  blurb: "A carrot balisong with a bunny-ear latch. The handles really swing.",
  build,
  // Both handles' liners (the lighter finger ridges the second tone) and butt spacers, the pin bolts and rivets and the
  // tang round the pins (guard), the latch with its lug and bunny ears (pommel).
  hilt: { liner: { role: "grip", alt: [LEAF] }, spacer: "grip", bolt: "guard", tang: "guard", latch: "pommel" },
  joints: ["Bfly_Blade", "Bfly_Bite", "Bfly_Latch"],
  pivots: { pinA: { p: [0, A, PZ], axis: [1, 0, 0] }, pinB: { p: [0, -A, PZ], axis: [1, 0, 0] }, latch: { p: [0, -A, LATCH_Z], axis: [1, 0, 0] } },
  // Third person: held like the carrot; its blade, bite handle and latch on the bunny's knife-part bones (bunny/rig.ts
  // KNIFE_PART_BONES), posed from the same joint angles (knives/tp-parts.ts).
  tp: { o: [4, -1.4, 0], z: [0.53, 0.1, -0.84], y: [1, 0, 0], s: 1.6 },
  hold: {
    index: { c: [80, 94, 75] },
    middle: { c: [84, 98, 75] },
    ring: { c: [88, 98, 75] },
    pinky: { c: [92, 96, 75] },
    thumb: THUMB,
    // The fist closes on both handles (open, the idle) / the closed bundle (re-centred by state.offset).
    wrap: { fingers: ["Index", "Middle", "Ring", "Pinky", "Thumb"], seat: -0.02 },
    // The carrot's grip turned a quarter so the handles' flat sides lie against the palm and fingers.
    place: (h) => tweak(h.carrot, [0, 0, 0.3], [0, 0, 125]),
  },
  ownDraw: true,
  // (Its own: idlePlay.)
  habits: [],
  pose(action, t, s) {
    if (action !== "draw") {
      if (s.play > 0) idlePlay(s);
      if (s.drawW > 0) drawArm(s, s.drawT, s.drawW);
      // Swings: latched open, a light quick wrist.
      if (action !== "idle") attackFlavour(action, t, s, { roll: 12, snap: 7, twist: 10 });
      return;
    }
    bunnyflyDraw(t, s.angles);
    // Closed, the bundle sits 2 pinY toward the spine side: keep it centred in the fist.
    s.offset[1] = -2 * A * smooth(clamp01(s.angles[0] / 180));
    drawArm(s, t, 1);
    // The hand: fingers and thumb make way for the handles (balisong.ts), the wrist throws them.
    const h = handFor(DRAW, t, HAND);
    s.fingers[0] = 0.95 * h.index, s.fingers[1] = Math.max(h.middle, 0.34 * h.lift), s.fingers[2] = Math.max(h.ring, 0.26 * h.lift), s.fingers[3] = 0.95 * h.pinky;
    if (h.lift > 0) s.local = flipClear(h.lift, palmNormalLocal(bunnyfly), LOCAL, 0.2 * h.lift);
    s.thumbOff = 0.68 * h.thumb;
    flick(s, (reducedMotion() ? 0.4 : 1) * h.throw);
  },
});

/** Damped bump: 0 at a, a peak shortly after, 0 by b (the parts landing in the hand). */
const bump = (t: number, a: number, b: number) => {
  const x = clamp01((t - a) / (b - a));
  return Math.sin(Math.PI * x) * Math.exp(-2.2 * x) * 1.9;
};
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
