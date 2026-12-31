// The bunnyhop.lol bunny: an original stylised character (cream hoodie with the hood up and bunny ears, dark face with
// the amber visor, joggers with an accent stripe, chunky sneakers, gloves, and a carrot blade), built in code and
// skinned to the CS:S player skeleton (rig.ts) in its bind pose. No external assets. With a wig on (loadout.ts isWig)
// the hood is down: a rolled collar, the hood bunched on the upper back with the ears hanging from it, the head bare.
//
// Everything is in Source model space in the bind pose: z up, the character faces -Y, its left is +X, 1 unit =
// 1 Source unit (feet on z = 0, hood top ~75, like a CS:S player's 72-unit body). Proportions come from the rig:
// limbs are lofted along the bones, so the CS:S animations fit.
//
// Colours are colourway palette slots (palettes.ts) so one geometry serves every colourway; the visor glows and the
// accent parts follow the style accent (multiplayer slot colour, colourway accent).

import { hopMark } from "./hop-mark";
import * as THREE from "three";
import { supporterHead, plushStitches, plushMittens, robotBody } from "./supporter";
import { EAR, EAR_DOWN, rig, type V3 } from "./rig";
import { add, blend, Builder, clamp, cr, frame, hat, indexExact, len, lerp3, mixW, norm, ring, scale, smoothstep, sub, type Paint, type Wt } from "./builder";
import { carrot } from "../../viewmodel/knives/carrot";
import { tpCtx } from "../../viewmodel/knives/ctx";
import type { KnifeDef } from "../../viewmodel/knives/types";
import { buildTpGlove } from "../../viewmodel/gloves/tp";
import { nameModel } from "../../viewmodel/chase/prepared";
import type { GloveStyleId } from "../../loadout";
import { tekHead, tekJacket, tekShoeWing } from "./tek";
import type { BunnyLook } from "./look";
import { FACE, HEAD_SHAPE, headScale, jawShape } from "./head-shape";
import { around, GARMENT, gfin, gplain, NO_SEAM as NO_SEAM_Y } from "../fabric";

/** Palette slots (accent code 3 + slot), see palettes.ts. */
export const SLOT = { hoodie: 0, trim: 1, pants: 2, pantsTrim: 3, shoe: 4, face: 5, glove: 6, detail: 7 } as const;
const S = (slot: number): Paint => ({ code: 3 + slot });
const HOODIE = S(SLOT.hoodie), TRIM = S(SLOT.trim), PANTS = S(SLOT.pants), PANTS_TRIM = S(SLOT.pantsTrim);
const SHOE = S(SLOT.shoe), FACE_P = S(SLOT.face), GLOVE = S(SLOT.glove), DETAIL = S(SLOT.detail);
const ACCENT: Paint = { code: 1 };
const GLOW: Paint = { code: 2 };
/** Visor band: the face slot's tint of the accent (palette slot 7 "detail" is used for laces / aglets). */
const VISOR: Paint = { code: 1 };
const dot3 = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Garment finishUV values that never change (player/fabric.ts). */
const RUBBER_FIN = gplain(GARMENT.rubber), PLATE_FIN = gplain(GARMENT.plate), PRINT_FIN = gplain(GARMENT.print), AGLET_FIN = gplain(GARMENT.aglet);
const FLEECE_FIN = gplain(GARMENT.fleece);

const X: V3 = [1, 0, 0];
const Y: V3 = [0, 1, 0];
const Z: V3 = [0, 0, 1];

// ---------------------------------------------------------------------------------------------
// Torso profile: superellipse rings |x/a|^e + |(y-c)/b|^e = 1 at heights z (front = -y).

const TORSO: [number, number, number, number, number][] = [
  // z, a (half width), b (half depth), c (y centre), e
  [35.4, 9.3, 6.75, 0.6, 2.5],
  [36.5, 9.7, 7.1, 0.65, 2.5],
  [37.9, 9.55, 6.95, 0.7, 2.5],
  [40.5, 9.0, 6.4, 0.9, 2.5],
  [43, 8.5, 5.95, 1.15, 2.45],
  [45.5, 8.4, 5.8, 1.4, 2.4],
  [49, 8.95, 6.0, 1.7, 2.4],
  [52.5, 9.45, 6.1, 1.9, 2.5],
  [55.5, 9.45, 6.0, 2.0, 2.6],
  [58.5, 9.1, 5.7, 2.15, 2.5],
  // The shoulder line: a slope from the neck out to the sleeves (it fell away inside them, so each sleeve's top stood
  // up off the body like a pauldron).
  [61, 8.6, 5.15, 2.3, 2.3],
  [62.9, 7.3, 4.55, 2.4, 2.15],
  [64.1, 5.1, 3.75, 2.45, 2.1],
  [64.8, 3.2, 3.0, 2.45, 2.0],
];

export type BunnyBody = "classic" | "feminine";

// Model B on the same skeleton: shaped hoodie, softer shoulders and fuller hips.
const FEMININE_TORSO = TORSO.map((row, i) => {
  const width = [1.08, 1.07, 1.04, 0.95, 0.82, 0.75, 0.82, 0.92, 0.95, 0.92, 0.92, 0.96, 1, 1][i];
  const depth = [1.03, 1.03, 1.01, 0.95, 0.89, 0.89, 0.99, 1.06, 1.04, 0.99, 0.97, 0.99, 1, 1][i];
  return [row[0], row[1] * width, row[2] * depth, row[3], row[4]] as [number, number, number, number, number];
});

/** The torso profile a look and build use (Plush is rounder; Model B and Bun-E the shaped hoodie). */
export function torsoProfile(look: BunnyLook, body: BunnyBody): typeof TORSO {
  if (look === "plush") return TORSO.map(([z, a, b, c]) => [z, a * 1.035, b * 1.06, c, 2.0] as [number, number, number, number, number]);
  return look === "bune" || (look === "bunny" && body === "feminine") ? FEMININE_TORSO : TORSO;
}

function torsoAt(z: number, profile = TORSO): { a: number; b: number; c: number; e: number } {
  const zs = profile.map((r) => r[0]);
  let i = 0;
  while (i < zs.length - 2 && z > zs[i + 1]) i++;
  const f = i + clamp((z - zs[i]) / (zs[i + 1] - zs[i]), 0, 1);
  const col = (j: number) => cr(profile.map((r) => r[j]), f);
  return { a: col(1), b: col(2), c: col(3), e: col(4) };
}

/** Point on the torso surface at height z, angle th (0 = +X/left, pi/2 = +Y/back, -pi/2 = front), pushed out by off. */
export function torsoPointFor(z: number, th: number, off = 0, profile = TORSO): V3 {
  const { a, b, c, e } = torsoAt(z, profile);
  const ca = Math.cos(th), sa = Math.sin(th);
  const x = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / e) * (a + off);
  const y = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / e) * (b + off);
  return [x, c + y, z];
}

/** Front (side = -1) or back (+1) surface point at (x, z), offset outward along the approximate normal. */
export function torsoFacePointFor(x: number, z: number, side: number, off: number, profile = TORSO): [V3, V3] {
  const { a, b, c, e } = torsoAt(z, profile);
  const t = clamp(Math.abs(x) / a, 0, 0.995);
  const y = Math.pow(1 - Math.pow(t, e), 1 / e) * b;
  // Gradient of the superellipse for the normal.
  const gx = (Math.sign(x) * Math.pow(t, e - 1)) / a;
  const gy = Math.pow(y / b, e - 1) / b;
  const n = norm([gx, side * gy, 0]);
  const p: V3 = [x, c + side * y, z];
  return [add(p, scale(n, off)), n];
}

/** The neck's half width and half depth as built (after the head's scale). */
export const NECK = [2.6, 2.5];

/**
 * The lowered hood on the upper back (bind space): from z `top` down by `drop`, `w` either side of the middle at its
 * top (half that at its crown), standing at most `depth` off the hoodie. With EAR_DOWN (rig.ts: the ears hang from
 * (+-3.1, 9.1, 62.4) down to about z 53.4, out to x +-7.8, within 2 units of the back) this is what a back item shares
 * the upper back with while a wig is on.
 */
export const HOOD_POUCH = { top: 64.3, drop: 7.9, w: 6.1, depth: 2.85 };

/** The hood: up (the bunny's own look), or down round the neck while a wig is on (the standard bunny only). */
export type BunnyHood = "up" | "down";

/** How wide the back's mark is printed while the Life Ring frames it (its hole is 8.6 across; prebuild-parts.ts printOf). */
const RING_PRINT = 6.9;

/**
 * The bunny as drawn: buildBunnyTriangles indexed (builder.ts indexExact: bit-equal vertices shared, the same triangles
 * in the same order, ~4.6x fewer vertex-shader runs for every bunny drawn).
 */
export function buildBunnyGeometry(knife?: KnifeDef | null, glove: GloveStyleId = "knit", look: BunnyLook = "bunny", body: BunnyBody = "classic", hood: BunnyHood = "up", print = 0): THREE.BufferGeometry {
  return indexExact(buildBunnyTriangles(knife, glove, look, body, hood, print));
}

/** The bunny's triangles as built: non-indexed, three vertices a triangle (what buildBunnyGeometry indexes). `back`: the
 *  height of a small print on the back, 0 for the hoodie's own. */
export function buildBunnyTriangles(knife?: KnifeDef | null, glove: GloveStyleId = "knit", look: BunnyLook = "bunny", body: BunnyBody = "classic", hood: BunnyHood = "up", back = 0): THREE.BufferGeometry {
  if (look !== "bunny") body = "classic";
  const hoodDown = look === "bunny" && hood === "down";
  const plush = look === "plush", bune = look === "bune";
  const feminine = bune || body === "feminine";
  const profile = torsoProfile(look, body);
  const torsoPoint = (z: number, th: number, off = 0) => torsoPointFor(z, th, off, profile);
  const torsoFacePoint = (x: number, z: number, side: number, off: number) => torsoFacePointFor(x, z, side, off, profile);
  const tek = look === "tek";
  const r = rig();
  const b = new Builder();
  const B = (n: string) => r.bone(n);
  const at = (n: string) => r.at(n);
  const pelvis = B("Pelvis"), spine = B("Spine"), spine1 = B("Spine1"), spine2 = B("Spine2"), spine4 = B("Spine4");
  const neck = B("Neck1"), head = B("Head1");

  /**
   * Torso weights: spine hats over height, clavicles at the shoulders, and the hoodie's lower front / sides partly
   * following the thighs (like a loose hem) so raised knees don't poke through.
   */
  const torsoW = (p: V3): Wt => {
    const sp = hat(p[2], [[39, pelvis], [44.5, spine], [48.8, spine1], [54, spine2], [60.5, spine4], [64.5, spine4], [66.5, neck]]);
    const ax = Math.abs(p[0]);
    const cl = smoothstep(4.5, 9.5, ax) * smoothstep(55, 60.5, p[2]) * 0.6;
    const ua = smoothstep(8.2, 10.4, ax) * smoothstep(57.5, 61, p[2]) * 0.25;
    // (Not across the back: there the hem following a raised thigh pulls it forward through the seat in a crouch.)
    const th = smoothstep(48, 40, p[2]) * smoothstep(0.3, 3.4, ax) * (0.25 * smoothstep(5.5, 2.5, p[1]) + 0.65 * smoothstep(1, -4.5, p[1]));
    const side = p[0] >= 0 ? "L" : "R";
    return mixW([sp, 1 - cl - ua - th], [[[B(`${side}_Clavicle`), 1]], cl], [[[B(`${side}_UpperArm`), 1]], ua], [[[B(`${side}_Thigh`), 1]], th]);
  };

  // Baked occlusion (player/fabric.ts) in the armpits, where the sleeve meets the body, in bind space.
  const pits = (["L", "R"] as const).map((sd) => {
    const sh = at(sd === "L" ? "L_UpperArm" : "R_UpperArm");
    return [sh[0] - Math.sign(sh[0]) * 1.4, sh[1] + 0.4, sh[2] - 3.4] as V3;
  });
  const armpitAO = (p: V3): number => Math.max(...pits.map((c) => 0.42 * Math.exp(-((len(sub(p, c)) / 2.7) ** 2))));

  if (bune) {
    // Bun-E's shell: glossy plastic plates (fabric.ts plate), its whole body.
    b.finish = () => PLATE_FIN;
    robotBody(b);
    b.finish = null;
  } else {
  // --- Hoodie body ------------------------------------------------------------------------------
  {
    const zs: number[] = [];
    for (let i = 0; i + 1 < TORSO.length; i++) {
      const steps = TORSO[i + 1][0] - TORSO[i][0] > 2.5 ? 3 : 2;
      for (let s = 0; s < steps; s++) zs.push(TORSO[i][0] + ((TORSO[i + 1][0] - TORSO[i][0]) * s) / steps);
    }
    zs.push(TORSO[TORSO.length - 1][0]);
    const K = 28;
    // The rib hem sits snug (a little in from the profile) and the fleece blouses over it just above the seam.
    const fit = (z: number) => -0.32 * smoothstep(37.6, 36.4, z) + 0.2 * Math.exp(-(((z - 38.7) / 0.9) ** 2));
    const rows = zs.map((z) => Array.from({ length: K }, (_, k) => torsoPoint(z, (k / K) * Math.PI * 2, fit(z))));
    // Fleece above the rib hem (sewn on at z 37.9; x counts down from it), ribs round; occlusion in the armpits and
    // under the hood.
    const M = around(52.5);
    b.surface(rows, {
      paint: (i) => (zs[i] < 37.89 ? TRIM : HOODIE),
      weight: (p) => torsoW(p),
      fin: (i, k, fi) => {
        const z = zs[i], p = rows[i][k % K];
        const ao = Math.min(0.6, armpitAO(p) + 0.45 * smoothstep(61.5, 64.6, z) + 0.12 * smoothstep(37.6, 36.2, z));
        return gfin(zs[fi] < 37.89 ? GARMENT.rib : GARMENT.body, 37.9 - z, (k / K) * M, ao);
      },
    });
  }

  // --- Joggers: seat (under the hoodie) ---------------------------------------------------------
  {
    // Round behind and running out into the backs of the thighs. (It was a flat-bottomed box down to z 30: a shelf over
    // the legs standing, and in a duck or a tuck the thighs left it hanging there, crumpled.)
    const spec: [number, number, number, number][] = [
      [42, 7.2, 4.9, 0.9],
      [39.5, 7.8, 5.25, 0.85],
      [37.3, 8.05, 5.3, 0.8],
      [35.6, 7.85, 5.0, 0.55],
      [34.2, 7.15, 4.4, 0.25],
      [33.1, 5.8, 3.4, 0],
      [32.4, 3.6, 2.1, -0.1],
      [32.1, 1.2, 0.7, -0.1],
    ];
    const K = 24;
    const rows = spec.map(([z, a, bb, c]) => ring([0, c, z], X, Y, a * (feminine ? 0.855 + 0.265 * smoothstep(42, 34.5, z) : 1), bb * (feminine ? 1.03 : 1), K, 2.4));
    b.surface(rows, {
      paint: () => PANTS,
      weight: (p) => {
        const th = smoothstep(38, 33, p[2]) * smoothstep(0.5, 5, Math.abs(p[0])) * 0.3;
        return mixW([[[pelvis, 1]], 1 - th], [[[B(p[0] >= 0 ? "L_Thigh" : "R_Thigh"), 1]], th]);
      },
      capEnd: PANTS,
      // Jersey, in the hoodie's shadow up top and in its own underneath.
      fin: (i) => gplain(GARMENT.jersey, Math.max(0.5 * smoothstep(35, 39.5, spec[i][0]), 0.8 * smoothstep(36.4, 33.6, spec[i][0]))),
    });
  }

  // --- Legs: joggers + cuffs, sneakers ----------------------------------------------------------
  for (const side of ["L", "R"] as const) {
    const sx = side === "L" ? 1 : -1;
    const thigh = B(`${side}_Thigh`), calf = B(`${side}_Calf`), foot = B(`${side}_Foot`), toe = B(`${side}_Toe0`);
    const hip = at(`${side}_Thigh`), knee = at(`${side}_Calf`), ankle = at(`${side}_Foot`);
    const d1 = norm(sub(knee, hip)), d2 = norm(sub(ankle, knee));
    const L1 = len(sub(knee, hip));
    // Stations along the leg: s (units from the hip joint, > L1 continues down the shin), radius, paint.
    const st: [number, number, number][] = [
      [-2.2, 3.4, 0],
      [-0.5, 3.9, 0],
      [3, 4.1, 0],
      [7, 4.1, 0],
      [11, 3.9, 0],
      [L1 - 5, 3.72, 0],
      // The knee: rings close enough to bend round (one ring at the joint folded to a corner).
      [L1 - 3, 3.6, 0],
      [L1 - 1.5, 3.55, 0],
      [L1, 3.52, 0],
      [L1 + 1.5, 3.5, 0],
      [L1 + 3, 3.45, 0],
      [L1 + 4.6, 3.42, 0],
      [L1 + 6.5, 3.35, 0],
      [L1 + 10, 3.05, 0],
      [L1 + 12.6, 2.85, 1],
      [L1 + 13.0, 3.1, 1],
      [L1 + 14.6, 3.2, 1],
      [L1 + 15.9, 3.0, 1],
      [L1 + 16.4, 2.5, 1],
    ];
    const K = 24;
    const pos = (s: number): V3 => (s <= L1 ? add(hip, scale(d1, s)) : add(knee, scale(d2, s - L1)));
    const rows = st.map(([s, rad]) => {
      const t = clamp((s - (L1 - 2.5)) / 5, 0, 1);
      const dir = norm(lerp3(d1, d2, t));
      const [, u, v] = frame(dir, X);
      const c = pos(s);
      // Slight outward bow at the thigh top so the hips read wider than the knees.
      const cc: V3 = s < 6 ? add(c, [sx * 0.3 * (1 - Math.max(0, s) / 6), 0, 0]) : c;
      const fit = plush ? 1.04 : feminine ? 0.52 + 0.62 * smoothstep(-2.2, 3, s) - 0.23 * smoothstep(3, L1 + 3, s) : 1;
      const row = ring(cc, u, v, rad * fit, rad * fit * (s < 7 ? 0.94 : 1.04), K, 2, Math.PI / K);
      // A little slack in the cloth over the kneecap: bent, the front of the knee is what gets thin.
      const slack = 0.55 * Math.exp(-(((s - L1) / 2.4) ** 2));
      return slack < 0.01 ? row : row.map((p): V3 => [p[0], p[1] - slack * Math.max(0, cc[1] - p[1]) / rad, p[2]]);
    });
    // Outer-side columns for the stripe: the ring vertex whose u (= +X-ish) component points outward.
    const outward = (k: number) => {
      const a = Math.PI / K + ((k + 0.5) / K) * Math.PI * 2;
      return Math.cos(a) * sx;
    };
    // Jersey with its long seam under the stripe (left) / the inseam (right), a rib cuff sewn on at L1 + 12.6.
    const Ml = around(Math.PI * 2 * 3.6);
    b.surface(rows, {
      paint: (i, k) => (st[i][2] ? PANTS_TRIM : outward(k) > 0.985 && i >= 2 && i < st.length - 5 ? ACCENT : PANTS),
      fin: (i, k, fi) => {
        const s = st[i][0];
        const ao = 0.22 * smoothstep(L1 + 11.4, L1 + 12.6, s) * (1 - smoothstep(L1 + 12.6, L1 + 12.9, s)) + 0.25 * smoothstep(L1 + 15.2, L1 + 16.4, s);
        return gfin(st[fi][2] ? GARMENT.rib : GARMENT.jersey, s - (L1 + 12.6), (k / K) * Ml, ao);
      },
      weight: (p, i) => {
        const s = st[i][0];
        const w = hat(s, [[-1, thigh], [L1 - 3.6, thigh], [L1 + 3.6, calf], [L1 + 14, calf], [L1 + 17.5, foot]]);
        const pw = smoothstep(2.5, -2.2, s) * 0.45;
        return mixW([w, 1 - pw], [[[pelvis, 1]], pw]);
      },
      capEnd: PANTS_TRIM,
    });

    // Sneaker: upper lofted heel -> toe in rings around the Y axis (forward = -Y).
    const fx = ankle[0] + sx * 0.15;
    const shoe: [number, number, number][] = [
      // y, half width, top z
      [5.15, 1.5, 4.0],
      [4.5, 2.2, 6.1],
      [3.0, 2.5, 6.9],
      [1.0, 2.62, 6.6],
      [-1.2, 2.72, 5.1],
      [-3.4, 2.78, 3.95],
      [-5.6, 2.6, 3.2],
      [-7.2, 2.1, 2.6],
      [-8.3, 1.2, 2.0],
    ];
    const bot = 1.05;
    const shoeW = (p: V3): Wt => blend(foot, toe, smoothstep(-2.2, -4.6, p[1]));
    const upper = shoe.map(([y, hw, top]) => ring([fx, y, (top + bot) / 2], X, Z, hw * (plush ? 1.05 : 1), (top - bot) / 2 * (plush ? 1.04 : 1), 20, 2.6));
    // Leather, darker where it meets the sole.
    b.surface(upper, { closed: true, paint: (i, k) => (i === 1 && k >= 2 && k <= 6 ? ACCENT : SHOE), weight: shoeW, capStart: SHOE, capEnd: SHOE, out: (i, k) => sub(upper[i][k], [fx, shoe[i][0], (shoe[i][2] + bot) / 2]), fin: (i, k) => gplain(GARMENT.upper, 0.38 * smoothstep(2.0, 1.1, upper[i][k % 20][2])) });
    // Sole (accent), a little wider and longer than the upper.
    const sole = [[5.55, 1.7], [4.6, 2.5], [2, 2.85], [-1.5, 3.0], [-5, 2.95], [-7.4, 2.4], [-8.75, 1.35]].map(([y, hw]) => ring([fx, y, 0.62], X, Z, hw * (plush ? 1.05 : 1), 0.62, 20, 3.2));
    b.surface(sole, { paint: () => ACCENT, weight: shoeW, capStart: ACCENT, capEnd: ACCENT, fin: () => RUBBER_FIN });
    if (tek) tekShoeWing(b, side, fx, shoeW);
    // Laces: crossed over the top of the foot between four eyelet rows (cord, fabric.ts), the upper's shoe slot
    // showing between them.
    const topZ = (y: number) => 6.6 + (3.95 - 6.6) * clamp((1.0 - y) / 4.4, 0, 1) + 0.12;
    const eyelets = [0.3, -1.05, -2.4, -3.7];
    for (let e = 0; e + 1 < eyelets.length; e++) {
      const y0 = eyelets[e], y1 = eyelets[e + 1], ym = (y0 + y1) / 2;
      for (const d of [1, -1]) {
        const path: V3[] = [[fx - 1.15 * d, y0, topZ(y0) - 0.32], [fx, ym, topZ(ym) + 0.05 + 0.06 * d], [fx + 1.15 * d, y1, topZ(y1) - 0.32]];
        b.tube(path, 0.24, 6, Z, () => DETAIL, (p) => shoeW(p), true, (i, k) => gfin(GARMENT.cord, i * 1.25, k, 0));
      }
    }
  }

  // --- Sleeves, cuffs, gloves -------------------------------------------------------------------
  for (const side of ["L", "R"] as const) {
    const clav = B(`${side}_Clavicle`), up = B(`${side}_UpperArm`), fore = B(`${side}_Forearm`), hand = B(`${side}_Hand`);
    const sh = at(`${side}_UpperArm`), el = at(`${side}_Forearm`), wr = at(`${side}_Hand`);
    const d1 = norm(sub(el, sh)), d2 = norm(sub(wr, el));
    const L1 = len(sub(el, sh));
    const st: [number, number, number][] = [
      // s, radius, paint (0 hoodie, 1 trim)
      [-3.6, 1.9, 0],
      [-2.6, 2.65, 0],
      [-1.4, 3.1, 0],
      [0.2, 3.3, 0],
      [3, 3.15, 0],
      [6.5, 2.95, 0],
      [9.5, 2.85, 0],
      [L1, 2.85, 0],
      [L1 + 3, 2.8, 0],
      [L1 + 6, 2.62, 0],
      [L1 + 6.9, 2.7, 0],
      [L1 + 7.45, 2.52, 0],
      [L1 + 8.05, 2.68, 0],
      [L1 + 8.6, 2.45, 0],
      [L1 + 9.0, 2.7, 1],
      [L1 + 10.8, 2.72, 1],
      [L1 + 11.3, 2.35, 1],
    ];
    // Above the joint the sleeve turns in toward the neck (a set-in shoulder) instead of running on up the arm's line.
    const capDir = norm([Math.sign(sh[0]), 0, -0.3]);
    const capT = (s: number) => smoothstep(1.2, -3.6, s);
    const pos = (s: number): V3 => (s < 0 ? add(sh, scale(norm(lerp3(d1, capDir, 0.75)), s)) : s <= L1 ? add(sh, scale(d1, s)) : add(el, scale(d2, s - L1)));
    const K = 16;
    // Rings start on the underside (the underarm seam).
    const phase = side === "L" ? -Math.PI / 2 : Math.PI / 2;
    const rows = st.map(([s, rad]) => {
      const t = clamp((s - (L1 - 2)) / 4, 0, 1);
      const dir = norm(lerp3(lerp3(d1, capDir, capT(s)), d2, t));
      const [, u, v] = frame(dir, Y);
      const c = pos(s);
      // Narrow the shoulder silhouette while blending back to the unchanged wrist/glove attachment.
      if (feminine) c[0] -= Math.sign(sh[0]) * 0.48 * (1 - smoothstep(0, L1 + 6, s));
      const fit = plush ? 1.06 : feminine ? 0.82 + 0.18 * smoothstep(L1 + 3, L1 + 11.3, s) : 1;
      return ring(c, u, v, rad * 1.04 * fit, rad * fit, K, 2, phase);
    });
    // Fleece with the underarm seam, a rib cuff sewn on at L1 + 9 (x counts from it), occlusion in the armpit, at the
    // cuff seam and round the glove at the cuff's end.
    const Ms = around(Math.PI * 2 * 2.9);
    b.surface(rows, {
      paint: (i) => (st[i][2] ? TRIM : HOODIE),
      fin: (i, k, fi) => {
        const s = st[i][0], p = rows[i][k % K];
        const valley = Math.abs(s - (L1 + 7.45)) < 0.01 || Math.abs(s - (L1 + 8.6)) < 0.01 ? 0.25 : 0;
        const ao = Math.min(0.6, armpitAO(p) + valley + 0.45 * smoothstep(L1 + 10.8, L1 + 11.3, s));
        return gfin(st[fi][2] ? GARMENT.rib : GARMENT.fleece, s - (L1 + 9.0), (k / K) * Ms, ao);
      },
      weight: (p, i) => {
        const s = st[i][0];
        const w = hat(s, [[0.5, up], [L1 - 1.8, up], [L1 + 1.8, fore]]);
        const c = smoothstep(2.5, -2.6, s) * 0.45;
        return mixW([w, 1 - c], [[[clav, 1]], c]);
      },
      capStart: HOODIE,
      capEnd: TRIM,
    });

    // Glove: palm block wrist -> knuckles, two finger blocks (index; middle-ring-pinky) and the thumb, each lofted
    // along its finger bones so the CS:S grip curls them around the knife handle; in the equipped glove style
    // (viewmodel/gloves/tp.ts; knit = the original glove).
    if (plush) plushMittens(b, side);
    else buildTpGlove(b, side, glove);
  }

  }

  // --- Tek (tek.ts): its own head and jacket details instead of the hood, face, pocket, strings and logos ----------
  if (tek) {
    tekHead(b);
    tekJacket(b, torsoW, torsoFacePoint, HOODIE, TRIM);
  }

  // --- The bunny's own head and hoodie details (Tek has its own above) ------------------------
  if (!tek) {
    if (plush || bune) {
      // Plush: fleece all over (its own stitches and eyes too: they shade as cloth); Bun-E: glossy plates.
      b.finish = () => (plush ? FLEECE_FIN : PLATE_FIN);
      supporterHead(b, plush ? "plush" : "bune");
      b.finish = null;
    } else {
    // --- Neck, face, visor (built at the old size, then scaled with the rest of the head: head-shape.ts)
    const faceStart = b.vertexCount;
    const faceC = FACE.c, faceR = FACE.r;
    const headW = (p: V3): Wt => hat(p[2], [[62.8, spine4], [64.6, neck], [66.6, head]]);
    {
      // The neck: slimmer than the jaw (2.6 x 2.5 once the head is scaled: the lowered hood's collar closes onto that).
      const rows = [62.2, 64, 65.8].map((z) => ring([0, 2.0 - (z - 62.2) * 0.4, z], X, Y, NECK[0] / headScale(hoodDown), NECK[1] / headScale(hoodDown), 12));
      // The face: soft dark cloth (fabric.ts face), in the hood's shadow toward its edges and down the neck.
      b.surface(rows, { paint: () => FACE_P, weight: (p) => headW(p), fin: () => gplain(GARMENT.face, 0.5) });
      // The ellipsoid above eye level; below it the jaw (head-shape.ts jawShape). Its shading keeps the ellipsoid's
      // coordinates (x: height across the face, -1 chin .. 1 brow, for its soft gradient: fabric.ts face).
      const fe = b.ellipsoidRows(faceC, faceR, Z, X, 22, 14);
      const fr = fe.map((row) => row.map((p) => jawShape(p, feminine)));
      const faceAO = (p: V3) => 0.55 * smoothstep(0.55, 0.05, -(p[1] - faceC[1]) / faceR[1]);
      b.surface(fr, { paint: () => FACE_P, weight: (p) => headW(p), fin: (i, k) => gfin(GARMENT.face, (fe[i][k % 22][2] - faceC[2]) / faceR[2], NO_SEAM_Y, faceAO(fe[i][k % 22])) });
      // Visor: a wraparound band proud of the face at eye level, with a thin lip above and below.
      // A slim band, set a touch low, its ends lifting a little: a gentle smile line across the face.
      const lats = [0.02, 0.065, 0.245, 0.29];
      const offs = [0.12, 0.42, 0.42, 0.12];
      const segs = 18;
      const lift = (lon: number) => 0.09 * (lon / 1.22) ** 2;
      const vrows = lats.map((lat0, j) =>
        Array.from({ length: segs + 1 }, (_, k) => {
          const lon = -1.22 + (2.44 * k) / segs;
          const lat = lat0 + lift(lon);
          const d: V3 = [Math.sin(lon) * Math.cos(lat), -Math.cos(lon) * Math.cos(lat), Math.sin(lat)];
          return [faceC[0] + d[0] * (faceR[0] + offs[j]), faceC[1] + d[1] * (faceR[1] + offs[j]), faceC[2] + d[2] * (faceR[2] + offs[j])] as V3;
        }),
      );
      // Glass over the glow (fabric.ts visor): x across the band, lower lip 0 .. upper lip 1.
      b.surface(vrows, { closed: false, paint: () => VISOR, weight: () => [[head, 1]], out: (i, k) => sub(vrows[i][k], faceC), fin: (i, k) => gfin(GARMENT.visor, i / 3, k / segs) });
      // Glowing eyes on the visor: two soft pills, slightly proud of it.
      for (const sx of [1, -1]) {
        const lon = 0.42 * sx, lat = 0.155 + 0.09 * (0.42 / 1.22) ** 2;
        const d: V3 = [Math.sin(lon) * Math.cos(lat), -Math.cos(lon) * Math.cos(lat), Math.sin(lat)];
        const c: V3 = [faceC[0] + d[0] * (faceR[0] + 0.42), faceC[1] + d[1] * (faceR[1] + 0.42), faceC[2] + d[2] * (faceR[2] + 0.42)];
        const [, u, v] = frame(d, Z);
        const eye = b.ellipsoidRows(c, [1, 1, 1], d, u, 12, 6);
        // Squash the unit sphere into a pill in the visor's plane: wide (v ~ horizontal), short (u ~ up), thin (d).
        const pill = eye.map((row) =>
          row.map((p) => {
            const q = sub(p, c);
            const a = dot3(q, v), bb = dot3(q, u), n = dot3(q, d);
            // Soft, rounder-cornered eyes filling the slim band, a touch fuller across the middle; a glint each (below).
            const sq = 1 - 0.18 * Math.abs(a * bb);
            const eyeWidth = (feminine ? 0.88 : 0.8) * (1 + 0.1 * Math.abs(bb)) * sq;
            const eyeHeight = (feminine ? 0.47 * (1 - 0.15 * Math.abs(a)) : 0.49) * (1 + 0.08 * Math.abs(a)) * sq;
            const point = add(c, add(add(scale(v, a * eyeWidth), scale(u, bb * eyeHeight)), scale(d, n * 0.22)));
            if (feminine) point[2] += 0.20 * (point[0] - c[0]) * sx;
            return point;
          }),
        );
        b.surface(pill, { paint: () => GLOW, weight: () => [[head, 1]] });
        // A small glint near each eye's upper corner: a little life, the same on every colourway.
        // Up and to the same side of both eyes (the bunny's right, -X), as one light would put it; proud of the pill.
        const gc = add(add(c, scale(d, 0.24)), [-0.2, 0, 0.15]);
        b.surface(b.ellipsoidRows(gc, [0.12, 0.12, 0.12], Z, X, 8, 5), { paint: () => ({ code: 0, color: 0xffffff }), weight: () => [[head, 1]] });
      }
      // Bunny nose.
      // Small and round, set a little low (A + C).
      const nose = b.ellipsoidRows([0, faceC[1] - faceR[1] + 0.05, faceC[2] - 1.15], [feminine ? 0.46 : 0.52, 0.4, feminine ? 0.38 : 0.42], Y, X, 10, 6);
      b.surface(nose, { paint: () => ACCENT, weight: () => [[head, 1]], fin: () => PRINT_FIN });
    }
    b.scaleSection(faceStart, HEAD_SHAPE.pivot, headScale(hoodDown));

    // --- Ears: flattened, with an accent inner panel; two bones each for floppy secondary motion. Up (on the hood):
    // swept back from the top of the head. Down (on the lowered hood, hoodDown): hanging down the upper back, the
    // panel facing out, their roots on the hood (rig.ts EAR_DOWN; the animator carries them on the spine).
    const ear = (side: "L" | "R", down: boolean, rootW: (p: V3) => Wt) => {
      const sx = side === "L" ? 1 : -1;
      const e1 = r.index(`bunny.Ear${side}`), e2 = r.index(`bunny.Ear${side}2`);
      const src = down ? EAR_DOWN : EAR;
      const base: V3 = [src.base[0] * sx, src.base[1], src.base[2]];
      const dir0: V3 = [src.dir[0] * sx, src.dir[1], src.dir[2]];
      const dirTip = down ? norm([EAR_DOWN.tip[0] * sx, EAR_DOWN.tip[1], EAR_DOWN.tip[2]]) : norm([0.46 * sx, 0.78, 0.5]);
      const prof: [number, number, number][] = [
        // t, half width, half thickness
        [-0.06, 1.45, 1.05],
        [0.08, 1.9, 1.0],
        [0.25, 2.45, 0.9],
        [0.45, 2.7, 0.84],
        [0.65, 2.6, 0.76],
        [0.8, 2.25, 0.66],
        [0.92, 1.6, 0.54],
        [0.985, 0.8, 0.38],
        [1, 0.25, 0.25],
      ];
      const pts: V3[] = [];
      let p = add(base, scale(dir0, prof[0][0] * EAR.length));
      for (let i = 0; i < prof.length; i++) {
        if (i > 0) {
          const t = (prof[i][0] + prof[i - 1][0]) / 2;
          const d = norm(lerp3(dir0, dirTip, smoothstep(0.3, 1, t)));
          p = add(p, scale(d, (prof[i][0] - prof[i - 1][0]) * EAR.length));
        }
        pts.push(p);
      }
      const segT = EAR.seg / EAR.length;
      const K = 14;
      const erows = prof.map(([t, hw, ht], i) => {
        const d = norm(lerp3(dir0, dirTip, smoothstep(0.3, 1, t)));
        const [, u, v] = frame(d, down ? [sx, 0, 0] : [Math.cos(0.25) * sx, 0, -Math.sin(0.25) * 0.3]);
        // v points to the panel's side: the ear's front (-Y) up, away from the back (+Y) down.
        const vf = (v[1] > 0) !== down ? scale(v, -1) : v;
        // The panel side is dished (an ear's hollow, its rim standing round it), deepest mid-ear.
        const dish = smoothstep(0.0, 0.25, t) * (1 - smoothstep(0.65, 0.92, t)) * ht * 0.62;
        return ring(pts[i], u, vf, hw, ht, K, 2.2).map((q, k) => {
          const f = Math.sin(((k + 0.5) / K) * Math.PI * 2 - Math.PI / K);
          return f > 0.3 ? sub(q, scale(vf, dish * ((f - 0.3) / 0.7) ** 1.5)) : q;
        });
      });
      b.surface(erows, {
        paint: (i, k) => {
          const a = ((k + 0.5) / K) * Math.PI * 2;
          const front = Math.sin(a) > 0.8; // v side
          return front && i >= 2 && i <= 5 ? ACCENT : HOODIE;
        },
        weight: (q, i) => {
          const t = prof[i][0];
          if (t < 0.05) return mixW([rootW(q), 1 - smoothstep(-0.06, 0.05, t)], [[[e1, 1]], smoothstep(-0.06, 0.05, t)]);
          return blend(e1, e2, smoothstep(segT - 0.08, segT + 0.12, t));
        },
        capStart: HOODIE,
        capEnd: HOODIE,
        // Fleece (felt inside), shadowed where they come out of the hood.
        fin: (i) => gplain(GARMENT.fleece, 0.32 * smoothstep(0.12, -0.06, prof[i][0])),
      });
    };

    if (hoodDown) {
      // --- Hood down (a wig is on). A rolled neckline round the neck: from the hoodie's surface up over a soft roll
      // and in to the neck itself (so no gap shows from any side), slim in front (the hood's trim, at the throat),
      // fuller behind where the hood gathers. Then the hood, fallen back: a draped pocket on the upper back, its
      // opening facing up with the lining and the shadow inside showing, a trim roll round the lip, soft folds toward
      // its crown, and the ears coming off it (rig.ts EAR_DOWN; the animator carries them on the spine).
      const K = 48;
      const back = (th: number) => Math.max(0, Math.sin(th));
      const neckAt = (z: number, th: number, off: number): V3 => [(NECK[0] + off) * Math.cos(th), 2.0 - (z - 62.2) * 0.4 + (NECK[1] + off) * Math.sin(th), z];
      const collar: V3[][] = [0, 1, 2, 3, 4].map((i) =>
        Array.from({ length: K }, (_, k) => {
          const th = (k / K) * Math.PI * 2, bk = back(th), fr = Math.max(0, -Math.sin(th));
          const roll = 0.32 + 0.5 * bk - 0.08 * fr;
          // Lower under the chin (the neck shows there), higher behind where the hood gathers.
          const zIn = 64.25 + 1.5 * bk - 0.75 * fr, zTop = 64.85 + 1.75 * bk - 0.95 * fr;
          if (i === 0) return torsoPoint(63.3 + 0.35 * bk - 0.4 * fr, th, 0.02);
          if (i === 1) return torsoPoint(63.9 + 0.5 * bk - 0.6 * fr, th, roll);
          if (i === 4) return neckAt(zIn, th, 0.04);
          if (i === 3) return neckAt(zIn + 0.3 + 0.3 * bk, th, 0.36 + 0.2 * bk);
          // The top of the roll: between the hoodie's opening and the neck, lifted.
          return add(scale(add(torsoPoint(64.5, th, roll * 0.6), neckAt(zTop, th, 0.5 + 0.3 * bk)), 0.5), [0, 0, 0.35 + 0.25 * bk]);
        }),
      );
      b.surface(collar, {
        closed: true,
        paint: (_i, k) => (Math.sin(((k + 0.5) / K) * Math.PI * 2) < -0.35 ? TRIM : HOODIE),
        // Outer rows move with the chest, the inner ones with the neck, so turning the head doesn't open a gap.
        weight: (q, i) => (i <= 1 ? torsoW(q) : i === 2 ? mixW([torsoW(q), 0.5], [headW(q), 0.5]) : headW(q)),
        // Outward on the roll's outside, up on its top, up and in toward the neck on its inside.
        out: (i, k) => {
          const q = collar[i][k], d = norm([q[0], q[1] - 2.3, 0]);
          return i <= 1 ? d : i === 2 ? [0, 0, 1] : norm([-d[0], -d[1], 1.2]);
        },
        // Fleece, darker in the fold down to the neck.
        fin: (i) => gplain(GARMENT.fleece, [0.1, 0, 0, 0.25, 0.5][i]),
      });
      // The hood, fallen back: a soft pouch lying on the upper back, from under the collar's roll (v 0) to its crown
      // (v 1), across from side to side (u -1..1), standing off the back by depth. Closed and fullest a little above
      // its middle (it was an open pocket with a trim hoop round the lip, which stood off the neck like a basket's
      // rim), soft folds gathering toward the crown.
      const POUCH = HOOD_POUCH;
      const pz = (v: number) => POUCH.top - POUCH.drop * v;
      const pw = (v: number) => POUCH.w * (1 - 0.5 * Math.pow(v, 1.6));
      const depth = (u: number, v: number) => {
        const dv = 0.5 + 2.35 * Math.pow(Math.sin(Math.PI * clamp((v + 0.14) / 1.14, 0, 1)), 1.2);
        const fold = 0.3 * smoothstep(0.25, 0.9, v) * Math.cos(u * Math.PI * 2.2 + 0.4) + 0.13 * Math.cos(u * Math.PI * 4.1 - 0.7) * smoothstep(0.4, 1, v);
        return Math.max(0, dv * Math.pow(Math.max(0, 1 - u * u), 0.5) + fold * (1 - u * u));
      };
      const pocketPt = (u: number, v: number, extra = 0): [V3, V3] => {
        const [p, n] = torsoFacePoint(u * pw(v), pz(v), 1, 0);
        return [add(p, scale(n, depth(u, v) + extra)), n];
      };
      const PU = 24, PV = 12;
      const us = Array.from({ length: PU + 1 }, (_, k) => -1 + (2 * k) / PU);
      const outer = Array.from({ length: PV + 1 }, (_, i) => us.map((u) => pocketPt(u, i / PV)[0]));
      // Closed at the crown: the last row drawn into a rounded point against the back.
      outer.push(us.map((u) => pocketPt(u * 0.35, 1.04, -depth(u * 0.35, 1.04) + 0.05)[0]));
      b.surface(outer, { closed: false, paint: () => HOODIE, weight: (q) => torsoW(q), out: (i, k) => pocketPt(us[k], Math.min(1, i / PV))[1], fin: (i) => gplain(GARMENT.fleece, 0.22 * smoothstep(0.25, 0, i / PV) + 0.3 * smoothstep(0.6, 1.05, i / PV)) });
      // The hood's centre seam, from under the collar down to the crown.
      const seam = Array.from({ length: 11 }, (_, j) => pocketPt(0, 0.06 + (j / 10) * 0.92, 0.05)[0]);
      b.tube(seam, 0.13, 6, X, () => TRIM, (q) => torsoW(q), true, () => FLEECE_FIN);
      const spine4w: Wt = [[spine4, 1]];
      for (const side of ["L", "R"] as const) ear(side, true, () => spine4w);
    } else {
      // --- Hood (up), rim, ears -------------------------------------------------------------------
    {
      const hoodStart = b.vertexCount;
      const hc: V3 = [0, 0.55, 69.35];
      const hr: V3 = [5.55, 6.05, 6.0];
      const fwd = norm([0, -1, -0.12]);
      const open = 0.98; // radians from the forward axis
      const rows = b.ellipsoidRows(hc, hr, fwd, Z, 28, 14, open, Math.PI);
      const hoodW = (p: V3): Wt => {
        const low = smoothstep(67.5, 63.6, p[2]) * smoothstep(-1, 3, p[1]);
        return mixW([[[head, 1]], 1 - low], [[[neck, 0.45], [spine4, 0.55]], low]);
      };
      // Fleece with its centre seam over the top (column 0); x runs back from the rim so a row of stitches follows the
      // opening just behind the rim's roll. Shadowed down at the neck.
      const Mh = around(Math.PI * 2 * 5.8);
      const arc = (i: number) => (i / 14) * (Math.PI - open) * 5.9;
      b.surface(rows, { paint: () => HOODIE, weight: hoodW, capEnd: HOODIE, fin: (i, k) => gfin(GARMENT.fleece, 0.84 - arc(i), (k / 28) * Mh, 0.35 * smoothstep(65.5, 63.8, rows[i][k % 28][2])) });
      // Rim: a soft rolled edge.
      const rim = rows[0];
      const rc = scale(rim.reduce((s, p) => add(s, p), [0, 0, 0] as V3), 1 / rim.length);
      const tubeRows: V3[][] = [];
      const sides = 10;
      for (let k = 0; k <= rim.length; k++) {
        const p = rim[k % rim.length];
        const t = norm(sub(rim[(k + 1) % rim.length], rim[(k - 1 + rim.length) % rim.length]));
        const outv = norm(sub(p, rc));
        const [, u, v] = frame(t, outv);
        // A soft, full roll (0.95 x 0.88), a little flatter across.
        tubeRows.push(ring(p, u, v, 0.95, 0.88, sides));
      }
      // Transpose so rows run around the tube's length (surface wants rings as rows).
      // Fleece rolled round the opening, a topstitch along it (its long seam on the outer side, x along the rim).
      // (The seam sits just round from the roll's front, so its stitches run along the front of the opening.)
      const Mr = around(Math.PI * 2 * 0.8);
      const step = len(sub(rim[1], rim[0]));
      const t0 = tubeRows[0].map((q) => dot3(norm(sub(q, rim[0])), fwd));
      const kFront = t0.indexOf(Math.max(...t0));
      b.surface(tubeRows, { paint: () => TRIM, weight: hoodW, out: (i, k) => sub(tubeRows[i][k], rim[i % rim.length]), fin: (i, k) => gfin(GARMENT.fleece, 1 + i * step, ((k - kFront) / sides) * Mr + 0.5, 0.12) });

      for (const side of ["L", "R"] as const) ear(side, false, () => [[head, 1]]);
      b.scaleSection(hoodStart, HEAD_SHAPE.pivot, HEAD_SHAPE.scale);
    }
    }
    }
    if (plush) plushStitches(b, torsoFacePoint, torsoW);

    if (!bune) {
    // --- Hoodie details: pocket, drawstrings, the mark -----------------------------------------
    {
      // Kangaroo pocket: a raised trapezoid patch on the front with a little wall around it.
      const U = 9, V = 5;
      const patch: V3[][] = [];
      const base: V3[][] = [];
      for (let j = 0; j <= V; j++) {
        const z = 39.2 + (5.6 * j) / V;
        const hw = (5.9 - 1.1 * (j / V)) * (feminine ? 0.95 : 1);
        const row: V3[] = [];
        const brow: V3[] = [];
        for (let i = 0; i <= U; i++) {
          const x = -hw + (2 * hw * i) / U;
          row.push(torsoFacePoint(x, z, -1, 0.42)[0]);
          brow.push(torsoFacePoint(x, z, -1, -0.05)[0]);
        }
        patch.push(row);
        base.push(brow);
      }
      // A patch (fabric.ts): x = distance to its nearest edge, y = units along that edge, so a stitch line runs round it
      // just inside; the side edges are the hand openings.
      const pw0 = (j: number) => 2 * (5.9 - 1.1 * (j / V)) * (feminine ? 0.95 : 1);
      const patchFin = (j: number, i: number) => {
        const dx = (Math.min(i, U - i) / U) * pw0(j), dz = (Math.min(j, V - j) / V) * 5.6;
        return dx < dz ? gfin(GARMENT.patch, dx, (j / V) * 5.6, 0) : gfin(GARMENT.patch, dz, (i / U) * pw0(j), 0);
      };
      b.surface(patch, { closed: false, paint: () => TRIM, weight: (p) => torsoW(p), out: () => [0, -1, 0], fin: (j, i) => patchFin(j, i) });
      const edge: V3[] = [];
      const bedge: V3[] = [];
      for (let i = 0; i <= U; i++) (edge.push(patch[0][i]), bedge.push(base[0][i]));
      for (let j = 1; j <= V; j++) (edge.push(patch[j][U]), bedge.push(base[j][U]));
      for (let i = U - 1; i >= 0; i--) (edge.push(patch[V][i]), bedge.push(base[V][i]));
      for (let j = V - 1; j >= 1; j--) (edge.push(patch[j][0]), bedge.push(base[j][0]));
      // The patch's thickness: in shadow, deepest down the sides (the pocket's openings).
      const sideCol = edge.map((_, c) => (c > U && c < U + V) || c > 2 * U + V ? 1 : 0);
      b.surface([edge, bedge], { closed: true, paint: () => TRIM, weight: (p) => torsoW(p), fin: (i, k) => gplain(GARMENT.fleece, sideCol[k % edge.length] ? 0.6 : 0.3) });

      // Drawstrings from the hood opening, ending in aglets.
      for (const sx of [1, -1]) {
        const path: V3[] = [];
        for (let z = 63.4; z >= 53.2; z -= 1.7) {
          const x = sx * (1.7 + (63.4 - z) * 0.035);
          path.push(torsoFacePoint(x, z, -1, 0.45)[0]);
        }
        // Cord (twisted, fabric.ts) ending in glossy aglets.
        b.tube(path, 0.3, 6, X, () => ACCENT, (p) => torsoW(p), true, (i, k) => gfin(GARMENT.cord, i * 1.7, k, 0));
        const end = path[path.length - 1];
        b.tube([add(end, [0, 0, 0.3]), add(end, [0, -0.05, -1.5])], 0.46, 8, X, () => DETAIL, (p) => torsoW(p), true, () => AGLET_FIN);
      }

      // The bunnyhop.lol mark (hop-mark.ts), printed: big on the back, small on the left chest. (cx, cz): its middle.
      const print = (cx: number, cz: number, w: number, side: number) => {
        const m = hopMark((x, y, ball) => torsoFacePoint(cx - side * x * w, cz + y * w, side, ball ? 0.19 : 0.16)[0]);
        for (const a of m.arches) b.surface(a, { closed: false, paint: () => ACCENT, weight: (p) => torsoW(p), out: () => [0, side, 0], fin: () => PRINT_FIN });
        b.surface(m.ball, { paint: () => GLOW, weight: (p) => torsoW(p), out: () => [0, side, 0] });
      };
      if (back) print(0, back, RING_PRINT, 1);
      else print(0, 51.1, feminine ? 10.4 : 12, 1);
      print(5, 55.6, 4, -1);
    }

  }

  }

  // --- The blade in the right hand: the knife registry's third-person twin (viewmodel/knives/; the carrot by default),
  // authored in R_Hand's bone frame (x along the fingers) where a CS:S knife world model sits.
  {
    const k = knife ?? carrot;
    k.build(tpCtx(b, k.tp));
  }

  return b.geometry();
}

const cached = new Map<string, THREE.BufferGeometry>();

/**
 * The shared bunny geometry per knife + glove style (built once per pair on first use, ~11k triangles on ~7.4k
 * indexed vertices, tens of ms; the carrot and the knit glove by default).
 */
export function bunnyGeometry(knife?: KnifeDef | null, glove: GloveStyleId = "knit", look: BunnyLook = "bunny", body: BunnyBody = "classic", hood: BunnyHood = "up", print = 0): THREE.BufferGeometry {
  if (look !== "bunny") (body = "classic"), (hood = "up");
  const id = bunnyGeometryKey(knife, glove, look, body, hood, print);
  let g = cached.get(id);
  if (!g) cached.set(id, (g = nameModel(buildBunnyGeometry(knife, glove, look, body, hood, print), `bunny:${id}`)));
  return g;
}

/** bunnyGeometry's cache key (hood down adds "|down", only the standard bunny lowers it; a moved print its height). */
export const bunnyGeometryKey = (knife: KnifeDef | null | undefined, glove: GloveStyleId, look: BunnyLook, body: BunnyBody, hood: BunnyHood = "up", print = 0): string =>
  `${knife?.id ?? "carrot"}|${glove}|${look}|${look !== "bunny" ? "classic" : body}${look === "bunny" && hood === "down" ? "|down" : ""}${print ? `|print${print}` : ""}`;

/** The body a cache key names (the prebuild worker: viewmodel/chase/models.ts). */
export function bunnyGeometryOf(key: string, knife: KnifeDef | null): THREE.BufferGeometry {
  const [, glove, look, body, ...more] = key.split("|"), print = more.find((x) => x.startsWith("print"));
  return bunnyGeometry(knife, glove as GloveStyleId, look as BunnyLook, body as BunnyBody, more.includes("down") ? "down" : "up", print ? Number(print.slice(5)) : 0);
}

/** Already built (or seeded) for this key. */
export const hasBunnyGeometry = (key: string): boolean => cached.has(key);

/** A geometry built elsewhere (prebuild.ts: the same build, in a worker) for this key, unless one is already there. */
export function seedBunnyGeometry(key: string, g: THREE.BufferGeometry): void {
  if (!cached.has(key)) cached.set(key, nameModel(g, `bunny:${key}`));
}
