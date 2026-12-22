// First-person hands per glove style (loadout.ts GLOVE_STYLE): the hoodie sleeves + the glove, built in code in the
// bind pose of the v_knife_t skeleton (viewmodel/rig.ts) and skinned to its bones like the rest of the viewmodel
// (viewmodel/mesh.ts adds the knife). Every style shares the hand's lofts (palm block, four fingers, thumb: the same
// rings as the original knit glove, so the knife grips, holds.ts' grip solver and the inspects fit every glove) and
// changes what's on them:
//   - per-face paint: colour slot + material (gloves/paint.ts), e.g. a perforated knuckle panel, bare paw fingertips;
//   - small shape changes on the BACK of the hand only (padding, plates), so the palm side that touches a handle
//     stays where the grip solver expects it;
//   - extra parts: straps, cuffs / gauntlets, knuckle plates, finger guards, pads, snaps, wrap tails;
//   - finishUV per vertex: seam distance (stitching), a coordinate along the part, edge wear (gloves/glsl.ts).
// The knit glove (the default) is the original lofts plus a ribbed cuff. Budget: <= ~12k vertices for both hands + sleeves (15k with the Plush / Bun-E forearms).
//
// Hand frame (as procedural.ts / knives/hold.ts): `ax` wrist -> knuckles, `wAx` across toward the index finger,
// `palmN` the palm side (thumb side); the back of the hand is -palmN. The hoodie's trim cuff covers the glove up to
// about 0.6 units past the wrist, so straps and short cuffs start there.

import { add, blend, Builder, clamp, cross, dot, frame, lerp3, len, norm, ring, scale, smoothstep, sub, type Paint, type Wt } from "../../player/bunny/builder";
import type { V3 } from "../../player/bunny/rig";
import type { GloveStyleId } from "../../loadout";
import { vmRig, type VmRig } from "../rig";
import { gp, MAT, NO_SEAM, PAL_SLOT, SLOT_G } from "./paint";
import { fleeceR, sleeve } from "../sleeve";

const S = (slot: number): Paint => ({ code: 3 + slot });
const HOODIE = S(PAL_SLOT.hoodie), TRIM = S(PAL_SLOT.trim), GLOVE = S(PAL_SLOT.glove);
const ACCENT: Paint = { code: 1 };

/** Per-side bone names (the left thumb's middle bone is spelled differently in the CS:S skeleton). */
const SIDES = {
  R: { arm: "Right_Arm", hand: "Right_Hand", wrist: "R_wrist_helper", thumb: ["Right_Thumb01", "Right_Thumb02", "Right_Thumb03"], f: "Right_" },
  L: { arm: "Left_Arm", hand: "Left_Hand", wrist: "L_wrist_helper", thumb: ["Left_Thumb01", "Left_Thumb_02", "Left_Thumb03"], f: "Left_" },
} as const;

/** Finger: name, tube half-size, fingertip length past the last joint (also knives/hold.ts TIP, inspects/clearance.ts). */
export const FINGERS: [string, number, number][] = [
  ["Index", 0.4, 0.92],
  ["Middle", 0.42, 0.98],
  ["Ring", 0.4, 0.92],
  ["Pinky", 0.35, 0.8],
];

/** Palm profile: s along the palm axis (palmL appended at runtime), half width, half thickness. */
const PALM = (palmL: number): [number, number, number][] => [
  [-1.1, 1.3, 0.92],
  [-0.2, 1.42, 0.95],
  [0.5, 1.5, 0.92],
  [palmL * 0.55, 1.62, 0.86],
  [palmL - 0.25, 1.62, 0.74],
  [palmL + 0.3, 1.42, 0.6],
];

const FINGER_R = [1.05, 1.02, 0.98, 0.95, 0.93, 0.9, 0.86, 0.76, 0.42];
const THUMB_R = [0.72, 0.62, 0.5, 0.47, 0.46, 0.43, 0.37, 0.2];

interface Digit {
  thumb: boolean;
  path: V3[];
  /** Ring half sizes per row (u, v). */
  ru: number[];
  rv: number[];
  w: Wt[];
  /** Frame reference per row (u ≈ across the hand). */
  ref: (dir: V3) => V3;
  bones: number[];
}

export interface Hand {
  side: "R" | "L";
  arm: number;
  hand: number;
  twist: number;
  root: V3;
  wrist: V3;
  dA: V3;
  L: number;
  ax: V3;
  wAx: V3;
  palmN: V3;
  palmL: number;
  digits: Digit[];
  /** Forearm frame (the sleeve's rings). */
  fu: V3;
  fv: V3;
}

function handOf(r: VmRig, side: "R" | "L"): Hand {
  const sd = SIDES[side];
  const B = (n: string) => r.bone(n);
  const at = (n: string) => r.at(n);
  const arm = B(sd.arm), hand = B(sd.hand), twist = B(sd.wrist);
  const root = at(sd.arm), wrist = at(sd.hand);
  const dA = norm(sub(wrist, root));
  const L = len(sub(wrist, root));
  const roots = FINGERS.map(([f]) => at(`${sd.f}${f}01`));
  const kc = scale(roots.reduce((s, p) => add(s, p), [0, 0, 0] as V3), 1 / roots.length);
  const ax = norm(sub(kc, wrist));
  const across0 = norm(sub(roots[0], roots[3]));
  const [, wAx, nAx0] = frame(ax, across0);
  const thumbMid = at(sd.thumb[1]);
  const palmN: V3 = dot(nAx0, sub(thumbMid, wrist)) > 0 ? nAx0 : scale(nAx0, -1);
  const palmL = len(sub(kc, wrist));
  const ref: V3 = Math.abs(dA[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const [, fu, fv] = frame(dA, ref);
  const digits: Digit[] = [];
  for (const [f, rad, tipLen] of FINGERS) {
    const names = [1, 2, 3].map((k) => `${sd.f}${f}0${k}`);
    const bones = names.map(B);
    const p = names.map(at);
    const d3 = r.axis(names[2], 0);
    const d1 = norm(sub(p[1], p[0]));
    const tip = add(p[2], scale(d3, tipLen));
    const path: V3[] = [sub(p[0], scale(d1, 0.6)), p[0], lerp3(p[0], p[1], 0.5), p[1], lerp3(p[1], p[2], 0.5), p[2], lerp3(p[2], tip, 0.55), sub(tip, scale(d3, 0.16)), tip];
    const w: Wt[] = [[[hand, 1]], blend(hand, bones[0], 0.5), [[bones[0], 1]], blend(bones[0], bones[1], 0.5), [[bones[1], 1]], blend(bones[1], bones[2], 0.5), [[bones[2], 1]], [[bones[2], 1]], [[bones[2], 1]]];
    digits.push({ thumb: false, path, ru: FINGER_R.map((k) => rad * k * 1.04), rv: FINGER_R.map((k) => rad * k * 0.94), w, ref: () => wAx, bones });
  }
  {
    const bones = sd.thumb.map(B);
    const p = sd.thumb.map(at);
    const d3 = r.axis(sd.thumb[2], 0);
    const tip = add(p[2], scale(d3, 1.02));
    const path: V3[] = [sub(p[0], scale(norm(sub(p[1], p[0])), 0.4)), lerp3(p[0], p[1], 0.45), p[1], lerp3(p[1], p[2], 0.5), p[2], lerp3(p[2], tip, 0.55), sub(tip, scale(d3, 0.16)), tip];
    const w: Wt[] = [[[hand, 0.6], [bones[0], 0.4]], [[bones[0], 1]], blend(bones[0], bones[1], 0.5), [[bones[1], 1]], blend(bones[1], bones[2], 0.5), [[bones[2], 1]], [[bones[2], 1]], [[bones[2], 1]]];
    digits.push({ thumb: true, path, ru: THUMB_R.map((k) => k * 1.05), rv: THUMB_R.map((k) => k * 0.95), w, ref: (dir) => cross(dir, palmN), bones });
  }
  return { side, arm, hand, twist, root, wrist, dA, L, ax, wAx, palmN, palmL, digits, fu, fv };
}

// ---------------------------------------------------------------------------------------------
// Emitting with finishUV (seam, along, PART.glove, wear) per grid point

/** [seam distance, along, wear, knuckle crease 0..1 (optional)]. */
export type Fin3 = [number, number, number, number?];
const key = (p: V3) => `${p[0].toFixed(4)},${p[1].toFixed(4)},${p[2].toFixed(4)}`;
const PART_GLOVE = 4;

export interface EmitOpts {
  /** Rigid panels have joins, not textile stitching. */
  seamless?: boolean;
  paint: (i: number, k: number) => Paint;
  weight: (i: number, k: number) => Wt;
  /** [extra seam distance, along, wear] per grid point; default no seam / 0 / 0. */
  fin?: (i: number, k: number) => Fin3;
  capStart?: Paint | null;
  capEnd?: Paint | null;
  closed?: boolean;
  /** Soft occlusion 0..1 per grid point (baked into partColor, read by gloves/glsl.ts under GLOVE); default 1. */
  ao?: (i: number, k: number) => number;
}

/**
 * Seam distance per grid point: 0 on vertices where neighbouring quads have different paints (a panel edge, a hem),
 * growing with the distance along the grid (so it interpolates linearly across the quads next to the edge).
 */
function paintSeams(rows: V3[][], paint: (i: number, k: number) => Paint, closed: boolean): number[][] {
  const R = rows.length, K = rows[0].length, kq = closed ? K : K - 1;
  const pc = rows.slice(0, -1).map((_, i) => Array.from({ length: kq }, (_, k) => paint(i, k).code));
  const d = rows.map((r, i) =>
    r.map((_, k) => {
      const seen = new Set<number>();
      for (const ii of [i - 1, i]) {
        if (ii < 0 || ii >= R - 1) continue;
        for (const kk of [k - 1, k]) {
          const k2 = closed ? (kk + kq) % kq : kk;
          if (k2 < 0 || k2 >= kq) continue;
          seen.add(pc[ii][k2]);
        }
      }
      return seen.size > 1 ? 0 : (NO_SEAM as number);
    }),
  );
  for (let pass = 0, changed = true; changed && pass < R + K; pass++) {
    changed = false;
    for (let i = 0; i < R; i++)
      for (let k = 0; k < K; k++) {
        const nb: [number, number][] = [[i - 1, k], [i + 1, k], [i, closed ? (k + 1) % K : k + 1], [i, closed ? (k - 1 + K) % K : k - 1]];
        for (const [a, c] of nb) {
          if (a < 0 || a >= R || c < 0 || c >= K) continue;
          const v = d[a][c] + len(sub(rows[a][c], rows[i][k]));
          if (v < d[i][k] - 1e-6) (d[i][k] = v), (changed = true);
        }
      }
  }
  return d.map((r) => r.map((v) => Math.min(NO_SEAM, v)));
}

export function emit(b: Builder, rows: V3[][], o: EmitOpts): void {
  const map = new Map<string, readonly [number, number, number, number]>();
  const fin = o.fin ?? (() => [NO_SEAM, 0, 0] as Fin3);
  const seams = o.seamless ? rows.map(r => r.map(() => NO_SEAM)) : paintSeams(rows, o.paint, o.closed ?? true);
  rows.forEach((r, i) => {
    r.forEach((p, k) => {
      const [s, a, w, cr = 0] = fin(i, k);
      map.set(key(p), [Math.min(s, seams[i][k]), a, PART_GLOVE + 0.45 * clamp(cr, 0, 1), w]);
    });
    const c = scale(r.reduce((s, p) => add(s, p), [0, 0, 0] as V3), 1 / r.length);
    const [, a, w] = fin(i, 0);
    if (!map.has(key(c))) map.set(key(c), [NO_SEAM, a, PART_GLOVE, w]);
  });
  const dflt = [NO_SEAM, 0, PART_GLOVE, 0] as const;
  b.finish = (p) => map.get(key(p)) ?? dflt;
  if (o.ao) {
    const ao = new Map<string, number>();
    rows.forEach((r, i) => r.forEach((p, k) => ao.set(key(p), o.ao!(i, k))));
    b.tint = (p) => ao.get(key(p)) ?? 1;
  }
  // Where the rows close to a point (a rounded fingertip) the grid has no normal of its own: the point faces on along
  // the part. (Left to Builder.surface it was rounding noise, on the index fingertip straight back into the finger,
  // which drew a pale disc with a hard edge on it.)
  const c = rows.map((r) => scale(r.reduce((s, p) => add(s, p), [0, 0, 0] as V3), 1 / r.length)), R = rows.length;
  const point = rows.map((r, i) => (i === 0 || i === R - 1) && R > 1 && r.every((p) => len(sub(p, c[i])) < 1e-5));
  const out = point.some(Boolean) ? (i: number, k: number): V3 => (point[i] ? norm(sub(c[i], c[i === 0 ? 1 : R - 2])) : sub(rows[i][k], c[i])) : undefined;
  b.surface(rows, { paint: o.paint, weight: (_, i, k) => o.weight(i, k), capStart: o.capStart, capEnd: o.capEnd, closed: o.closed, out });
  b.finish = null;
  b.tint = null;
}

/**
 * Soft occlusion on a finger (d: 0 index .. 3 little, 4 thumb) at a point: darker on the sides that face a neighbour
 * (in a fist they press together), a touch darker on the palm side and where the finger leaves the hand.
 */
export function fingerAO(d: number, ac: number, bn: number, base: boolean): number {
  let o = 1;
  if (d > 0 && d < 4) o -= 0.4 * smoothstep(0.25, 0.9, ac);
  if (d < 3) o -= 0.4 * smoothstep(0.25, 0.9, -ac);
  if (d < 4) o -= 0.16 * smoothstep(0.3, 0.9, -bn);
  if (base) o -= 0.2;
  return Math.max(0.45, o);
}

/** Arc length along a polyline per point. */
export function arcs(path: V3[]): number[] {
  const out = [0];
  for (let i = 1; i < path.length; i++) out.push(out[i - 1] + len(sub(path[i], path[i - 1])));
  return out;
}

/** Seam distance from stitch lines at positions `at` along a part (bands: their edges). */
function seamDist(s: number, at: number[]): number {
  let d = NO_SEAM;
  for (const x of at) d = Math.min(d, Math.abs(s - x));
  return d;
}

// ---------------------------------------------------------------------------------------------
// Parts

/** Per-quad / per-point context for the hand lofts. */
export interface Q {
  /** Row (quad: the lower row). */
  i: number;
  /** Arc length along the part (units) at the row (quad: mid of the two rows). */
  s: number;
  /** Back-ness of the column: 1 = back of the hand, -1 = palm side, 0 = the sides. */
  bn: number;
  /** Across the hand (+ index side) of the column, -1..1. */
  ac: number;
}

export interface PalmSpec {
  seamless?: boolean;
  /** Extra rows (s values) to cut panels at. */
  rows?: number[];
  paint(q: Q): Paint;
  /** Outward push (units) at a point (back-of-hand padding). */
  bulge?(q: Q): number;
  wear?(q: Q): number;
  /** A hard shell (Bun-E): no rounded knuckle end or thenar swell (PALM_SOFT). */
  hard?: boolean;
}

/**
 * The soft palm (v0.0.37; Astra QA: fingers met a flat block): past the knuckle row the palm rounds over into a
 * narrower end the fingers grow out of (instead of a flat cap), and the palm side swells into a thenar under the thumb.
 */
const PALM_SOFT = { end: [0.2, 0.84, 0.66] as const, thenar: 0.13 };

/** The palm block (16 columns; the knit glove's rows plus `rows`). */
function palm(b: Builder, h: Hand, sp: PalmSpec): void {
  const base = PALM(h.palmL);
  const prof = (s: number): [number, number] => {
    if (s <= base[0][0]) return [base[0][1], base[0][2]];
    for (let i = 0; i + 1 < base.length; i++) {
      const [s0, w0, t0] = base[i], [s1, w1, t1] = base[i + 1];
      if (s <= s1) {
        const t = (s - s0) / (s1 - s0);
        return [w0 + (w1 - w0) * t, t0 + (t1 - t0) * t];
      }
    }
    const l = base[base.length - 1];
    return [l[1], l[2]];
  };
  // (Plus a row 0.8 past the sleeve opening, where the darkening into the sleeve ends: sleeveShade; a soft palm one
  // more past the knuckles, narrower: the rounded end.)
  const last = base[base.length - 1];
  const endS = last[0] + PALM_SOFT.end[0];
  const ss = [...new Set([...base.map((r) => r[0]), SLEEVE_OPEN + 0.8, ...(sp.rows ?? []), ...(sp.hard ? [] : [endS])])].sort((a, b) => a - b);
  const prof0 = prof;
  const profS = (s: number): [number, number] => (s >= endS - 1e-6 && !sp.hard ? [last[1] * PALM_SOFT.end[1], last[2] * PALM_SOFT.end[2]] : prof0(s));
  const N = 16;
  const bnOf = (k: number) => -Math.sin((k / N) * Math.PI * 2);
  const acOf = (k: number) => Math.cos((k / N) * Math.PI * 2);
  // The thenar: the palm side (bn < 0) on the index / thumb side (ac > 0), over the palm's first half.
  const thenar = (s: number, bn: number, ac: number): number =>
    sp.hard ? 0 : PALM_SOFT.thenar * smoothstep(0.15, 0.75, ac) * smoothstep(0.05, 0.6, -bn) * Math.sin(Math.PI * Math.min(1, Math.max(0, (s - 0.1) / (h.palmL * 0.62))));
  const rows = ss.map((s, i) => {
    const [hw, ht] = profS(s);
    const c = add(add(h.wrist, scale(h.ax, s)), scale(h.palmN, 0.08));
    const rr = ring(c, h.wAx, h.palmN, hw, ht, N, 2.7);
    return rr.map((p, k) => {
      const e = (sp.bulge?.({ i, s, bn: bnOf(k), ac: acOf(k) }) ?? 0) + thenar(s, bnOf(k), acOf(k));
      return e ? add(p, scale(norm(sub(p, c)), e)) : p;
    });
  });
  const mid = (i: number) => (ss[i] + ss[Math.min(ss.length - 1, i + 1)]) / 2;
  emit(b, rows, {
    seamless: sp.seamless,
    paint: (i, k) => sp.paint({ i, s: mid(i), bn: bnOf(k + 0.5), ac: acOf(k + 0.5) }),
    weight: (i) => (ss[i] < 0.3 ? [[h.hand, 0.6], [h.twist, 0.4]] : [[h.hand, 1]]),
    ao: (i) => sleeveShade(ss[i]),
    fin: (i, k) => {
      const q = { i, s: ss[i], bn: bnOf(k), ac: acOf(k) };
      return [NO_SEAM, ss[i], sp.wear?.(q) ?? 0];
    },
    capStart: sp.paint({ i: 0, s: ss[0], bn: 0, ac: 0 }),
    capEnd: sp.paint({ i: ss.length - 1, s: ss[ss.length - 1], bn: 0.3, ac: 0 }),
  });
}

export interface DigitSpec {
  seamless?: boolean;
  /** Quad paint; q.i is the quad row (fingers 0 = inside the palm, 1-2 proximal, 3-4 middle, 5-7 distal / tip;
   * thumb 0 = base, 1 metacarpal, 2-3 proximal, 4-6 distal / tip). */
  paint(q: Q, d: number): Paint;
  /** Outward push (units), applied on the back half only (bn > 0) so the grip side keeps its size. */
  bulge?(q: Q, d: number): number;
  /** Uniform radius scale (default 1). */
  scale?: number;
  wear?(q: Q, d: number): number;
  /** Knuckle creases in the shading (finishUV crease at the joint rows); false for rigid shells. Default true. */
  creases?: boolean;
  /** Radius scale per path row (e.g. Bun-E's hinges pinched in); default 1. */
  rowScale?(i: number, d: number): number;
  /** Flat-capped digit ends (Bun-E's mechanical fingers); otherwise every tip is rounded (TIP_DOME). */
  hardTips?: boolean;
}

/**
 * The rounded fingertip (v0.0.37; Astra QA: tips read as capped tubes, then as a flat disk): the last ring narrows and
 * the tip closes to a point ([advance along the finger, radius] as fractions of the tip's radius; the last entry is the
 * point), so there's no flat cap at all and the tip's vertices share one smooth normal fan. Adds ~0.13 units of length
 * (the grip solver's capsules are unchanged) and no vertices (the point replaces the cap).
 */
const TIP_DOME: [number, number][] = [[0, 0.86], [0.46, 0]];

/** Crease weight per digit path row: the finger joints (knuckle, middle, last) and the thumb's two. */
const FINGER_CREASE: Record<number, number> = { 1: 0.55, 3: 1, 5: 0.8 };
const THUMB_CREASE: Record<number, number> = { 2: 1, 4: 0.8 };

function digits(b: Builder, h: Hand, sp: DigitSpec): void {
  h.digits.forEach((dg, d) => {
    const n = dg.path.length;
    const A = arcs(dg.path);
    const sc = sp.scale ?? 1;
    const M = 10;
    const centres = dg.path;
    const frames = dg.path.map((c, i) => {
      const dir = norm(sub(dg.path[Math.min(n - 1, i + 1)], dg.path[Math.max(0, i - 1)]));
      const [, u, v] = frame(dir, dg.ref(dir));
      return [u, v] as const;
    });
    // Back-ness of a column: angle offset direction against -palmN.
    const bnAt = (i: number, k: number) => {
      const a = (k / M) * Math.PI * 2;
      const [u, v] = frames[i];
      return -dot(norm(add(scale(u, Math.cos(a)), scale(v, Math.sin(a)))), h.palmN);
    };
    const acAt = (i: number, k: number) => {
      const a = (k / M) * Math.PI * 2;
      const [u, v] = frames[i];
      return dot(norm(add(scale(u, Math.cos(a)), scale(v, Math.sin(a)))), h.wAx);
    };
    const rows = centres.map((c, i) => {
      const [u, v] = frames[i];
      const rs = sc * (sp.rowScale?.(i, d) ?? 1);
      const rr = ring(c, u, v, dg.ru[i] * rs, dg.rv[i] * rs, M, 2.25);
      if (!sp.bulge) return rr;
      return rr.map((p, k) => {
        const bn = bnAt(i, k);
        if (bn <= 0) return p;
        const e = sp.bulge!({ i, s: A[i], bn, ac: acAt(i, k) }, d) * smoothstep(0, 0.6, bn);
        return e ? add(p, scale(norm(sub(p, c)), e)) : p;
      });
    });
    // Rounded tip: the last ring narrowed, two more rings closing it (they paint, weigh and shade as the tip).
    if (!sp.hardTips) {
      const c = centres[n - 1], dir = norm(sub(c, centres[n - 2]));
      const [u, v] = frames[n - 1];
      const rs = sc * (sp.rowScale?.(n - 1, d) ?? 1);
      const ru = dg.ru[n - 1] * rs, rv = dg.rv[n - 1] * rs, r0 = (ru + rv) / 2;
      const last = rows[n - 1];
      rows[n - 1] = last.map((p) => add(c, scale(sub(p, c), TIP_DOME[0][1])));
      for (const [adv, k] of TIP_DOME.slice(1)) rows.push(ring(add(c, scale(dir, adv * r0)), u, v, ru * k, rv * k, M, 2.25));
    }
    const R = rows.length;
    let tipAO = 0;
    for (let k = 0; k < M; k++) tipAO += fingerAO(d, acAt(n - 1, k), bnAt(n - 1, k), false) / M;
    const ci = (i: number) => Math.min(n - 1, i), qi = (i: number) => Math.min(n - 2, i);
    emit(b, rows, {
      seamless: sp.seamless,
      paint: (i, k) => {
        const j = qi(i);
        return sp.paint({ i: j, s: (A[j] + A[Math.min(n - 1, j + 1)]) / 2, bn: (bnAt(j, k) + bnAt(j, k + 1)) / 2, ac: (acAt(j, k) + acAt(j, k + 1)) / 2 }, d);
      },
      weight: (i) => dg.w[ci(i)],
      // The tip's point is one vertex shared by every column: the mean occlusion of the ring under it (not whichever
      // column wrote last, which left a bright dot).
      ao: (i, k) => (i >= n ? tipAO : fingerAO(d, acAt(ci(i), k), bnAt(ci(i), k), i === 0)),
      fin: (i, k) => {
        const j = ci(i);
        const q = { i: j, s: A[j], bn: bnAt(j, k), ac: acAt(j, k) };
        // (The tip's point: less wear, so worn fingertips don't collect into a bright dot where the triangles meet.)
        return [NO_SEAM, A[j], (sp.wear?.(q, d) ?? 0) * (i >= n ? 0.35 : 1), sp.creases === false || i >= n ? 0 : (dg.thumb ? THUMB_CREASE : FINGER_CREASE)[i] ?? 0];
      },
      capStart: sp.paint({ i: 0, s: 0, bn: 0, ac: 0 }, d),
      // (A rounded tip closes to a point: no cap.)
      capEnd: sp.hardTips ? sp.paint({ i: n - 2, s: A[n - 1], bn: 0, ac: 0 }, d) : undefined,
    });
    void R;
  });
}

/** Hand-frame point: s along the palm axis, a across (-1..1 of the half width at s), y out of the back (units). */
function backPoint(h: Hand, s: number, a: number, out = 0): V3 {
  const base = PALM(h.palmL);
  let hw = base[base.length - 1][1], ht = base[base.length - 1][2];
  for (let i = 0; i + 1 < base.length; i++)
    if (s <= base[i + 1][0]) {
      const t = clamp((s - base[i][0]) / (base[i + 1][0] - base[i][0]), 0, 1);
      hw = base[i][1] + (base[i + 1][1] - base[i][1]) * t;
      ht = base[i][2] + (base[i + 1][2] - base[i][2]) * t;
      break;
    }
  // Superellipse (e 2.7) back surface at across a.
  const x = a * hw;
  const y = ht * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(a), 2.7)), 1 / 2.7);
  return add(add(add(h.wrist, scale(h.ax, s)), scale(h.palmN, 0.08 - y - out)), scale(h.wAx, x));
}

/** A ring band around the hand (palm frame), s0..s1, `grow` units over the palm surface. */
function handBand(b: Builder, h: Hand, s: number[], grow: (j: number, k: number) => number, paint: (j: number, k: number) => Paint, o: { seams?: number[]; wear?: (j: number) => number; N?: number } = {}): void {
  const base = PALM(h.palmL);
  const N = o.N ?? 16;
  const prof = (x: number): [number, number] => {
    for (let i = 0; i + 1 < base.length; i++)
      if (x <= base[i + 1][0]) {
        const t = clamp((x - base[i][0]) / (base[i + 1][0] - base[i][0]), 0, 1);
        return [base[i][1] + (base[i + 1][1] - base[i][1]) * t, base[i][2] + (base[i + 1][2] - base[i][2]) * t];
      }
    return [base[base.length - 1][1], base[base.length - 1][2]];
  };
  const rows = s.map((x, j) => {
    const [hw, ht] = prof(x);
    const c = add(add(h.wrist, scale(h.ax, x)), scale(h.palmN, 0.08));
    const pts: V3[] = [];
    for (let k = 0; k < N; k++) {
      const g = grow(j, k);
      pts.push(ring(c, h.wAx, h.palmN, hw + g, ht + g, N, 2.7)[k]);
    }
    return pts;
  });
  emit(b, rows, {
    paint,
    weight: (j) => (s[j] < 0.3 ? [[h.hand, 0.6], [h.twist, 0.4]] : [[h.hand, 1]]),
    fin: (j) => [seamDist(s[j], o.seams ?? []), s[j], o.wear?.(j) ?? 0],
    // The edges where the band tucks onto the glove sit in its shadow.
    ao: (j) => (j === 0 || j === s.length - 1 ? 0.68 : 1) * sleeveShade(s[j]),
  });
}

/** A long cuff's radius that sits just on the sleeve at s (cuff() rings: the same 0.86 / 0.84 scale as the sleeve). */
const hug = (h: Hand, s: number): number => fleeceR(s, h.L) + 0.05;

/**
 * A wrist collar (v0.0.37; Astra QA: the Knit / Garden glove met the sleeve's round opening with a flat wrist, a dark
 * gap above and below): round and tucked inside the opening, it blends into the palm's own section just past it, so
 * the change from round to flat happens out of sight. Palm frame rows like handBand.
 */
function wristCollar(b: Builder, h: Hand, paint: Paint): void {
  const base = PALM(h.palmL);
  const prof = (x: number): [number, number] => {
    for (let i = 0; i + 1 < base.length; i++)
      if (x <= base[i + 1][0]) {
        const t = clamp((x - base[i][0]) / (base[i + 1][0] - base[i][0]), 0, 1);
        return [base[i][1] + (base[i + 1][1] - base[i][1]) * t, base[i][2] + (base[i + 1][2] - base[i][2]) * t];
      }
    return [base[base.length - 1][1], base[base.length - 1][2]];
  };
  // [s from the wrist, blend 0 = round (inside the sleeve) .. 1 = the palm's section + a skin].
  const R = 1.42;
  const st: [number, number][] = [[SLEEVE_OPEN - 0.42, 0], [SLEEVE_OPEN - 0.12, 0.08], [SLEEVE_OPEN + 0.06, 0.45], [SLEEVE_OPEN + 0.24, 1]];
  const N = 16;
  const rows = st.map(([x, k]) => {
    const [hw, ht] = prof(x);
    const c = add(add(h.wrist, scale(h.ax, x)), scale(h.palmN, 0.08 * k));
    return ring(c, h.wAx, h.palmN, R + (hw + 0.03 - R) * k, R + (ht + 0.03 - R) * k, N, 2 + 0.7 * k);
  });
  emit(b, rows, {
    paint: () => paint,
    weight: (j) => (st[j][0] < 0.3 ? [[h.hand, 0.6], [h.twist, 0.4]] : [[h.hand, 1]]),
    fin: (j) => [NO_SEAM, st[j][0], 0.1],
    ao: (j) => (j === 0 ? 0.55 : j === 1 ? 0.7 : 1) * sleeveShade(st[j][0]),
  });
}

/** A cuff around the forearm (the sleeve's frame), rows [s along the forearm from the arm root, radius]. */
function cuff(b: Builder, h: Hand, rows0: [number, number][], paint: (j: number, k: number) => Paint, o: { N?: number; seamless?: boolean; seams?: number[]; wear?: (j: number) => number; wobble?: (j: number, a: number) => number; ao?: (j: number, k: number) => number } = {}): void {
  const N = o.N ?? 16;
  const rows = rows0.map(([s, rad], j) => {
    const c = add(h.root, scale(h.dA, s));
    const pts = ring(c, h.fu, h.fv, rad * 0.86, rad * 0.84, N, 2.15);
    if (!o.wobble) return pts;
    return pts.map((p, k) => add(p, scale(norm(sub(p, c)), o.wobble!(j, (k / N) * Math.PI * 2))));
  });
  emit(b, rows, {
    seamless: o.seamless,
    paint,
    weight: (j) => {
      const s = rows0[j][0];
      const t = clamp((s - (h.L - 3.2)) / 3.4, 0, 1);
      const hd = smoothstep(h.L - 0.2, h.L + 1.6, s) * 0.55;
      return t <= 0 ? [[h.arm, 1]] : [[h.arm, (1 - 0.45 * t) * (1 - hd)], [h.twist, 0.45 * t * (1 - hd)], [h.hand, hd]];
    },
    fin: (j) => [seamDist(rows0[j][0], o.seams ?? []), rows0[j][0], o.wear?.(j) ?? 0],
    ao: o.ao ?? ((j) => (j === 0 || j === rows0.length - 1 ? 0.7 : 1)),
  });
}

/** A low dome (pad, snap, rivet, guard): centre on the surface, normal out, radii (a along `t`, c across), height. */
export function dome(b: Builder, c: V3, n: V3, t: V3, ra: number, rc: number, ht: number, paint: Paint, w: Wt, N = 8, mat = { seam: NO_SEAM, wear: 0 }): void {
  const [, u0] = frame(n, t);
  const v0 = cross(n, u0);
  const sink = 0.07;
  const rows = [
    ring(sub(c, scale(n, sink)), u0, v0, ra, rc, N),
    ring(add(c, scale(n, ht * 0.62)), u0, v0, ra * 0.86, rc * 0.86, N),
    ring(add(c, scale(n, ht)), u0, v0, ra * 0.45, rc * 0.45, N),
  ];
  emit(b, rows, { paint: () => paint, weight: () => w, fin: (i) => [i === 0 ? 0.02 : mat.seam, i, mat.wear], capEnd: paint });
}

/** A flat strip (strap tab, wrap tail): path, half width, thickness, normal per point. */
export function strip(b: Builder, path: V3[], hw: (i: number) => number, th: number, nrm: (i: number) => V3, paint: Paint, w: (i: number) => Wt, wear = 0): void {
  const rows = path.map((p, i) => {
    const d = norm(sub(path[Math.min(path.length - 1, i + 1)], path[Math.max(0, i - 1)]));
    const nn = norm(sub(nrm(i), scale(d, dot(nrm(i), d))));
    const ac = cross(d, nn);
    return ring(p, ac, nn, hw(i), th, 6, 3);
  });
  const A = arcs(path);
  emit(b, rows, { paint: () => paint, weight: (i) => w(i), fin: (i) => [NO_SEAM, A[i], wear * (i / (path.length - 1))], capStart: paint, capEnd: paint });
}

// ---------------------------------------------------------------------------------------------
// The original knit glove (the sleeve, every style's: viewmodel/sleeve.ts)

/**
 * The knit glove (the default): the original lofts, now painted as knit in the colourway's glove colour (glove slot
 * `paw` = palette glove, so without the GLOVE shading it is exactly the old flat colour), knuckle creases, and a
 * ribbed cuff peeking out of the sleeve's trim. The accent strap across the back is the original one.
 */
function knit(b: Builder, h: Hand): void {
  const { palmL, hand, twist } = h;
  const KNIT = gp(SLOT_G.paw, MAT.knit);
  palm(b, h, { seamless: true, paint: () => KNIT, wear: palmWear(h) });
  wristCollar(b, h, KNIT);
  digits(b, h, { seamless: true, paint: () => KNIT, wear: (q, d) => (isTip(q, d) ? 0.35 * smoothstep(0.85, 1, q.s / 4.2) : 0) });
  // Accent strap across the back of the glove (the bunny's accent, like the hoodie stripes), lying on the back surface
  // just past the sleeve's trim cuff, its ends tucked into the sides (v0.0.5 had it at 0.18 palmL under the trim's
  // narrowing end, floating off the back: its ends stuck out through the trim and past the hand's sides).
  const s0 = palmL * 0.3;
  // Ribbed cuff between the trim and the strap: vertical ribs (every other column stands proud), its edge rolled.
  const c1 = Math.max(0.75, s0 - 0.2);
  handBand(b, h, [0.46, 0.52, 0.58, c1 - 0.07, c1], (j, k) => [0.02, 0.07, 0.08, 0.08, 0.025][j] + (j > 0 && j < 4 && k % 2 ? 0.04 : 0), () => KNIT, { N: 32, seams: [c1] });
  const strap: V3[] = [];
  for (let k = 0; k <= 6; k++) strap.push(backPoint(h, s0, -0.9 + (1.8 * k) / 6, 0.02));
  b.tube(strap, 0.17, 6, h.ax, () => ACCENT, () => [[hand, 0.75], [twist, 0.25]]);
}

// ---------------------------------------------------------------------------------------------
// Styles

const P = gp;
const B = SLOT_G;
const isTip = (q: Q, d: number) => (d < 4 ? q.i >= 5 : q.i >= 4);
const isProx = (q: Q, d: number) => (d < 4 ? q.i >= 1 && q.i <= 2 : q.i >= 2 && q.i <= 3);
/** Knuckle-ish wear: the back of the knuckle rows and the fingertips. */
const digitWear = (q: Q, d: number) => Math.max(isTip(q, d) ? 0.4 + 0.6 * smoothstep(0.85, 1, q.s / 4.2) : 0, q.bn > 0.6 && (d < 4 ? q.i === 1 || q.i === 3 : q.i === 2) ? 0.7 : 0);
const palmWear = (h: Hand) => (q: Q) => (q.bn > 0.55 && q.s > h.palmL - 0.4 ? 0.8 : 0);

type StyleFn = (b: Builder, h: Hand) => void;

/** Sport: neoprene shell, a padded back panel with an accent stripe, vented finger-side panels, a velcro strap. */
const sport: StyleFn = (b, h) => {
  const L = h.palmL;
  const p0 = 1.38, p1 = L - 0.2, st0 = L * 0.62, st1 = L * 0.72;
  palm(b, h, {
    rows: [p0, st0, st1, p1],
    paint: (q) => {
      if (q.bn > 0.42 && q.s > p0 && q.s < p1) return q.s > st0 && q.s < st1 ? P(B.tips, MAT.knit) : P(B.fingers, MAT.rubber);
      if (q.bn < -0.55 && q.s > p0) return P(B.fingers, MAT.rubber);
      return P(B.base, MAT.knit);
    },
    // The padded back panel stands well proud of the shell, with a clear edge.
    bulge: (q) => (q.bn > 0.3 && q.s > p0 && q.s < p1 ? 0.2 * smoothstep(0.3, 0.6, q.bn) * smoothstep(p0, p0 + 0.2, q.s) * smoothstep(p1, p1 - 0.2, q.s) : 0),
    wear: palmWear(h),
  });
  digits(b, h, {
    paint: (q, d) => {
      // Rubber knuckle pads on the backs of the proximal segments.
      if (d < 4 && q.bn > 0.45 && isProx(q, d)) return P(B.fingers, MAT.rubber);
      if (Math.abs(q.bn) < 0.42 && q.i >= 1 && !isTip(q, d)) return P(B.fingers, MAT.perf);
      if (d === 4 && q.i <= 1 && q.bn < -0.2) return P(B.fingers, MAT.rubber);
      return P(B.base, MAT.knit);
    },
    bulge: (q, d) => (d < 4 && isProx(q, d) && q.i === 2 ? 0.07 : 0),
    wear: digitWear,
  });
  // Velcro wrist strap: a thick band just past the trim cuff, its tab lapping over the back toward the pinky side.
  handBand(b, h, [0.6, 0.63, 0.68, 1.2, 1.25, 1.28], (j) => [0.06, 0.17, 0.2, 0.2, 0.17, 0.06][j], () => P(B.strap, MAT.knit), { seams: [0.68, 1.2], wear: (j) => (j === 0 || j === 5 ? 0.6 : 0) });
  const tab: V3[] = [0.15, -0.2, -0.55, -0.84].map((a) => backPoint(h, 0.94, a, 0.27));
  strip(b, tab, (i) => (i === 3 ? 0.26 : 0.32), 0.075, () => scale(h.palmN, -1), P(B.tips, MAT.knit), () => [[h.hand, 1]], 0.5);
};

/** Driver: thin leather, perforated knuckles, an open back over the wrist closed by a snap tab, a rolled hem. */
const driver: StyleFn = (b, h) => {
  const L = h.palmL;
  const o0 = 0.62, o1 = 1.45, k0 = L * 0.62;
  palm(b, h, {
    paint: (q) => {
      if (q.bn > 0.5 && q.s > o0 - 0.05 && q.s < o1) return P(B.paw, MAT.fuzz);
      if (q.bn > 0.35 && q.s > k0) return P(B.base, MAT.perf);
      if (q.s < o0) return P(B.strap, MAT.leather);
      return P(B.base, MAT.leather);
    },
    // The perforated knuckle panel is a separate, slightly padded piece.
    rows: [o0, o1, k0, k0 + 0.12],
    bulge: (q) => (q.bn > 0.35 && q.s > k0 ? 0.07 * smoothstep(0.35, 0.6, q.bn) * smoothstep(k0, k0 + 0.12, q.s) : 0),
    wear: palmWear(h),
  });
  digits(b, h, {
    scale: 0.97,
    paint: (q, d) => {
      if (q.bn > 0.35 && isProx(q, d)) return P(B.base, MAT.perf);
      if (isTip(q, d) && q.bn < -0.3) return P(B.tips, MAT.leather);
      return P(d === 4 ? B.base : B.fingers, MAT.leather);
    },
    bulge: (q, d) => (d < 4 && isProx(q, d) && q.i === 2 ? 0.04 : 0),
    wear: digitWear,
  });
  // Snap tab across the opening (a thick leather tab) and its snap, big enough to read.
  const tab: V3[] = [-0.78, -0.4, 0, 0.4, 0.78].map((a) => backPoint(h, 1.05, a, 0.06));
  strip(b, tab, (i) => (i === 0 || i === 4 ? 0.23 : 0.28), 0.07, () => scale(h.palmN, -1), P(B.strap, MAT.leather), () => [[h.hand, 1]], 0.4);
  dome(b, backPoint(h, 1.05, 0.38, 0.13), scale(h.palmN, -1), h.ax, 0.21, 0.21, 0.12, P(B.detail, MAT.metal), [[h.hand, 1]], 10);
  // Rolled hem at the wrist (just out of the trim cuff).
  handBand(b, h, [0.5, 0.55, 0.62, 0.68], (j) => [0.04, 0.12, 0.12, 0.04][j], () => P(B.strap, MAT.leather), { wear: () => 0.5 });
};

/** Hand wraps: cloth wound round the wrist, palm and knuckles, bare paw fingertips, two loose tails. */
const wraps: StyleFn = (b, h) => {
  const L = h.palmL;
  palm(b, h, {
    rows: [0.62, L * 0.62],
    paint: (q) => (q.s < 0.6 ? P(B.paw, MAT.fuzz) : P(B.base, MAT.wrap)),
    // Built up over the knuckles: several turns of cloth.
    bulge: (q) => (q.s > 0.6 ? 0.06 + (q.bn > 0.4 && q.s > L * 0.62 ? 0.15 * smoothstep(0.4, 0.75, q.bn) : 0) : 0),
    wear: palmWear(h),
  });
  digits(b, h, {
    paint: (q, d) => ((d < 4 ? q.i <= 2 : q.i <= 1) ? P(B.fingers, MAT.wrap) : P(B.paw, MAT.fuzz)),
    bulge: (q, d) => ((d < 4 ? q.i <= 3 : q.i <= 2) ? 0.08 : 0),
    wear: (q, d) => ((d < 4 ? q.i === 3 : q.i === 2) ? 0.8 : 0),
  });
  // Wrist wrap (tape colour), thick turns stepping over each other.
  handBand(b, h, [0.5, 0.55, 0.82, 0.88, 1.15, 1.25], (j) => [0.08, 0.25, 0.25, 0.18, 0.21, 0.08][j], () => P(B.strap, MAT.wrap), { seams: [0.86], wear: (j) => (j === 0 || j === 5 ? 0.7 : 0.2) });
  // Tails from the pinky side of the wrist wrap, flying off it and hanging down.
  for (const [a, l, dz] of [
    [-0.95, 1.5, 0.0],
    [-0.8, 1.15, 0.22],
  ] as const) {
    const st = backPoint(h, 0.95 + dz, a, 0.16);
    const path: V3[] = [];
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      path.push(add(add(add(st, scale(h.ax, -l * t * 0.35)), scale(h.wAx, -l * t * 0.6)), scale(h.palmN, 0.7 * l * t * t)));
    }
    strip(b, path, (i) => 0.24 - i * 0.02, 0.035, () => h.wAx, P(B.base, MAT.wrap), (i) => (i < 2 ? [[h.hand, 1]] : [[h.hand, 0.6], [h.twist, 0.4]]), 0.9);
  }
};

/** Moto: padded textile shell, a hard knuckle plate and finger guards, padded fingers, a long cuff with a strap. */
const moto: StyleFn = (b, h) => {
  const L = h.palmL;
  const p0 = 1.0, p1 = L * 0.66;
  palm(b, h, {
    rows: [p0, p1],
    paint: (q) => {
      if (q.bn > 0.4 && q.s > p0 && q.s < p1) return P(B.fingers, MAT.rubber);
      if (q.bn < -0.5 && q.s > p0) return P(B.fingers, MAT.leather);
      return P(B.base, MAT.knit);
    },
    // A thick padded panel over the back of the hand, with a clear edge.
    bulge: (q) => (q.bn > 0.3 && q.s > p0 && q.s < p1 ? 0.17 * smoothstep(0.3, 0.6, q.bn) * smoothstep(p0, p0 + 0.18, q.s) * smoothstep(p1, p1 - 0.18, q.s) : 0),
    wear: palmWear(h),
  });
  digits(b, h, {
    paint: (q, d) => (q.bn > 0.35 && (d < 4 ? q.i === 3 || q.i === 4 : q.i === 3) ? P(B.fingers, MAT.rubber) : P(B.base, MAT.knit)),
    bulge: (q, d) => ((d < 4 ? q.i >= 3 && q.i <= 4 : q.i === 3) ? 0.09 : 0),
    wear: digitWear,
  });
  // Knuckle plate: a hard shell across the back of the knuckles, a raised ridge over each knuckle.
  {
    const s = L - 0.12;
    const path: V3[] = [];
    // 9 rows across: the odd ones (over the knuckles) stand taller, the even ones dip between them.
    const n = 8;
    for (let i = 0; i <= n; i++) path.push(backPoint(h, s, -0.86 + (1.72 * i) / n, 0.12));
    const rows = path.map((p, i) => {
      const d = norm(sub(path[Math.min(n, i + 1)], path[Math.max(0, i - 1)]));
      const nn = norm(sub(scale(h.palmN, -1), scale(d, dot(scale(h.palmN, -1), d))));
      const along = norm(cross(nn, d));
      const ridge = i % 2 === 1;
      return ring(add(p, scale(nn, ridge ? 0.05 : 0)), along, nn, ridge ? 0.5 : 0.46, ridge ? 0.22 : 0.16, 8, 3.2);
    });
    emit(b, rows, { paint: () => P(B.tips, MAT.plate), weight: () => [[h.hand, 1]], fin: (i, k) => [k === 0 || k === 4 ? 0.12 : NO_SEAM, i * 0.3, i === 0 || i === n ? 0.8 : i % 2 ? 0.6 : 0.2], capStart: P(B.tips, MAT.plate), capEnd: P(B.tips, MAT.plate) });
  }
  // Finger guards on the proximal segments (and the thumb's).
  for (const dg of h.digits) {
    const [i0, i1] = dg.thumb ? [2, 4] : [1, 3];
    const c = lerp3(dg.path[i0], dg.path[i1], 0.55);
    const dir = norm(sub(dg.path[i1], dg.path[i0]));
    const n0 = norm(sub(scale(h.palmN, -1), scale(dir, dot(scale(h.palmN, -1), dir))));
    // The thumb's back is its side away from the fingers (its frame's u axis is ⟂ the palm normal).
    const side = dg.thumb ? norm(add(n0, scale(norm(cross(dir, h.palmN)), dot(cross(dir, h.palmN), h.wAx) > 0 ? -THUMB_TWIST : THUMB_TWIST))) : n0;
    dome(b, add(c, scale(side, (dg.thumb ? dg.ru[i0 + 1] : dg.rv[2]) * 0.92)), side, dir, dg.thumb ? 0.5 : 0.42, 0.3, 0.15, P(B.tips, MAT.plate), [[dg.bones[dg.thumb ? 1 : 0], 1]], 6, { seam: NO_SEAM, wear: 0.6 });
  }
  // Long cuff over the sleeve, with a strap round it. Its back edge hugs the sleeve and flares out (it stood off it,
  // showing a dark gap inside: Astra, v0.0.38 QA).
  const L0 = h.L;
  cuff(b, h, [
    [L0 - 1.62, hug(h, L0 - 1.62)],
    [L0 - 1.5, hug(h, L0 - 1.5) + 0.12],
    [L0 - 1.45, 2.14],
    [L0 - 1.3, 2.26],
    [L0 + 0.1, 2.3],
    [L0 + 0.5, 2.18],
    [L0 + 0.68, 1.96],
  ], () => P(B.strap, MAT.leather), { N: 16, seams: [L0 - 1.3, L0 + 0.5], wear: (j) => (j <= 2 || j === 6 ? 0.8 : 0.15) });
  // The strap: a thick band with square edges, closed by a snap on its outer side.
  cuff(b, h, [
    [L0 - 0.75, 2.3],
    [L0 - 0.72, 2.45],
    [L0 - 0.18, 2.45],
    [L0 - 0.15, 2.3],
  ], () => P(B.tips, MAT.rubber), { N: 16, seams: [L0 - 0.68, L0 - 0.22], wear: () => 0.3 });
  {
    const out = scale(h.fv, -1);
    const c = add(add(h.root, scale(h.dA, L0 - 0.45)), scale(out, 2.45 * 0.84));
    dome(b, c, out, h.dA, 0.2, 0.2, 0.1, P(B.detail, MAT.metal), [[h.arm, 0.64], [h.twist, 0.36]], 8);
  }
};

/** Specialist: tactical fingerless, rubber palm grip, a reinforced knuckle strip, a gauntlet cuff with a pull tab. */
const specialist: StyleFn = (b, h) => {
  const L = h.palmL;
  const k0 = L - 0.35;
  palm(b, h, {
    rows: [1.0, L * 0.5, k0],
    paint: (q) => {
      if (q.bn > 0.35 && q.s > k0) return P(B.tips, MAT.rubber);
      if (q.bn < -0.45 && q.s > 1.0) return P(B.fingers, MAT.rubber);
      if (q.bn > 0.6 && q.s > L * 0.5) return P(B.fingers, MAT.knit);
      return P(B.base, MAT.leather);
    },
    // The reinforced knuckle strip: a thick rubber bar over the knuckles.
    bulge: (q) => (q.bn > 0.3 && q.s > k0 ? 0.17 * smoothstep(0.3, 0.55, q.bn) : 0),
    wear: palmWear(h),
  });
  digits(b, h, {
    paint: (q, d) => {
      if (isTip(q, d)) return P(B.paw, MAT.fuzz);
      if (q.bn < -0.3 && q.i >= 1) return P(B.fingers, MAT.rubber);
      // Rubber pads over the middle knuckles.
      if (d < 4 && q.bn > 0.45 && q.i === 3) return P(B.tips, MAT.rubber);
      return P(B.base, MAT.leather);
    },
    bulge: (q, d) => (d < 4 && q.i === 3 ? 0.07 : 0),
    wear: (q, d) => ((d < 4 ? q.i === 4 : q.i === 3) ? 0.9 : digitWear(q, d)),
  });
  // Gauntlet cuff, a velcro strap round it, the pull tab off its top edge.
  const L0 = h.L;
  cuff(b, h, [
    [L0 - 2.08, hug(h, L0 - 2.08)],
    [L0 - 1.96, hug(h, L0 - 1.96) + 0.12],
    [L0 - 1.9, 2.2],
    [L0 - 1.75, 2.36],
    [L0 - 0.6, 2.3],
    [L0 + 0.3, 2.2],
    [L0 + 0.5, 2.12],
    [L0 + 0.68, 1.96],
  ], () => P(B.strap, MAT.leather), { seams: [L0 - 1.75, L0 + 0.5], wear: (j) => (j <= 3 ? 0.8 : 0.1) });
  cuff(b, h, [
    [L0 - 1.0, 2.31],
    [L0 - 0.97, 2.46],
    [L0 - 0.18, 2.4],
    [L0 - 0.15, 2.25],
  ], () => P(B.fingers, MAT.velcro), { N: 20, seams: [L0 - 0.95, L0 - 0.2] });
  {
    const c0 = add(h.root, scale(h.dA, L0 - 1.75));
    const out = scale(h.fv, -1);
    const path: V3[] = [0, 0.35, 0.7].map((t) => add(add(c0, scale(out, 2.36 * 0.84 + 0.01)), scale(h.dA, -t)));
    strip(b, path, () => 0.34, 0.08, () => out, P(B.tips, MAT.rubber), () => [[h.arm, 1]], 0.6);
  }
};

/** Paw Pads: fuzzy mitts, a paw print on the back, toe-bean fingertips, a fluffy cuff. */
const paws: StyleFn = (b, h) => {
  const L = h.palmL;
  palm(b, h, {
    paint: () => P(B.base, MAT.fuzz),
    bulge: (q) => (q.bn > 0.2 ? 0.04 : 0),
  });
  digits(b, h, {
    paint: (q, d) => (isTip(q, d) && (q.bn < -0.25 || q.i >= (d < 4 ? 7 : 6)) ? P(B.tips, MAT.rubber) : P(B.fingers, MAT.fuzz)),
    bulge: () => 0.05,
  });
  // Paw print: main pad + four toe beans on the back of the hand.
  const back = scale(h.palmN, -1);
  dome(b, backPoint(h, L * 0.42, 0.04, 0.02), back, h.ax, 0.62, 0.52, 0.18, P(B.tips, MAT.rubber), [[h.hand, 1]], 10);
  for (const [s, a, r] of [
    [L * 0.75, -0.6, 0.21],
    [L * 0.82, -0.2, 0.23],
    [L * 0.82, 0.22, 0.23],
    [L * 0.75, 0.62, 0.21],
  ] as const)
    dome(b, backPoint(h, s, a, 0.02), back, h.ax, r * 1.15, r, 0.14, P(B.tips, MAT.rubber), [[h.hand, 1]], 8);
  // Fluffy cuff: scalloped, two puffy rows.
  handBand(b, h, [0.45, 0.6, 0.85, 1.1, 1.22], (j, k) => [0.06, 0.26, 0.32, 0.24, 0.06][j] + (j > 0 && j < 4 ? 0.07 * Math.sin(k * 2.1 + j) : 0), () => P(B.strap, MAT.fuzz), { N: 18 });
};

/** Garden: canvas, rubber-dipped fingertips and palm, an elastic cuff band. */
const garden: StyleFn = (b, h) => {
  const L = h.palmL;
  palm(b, h, {
    rows: [L * 0.45],
    paint: (q) => (q.bn < -0.5 && q.s > L * 0.45 ? P(B.tips, MAT.rubber) : P(B.base, MAT.canvas)),
    wear: palmWear(h),
  });
  digits(b, h, {
    paint: (q, d) => ((d < 4 ? q.i >= 4 : q.i >= 3) ? P(B.tips, MAT.rubber) : P(B.fingers, MAT.canvas)),
    // The dipped rubber has thickness: it stands a little proud of the canvas.
    bulge: (q, d) => ((d < 4 ? q.i >= 5 : q.i >= 4) ? 0.035 : 0),
    wear: digitWear,
  });
  wristCollar(b, h, P(B.base, MAT.canvas));
  handBand(b, h, [0.5, 0.54, 0.58, 1.1, 1.14, 1.18], (j) => [0.06, 0.15, 0.18, 0.18, 0.15, 0.06][j], () => P(B.strap, MAT.knit), { seams: [0.58, 1.1], wear: (j) => (j === 5 ? 0.6 : 0.1) });
};

/** Plush's soft charcoal hands, cream piping and a seam across the back. */
const plush: StyleFn = (b, h) => {
  palm(b, h, {
    rows: [h.palmL * .45, h.palmL * .45 + .09],
    paint: q => q.s > h.palmL * .45 && q.s < h.palmL * .45 + .09 && q.bn > .35
      ? P(B.strap, MAT.canvas) : P(B.base, MAT.fuzz),
    bulge: q => q.bn > .2 ? .04 : 0,
  });
  digits(b, h, { paint: () => P(B.fingers, MAT.fuzz), bulge: () => .05 });
  handBand(b, h, [.5, .6, 1.1, 1.2], j => j === 0 || j === 3 ? .04 : .16,
    () => P(B.tips, MAT.fuzz));
  // Short cross-stitches following the padded back, away from the grip surface.
  for (const a of [-.6, -.3, 0, .3, .6]) {
    const path = [backPoint(h, h.palmL * .45 - .12, a, .05), backPoint(h, h.palmL * .45 + .17, a, .05)];
    strip(b, path, () => .035, .035, () => scale(h.palmN, -1), P(B.detail, MAT.canvas), () => [[h.hand, 1]]);
  }
};

/** Bun-E's ceramic hand shells with exposed black finger hinges and gold perimeter. */
const bune: StyleFn = (b, h) => {
  palm(b, h, {
    hard: true,
    seamless: true,
    rows: [.55, .66, h.palmL * .72, h.palmL * .72 + .08],
    paint: q => {
      if (q.bn < -.25 || q.s < .55) return P(B.fingers, MAT.rubber);
      if (q.s < .66 || (q.s > h.palmL * .72 && q.s < h.palmL * .72 + .08)) return P(B.tips, MAT.metal);
      return P(B.base, MAT.plate);
    },
  });
  digits(b, h, {
    seamless: true,
    creases: false,
    hardTips: true,
    paint: (q, d) => {
      const joint = d < 4 ? q.i === 0 || q.i === 3 || q.i === 5 : q.i === 0 || q.i === 2 || q.i === 4;
      return joint || q.bn < -.35 ? P(B.fingers, MAT.rubber) : P(B.base, MAT.plate);
    },
    // The hinges sit a little inside the shells, so each segment reads as its own plate.
    rowScale: (i, d) => ((d < 4 ? i === 3 || i === 5 : i === 2 || i === 4) ? 0.9 : 1),
  });
};

/**
 * Dress (v0.0.38): fitted smooth leather, three stitched points running down the back of the hand, a short turned cuff
 * with a vent and one button. tips = the points, strap = the cuff, detail = the button.
 */
const dress: StyleFn = (b, h) => {
  const L = h.palmL;
  palm(b, h, {
    rows: [0.78],
    paint: (q) => (q.s < 0.78 ? P(B.strap, MAT.leather) : P(B.base, MAT.leather)),
    wear: (q) => palmWear(h)(q) * 0.5,
  });
  digits(b, h, {
    scale: 0.97,
    paint: (q, d) => P(d === 4 ? B.base : B.fingers, MAT.leather),
    wear: (q, d) => digitWear(q, d) * 0.5,
  });
  // The points: three raised lines of stitching from the cuff toward the knuckles, splaying a little.
  const back = scale(h.palmN, -1);
  for (const a of [-0.36, 0, 0.36]) {
    const path: V3[] = [0.9, 0.9 + (L * 0.7 - 0.9) / 3, 0.9 + ((L * 0.7 - 0.9) * 2) / 3, L * 0.7].map((s, i) => backPoint(h, s, a * (1 + i * 0.14), 0.035));
    strip(b, path, (i) => (i === 3 ? 0.045 : 0.075), 0.035, () => back, P(B.tips, MAT.leather), () => [[h.hand, 1]], 0.2);
  }
  // The turned cuff and its vent on the pinky side, closed by a button.
  handBand(b, h, [0.5, 0.54, 0.6, 0.74, 0.8], (j) => [0.04, 0.12, 0.13, 0.12, 0.04][j], () => P(B.strap, MAT.leather), { seams: [0.77], wear: (j) => (j === 4 ? 0.5 : 0.1) });
  dome(b, backPoint(h, 0.67, -0.62, 0.14), back, h.ax, 0.15, 0.15, 0.1, P(B.detail, MAT.metal), [[h.hand, 1]], 10);
};

/**
 * Aviator (v0.0.38): a leather flying gauntlet. A full glove with a padded panel over the knuckles, a wide cuff that
 * flares up the forearm with a fleece roll at its mouth, and a strap with a buckle round the wrist. fingers = the
 * knuckle panel, strap = the fleece, tips = the wrist strap, detail = the buckle.
 */
const aviator: StyleFn = (b, h) => {
  const L = h.palmL;
  const k0 = L * 0.56;
  palm(b, h, {
    rows: [k0],
    paint: (q) => (q.bn > 0.38 && q.s > k0 ? P(B.fingers, MAT.leather) : P(B.base, MAT.leather)),
    bulge: (q) => (q.bn > 0.3 && q.s > k0 ? 0.08 * smoothstep(0.3, 0.6, q.bn) * smoothstep(k0, k0 + 0.15, q.s) : 0),
    wear: palmWear(h),
  });
  digits(b, h, { paint: () => P(B.base, MAT.leather), bulge: (q, d) => (d < 4 && q.i === 2 ? 0.04 : 0), wear: digitWear });
  const L0 = h.L;
  // The gauntlet: snug at the wrist, flaring wide up the forearm.
  cuff(b, h, [
    [L0 - 2.05, hug(h, L0 - 2.05) + 0.1],
    [L0 - 1.95, 2.86],
    [L0 - 1.2, 2.62],
    [L0 - 0.4, 2.3],
    [L0 + 0.25, 2.14],
    [L0 + 0.5, 2.06],
    [L0 + 0.68, 1.94],
  ], () => P(B.base, MAT.leather), { N: 18, seams: [L0 - 1.2], wear: (j) => (j <= 1 ? 0.7 : j === 6 ? 0.6 : 0.15) });
  // The fleece roll turned out over the mouth.
  cuff(b, h, [
    [L0 - 2.32, hug(h, L0 - 2.32)],
    [L0 - 2.28, 2.86],
    [L0 - 2.14, 3.06],
    [L0 - 1.98, 3.0],
    [L0 - 1.88, 2.84],
  ], () => P(B.strap, MAT.fuzz), { N: 18, wobble: (j, a) => (j > 0 && j < 4 ? 0.05 * Math.sin(a * 9 + j * 1.7) : 0) });
  // The wrist strap and its buckle on the outer side.
  cuff(b, h, [
    [L0 - 0.58, 2.24],
    [L0 - 0.55, 2.4],
    [L0 - 0.16, 2.36],
    [L0 - 0.13, 2.2],
  ], () => P(B.tips, MAT.leather), { N: 18, seams: [L0 - 0.5, L0 - 0.21], wear: () => 0.3 });
  {
    const out = scale(h.fv, -1);
    const c = add(add(h.root, scale(h.dA, L0 - 0.35)), scale(out, 2.4 * 0.84));
    dome(b, c, out, h.dA, 0.32, 0.24, 0.1, P(B.detail, MAT.metal), [[h.arm, 0.6], [h.twist, 0.4]], 8);
  }
};

/**
 * Flip Mitts (v0.0.38): fingerless knit with a mitten flap folded back over the back of the hand and buttoned down, a
 * ribbed cuff. base = the knit, fingers = the flap, strap = the cuff, detail = the button; bare paw fingertips.
 */
const mitts: StyleFn = (b, h) => {
  const L = h.palmL;
  const KN = P(B.base, MAT.knit);
  palm(b, h, { seamless: true, paint: () => KN, wear: palmWear(h) });
  wristCollar(b, h, KN);
  digits(b, h, {
    seamless: true,
    paint: (q, d) => ((d < 4 ? q.i >= 4 : q.i >= 4) ? P(B.paw, MAT.fuzz) : KN),
    // A rolled edge where the knit stops.
    bulge: (q, d) => ((d < 4 ? q.i === 3 : q.i === 3) ? 0.07 : 0),
  });
  // The folded flap: a padded band over the back of the hand, flat on the palm side (where it's part of the glove).
  // Its free end (toward the wrist) is rounded like a mitten's top: the rows there lift only the middle of the back.
  const fs = [L * 0.18, L * 0.24, L * 0.32, L * 0.52, L * 0.8, L * 0.9];
  const lift = [0.02, 0.2, 0.3, 0.34, 0.27, 0.04];
  const from = [0.82, 0.62, 0.32, 0.1, 0.05, 0.05];
  const bnK = (k: number) => -Math.sin((k / 16) * Math.PI * 2);
  const backness = (j: number, k: number) => smoothstep(from[j], from[j] + 0.4, bnK(k));
  handBand(b, h, fs, (j, k) => 0.012 + lift[j] * backness(j, k), (j, k) => (backness(Math.min(j + 1, 5), k + 0.5) > 0.15 ? P(B.fingers, MAT.knit) : KN), { N: 16, seams: [L * 0.88] });
  dome(b, backPoint(h, L * 0.34, 0, 0.3), scale(h.palmN, -1), h.ax, 0.2, 0.2, 0.12, P(B.detail, MAT.metal), [[h.hand, 1]], 10);
  // Ribbed cuff past the trim.
  handBand(b, h, [0.46, 0.52, 1.05, 1.12], (j, k) => [0.02, 0.08, 0.08, 0.03][j] + (j > 0 && j < 3 && k % 2 ? 0.04 : 0), () => P(B.strap, MAT.knit), { N: 24, seams: [1.1] });
};

/** Matching forearms belong to the glove, so they also work with other outfits. */
function supporterSleeve(b: Builder, h: Hand, robot: boolean): void {
  if (robot) robotForearm(b, h);
  else fleeceSleeve(b, h);
}

/** Piecewise-linear radius through [s, r] stations. */
function stations(st: [number, number][], s: number): number {
  if (s <= st[0][0]) return st[0][1];
  for (let i = 0; i + 1 < st.length; i++)
    if (s <= st[i + 1][0]) {
      const t = (s - st[i][0]) / (st[i + 1][0] - st[i][0]);
      return st[i][1] + (st[i + 1][1] - st[i][1]) * t * t * (3 - 2 * t);
    }
  return st[st.length - 1][1];
}

/**
 * Soft fabric folds (radial offset, units) at s along the forearm and ring angle a: three rolls bunched against the cuff
 * (wavy, not quite round) and a little gathering where the fleece goes into the cuff seam (L: the wrist).
 */
function fleeceFold(s: number, a: number, L: number): number {
  let d = 0;
  const zb = smoothstep(L - 5.6, L - 4.2, s) * (1 - smoothstep(L - 1.5, L - 1.25, s));
  if (zb > 0) {
    const A = [0.3, 0.24, 0.15];
    for (let j = 0; j < 3; j++) {
      const c = L - 1.95 - 1.0 * j + 0.2 * Math.sin(a + 1.3 * j);
      d += A[j] * (0.7 + 0.3 * Math.cos(a + 2.1 * j)) * Math.exp(-(((s - c) / 0.33) ** 2));
    }
    d *= zb;
  }
  return d + 0.04 * Math.cos(6 * a) * smoothstep(L - 2.0, L - 1.45, s) * (1 - smoothstep(L - 1.3, L - 1.2, s));
}

/**
 * Plush's fleece forearm, matching the hoodie sleeve's construction: soft rolls bunched against a ribbed knit cuff (its
 * top rounded where it's sewn on), the opening turned in over a lip so the cuff has thickness, dark inside; occlusion
 * baked into the fold valleys, the cuff seam and the opening.
 */
function fleeceSleeve(b: Builder, h: Hand): void {
  const L = h.L;
  const base: [number, number][] = [[-14, 2.55], [-7, 2.45], [-2, 2.35], [2, 2.22], [L - 3.2, 2.0], [L - 1.35, 1.84], [L - 1.15, 1.83]];
  const ss = [-14, -7, -3.3, -0.6, 2.6];
  for (let s = L - 5.5; s < L - 1.4; s += 0.34) ss.push(s);
  const fleece = ss.filter((s) => s < L - 5.6).concat(ss.filter((s) => s >= L - 5.5), [L - 1.22]);
  const N = 16;
  const valley = (s: number, a: number) => 0.5 * (fleeceFold(s - 0.28, a, L) + fleeceFold(s + 0.28, a, L)) - fleeceFold(s, a, L);
  cuff(b, h, fleece.map((s) => [s, stations(base, s)]), () => P(B.tips, MAT.fuzz), {
    N,
    wobble: (j, a) => fleeceFold(fleece[j], a, L),
    ao: (j, k) => {
      const s = fleece[j], a = (k / N) * Math.PI * 2;
      return 1 - clamp(valley(s, a) * 11, 0, 0.5) - 0.22 * smoothstep(L - 1.7, L - 1.22, s);
    },
  });
  // Rib cuff (every other column stands proud) and the turned-in opening.
  const rib: [number, number][] = [[L - 1.15, 1.86], [L - 1.04, 2.03], [L - 0.86, 2.12], [L - 0.15, 2.16], [L + 0.42, 2.06], [L + 0.55, 1.93], [L + 0.62, 1.76], [L + 0.645, 1.64], [L + 0.6, 1.52], [L + 0.3, 1.47]];
  const NR = 24;
  cuff(b, h, rib, () => P(B.strap, MAT.knit), {
    N: NR,
    seams: [L - 1.15],
    wobble: (j, a) => (j >= 1 && j <= 4 && Math.round((a / (Math.PI * 2)) * NR) % 2 ? 0.035 : 0),
    ao: (j) => {
      const s = rib[j][0];
      if (j >= 7) return 0.45 - 0.3 * smoothstep(L + 0.62, L + 0.35, s);
      return 1 - 0.28 * smoothstep(L + 0.42, L + 0.62, s) - 0.18 * smoothstep(L - 1.0, L - 1.15, s);
    },
  });
}

/**
 * Bun-E's forearm: glossy plastic shells with recessed joints between them, a gold trim band, and a segmented cuff ring
 * at the wrist (eight shells round it, dark gaps between) whose opening turns in; occlusion in the joints and inside.
 */
function robotForearm(b: Builder, h: Hand): void {
  const L = h.L;
  type Kind = "shell" | "joint" | "trim" | "seg" | "inside";
  const rows: [number, number, Kind][] = [
    [-14, 2.3, "shell"], [-7, 2.25, "shell"], [-3.7, 2.18, "shell"], [-3.58, 2.04, "joint"], [-3.42, 2.04, "joint"], [-3.3, 2.16, "shell"],
    [2, 2.0, "shell"], [L - 3.3, 1.86, "shell"], [L - 3.18, 1.74, "joint"], [L - 3.02, 1.74, "joint"], [L - 2.9, 1.83, "shell"],
    [L - 1.5, 1.7, "shell"], [L - 1.44, 1.75, "trim"], [L - 1.28, 1.75, "trim"], [L - 1.2, 1.6, "joint"], [L - 0.75, 1.6, "joint"],
    [L - 0.68, 1.74, "seg"], [L + 0.22, 1.74, "seg"], [L + 0.33, 1.6, "seg"], [L + 0.37, 1.5, "inside"], [L + 0.1, 1.44, "inside"],
  ];
  const N = 24;
  // Eight shells round the cuff ring: a recessed groove (pinched, in shadow) between neighbours.
  const groove = (j: number, k: number) => rows[j][2] === "seg" && k % 3 === 0;
  cuff(b, h, rows.map(([s, r]) => [s, r]), (j) => {
    const kind = rows[j][2];
    if (kind === "joint" || kind === "inside") return P(B.fingers, MAT.rubber);
    if (kind === "trim") return P(B.tips, MAT.metal);
    return P(B.base, MAT.plate);
  }, {
    N,
    seamless: true,
    wobble: (j, a) => (groove(j, Math.round((a / (Math.PI * 2)) * N) % N) ? -0.06 : 0),
    ao: (j, k) => {
      const kind = rows[j][2];
      if (kind === "inside") return 0.4;
      if (kind === "joint") return 0.62;
      return groove(j, k) ? 0.6 : 1;
    },
  });
}

/** The glove darkens into the sleeve: up to a third within 0.8 units of the cuff's opening (s: past the wrist). */
const SLEEVE_OPEN = 0.62;
const sleeveShade = (s: number) => 1 - 0.33 * (1 - smoothstep(SLEEVE_OPEN, SLEEVE_OPEN + 0.8, s));

/** How far the thumb guard turns from the back of the hand toward the thumb's outer (camera) side. */
const THUMB_TWIST = -2.5;

const STYLES: Record<Exclude<GloveStyleId, "knit">, StyleFn> = { sport, driver, wraps, moto, specialist, paws, garden, plush, bune, dress, aviator, mitts };

/** Styles whose cuff covers the sleeve's trim (the trim rows under it aren't built). */
const LONG_CUFF: Partial<Record<GloveStyleId, number>> = { moto: -1.3, specialist: -1.3, aviator: -1.75 };

/** Both hands + sleeves in a glove style (the knit glove: the original geometry). */
export function buildFpHands(b: Builder, style: GloveStyleId = "knit"): void {
  const r = vmRig();
  for (const side of ["R", "L"] as const) {
    const h = handOf(r, side);
    const cut = LONG_CUFF[style];
    if (style === "plush" || style === "bune") supporterSleeve(b, h, style === "bune");
    else sleeve(b, h, cut !== undefined ? h.L + cut : Infinity);
    if (style === "knit") knit(b, h);
    else STYLES[style](b, h);
  }
}
