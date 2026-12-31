// Worn extras: clothing and small things that are neither headwear (hats.ts) nor on the back (backs.ts): a tail, a sock on
// an ear, slippers, a scarf, leg warmers. Built in code like the rest, in the bunny's bind pose (rig.ts: z up, facing -Y,
// left +X), as one skinned mesh: one extra draw call, and none without. The Loadout's Accessory slot (progression.ts
// "worn", loadout.worn) holds one of them; the builder takes a list.
//
// What moves hangs from its own bones after the rig's (`Dangle`): a direction on a spring in the world, carried by a body
// bone or by the bone before it in a chain. All of it is worked out from what every bunny already has (the pose, the
// velocity, on the ground or not, the visual clock), so players, ghosts and replays show the same.

import * as THREE from "three";
import { add, Builder, clamp, cross, frame, hat, indexExact, lerp3, norm, ring, scale, smoothstep, sub, type Paint, type Wt } from "./builder";
import { EAR, EAR_DOWN, rig, type V3 } from "./rig";
import { HEAD_SHAPE } from "./head-shape";
import { torsoFacePointFor, torsoPointFor, torsoProfile, type BunnyBody, type BunnyHood } from "./mesh";
import { torsoSkin } from "./backs";
import type { BunnyLook } from "./look";
import { ensureHeadwear } from "../hat-detail";
import { GARMENT, gfin } from "../fabric";
import { MEDAL_ITEM, ROBE_ITEM } from "../../progression";
import { motionScale, springRamp } from "../../viewmodel/feel";

/** One hanging bone: where it is hinged, which way it points at rest, and what pulls it. */
export interface Dangle {
  /** The rig bone it hangs from, or (>= the rig's count) an earlier Dangle of the same set. */
  carrier: number;
  /** Hinge and unit rest direction, bind space. */
  at: V3;
  dir: V3;
  /** Spring: angular frequency (rad/s) and damping ratio. */
  w: number;
  z: number;
  /** Pull of gravity (0 = none, 1 = as strong as the rest direction). In the air there is none: things float. */
  g: number;
  /** Pull of the wind at 1000 u/s. */
  wind: number;
  /** How much of a sudden change of vertical speed (a takeoff, a bounce, a landing) it is left behind by. */
  jolt: number;
  /** Raised toward this bind direction while the bunny is off the ground. */
  air?: V3;
  /** Largest angle from rest (rad). */
  max: number;
  /** Kept on this side of the body: dot(direction, n) >= min, bind space. */
  stop?: { n: V3; min: number };
  /** Points of the body it stays outside of: the part `l` from the hinge is kept on the `n` side of `p`, both carried by
   *  the body's own bones (`w`), so a belly that comes forward pushes it out. */
  clear?: { l: number; p: V3; n: V3; w: Wt }[];
  /** A ripple in the wind: angle (rad) at 1000 u/s, turns a second, phase along the chain. */
  flutter?: [number, number, number];
}

/** What else is on the back: an item there, the Robe (over the seat too), or the medal (on the chest). */
export type WearOver = "none" | "back" | "robe" | "medal";
export const wearOver = (back: string | null | undefined): WearOver => (!back ? "none" : back === ROBE_ITEM ? "robe" : back === MEDAL_ITEM ? "medal" : "back");
export interface WearFit { look: BunnyLook; body: BunnyBody; hood: BunnyHood; over?: WearOver }
interface Ctx extends WearFit {
  b: Builder;
  bones: Dangle[];
  B(name: string): number;
  /** Adds a hanging bone; its index in the wear skeleton. */
  hang(d: Dangle): number;
  /** The hoodie's surface at height z, angle th (0 its left, pi/2 the back), `off` out; its skin weights. */
  body3(z: number, th: number, off: number): V3;
  face(x: number, z: number, side: 1 | -1, off: number): [V3, V3];
  W(p: V3): Wt;
}

const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1];
const fixed = (color: number): Paint => ({ code: 0, color });
/** Colourway slots (mesh.ts SLOT). */
const PANTS: Paint = { code: 5 };
const ROOT3 = (p: V3[], i: number): V3 => norm(sub(p[Math.min(p.length - 1, i + 1)], p[Math.max(0, i - 1)]));

// ---- The items ------------------------------------------------------------------------------------------------------

/**
 * Cottontail. A rabbit's scut is dark on top and white under, and it goes up when the rabbit does: the top
 * takes the joggers' colour, and in the air it lifts and shows the white to whoever is behind.
 */
function cottontail(c: Ctx): void {
  const at = c.body3(38.4, Math.PI / 2, -0.8);
  const dir = norm([0, 1, 0.05]);
  const t = c.hang({ carrier: c.B("Pelvis"), at, dir, w: 15, z: 0.42, g: 0.3, wind: 0, jolt: 0.0042, air: norm([0, 0.62, 1]), max: 1.05, stop: { n: [0, 1, 0], min: 0.4 } });
  // Along the tail: distance, half width, half height, how far it curls up.
  const prof: [number, number, number, number][] = [
    [0, 1.6, 1.5, 0], [0.9, 3.1, 2.8, 0], [2.3, 4.15, 3.7, 0.15], [4.0, 4.5, 4.0, 0.5], [5.7, 4.1, 3.7, 1.05], [7.0, 3.35, 3.1, 1.6], [7.9, 2.35, 2.2, 1.95], [8.45, 1.2, 1.1, 2.15], [8.6, 0.05, 0.05, 2.2],
  ];
  const K = 20;
  const rows = prof.map(([s, hw, hh, lift], i) => {
    const mid = add(add(at, scale(dir, s)), [0, 0, lift]);
    // Tufts: every other point stands out and back, half a step on in the next row.
    return ring(mid, X, Z, hw, hh, K, 2, (i * Math.PI) / K).map((p, k) => (i > 0 && i < 6 && k % 2 ? add(add(mid, scale(sub(p, mid), 1.1)), scale(dir, 0.55)) : p));
  });
  c.b.surface(rows, {
    // Dark over the top with a ragged edge, white below and all round the end.
    paint: (i, k) => (Math.sin(((k + 0.5 + i / 2) / K) * Math.PI * 2) > (k % 2 ? 0.3 : 0.02) && i < 6 ? PANTS : fixed(0xf4f1eb)),
    weight: (_, i) => (i === 0 ? [[c.B("Pelvis"), 1]] : [[t, 1]]),
  });
}

/** The left ear as built (mesh.ts ear, supporter.ts): its middle, half width and half thickness from the root to the tip. */
interface EarRow { t: number; c: V3; u: V3; v: V3; hw: number; ht: number; w: Wt }
function earRows(c: Ctx, from: number, count: number): EarRow[] {
  const r = rig(), e1 = r.index("bunny.EarL"), e2 = r.index("bunny.EarL2");
  const supporter = c.look === "plush" || c.look === "bune";
  const pts: V3[] = [], hw: number[] = [], ht: number[] = [], ts: number[] = [], ref: V3[] = [];
  const down = !supporter && c.hood === "down";
  if (supporter) {
    const mid: V3[] = [[3.8, 1, 76], [4.7, 1.3, 79], [5.6, 1.6, 82], [6.5, 1.8, 85], [7.1, 2, 88], [7.3, 2, 90], [7.2, 2, 91]];
    const k = c.look === "bune" ? 0.9 : 1, o: V3 = [0, 1, 64];
    mid.forEach((p, i) => {
      pts.push(add(o, scale(sub(p, o), k)));
      hw.push([1.4, 2.05, 2.5, 2.55, 2.1, 1.3, 0.3][i] * k), ht.push((c.look === "plush" ? 1.2 : 0.65) * k), ts.push(i / 6);
      ref.push(X);
    });
  } else {
    const src = down ? EAR_DOWN : EAR, d0 = src.dir, tip = down ? norm(EAR_DOWN.tip) : norm([0.46, 0.78, 0.5]);
    const k = down ? 1 : HEAD_SHAPE.scale, o = HEAD_SHAPE.pivot;
    const prof: [number, number, number][] = [[-0.06, 1.45, 1.05], [0.08, 1.9, 1.0], [0.25, 2.45, 0.9], [0.45, 2.7, 0.84], [0.65, 2.6, 0.76], [0.8, 2.25, 0.66], [0.92, 1.6, 0.54], [1, 0.4, 0.3]];
    let p = add(src.base, scale(d0, prof[0][0] * EAR.length));
    prof.forEach(([t, w, h], i) => {
      if (i) p = add(p, scale(norm(lerp3(d0, tip, smoothstep(0.3, 1, (t + prof[i - 1][0]) / 2))), (t - prof[i - 1][0]) * EAR.length));
      pts.push(add(o, scale(sub(p, o), k))), hw.push(w * k), ht.push(h * k), ts.push(t);
      ref.push(down ? X : [Math.cos(0.25), 0, -Math.sin(0.25) * 0.3]);
    });
  }
  const at = (t: number): [V3, number, number, V3] => {
    let i = 0;
    while (i < ts.length - 2 && t > ts[i + 1]) i++;
    const f = clamp((t - ts[i]) / (ts[i + 1] - ts[i]), 0, 1);
    return [lerp3(pts[i], pts[i + 1], f), hw[i] + (hw[i + 1] - hw[i]) * f, ht[i] + (ht[i + 1] - ht[i]) * f, ref[i]];
  };
  const seg = supporter ? 0.5 : EAR.seg / EAR.length;
  return Array.from({ length: count }, (_, i) => {
    const t = from + ((1 - from) * i) / (count - 1), [p, w, h, u0] = at(t);
    const d = norm(sub(at(Math.min(1, t + 0.04))[0], at(Math.max(-0.05, t - 0.04))[0]));
    const [, u, v] = frame(d, u0);
    const m = smoothstep(seg - 0.08, seg + 0.12, t) * (supporter ? 0.65 : 1);
    return { t, c: p, u, v: v[1] < 0 ? v : scale(v, -1), hw: w, ht: h, w: [[e1, 1 - m], [e2, m]] as Wt };
  });
}

/** Sock colours: a washed-out blue, its stripes, and the mustard of the heel and toe. */
const SOCK = { knit: 0x4f7396, stripe: 0xf0e9d8, heel: 0xe39a2b };

/**
 * Odd Sock. One long sock, pulled over the left ear: striped, with the heel standing out of the back of the ear and the
 * toe, with no ear in it, flopping past the end. Where the other one is, nobody knows.
 */
function oddSock(c: Ctx): void {
  // With the hood down the ear hangs over the top of whatever is on the back, and an empty toe fell through it: there the
  // sock ends snug on the ear's tip, without the heel's bulge.
  const snug = c.hood === "down" && c.over === "back";
  const n = 9, ear = earRows(c, 0.2, n), last = ear[n - 1], e2 = rig().index("bunny.EarL2");
  const out = norm(sub(last.c, ear[n - 2].c)), hang = norm(add(out, [0.25, c.hood === "down" ? 0 : 0.45, -0.35]));
  const k = last.hw > 0.45 ? 1 : 1.05;
  const toe = snug ? e2 : c.hang({ carrier: e2, at: last.c, dir: hang, w: 13, z: 0.32, g: 0.75, wind: 1.1, jolt: 0.0034, max: 1.25 });
  type Row = { c: V3; u: V3; v: V3; hw: number; ht: number; w: Wt; s: number };
  const rows: Row[] = [];
  const add1 = (e: EarRow, dw: number, s: number) => rows.push({ ...e, hw: Math.max(e.hw + dw, 1.9 * k), ht: Math.max(e.ht + dw, 0.95), s });
  // The turned-down top: out, over and back in, then up the ear to its end.
  add1(ear[0], 0.1, -2), add1(ear[0], 0.75, -1.6), add1(ear[1], 0.85, -0.6), add1({ ...ear[1], c: lerp3(ear[1].c, ear[2].c, 0.3) }, 0.7, -0.2);
  add1({ ...ear[1], c: lerp3(ear[1].c, ear[2].c, 0.35) }, 0.32, 0);
  for (let i = 2; i < n; i++) add1(ear[i], 0.32, i - 1);
  // The empty toe.
  const [, tu, tv] = frame(hang, last.u), vv = tv[1] < 0 ? tv : scale(tv, -1);
  for (const [d, w, h] of snug ? [[0.5, 1.5, 0.75], [0.9, 0.8, 0.5], [1.05, 0.2, 0.15]] : [[1.4, 2.05, 0.9], [2.8, 2.15, 0.9], [4.2, 2.2, 0.9], [5.6, 1.95, 0.85], [6.5, 1.25, 0.65], [6.9, 0.3, 0.2]]) rows.push({ c: add(last.c, scale(hang, d)), u: tu, v: vv, hw: w * k, ht: h, w: [[toe, 1]], s: n - 2 + d });
  const K = 16, R = rows.length;
  const pts = rows.map((r, i) =>
    ring(r.c, r.u, r.v, r.hw, r.ht, K, 2.2).map((p, j) => {
      // The heel, on the ear's back.
      const a = (j / K) * Math.PI * 2, h = snug ? 0 : Math.max(0, -Math.sin(a)) ** 2 * Math.exp(-(((i - 8) / 1.5) ** 2));
      return add(p, scale(r.v, -1.15 * h));
    }),
  );
  c.b.surface(pts, {
    // (The first row faces down the ear: the turn-down's underside.)
    out: (i, j) => (i ? sub(pts[i][j], rows[i].c) : sub(ear[0].c, ear[1].c)),
    paint: (i, j) => {
      const a = ((j + 0.5) / K) * Math.PI * 2;
      if (i >= R - 4) return fixed(SOCK.heel);
      if (Math.sin(a) < -0.35 && i >= 7 && i <= 8) return fixed(SOCK.heel);
      return fixed(i < 3 || i % 3 === 0 ? SOCK.stripe : SOCK.knit);
    },
    weight: (_, i) => rows[i].w,
    fin: (i, j) => gfin(GARMENT.rib, 4 + rows[i].s, j * 0.75, i === 4 ? 0.35 : 0),
    capEnd: fixed(SOCK.heel),
  });
}

/** Slipper colours: rabbit brown, its pale muzzle and paws, ink, the pads. */
const SLIP = { fur: 0xb88955, dark: 0x805232, pale: 0xf4f1eb, ink: 0x161820, sole: 0xcdbfa6, pad: 0xffb43c };

/**
 * Bunny Slippers, on a bunny. A round head over each toe with its ears laid back along the foot; the ears flop at every
 * hop, and the soles, which are what everyone behind sees, have paw pads.
 */
function slippers(c: Ctx): void {
  const r = rig(), b = c.b, fit = c.look === "plush" ? 1.05 : 1;
  for (const side of ["L", "R"] as const) {
    const sx = side === "L" ? 1 : -1, foot = c.B(`${side}_Foot`), toe = c.B(`${side}_Toe0`), fx = r.at(`${side}_Foot`)[0] + sx * 0.3;
    const W = (p: V3): Wt => { const t = smoothstep(-2.2, -4.6, p[1]); return [[foot, 1 - t], [toe, t]]; };
    // Heel to nose: y, half width, bottom, top. Outside the sneaker all round (mesh.ts).
    const prof: [number, number, number, number][] = [
      [6.15, 0.3, 2.4, 3.2], [5.9, 1.9, 1.2, 5.2], [4.6, 2.85, 0.5, 6.75], [2.8, 3.1, 0.5, 7.25], [0.8, 3.15, 0.5, 6.95], [-1.4, 3.2, 0.5, 5.75], [-3.0, 3.45, 0.5, 5.3],
      [-4.8, 3.75, 0.5, 5.75], [-6.8, 3.75, 0.55, 5.8], [-8.6, 3.2, 0.7, 5.2], [-10.0, 2.2, 1.0, 4.2], [-10.7, 1.0, 1.5, 3.2],
    ];
    const rows = prof.map(([y, w, lo, hi]) => ring([fx, y, (lo + hi) / 2], X, Z, w * fit, (hi - lo) / 2, 18, 2.3));
    b.surface(rows, { paint: (i, k) => { const s = Math.sin(((k + 0.5) / 18) * Math.PI * 2); return fixed(i >= 9 && s < 0.2 ? SLIP.pale : SLIP.fur); }, weight: W, capStart: fixed(SLIP.fur), capEnd: fixed(SLIP.pale), out: (i, k) => sub(rows[i][k], [fx, prof[i][0], (prof[i][2] + prof[i][3]) / 2]) });
    // The collar round the ankle, soft and pale.
    const collar = Array.from({ length: 17 }, (_, i): V3 => { const a = (i / 16) * Math.PI * 2; return [fx + Math.cos(a) * 2.8 * fit, 2.3 + Math.sin(a) * 2.75, 6.75 + Math.sin(a) * 0.3]; });
    b.tube(collar, (i) => (i % 2 ? 1.2 : 1.05), 7, Z, () => fixed(SLIP.pale), () => [[foot, 1]], false);
    // Sole and pads.
    const sole = [[6.2, 1.9], [5.0, 3.0], [2, 3.35], [-1.5, 3.45], [-4.8, 3.75], [-7.6, 3.5], [-9.8, 2.3], [-10.7, 1.0]].map(([y, w]) => ring([fx, y, 0.72], X, Z, w * fit, 0.88, 14, 3.4));
    b.surface(sole, { paint: () => fixed(SLIP.sole), weight: W, capStart: fixed(SLIP.sole), capEnd: fixed(SLIP.sole) });
    const pad = (x: number, y: number, rx: number, ry: number) => b.surface(b.ellipsoidRows([fx + x * sx, y, -0.14], [rx, ry, 0.16], [0, 0, -1], X, 9, 2, 0, Math.PI / 2), { paint: () => fixed(SLIP.pad), weight: W, out: () => [0, 0, -1] });
    pad(0, -3.6, 1.9, 1.5), pad(-2.0, -6.4, 0.72, 0.95), pad(0, -7.4, 0.78, 1.05), pad(2.0, -6.4, 0.72, 0.95);
    // Eyes and nose.
    for (const e of [1, -1]) b.surface(b.ellipsoidRows([fx + e * 1.8, -8.2, 4.85], [0.62, 0.55, 0.72], [e * 0.45, -0.8, 0.6], Z, 8, 3, 0, Math.PI / 2), { paint: () => fixed(SLIP.ink), weight: W });
    b.surface(b.ellipsoidRows([fx, -10.55, 3.05], [0.62, 0.4, 0.42], [0, -1, 0.3], X, 8, 3, 0, Math.PI / 2), { paint: () => fixed(SLIP.dark), weight: W });
    // Ears, laid back; both on one hinge a foot.
    const at: V3 = [fx, -5.4, 5.6], dir = norm([0, 0.8, 0.62]);
    const hinge = c.hang({ carrier: toe, at, dir, w: 17, z: 0.3, g: 0.55, wind: 0.5, jolt: 0.0036, max: 0.95, stop: { n: norm([0, 0.1, 1]), min: 0.3 } });
    for (const e of [1, -1]) {
      const root = add(at, [e * 1.45, 0, -0.35]), d = norm([e * 0.3, 0.8, 0.62]), [, u, v0] = frame(d, X), v = v0[2] > 0 ? v0 : scale(v0, -1);
      const er = ([[0, 0.75, 0.6], [1.3, 1.15, 0.6], [3.0, 1.35, 0.5], [4.6, 1.15, 0.42], [5.7, 0.6, 0.3], [6.0, 0.12, 0.1]] as const).map(([s, w, h]) => ring(add(add(root, scale(d, s)), [0, 0, -0.02 * s * s]), u, v, w, h, 10, 2));
      b.surface(er, { paint: (i, k) => fixed(i > 0 && i < 4 && (k === 2 || k === 1) ? SLIP.pale : SLIP.fur), weight: (_, i) => (i ? [[hinge, 1]] : [[toe, 1]]) });
    }
  }
}

/** Scarf wool: ink, with cream and amber, and one row of blue where the ink ran out. */
const WOOL = [0x2b3040, 0xf0e9d8, 0x2b3040, 0x2b3040, 0xe39a2b, 0x2b3040, 0xf0e9d8, 0xf0e9d8, 0x2b3040, 0xe39a2b, 0x2b3040, 0x2b3040, 0x4f7396];
/** A stripe of scarf at `s` units along: how wide each is wanders, as a year of maps does. */
const wool = (s: number): number => { const at = s * 0.62 + Math.sin(s * 0.9) * 0.55; return WOOL[((Math.floor(at) % WOOL.length) + WOOL.length) % WOOL.length]; };

/**
 * One Row a Map. A scarf that gets a row for every map finished, in whatever wool there was. Wound once round under the
 * hood; one end lies on the chest, the long one goes over the left shoulder and streams out behind. With something else
 * on the back (or the hood down there) both ends hang in front, and with the medal on the chest none does.
 */
function scarf(c: Ctx): void {
  const b = c.b, spine = c.B("Spine4");
  // The loop: fat, lower in front, over the hoodie's neck and under the hood.
  const N = 28;
  const lp = Array.from({ length: N + 1 }, (_, i): V3 => { const a = (i / N) * Math.PI * 2, s = Math.sin(a); return [Math.cos(a) * 6.5, 2.2 + s * (s > 0 ? 5.5 : 6.1), 61.9 + s * 1.3 + Math.sin(a * 3) * 0.15]; });
  const loop = lp.map((p, i) => { const a = (i / N) * Math.PI * 2, o = norm([Math.cos(a), Math.sin(a), 0.35]), t = norm([-Math.sin(a), Math.cos(a), 0]); return ring(p, o, cross(t, o), 1.35, 1.95, 12, 2.4); });
  b.surface(loop, { paint: (i) => fixed(wool(40 + i * 1.42)), weight: () => [[spine, 1]], fin: (i, k) => gfin(GARMENT.rib, 6, i * 0.9 + k * 0.01, 0) });
  // An end: a flat strip down through `path`, `out` its outer side; fringe at the hem.
  const end = (path: V3[], outs: V3[], w: number, th: number, W: (i: number) => Wt, s0: number) => {
    const rows = path.map((p, i) => { const d = ROOT3(path, i), side = norm(cross(outs[i], d)); return ring(p, side, outs[i], w, th, 12, 5); });
    b.surface(rows, { paint: (i) => fixed(wool(s0 + i * 1.42)), weight: (_, i) => W(i), capEnd: fixed(wool(s0 + path.length * 1.42)), fin: (i, k) => gfin(GARMENT.rib, 6 + i, k < 7 ? k * 1.1 : (12 - k) * 1.1, 0) });
    const L = path.length - 1, d = ROOT3(path, L), side = norm(cross(outs[L], d));
    for (let k = 0; k < 5; k++) {
      const p = add(path[L], scale(side, ((k - 2) / 2) * (w - 0.35)));
      b.tube([add(p, scale(d, -0.2)), add(p, scale(d, 0.9)), add(add(p, scale(d, 1.9)), scale(side, (k % 2 ? 1 : -1) * 0.15))], (i) => [0.3, 0.32, 0.18][i], 5, outs[L], () => fixed(0xf0e9d8), () => W(L));
    }
  };
  // On the chest, right of the middle: along the hoodie, swinging a little from the knot.
  const onChest = (x: number, n: number, s0: number) => {
    const front = Array.from({ length: n }, (_, i) => c.face(x * (1 + i * 0.0375), 60.4 - i * 1.6, -1, 0.95 + (i === 0 ? 0.6 : 0)));
    const knot = c.hang({ carrier: spine, at: front[0][0], dir: [0, 0, -1], w: 12, z: 0.45, g: 0.4, wind: 0.35, jolt: 0.002, max: 0.5, stop: { n: [0, -1, 0], min: 0 } });
    end(front.map((f) => f[0]), front.map((f) => f[1]), 2.1, 0.55, (i) => (i === 0 ? [[spine, 1]] : [[knot, 1]]), s0);
  };
  const over = c.over ?? "none", behind = c.hood === "up" && (over === "none" || over === "medal");
  if (over !== "medal") onChest(-3.2, 8, 3);
  if (!behind) {
    if (over !== "medal") onChest(3.1, 6, 15);
    return;
  }
  // Down the back from the left of the neck, four hinges long.
  const SEG = 4.7, J = 4, x = 3.4;
  const top = add(c.face(x, 60.6, 1, 1.5)[0], [0, 0.5, 0]), dirB = norm([0.03, 0.13, -1]);
  const at = (s: number): V3 => add(top, scale(dirB, s));
  const hinge: number[] = [];
  for (let j = 0; j < J; j++)
    hinge.push(c.hang({ carrier: j ? hinge[j - 1] : spine, at: at(j * SEG), dir: dirB, w: 11 - j * 0.7, z: 0.5, g: j ? 0.35 : 0.5, wind: j ? 0.5 : 1.7, jolt: 0.0016, max: j ? 0.6 : 1.35, stop: { n: [0, 1, 0], min: j ? -0.1 : 0.16 }, flutter: [j ? 0.42 : 0.12, 2.3, j * 0.21] }));
  const M = 15, path = Array.from({ length: M }, (_, i) => at((i / (M - 1)) * SEG * J));
  const Wt4 = (i: number): Wt => { const s = (i / (M - 1)) * J, j = Math.min(J - 1, Math.floor(s)), f = s - j; return j && f < 0.5 ? [[hinge[j], 0.5 + f], [hinge[j - 1], 0.5 - f]] : j < J - 1 && f > 0.5 ? [[hinge[j], 1.5 - f], [hinge[j + 1], f - 0.5]] : [[hinge[j], 1]]; };
  end([add(top, [0, -1.2, 1.6]), ...path], [norm([0, 1, 0.4]), ...path.map((): V3 => norm([0, 1, 0.13]))], 2.4, 0.55, (i) => (i === 0 ? [[spine, 1]] : Wt4(i - 1)), 18);
}

/** Relay: a knitted leg warmer on each calf, two cream bands in red, the top rolled and the hem pooled on the shoe. */
function relay(c: Ctx): void {
  const r = rig(), RED = fixed(0xdf4930), MILK = fixed(0xffefcf), SHADE = fixed(0xa73222);
  for (const side of ["L", "R"]) {
    const knee = r.at(`${side}_Calf`), foot = r.at(`${side}_Foot`), calf = c.B(`${side}_Calf`), shoe = c.B(`${side}_Foot`);
    const [axis, u, v] = frame(norm(sub(foot, knee)), X);
    // Down the calf from the knee: distance, radius.
    const cut = [[5.4, 3.1], [5.25, 3.65], [5.65, 3.92], [6.55, 3.86], [7, 3.64], [7.6, 3.62], [8.55, 3.62], [9.3, 3.58], [10.25, 3.58], [11.35, 3.54], [12.15, 3.86], [12.6, 3.82], [13, 3.57], [14, 3.78], [14.65, 3.6], [14.7, 2.8]];
    c.b.surface(cut.map(([s, rad]) => ring(add(knee, scale(axis, s)), u, v, rad, rad * 1.04, 18)), {
      paint: (i) => (i === 5 || i === 7 ? MILK : i === 0 || i === 11 || i === 14 ? SHADE : RED),
      // (As the joggers blend at the ankle.)
      weight: (_, i) => hat(cut[i][0], [[14, calf], [17.5, shoe]]),
    });
  }
}

/** Iced Out: clear stones, the carrot's ice blue, its leaves' hint of green, white gold (hat-detail.ts by colour). */
const ICE = { stone: 0xe9f5ff, root: 0xaee2ff, leaf: 0xd8fbf2, gold: 0xc6ccd8 };

/** A brilliant at `p` facing `n` (`u` along the chain): table, crown and a rim of white gold down to the chest. */
function brilliant(b: Builder, p: V3, n: V3, u: V3, r: number, paint: Paint, w: Wt): void {
  const v = cross(n, u), at = (rad: number, z: number, t = 0): V3[] => Array.from({ length: 8 }, (_, k) => { const a = ((k + 0.5 + t) * Math.PI) / 4; return add(add(add(p, scale(u, Math.cos(a) * rad)), scale(v, Math.sin(a) * rad)), scale(n, z)); });
  const out = () => n;
  b.surface([at(r * 1.18, -r * 0.55), at(r, r * 0.14)], { flat: true, paint: () => fixed(ICE.gold), weight: () => w, out: (_, k) => sub(at(1, 0)[k], p) });
  b.surface([at(r, r * 0.14), at(r * 0.56, r * 0.55)], { flat: true, paint: () => paint, weight: () => w, out, capEnd: null });
  const t = at(r * 0.56, r * 0.55), mid = add(p, scale(n, r * 0.55));
  for (let k = 0; k < 8; k++) b.tri(mid, t[k], t[(k + 1) % 8], n, n, n, paint, w, w, w);
}

/**
 * Iced Out. A row of set stones round the neck, out from under the hood and down the chest, and on it the Diamond medal's
 * carrot, cut from one stone. The front of the chain hangs from the neck and the carrot from the chain, so both leave the
 * chest on a hop and come back.
 */
function chain(c: Ctx): void {
  const b = c.b, spine = c.B("Spine4"), OFF = 0.6, low = 53.8;
  // Half the chain, from the back of the neck over the shoulder and down to the middle of the chest.
  const half: [V3, V3][] = ([[0, 7.2, 65.4, 0, 0.7, 0.7], [2.9, 6.3, 65, 0.1, 0.5, 0.9], [4.4, 4.9, 64.7, 0.2, 0.2, 1], [5.1, 3, 64.5, 0.2, 0, 1], [5.2, 1, 64.45, 0.2, -0.1, 1], [5.15, -0.6, 63.7, 0.15, -0.5, 0.85], [5.05, -1.9, 62.2, 0.1, -0.85, 0.5]] as const).map(([x, y, z, a, n, d]) => [[x, y, z], norm([a, n, d])]);
  for (let i = 0; i <= 9; i++) half.push(c.face(4.85 * Math.pow(1 - i / 9, 0.72), 61 + ((low - 61) * i) / 9, -1, OFF));
  const ordered = [...half.slice(0, -1).map(([p, n]): [V3, V3] => [[-p[0], p[1], p[2]], [-n[0], n[1], n[2]]]), ...half.slice().reverse()];
  // Even steps along it.
  const len = [0];
  for (let i = 1; i < ordered.length; i++) len.push(len[i - 1] + Math.hypot(...sub(ordered[i][0], ordered[i - 1][0])));
  const N = Math.round(len[len.length - 1] / 1.62);
  const out = (l: number, z: number, off: number) => { const [p, n] = c.face(0, z, -1, off); return { l, p, n, w: c.W(p) }; };
  const front = c.hang({ carrier: spine, at: [0, -1.6, 61], dir: norm([0, -0.42, -1]), w: 10, z: 0.4, g: 0.35, wind: 0.25, jolt: 0.0018, max: 0.5, stop: { n: [0, -1, 0], min: 0.39 }, clear: [out(7.8, low, OFF)] });
  const W = (p: V3): Wt => { const t = smoothstep(61.5, 56, p[2]) * (p[1] < 0 ? 1 : 0); return [[spine, 1 - t], [front, t]]; };
  const seat = (d: number): [V3, V3, V3] => {
    let i = 1;
    while (i < ordered.length - 1 && len[i] < d) i++;
    const f = (d - len[i - 1]) / (len[i] - len[i - 1] || 1);
    return [lerp3(ordered[i - 1][0], ordered[i][0], f), norm(lerp3(ordered[i - 1][1], ordered[i][1], f)), norm(sub(ordered[i][0], ordered[i - 1][0]))];
  };
  for (let i = 0; i < N; i++) {
    const [p, n0, u] = seat(((i + 0.5) / N) * len[len.length - 1]), n = norm(sub(n0, scale(u, n0[0] * u[0] + n0[1] * u[1] + n0[2] * u[2])));
    brilliant(b, p, n, u, 0.8, fixed(ICE.stone), W(p));
  }
  // The carrot: a many-sided root under a white gold collar, three cut leaves, a bail over the chain.
  const [top, tn] = c.face(0, low, -1, OFF + 0.5), pend = c.hang({ carrier: front, at: top, dir: norm([0, -0.14, -1]), w: 8.5, z: 0.28, g: 0.5, wind: 0.45, jolt: 0.003, max: 1.1, stop: { n: [0, -1, 0], min: 0.14 }, clear: [out(4.4, low - 4.4, 0.8), out(7.7, low - 7.6, 0.6), out(10.2, low - 10, 0.5)] });
  const P: Wt = [[pend, 1]], down = norm([0, -0.14, -1]), o = add(top, scale(tn, 0.75)), at = (s: number): V3 => add(o, scale(down, s));
  b.tube(Array.from({ length: 9 }, (_, i): V3 => { const a = (i / 8) * Math.PI * 2; return add(add(o, [0, Math.cos(a) * 0.75, 0]), [0, 0, Math.sin(a) * 0.85 + 0.1]); }), 0.24, 6, X, () => fixed(ICE.gold), () => P, false);
  // Three leaves, splayed, up either side of the bail.
  for (const [lean, l, y] of [[-0.85, 3, 0], [0.85, 3, 0], [0, 2.1, -0.3]] as const) {
    const d = norm([Math.sin(lean), -0.1, Math.cos(lean)]), r0 = add(at(2.05), [0, y, 0]), sx = norm(cross(Y, d));
    const rows = ([[0, 0.34, 0.26], [0.5, 0.86, 0.42], [0.82, 0.5, 0.28], [1, 0.03, 0.03]] as const).map(([s, w, h]) => ring(add(r0, scale(d, s * l)), sx, cross(d, sx), w, h, 6, 1.6));
    b.surface(rows, { flat: true, paint: () => fixed(ICE.leaf), weight: () => P });
  }
  const ringAt = (s: number, r: number, turn: number): V3[] => Array.from({ length: 8 }, (_, k) => { const a = ((k + turn) * Math.PI) / 4; return add(at(s), [Math.cos(a) * r, Math.sin(a) * r * 0.62, 0]); });
  b.surface([ringAt(1.75, 0.8, 0), ringAt(1.85, 1.3, 0), ringAt(2.3, 1.36, 0), ringAt(2.4, 1, 0)], { flat: true, paint: () => fixed(ICE.gold), weight: () => P, capStart: fixed(ICE.gold) });
  b.surface([ringAt(2.25, 1.2, 0), ringAt(3, 2, 0.5), ringAt(4.1, 2.02, 0), ringAt(5.8, 1.55, 0.5), ringAt(7.7, 0.95, 0), ringAt(9.6, 0.36, 0.5), ringAt(10.2, 0.03, 0)], { flat: true, paint: () => fixed(ICE.root), weight: () => P });
}

const BUILD: Record<string, (c: Ctx) => void> = {
  "wear-cottontail": cottontail,
  "wear-odd-sock": oddSock,
  "wear-slippers": slippers,
  "wear-scarf": scarf,
  "wear-relay": relay,
  "wear-chain": chain,
};
export const WEAR_IDS: string[] = Object.keys(BUILD);

// ---- Geometry -------------------------------------------------------------------------------------------------------

export interface Wear { geo: THREE.BufferGeometry; bones: Dangle[] }
const cache = new Map<string, Wear>();

/** Not drawn on this bunny: the tail is under the Robe, and Tek's ears are cloth fans no sock goes over. */
export const wearHidden = (id: string, fit: Pick<WearFit, "look" | "over">): boolean => (id === "wear-cottontail" && fit.over === "robe") || (id === "wear-odd-sock" && fit.look === "tek");
/** The cache key of a worn set on a bunny; null for nothing this build can draw. */
export function wearKey(ids: readonly string[], fit: WearFit): string | null {
  const list = WEAR_IDS.filter((id) => ids.includes(id) && !wearHidden(id, fit));
  return list.length ? `${list.join("+")}|${fit.look}|${fit.body}|${fit.hood}|${fit.over ?? "none"}` : null;
}
/** The fit a loadout gives on a look (model.ts, prebuild-parts.ts: both must agree). */
export const wearFit = (look: BunnyLook, hood: BunnyHood, l: { body?: string; back?: string } | null | undefined): WearFit => ({ look, body: l?.body === "body-b" ? "feminine" : "classic", hood, over: wearOver(l?.back) });
/** Already built (or seeded) for this key. */
export const hasWear = (key: string): boolean => cache.has(key);
/** A worn set built elsewhere (prebuild.ts, in a worker), unless one is already there. */
export function seedWear(key: string, w: Wear): void {
  if (!cache.has(key)) cache.set(key, w);
}

/** The worn set for a bunny, built once per set and fit; null for none. */
export function wearFor(ids: readonly string[], fit: WearFit): Wear | null {
  const list = WEAR_IDS.filter((id) => ids.includes(id) && !wearHidden(id, fit));
  const key = wearKey(ids, fit);
  if (!key) return null;
  const hit = cache.get(key);
  if (hit) return hit;
  const r = rig(), prof = torsoProfile(fit.look, fit.body), n = r.names.length;
  const bones: Dangle[] = [];
  const c: Ctx = {
    ...fit,
    b: new Builder(),
    bones,
    B: (name) => r.bone(name),
    hang: (d) => n + bones.push(d) - 1,
    body3: (z, th, off) => torsoPointFor(z, th, off, prof),
    face: (x, z, side, off) => torsoFacePointFor(x, z, side, off, prof),
    W: torsoSkin(),
  };
  for (const id of list) BUILD[id](c);
  if (!c.b.vertexCount) return null;
  const g = c.b.geometry();
  const count = g.getAttribute("position").count;
  // Shaded like the hats and back items, by colour (hat-detail.ts); knit and fleece (finishUV) like the clothes.
  ensureHeadwear(g);
  const hw = g.getAttribute("headwear"), F = g.getAttribute("finishUV");
  if (F) for (let i = 0; i < count; i++) if (F.getZ(i) >= 8) hw.setX(i, 0);
  // (backfx 1: a still part that is not headwear, so the head's fit leaves it alone; materials.ts.)
  const fx = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) fx[i * 4] = 1;
  g.setAttribute("backfx", new THREE.Float32BufferAttribute(fx, 4));
  indexExact(g);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 45), 62);
  const w = { geo: g, bones };
  cache.set(key, w);
  return w;
}

// ---- Motion ---------------------------------------------------------------------------------------------------------

/** What the hanging parts read each frame. */
export interface WearInput {
  dt: number;
  snap: boolean;
  still: boolean;
  /** The body's skinning matrices (3x4 a bone), its yaw (rad), the world velocity, the visual clock. */
  S: Float32Array;
  yaw: number;
  vel: ArrayLike<number>;
  grounded: boolean;
  time: number;
}

const AIR_RATE = 9;

/** The springs of a worn set. Writes each hanging bone's skinning matrix (3x4) to `M`; allocates nothing. */
export class WearMotion {
  readonly M: Float32Array;
  private q: Float64Array;
  private v: Float64Array;
  private eq: Float64Array;
  private lastZ = 0;
  private air = 0;
  private has = false;
  constructor(readonly bones: readonly Dangle[], private readonly n: number) {
    this.M = new Float32Array(bones.length * 12);
    this.q = new Float64Array(bones.length * 3);
    this.v = new Float64Array(bones.length * 3);
    this.eq = new Float64Array(bones.length * 3);
  }

  update(o: WearInput): void {
    const { dt, S, vel } = o;
    const cy = Math.cos(o.yaw), sy = Math.sin(o.yaw);
    const scaleM = o.still ? 0 : motionScale();
    const first = o.snap || !this.has || o.still;
    // The jolt of a bounce or a landing: the vertical speed's change past what gravity does in the frame.
    let jolt = first ? 0 : vel[2] - this.lastZ;
    if (Math.abs(jolt) < 60) jolt = 0;
    this.lastZ = vel[2];
    const wantAir = o.grounded || o.still ? 0 : 1;
    this.air = first ? wantAir : this.air + (wantAir - this.air) * (1 - Math.exp(-dt * (wantAir ? AIR_RATE : AIR_RATE * 1.4)));
    this.has = true;
    const sp = Math.hypot(vel[0], vel[1], vel[2]), cap = sp > 1100 ? 1100 / sp : 1;
    const wx = (-vel[0] * cap) / 1000, wy = (-vel[1] * cap) / 1000, wz = (-vel[2] * cap) / 1000;
    const hs = Math.hypot(wx, wy);
    for (let i = 0; i < this.bones.length; i++) {
      const b = this.bones[i], j = i * 3;
      const A = b.carrier < this.n ? S : this.M, a = (b.carrier < this.n ? b.carrier : b.carrier - this.n) * 12;
      // The rest direction, leaned toward its place in the air, carried to the model and turned to the world.
      const k = b.air ? this.air * (scaleM < 1 ? 0.5 + 0.5 * scaleM : 1) : 0, d = b.dir, e = b.air ?? d;
      const dx = d[0] + (e[0] - d[0]) * k, dy = d[1] + (e[1] - d[1]) * k, dz = d[2] + (e[2] - d[2]) * k;
      const mx = A[a] * dx + A[a + 1] * dy + A[a + 2] * dz, my = A[a + 4] * dx + A[a + 5] * dy + A[a + 6] * dz, mz = A[a + 8] * dx + A[a + 9] * dy + A[a + 10] * dz;
      const wind = b.wind * scaleM, g = b.g * (1 - 0.85 * this.air * scaleM);
      let tx = cy * mx - sy * my + wx * wind, ty = sy * mx + cy * my + wy * wind, tz = mz + wz * wind * 0.5 - g;
      if (b.flutter && hs > 0.02) {
        const f = b.flutter, s = Math.sin((o.time * f[1] - f[2]) * Math.PI * 2) * f[0] * hs * scaleM;
        const s2 = Math.sin((o.time * f[1] * 0.73 - f[2] * 0.8) * Math.PI * 2) * f[0] * 0.6 * hs * scaleM;
        tx += (-wy / hs) * s2, ty += (wx / hs) * s2, tz += s;
      }
      const l = Math.hypot(tx, ty, tz) || 1;
      tx /= l, ty /= l, tz /= l;
      const q = this.q, v = this.v, eq = this.eq;
      if (first) {
        q[j] = tx, q[j + 1] = ty, q[j + 2] = tz;
        v[j] = v[j + 1] = v[j + 2] = 0;
      } else {
        v[j + 2] -= jolt * b.jolt * b.w * scaleM;
        springRamp(q, v, j, eq[j], tx, b.w, b.z, dt);
        springRamp(q, v, j + 1, eq[j + 1], ty, b.w, b.z, dt);
        springRamp(q, v, j + 2, eq[j + 2], tz, b.w, b.z, dt);
        const m = Math.hypot(q[j], q[j + 1], q[j + 2]) || 1;
        q[j] /= m, q[j + 1] /= m, q[j + 2] /= m;
      }
      eq[j] = tx, eq[j + 1] = ty, eq[j + 2] = tz;
      // Back to the carrier's bind space, kept off the body, and the turn from rest to there about the hinge.
      const ux = cy * q[j] + sy * q[j + 1], uy = -sy * q[j] + cy * q[j + 1], uz = q[j + 2];
      let bx = A[a] * ux + A[a + 4] * uy + A[a + 8] * uz, by = A[a + 1] * ux + A[a + 5] * uy + A[a + 9] * uz, bz = A[a + 2] * ux + A[a + 6] * uy + A[a + 10] * uz;
      if (b.stop) {
        const s = b.stop, c = bx * s.n[0] + by * s.n[1] + bz * s.n[2];
        if (c < s.min) bx += (s.min - c) * s.n[0], by += (s.min - c) * s.n[1], bz += (s.min - c) * s.n[2];
      }
      if (b.clear) {
        const h = b.at, hx = A[a] * h[0] + A[a + 1] * h[1] + A[a + 2] * h[2] + A[a + 3], hy = A[a + 4] * h[0] + A[a + 5] * h[1] + A[a + 6] * h[2] + A[a + 7], hz = A[a + 8] * h[0] + A[a + 9] * h[1] + A[a + 10] * h[2] + A[a + 11];
        for (const c of b.clear) {
          let px = 0, py = 0, pz = 0, nx = 0, ny = 0, nz = 0;
          for (const [bone, w] of c.w) {
            const s = bone * 12, p = c.p, n = c.n;
            px += w * (S[s] * p[0] + S[s + 1] * p[1] + S[s + 2] * p[2] + S[s + 3]), py += w * (S[s + 4] * p[0] + S[s + 5] * p[1] + S[s + 6] * p[2] + S[s + 7]), pz += w * (S[s + 8] * p[0] + S[s + 9] * p[1] + S[s + 10] * p[2] + S[s + 11]);
            nx += w * (S[s] * n[0] + S[s + 1] * n[1] + S[s + 2] * n[2]), ny += w * (S[s + 4] * n[0] + S[s + 5] * n[1] + S[s + 6] * n[2]), nz += w * (S[s + 8] * n[0] + S[s + 9] * n[1] + S[s + 10] * n[2]);
          }
          const m = Math.hypot(bx, by, bz) || 1;
          bx /= m, by /= m, bz /= m;
          const dx = A[a] * bx + A[a + 1] * by + A[a + 2] * bz, dy = A[a + 4] * bx + A[a + 5] * by + A[a + 6] * bz, dz = A[a + 8] * bx + A[a + 9] * by + A[a + 10] * bz;
          const in_ = (px - hx - c.l * dx) * nx + (py - hy - c.l * dy) * ny + (pz - hz - c.l * dz) * nz;
          if (in_ <= 0) continue;
          const k = in_ / c.l;
          bx += k * (A[a] * nx + A[a + 4] * ny + A[a + 8] * nz), by += k * (A[a + 1] * nx + A[a + 5] * ny + A[a + 9] * nz), bz += k * (A[a + 2] * nx + A[a + 6] * ny + A[a + 10] * nz);
        }
      }
      turn(A, a, b.dir, bx, by, bz, b.at, b.max, this.M, i * 12);
    }
  }
}

/** out = A * (the turn about `at` taking d to (bx, by, bz), at most `max` rad). */
function turn(A: Float32Array, a: number, d: V3, bx: number, by: number, bz: number, at: V3, max: number, out: Float32Array, o: number): void {
  let ax = d[1] * bz - d[2] * by, ay = d[2] * bx - d[0] * bz, az = d[0] * by - d[1] * bx;
  const s = Math.hypot(ax, ay, az), c = d[0] * bx + d[1] * by + d[2] * bz;
  let ang = Math.atan2(s, c);
  if (s < 1e-6) (ax = 1), (ay = az = 0), (ang = 0);
  else (ax /= s), (ay /= s), (az /= s);
  ang = Math.min(ang, max);
  const cs = Math.cos(ang), sn = Math.sin(ang), t = 1 - cs;
  const r0 = t * ax * ax + cs, r1 = t * ax * ay - sn * az, r2 = t * ax * az + sn * ay;
  const r3 = t * ax * ay + sn * az, r4 = t * ay * ay + cs, r5 = t * ay * az - sn * ax;
  const r6 = t * ax * az - sn * ay, r7 = t * ay * az + sn * ax, r8 = t * az * az + cs;
  const p0 = at[0] - (r0 * at[0] + r1 * at[1] + r2 * at[2]), p1 = at[1] - (r3 * at[0] + r4 * at[1] + r5 * at[2]), p2 = at[2] - (r6 * at[0] + r7 * at[1] + r8 * at[2]);
  for (let r = 0; r < 3; r++) {
    const x = A[a + r * 4], y = A[a + r * 4 + 1], z = A[a + r * 4 + 2], w = A[a + r * 4 + 3];
    out[o + r * 4] = x * r0 + y * r3 + z * r6;
    out[o + r * 4 + 1] = x * r1 + y * r4 + z * r7;
    out[o + r * 4 + 2] = x * r2 + y * r5 + z * r8;
    out[o + r * 4 + 3] = x * p0 + y * p1 + z * p2 + w;
  }
}
