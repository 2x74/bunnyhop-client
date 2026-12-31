// The three cast metals (v0.1.2), a gun camo and a knife finish each, shaded here for both (guns/camo.ts kinds 17..19,
// finishes/shader.ts FINISH 42..44):
//
//   1 Old Bronze   cast long ago: rows of carrot leaves in low relief, brown where nobody touches it, bright on the
//                  edges and the high leaves, green in the grooves
//   2 Silverware   the good cutlery: polished, a double thread along every edge, engraved scrolls, black tarnish left in
//                  the cuts and a tea-coloured bloom beside them
//   3 24 Carrot    poured bullion: deep polished gold, soft dents, a hallmark (a carrot and 24C) punched into it
//
// The relief is a height field in the part's own space (gun units; pattern units on a blade), so it stays on the part and
// the light moves over it: mtPrep() turns its slope into the normal, mtShade() is the metal. Nothing here reads a clock.
// No textures, no array constructors. Places and hashes are highp: they don't fit a half float.
// METAL_LOD (phones, Potato): one sample of the height instead of three, no scratches; the same picture, flatter.

import * as THREE from "three";
import { FIN_ENV_LODS } from "../finishes/environment";
import { HAT_MAT } from "../../player/hat-detail";

export const METAL_CODE = { bronze: 1, silver: 2, bullion: 3 } as const;
export type MetalKind = keyof typeof METAL_CODE;
export const metalOf = (kind: string | null | undefined): number => METAL_CODE[kind as MetalKind] ?? 0;

/** Where 24 Carrot's hallmark is punched on a gun: the middle (x, z in gun units), half its length; `back`
 *  1: on the faces that look back at the player, reading up them (then x is the height, y across). */
export type Mark = readonly [x: number, y: number, half: number, back: number];
const NONE: Mark = [0, 0, 0, 0];
/** Flat places the hands leave free. On both sides of the item, reading the right way round on each. */
const MARKS: Record<string, readonly Mark[]> = {
  usp: [[2.75, 0.9, 0.84, 0], [-2.75, 0, 0.62, 1]],
  glock: [[2.6, 0.75, 0.8, 0], [-2.6, 0, 0.6, 1]],
  fiveseven: [[2.8, 0.8, 0.95, 0], [-2.6, 0, 0.6, 1]],
  m3: [[1.2, 1.4, 0.8, 0]],
  xm1014: [[0.65, 1.4, 0.8, 0]],
  p90: [[0.5, 0.6, 0.8, 0]],
  ak47: [[1.35, 0.42, 1.0, 0], [-6.4, -0.16, 1.15, 0]],
  m4a1: [[1.35, 0.42, 1.0, 0], [-6.4, -0.16, 1.15, 0]],
  awp: [[-4.9, -0.05, 1.15, 0]],
};

/**
 * Every knife's blade, by its cosmetic id. The finish's coordinates are drawn long or wide to fit each one, so what has a
 * shape of its own needs the blade's true size.
 *   mark    the hallmark, on a flat piece clear of grooves, bolts and drips: its middle along (0 heel, 1 tip) and across
 *           (-1..1), half its length in units, and how many units one step along and one step across are there. None on a
 *           spike too thin to read one.
 *   scroll  Silverware's: how much closer together the scrolls lie so they stay round, and the threads' scale (a narrow
 *           blade's lie nearer to its edge, so the engraving has room).
 */
interface Blade {
  mark: readonly [along: number, across: number, half: number, unitsAlong: number, unitsAcross: number] | null;
  scroll: readonly [closer: number, threads: number];
}
const CARROT_BLADE: Blade = { mark: [0.236, 0, 0.7, 8.9, 0.68], scroll: [1, 1] };
const BLADES: Record<string, Blade> = {
  "knife-carrot": CARROT_BLADE,
  "knife-golden": CARROT_BLADE,
  "knife-bayonet": { mark: [0.6, 0.34, 0.48, 9.9, 0.45], scroll: [1, 1] },
  "knife-parsnip": { mark: null, scroll: [2, 1.9] },
  "knife-karrotbit": { mark: [0.26, 0.17, 0.46, 5.5, 0.42], scroll: [1, 1.2] },
  "knife-radish": { mark: [0.6, 0.35, 0.6, 13, 0.58], scroll: [1.2, 1.1] },
  "knife-cleaver": { mark: [0.258, 0.12, 0.94, 6.7, 1.24], scroll: [1, 0.57] },
  "knife-bunnyfly": { mark: [0.55, 0, 0.52, 4.4, 0.42], scroll: [0.75, 1.2] },
  "knife-daikon": { mark: [0.22, 0, 0.7, 9.75, 0.5], scroll: [1.4, 1] },
  "knife-candycane": { mark: null, scroll: [1.7, 1.5] },
  "knife-whirligig": { mark: [0.35, 0.28, 0.47, 6.7, 0.43], scroll: [1, 1] },
  "knife-thornback": { mark: [0.6, 0.33, 0.55, 11, 0.5], scroll: [1, 1] },
  "knife-thistle": { mark: [0.69, 0.39, 0.37, 9.4, 0.355], scroll: [1.2, 1.4] },
  "knife-leek": { mark: [0.22, 0, 0.62, 9.65, 0.42], scroll: [1.6, 1.2] },
  "knife-sprouts": { mark: null, scroll: [2, 2.4] },
  "knife-spoon": { mark: [0.45, 0, 0.85, 6.45, 1.24], scroll: [1, 0.56] },
  "knife-hammer": { mark: [0.2, 0, 0.75, 6, 0.87], scroll: [1, 0.72] },
  "knife-brush": { mark: [0.36, -0.15, 0.6, 4.8, 1.2], scroll: [1.9, 0.6] },
  "knife-snips": { mark: [0.53, 0, 0.44, 4.1, 0.38], scroll: [0.65, 1] },
};
export const bladeOf = (knife: string): Blade | undefined => BLADES[knife];

/** The middle line of a gun's flanks, so a row of leaves or scrolls runs down the middle of the slide and the stock: its
 *  height at the front, where the stock begins to drop, and how steeply (gun units). Blades have theirs at 0. */
const ROWS: Record<string, readonly [z: number, x: number, drop: number]> = {
  usp: [0.92, -9, 0],
  glock: [0.75, -9, 0],
  fiveseven: [0.8, -9, 0],
  m3: [0.75, -0.9, 0.19],
  xm1014: [0.88, -20, 0],
  p90: [0.27, -20, 0],
  ak47: [0.66, -0.9, 0.15],
  m4a1: [0.66, -0.9, 0.15],
  awp: [0.55, -1, 0.11],
};

/** The faces that look back lie this far off in the pattern, so a mark is on one kind of face only (guns/camo.ts). */
export const MT_BACK = 80;

export interface MetalUniforms {
  uMtMark: THREE.IUniform<THREE.Vector4[]>;
  uMtRow: THREE.IUniform<THREE.Vector3>;
}
export const metalUniforms = (): MetalUniforms => ({ uMtMark: { value: [new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)] }, uMtRow: { value: new THREE.Vector3() } });
/** The hallmarks (the middle, half the length, the same across) and the middle line of the gun in hand. */
export function setMetalMarks(u: Partial<MetalUniforms>, gun: string | null | undefined): void {
  const m = (gun && MARKS[gun]) || [];
  u.uMtMark?.value.forEach((v, i) => {
    const [x, y, half, back] = m[i] ?? NONE;
    v.set(x, y + back * MT_BACK, half, half);
  });
  u.uMtRow?.value.set(...((gun && ROWS[gun]) || ([0, 0, 0] as const)));
}
/** The same for the knife in hand, by its cosmetic id: the pattern's own steps along the blade, -1..1 across it. */
export function setBladeMarks(u: Partial<MetalUniforms>, knife: string | null | undefined): void {
  const b = (knife && BLADES[knife]) || CARROT_BLADE;
  u.uMtMark?.value.forEach((v, i) => {
    if (i || !b.mark) return void v.set(0, 0, 0, 0);
    const [along, across, half, a, c] = b.mark;
    v.set(2.3 + along * 8.9, across, (half * 8.9) / a, half / c);
  });
  u.uMtRow?.value.set(b.scroll[0], b.scroll[1], 0);
}

/**
 * A cast metal on a bunny (other players, your own in third person, avatars): no program of its own, so nobody waits for
 * one when a player with it joins. The one every bunny is drawn with has the hats' polished metal (player/hat-detail.ts);
 * a held gun carries that in its geometry (guns/camo.ts camoTpGeometry), the blade takes it from uCast: its colour, w 1.
 */
export const CAST_VERTEX_PARS = /* glsl */ `
uniform vec4 uCast;`;
export const CAST_VERTEX_MAIN = /* glsl */ `
#ifndef VM_DETAIL
  if (uCast.w > 0.5 && abs(finishUV.z - 1.0) < 0.5) {
    vColor = mix(uCast.rgb, vec3(1.0), 0.30 * smoothstep(0.35, 0.95, finishUV.w));
    vHw = ${(1 + HAT_MAT.metal / 8).toFixed(3)};
  }
#endif`;

export const METAL_VERTEX_PARS = /* glsl */ `
#ifdef METAL
attribute vec4 edgeDist;
varying highp vec4 vMtE;
varying highp vec3 vMtP;
#endif
`;
export const METAL_VERTEX_MAIN = /* glsl */ `
#ifdef METAL
  vMtE = 50.0 - edgeDist; // (chase/edges.ts add(): a mesh without the attribute is far from any edge)
  vMtP = position;
#endif
`;

export const METAL_FRAGMENT_PARS = /* glsl */ `
#ifdef METAL
varying highp vec4 vMtE;
varying highp vec3 vMtP;
uniform highp vec4 uMtMark[2];
uniform highp vec3 uMtRow;
highp float mtHash(highp vec2 p) {
  highp vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
highp float mtNoise(highp vec2 p) {
  highp vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(mtHash(i), mtHash(i + vec2(1.0, 0.0)), f.x), mix(mtHash(i + vec2(0.0, 1.0)), mtHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// The noise with its slope: x the value, yz how it grows along x and y (one look at the corners for all three).
vec3 mtNoiseD(highp vec2 p) {
  highp vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0), du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float a = mtHash(i), b = mtHash(i + vec2(1.0, 0.0)), c = mtHash(i + vec2(0.0, 1.0)), d = mtHash(i + vec2(1.0, 1.0));
  float k = a - b - c + d;
  return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y, du * vec2(b - a + k * u.y, c - a + k * u.x));
}
// A segment's distance.
float mtSeg(vec2 p, vec2 a, vec2 b) { vec2 q = p - a, d = b - a; return length(q - d * clamp(dot(q, d) / dot(d, d), 0.0, 1.0)); }

// How wide the relief's own steps are at this distance (units a pixel): thin lines never get thinner than a pixel.
float mtPx = 0.01;
// -1 where the pattern lies mirrored on the screen (the far side of a part, a left hand's): a stamp turns with it and reads.
float mtSide = 1.0;
// How many rows of the pattern to each side of the middle one: none on a rifle's stock, where only their ends would show.
float mtRows = 99.0;

#if METAL == 1
// Rows of carrot tops: a stem, and to both sides of it broad lobed leaves leaning forward, domed, with a vein to every
// lobe. Returns 0 on the ground .. 1 on the crown of a leaf.
#define MT_ROW 1.5
// How bright the high leaves are rubbed at least: hands are on a gun all day.
#ifdef GUN_CAMO
#define MT_HIGH 0.30
#else
#define MT_HIGH 0.14
#endif
// How near the foot of a leaf is (1 at it, 0 out on the plain ground): dirt and verdigris stay there.
float mtFoot = 0.0;
// The rubbed rim of a leaf, and the back of the stem.
float mtRim = 0.0;
float mtHeight(highp vec2 q) {
  highp float row = floor(q.y / MT_ROW + 0.5);
  mtFoot = 0.0;
  mtRim = 0.0;
  if (abs(row) > mtRows) return 0.0;
  float flip = mod(row, 2.0) < 0.5 ? 1.0 : -1.0;
  highp vec2 p = vec2((q.x + row * 0.41) * flip, q.y - row * MT_ROW);
  p.y -= 0.05 * sin(p.x * 2.1);
  float ay = abs(p.y);
#ifdef GUN_CAMO
  // A gun's flank is long and seen steeply: few, long leaves swept along it, whole, with plain ground between them.
  const float SL = 1.50, C = 0.5547, P1 = 1.55, P2 = 0.310, BR = 0.385, LEN = MT_ROW * 0.470 / C, BD = 0.16;
#else
  const float SL = 0.80, C = 0.7809, P1 = 0.74, P2 = 0.235, BR = 0.305, LEN = MT_ROW * 0.465 / C, BD = 0.09;
#endif
  highp float s = p.x - ay * SL + (p.y > 0.0 ? 0.0 : P1 * 0.5);
  highp float id = floor(s / P1);
  float u = s - (id + 0.5) * P1;
  // No two leaves alike: each has its own length and its own bend. (Its tip always ends inside its row.)
  float own = fract(id * 0.618 + (p.y > 0.0 ? 0.31 : 0.77) + row * 0.37);
  float len = LEN * (1.0 - 0.2 * own);
  float a = u * SL * C + ay / C;              // along the leaf
  float t = a / len;
  float tp = max(t, 0.0);
  float d = abs(u * C - BD * (fract(own * 3.7) * 1.2 - 0.1) * tp * tp);  // across it
  // Its outline: narrow at the stalk, broadest at a third, a pointed tip; the lobes point forward.
  float lob = fract((a - d * 0.75) / P2) - 0.5;
  float broad = BR * pow(max(sin(3.14159 * min(pow(tp, 0.62), 1.0)), 0.0), 0.86);
  float hw = broad * (1.0 - 0.34 * (1.0 - sqrt(max(1.0 - 3.6 * lob * lob, 0.0))) * (1.0 - smoothstep(0.72, 0.98, t)));
  float over = (t > 0.5 ? t - 1.0 : -t) * len;
  float inside = over < 0.0 ? hw - d : -max(length(vec2(d, over)), 0.005);
  mtFoot = smoothstep(-0.125, -0.015, max(inside, 0.062 - ay)) * (1.0 - smoothstep(0.66, 0.75, abs(q.y - row * MT_ROW)));
  float soft = max(0.040, mtPx * 1.2);
  float rw = max(0.050, mtPx * 1.3);
  mtRim = max(smoothstep(-0.004, soft * 0.6, inside) * (1.0 - smoothstep(rw * 0.7, rw * 1.6, inside)), 0.8 * smoothstep(0.0, soft * 0.6, 0.050 - ay));
  float k = clamp(d / max(hw, 1e-3), 0.0, 1.0);
  // Folded along the middle: each half swells on its own and falls to the rim, so its two sides never catch the same light.
  float fold = (k - 0.40) * 1.667;
  float leaf = smoothstep(-0.004, soft, inside) * (0.44 + 0.46 * (1.0 - fold * fold) + 0.10 * (1.0 - 4.0 * lob * lob));
  // Veins: the middle one, and one down each lobe.
  float ve = max(0.016, mtPx * 0.7);
  leaf *= 1.0 - 0.42 * (1.0 - smoothstep(0.0, ve, d)) * step(t, 0.9);
  leaf *= 1.0 - 0.26 * (1.0 - smoothstep(0.0, ve, abs(lob) * P2 * 0.8)) * smoothstep(0.02, 0.06, d);
  float stem = smoothstep(0.0, soft, 0.062 - ay) * 0.92;
  return max(leaf, stem);
}
#elif METAL == 2
// The engraver's scroll: a stem that swings over and under and curls in on itself in every swing, with a plume of
// comma-shaped cuts along its outer side, longest at the crown. Returns how deep the cut is, 0..1.
#define MT_ROW 1.62
float mtLine(float d, float w) { float e = max(mtPx * 0.8, 0.004); return smoothstep(w + e, w - e, d) * min(1.0, (w + e) / (2.0 * e)); }
float mtHeight(highp vec2 q) {
  highp float row = floor(q.y / MT_ROW + 0.5);
  if (abs(row) > mtRows) return 0.0;
  highp vec2 p = vec2(q.x + row * 0.5, q.y - row * MT_ROW);
  highp float cell = floor(p.x);
  float up = mod(cell, 2.0) < 0.5 ? 1.0 : -1.0;
  vec2 c = vec2(p.x - cell - 0.5, p.y * up);
  float r = length(c);
  float ph = mod(3.14159 - atan(c.y, c.x), 6.28318);   // the way the stem runs: over the top, then in
  float cut = 0.0;
  for (int i = 0; i < 2; i++) {
    float f = ph + float(i) * 6.28318;
    float in1 = clamp((f - 3.14159) / 7.4, 0.0, 1.0);
    float rs = 0.5 - 0.385 * pow(in1, 0.80);
    float dd = r - rs;
    if (f < 10.54) {
      // The stem: heavy in the bends, a hair where it turns.
      float w = f < 3.14159 ? 0.012 + 0.034 * pow(sin(f), 1.5) : 0.012 + 0.030 * (1.0 - in1) * pow(abs(sin(f * 0.5 - 1.5708)), 1.5);
      cut = max(cut, mtLine(abs(dd), w));
      // One small leaf off the curl's outer side, every half turn.
      if (f > 3.6) {
        float g = fract(f / 1.5708) - 0.35 - dd * 2.4;
        cut = max(cut, mtLine(abs(g) * r * 1.5708, 0.030 * (1.0 - dd / 0.11)) * step(0.0, dd) * step(dd, 0.11) * step(in1, 0.72));
      }
    }
  }
  // The bud the curl ends in.
  cut = max(cut, mtLine(length(c - vec2(0.02, 0.0)), 0.058));
  // The plume: leaves lying along the stem, off the crown of every swing, each one cut as a broad curved stroke.
  if (ph < 3.5) {
    float o = r - 0.515;
    float tall = 0.03 + 0.20 * pow(max(sin(ph * 0.9), 0.0), 1.3);
    float t = o / tall;
    float g = ph * 2.23 - 2.6 * sqrt(max(o, 0.0) + 0.002);   // seven to the swing, swept back along it
    float lf = abs(fract(g) - 0.5) * r / 2.23;
    float w = 0.062 * sqrt(max(1.0 - t, 0.0)) * smoothstep(-0.05, 0.45, t);
    cut = max(cut, t > 0.0 && t < 1.0 ? mtLine(lf, w) : 0.0);
  }
  return cut;
}
#else
// Bullion: the hallmark only (its soft dents are in mtPrep). Returns how deep the punch went, 0..1.
float mtCarrot(vec2 p) {
  p = mat2(0.7986, 0.6018, -0.6018, 0.7986) * p;
  float t = clamp((0.17 - p.y) / 0.5, 0.0, 1.0);
  float body = max(abs(p.x) - 0.115 * sqrt(max(1.0 - t, 0.0)) * (0.86 + 0.14 * smoothstep(0.0, 0.2, t)), max(p.y - 0.17, -0.33 - p.y));
  body = max(body, -(mtSeg(p, vec2(-0.12, 0.06), vec2(-0.03, 0.05)) - 0.012));
  body = max(body, -(mtSeg(p, vec2(0.10, -0.03), vec2(0.02, -0.04)) - 0.012));
  float leaf = min(mtSeg(p, vec2(0.0, 0.2), vec2(0.0, 0.40)) - 0.034, min(mtSeg(p, vec2(-0.02, 0.2), vec2(-0.12, 0.35)) - 0.03, mtSeg(p, vec2(0.02, 0.2), vec2(0.12, 0.35)) - 0.03));
  return min(body, leaf);
}
float mtMark(vec2 m) {
  // A sunk plate with the carrot and 24C standing in it.
  vec2 b = abs(m) - vec2(1.0, 0.44) + 0.13;
  float plate = length(max(b, 0.0)) + min(max(b.x, b.y), 0.0) - 0.13;
  float g = mtCarrot(m - vec2(-0.66, -0.02));
  // 2
  vec2 p = m - vec2(-0.16, 0.0);
  vec2 c = p - vec2(0.0, 0.12);
  float an = atan(c.y, c.x);
  float two = an > -0.62 || an < -3.3 ? abs(length(c) - 0.135) : 9.0;
  two = c.x < 0.0 && an < 2.7 && an > -3.15 && c.y < 0.03 ? length(c - vec2(-0.13, 0.04)) : two;
  two = min(two, min(mtSeg(p, vec2(0.115, 0.045), vec2(-0.135, -0.25)), mtSeg(p, vec2(-0.135, -0.25), vec2(0.15, -0.25))));
  // 4
  p = m - vec2(0.25, 0.0);
  float four = min(min(mtSeg(p, vec2(0.04, 0.25), vec2(-0.155, -0.09)), mtSeg(p, vec2(-0.155, -0.09), vec2(0.15, -0.09))), mtSeg(p, vec2(0.055, 0.25), vec2(0.055, -0.25)));
  // C
  p = m - vec2(0.66, 0.0);
  vec2 e = vec2(p.x, p.y - clamp(p.y, -0.11, 0.11));
  float cee = p.x > 0.045 && abs(p.y) < 0.165 ? min(length(p - vec2(0.115, 0.185)), length(p - vec2(0.115, -0.185))) : abs(length(e) - 0.14);
  g = min(g, min(two, min(four, cee)) - 0.042);
  float s = max(0.02, mtPx / max(uMtMark[0].z, 0.3));
  float sunk = smoothstep(s, -s, plate);
  return sunk * (1.0 - 0.92 * smoothstep(s, -s, g));
}
bool mtPunch = false;    // whether a hallmark is near at all
float mtAcross = 1.0;    // a blade's marks lie at -1..1 across it: what turns the pattern's step into that
float mtHeight(highp vec2 q) {
  float h = 0.0;
  q.y *= mtAcross;
  vec2 m = (q - uMtMark[0].xy) / max(uMtMark[0].zw, 1e-3);
  if (uMtMark[0].z > 0.0 && abs(m.x) < 1.1 && abs(m.y) < 0.6) { mtPunch = true; h = mtMark(vec2(m.x * mtSide, m.y)); }
  m = (q - uMtMark[1].xy) / max(uMtMark[1].zw, 1e-3);
  if (uMtMark[1].z > 0.0 && abs(m.x) < 1.1 && abs(m.y) < 0.6) { mtPunch = true; h = mtMark(vec2(m.x * mtSide, m.y)); }
  return h;
}
#endif

vec3 mtN;      // the normal with the relief in it
float mtH;     // the height (or the cut) here
float mtWear;  // rubbed bright: edges, high places
float mtDark;  // what gathers in the low places: green on bronze, tarnish on silver
float mtTone;  // a slow change over the part
float mtLow = 1.0;  // how much the ground lies in the relief's own shade (1 between a blade's close leaves)

#if METAL != 3
// How wide the face is: two of its edges that run side by side (one distance grows exactly as the other shrinks).
float mtRoom(highp vec4 e, highp vec4 ex, highp vec4 ey) {
  // (Each of the six pairs once.)
  highp vec4 m = 0.25 * (abs(ex) + abs(ey));
  vec3 a = mix(vec3(50.0), e.xxx + e.yzw, step(abs(ex.xxx + ex.yzw) + abs(ey.xxx + ey.yzw), max(m.xxx, m.yzw)));
  vec3 b = mix(vec3(50.0), e.yyz + e.zww, step(abs(ex.yyz + ex.zww) + abs(ey.yyz + ey.zww), max(m.yyz, m.zww)));
  a = min(a, b);
  return min(min(a.x, a.y), a.z);
}
#endif
// q: the place on the part (units), n: the surface normal, edge: how much of an edge this is (0..1, the model's own
// chamfers), keep: 0 where the relief should stay out (a sharp edge), on: whether this is metal at all: the hands and the
// grip share the program and must cost nothing. Call where nothing branches: it takes derivatives, all before its own branch.
void mtPrep(highp vec2 q, vec3 n, float edge, highp vec4 e4, float keep, bool on) {
  highp vec2 qx = dFdx(q), qy = dFdy(q);
  highp vec4 ex = dFdx(e4), ey = dFdy(e4);
  highp vec3 dpx = dFdx(vCamRel), dpy = dFdy(vCamRel);
  mtPx = length(abs(qx) + abs(qy)) * 0.7;
  mtSide = qx.x * qy.y - qx.y * qy.x < 0.0 ? -1.0 : 1.0;
  mtN = n;
  mtH = mtWear = mtDark = mtTone = 0.0;
  float near = min(min(e4.x, e4.y), min(e4.z, e4.w)), graze = 1.0, far = 0.0, keep0 = keep, h = 0.0;
#if METAL == 1
  const float AMP = 0.046;
  float foot = 0.0, leafRim = 0.0, h0 = 0.0;
#elif METAL == 2
  const float AMP = -0.013;
#else
  const float AMP = -0.032;
#endif
  if (on) {
    // Too far away for the relief to draw cleanly, or seen along the face: it calms down before it can flicker.
    graze = smoothstep(0.06, 0.30, abs(dot(n, normalize(vCamRel))));
    far = (1.0 - smoothstep(0.032, 0.105, mtPx)) * (0.25 + 0.75 * graze);
#if METAL == 2 || (METAL == 1 && defined(GUN_CAMO))
    float room = smoothstep(0.62, 0.95, mtRoom(e4, ex, ey));
#endif
#if METAL == 1 && defined(GUN_CAMO)
    // No leaf on a narrow facet, and none cut off by an edge.
    keep *= room * smoothstep(0.03, 0.10, near);
#elif METAL == 2
    // The scrolls stay clear of the threads along the edges; a narrow facet (the rounded top of a stock) is left plain.
    keep0 *= room;
    keep = keep0 * smoothstep(0.23, 0.28, near);
#endif
    // (Nothing is drawn where nothing would show.)
    if (keep > 0.0) h = mtHeight(q);
#if METAL == 1
    foot = mtFoot;
    leafRim = mtRim;
    h0 = h;
#ifdef GUN_CAMO
    h *= keep;
    foot *= keep;
    leafRim *= keep;
#endif
#elif METAL == 2
    h *= keep;
#endif
  }
#if defined(METAL_LOD) || METAL == 2
  // (The engraving is thin and dark: the screen's own steps are enough for its lips.)
  highp vec2 hd = vec2(dFdx(h), dFdy(h));
#endif
  if (!on) return;
#ifdef METAL_LOD
  float hx = hd.x * AMP * far * keep, hy = hd.y * AMP * far * keep;
#if METAL == 1
  // (One sample for every two pixels: at this distance the leaves' rims would come out as dots.)
  float calm = 0.55 * (1.0 - 0.9 * smoothstep(0.010, 0.034, mtPx));
  hx *= calm;
  hy *= calm;
#endif
#else
  highp vec2 g = vec2(0.0);
#if METAL == 1
  float s = max(0.007, mtPx * 0.6);
  // (Out on the plain ground, clear of every leaf's foot, it's flat: one look is enough.)
  if (far * keep > 0.004 && (h0 > 0.0 || mtFoot > 0.0)) g = vec2(mtHeight(q + vec2(s, 0.0)) - h0, mtHeight(q + vec2(0.0, s)) - h0) / s * AMP * far * keep;
  // The rough skin of the casting. (Its grain lies askew, so it never lines up with the part.)
  if (far > 0.05) {
    vec2 gs = mtNoiseD(mat2(5.6, 4.2, -4.2, 5.6) * q).yz;
    g += vec2(0.8 * gs.x + 0.6 * gs.y, 0.8 * gs.y - 0.6 * gs.x) * 0.085 * (1.0 - h * 0.7) * far * far;
  }
  // Seen steeply, a leaf's ribs would sparkle: the light lets go of them before the colours do.
  g *= 1.0 - 0.85 * smoothstep(0.013, 0.050, mtPx);
#elif METAL == 2
  // Rolled and polished by hand: the reflections swim a little.
  vec3 swim = mtNoiseD(q * 0.55 + 1.9);
  g = swim.yz * 0.055;
#else
  if (far * keep > 0.004 && mtPunch) { float s = max(0.007, mtPx * 0.6); g = vec2(mtHeight(q + vec2(s, 0.0)) - h, mtHeight(q + vec2(0.0, s)) - h) / s * AMP * far * keep; }
  // Soft dents, as poured and handled: broad ones, and a few small knocks.
  g += mtNoiseD(q * 0.62 + 3.7).yz * 0.082 + mtNoiseD(q * 1.9 + 11.3).yz * 0.016;
#endif
  float hx = dot(g, qx), hy = dot(g, qy);
#if METAL == 2
  hx += hd.x * AMP * far * keep;
  hy += hd.y * AMP * far * keep;
#endif
#endif
  // Every edge a little rounded over: cast, or worn by use.
#if METAL == 3
  vec4 roll = 0.42 * exp(-max(e4, 0.0) * 9.0);
#else
  vec4 roll = 0.30 * exp(-max(e4, 0.0) * 14.0);
#endif
  // (Not where two of the model's own faces meet in the middle of a flank: the distances jump there.)
  roll *= (1.0 - smoothstep(0.035, 0.09, mtPx)) * graze * (1.0 - smoothstep(vec4(mtPx * 1.9), vec4(mtPx * 2.9), abs(ex) + abs(ey)));
  hx += dot(roll, ex);
  hy += dot(roll, ey);
  highp vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
  highp float det = dot(dpx, r1);
  mtN = normalize(abs(det) * n - sign(det) * (hx * r1 + hy * r2));
  mtH = mix(0.4 * keep0, h, far) * keep;
  float rim = exp(-max(near, 0.0) * 11.0);
#if METAL == 2 && !defined(METAL_LOD)
  mtTone = swim.x;
#elif METAL != 3
  mtTone = mtNoise(q * 0.8 + 5.0);
#endif
#if METAL == 1
  float rub = mtNoise(q * 3.1 + 1.7);
  mtWear = clamp(max(edge * 2.0, rim * 0.95) * (0.45 + 0.8 * rub) + smoothstep(0.72, 0.98, mtH) * (MT_HIGH + 0.52 * smoothstep(0.40, 0.78, mtTone)), 0.0, 1.0);
#ifdef GUN_CAMO
  // Hands are on a gun all day: every leaf's rim is rubbed down to bright metal, so it reads on the side in the shade too.
  mtWear = max(mtWear, leafRim * (0.62 + 0.38 * rub) * (1.0 - smoothstep(0.06, 0.16, mtPx)));
  // (The skin's own tone, turned round: a gun fills far more of the screen, so it saves the extra noise.)
  float patch0 = rub * 0.5 + (1.0 - mtTone) * 0.6;
  // Green round the foot of the leaves and in the corners, hardly any out on the plain ground.
  mtLow = foot * far;
  mtDark = pow(1.0 - mtH, 2.0) * max(mtLow * smoothstep(0.36, 0.74, patch0), 0.30 * smoothstep(0.62, 0.80, patch0)) * (1.0 - mtWear);
#else
  float patch0 = rub * 0.5 + mtNoise(q * 1.1 + 8.0) * 0.6;
  mtDark = pow(1.0 - mtH, 2.0) * smoothstep(0.34, 0.66, patch0) * (1.0 - mtWear);
#endif
#elif METAL == 2
  // The double thread along the edges, the scrolls kept clear of it.
  float th = max(mtLine(abs(near - 0.115), 0.013), mtLine(abs(near - 0.17), 0.007));
  mtH = max(mtH, th * far * keep0);
  mtWear = clamp(edge * 1.5 + rim * 0.6, 0.0, 1.0);
  mtDark = mtH;
#else
  mtWear = clamp(edge * 1.6 + rim * 0.5, 0.0, 1.0);
  mtDark = mtH;
#endif
}

// The room a polished thing shows, fixed to the view: a big soft window overhead, one tall one at each side, a bright
// horizon and a dark floor that warms toward your feet.
vec3 mtStudio(vec3 R, float rough) {
  float y = R.y, w = 0.02 + rough * 0.5;
  vec3 sky = mix(vec3(1.15, 1.16, 1.19), vec3(0.20, 0.215, 0.25), smoothstep(0.0, 0.42 + rough, y));
  float top = smoothstep(0.50 - w, 0.52 + w, y) * (1.0 - smoothstep(0.76 - w, 0.80 + w, y));
  float side = (1.0 - smoothstep(0.10, 0.13 + w, abs(abs(R.x + 0.08) - 0.56))) * smoothstep(-0.30 - w, -0.26, y) * (1.0 - smoothstep(0.38, 0.42 + w, y));
  vec3 fl = mix(vec3(0.022, 0.022, 0.026), vec3(0.34, 0.30, 0.26), smoothstep(-0.10 - w, -0.62 - w, y));
  return mix(fl, sky, smoothstep(-w, w, y)) + (top * 1.25 + side * 0.75) * vec3(1.0, 0.985, 0.95) * (1.0 - rough * 0.8);
}
vec3 mtReflect(vec3 R, float rough) {
  vec3 st = mtStudio((viewMatrix * vec4(R, 0.0)).xyz, rough);
#if defined(VM_DETAIL) && !defined(METAL_LOD)
  if (uCosTier > 2.5 && uCosEnvOn > 0.5) {
    // Enhanced and Cinematic: the map itself, over the studio's clean bands.
    vec3 e = textureLod(uCosEnv, R, (rough * 0.8 + 0.16) * ${FIN_ENV_LODS.toFixed(1)}).rgb;
    float l = dot(e, vec3(0.2126, 0.7152, 0.0722));
    // (A bright floor or sky lights a whole flank there: it may shine, not burn out.)
    e = mix(vec3(l), e, 0.45) * (0.92 + 0.45 * smoothstep(0.6, 1.0, l));
    return max(e, st * 0.72);
  }
#endif
  return st;
}

// The metal, lit. ao: the model's own baked shade.
vec3 mtShade(vec3 V, vec3 L, vec3 ambient, float ao) {
  vec3 n = mtN;
  vec3 R = reflect(-V, n);
  float nv = max(dot(n, V), 0.0);
  float fc = pow(1.0 - nv, 5.0);
  vec3 H = normalize(L + V);
  float nh = max(dot(n, H), 0.0);
  float key = smoothstep(-0.05, 0.55, dot(n, L));
  vec3 sun = key * vec3(0.78, 0.74, 0.68);
#if METAL == 1
  // Brown skin over the metal; rubbed through on the edges; verdigris in the low places.
  vec3 skin = mix(vec3(0.150, 0.066, 0.027), vec3(0.245, 0.120, 0.050), mtTone);
  vec3 F0 = mix(vec3(0.42, 0.210, 0.092), vec3(0.93, 0.565, 0.265), mtWear);
  float rough = mix(0.42, 0.20, mtWear);
  vec3 c = skin * (ambient + sun) * (1.0 - 0.8 * mtWear);
  c += mtReflect(R, rough) * mix(F0, vec3(1.0), fc * 0.5) * mix(0.50, 0.84, mtWear);
#ifdef GUN_CAMO
  // (Bare metal gives back whatever light there is, not only the lamp's.)
  c += F0 * mtWear * (ambient * 0.62 + sun * 0.16);
#endif
  c += mix(vec3(1.0), F0, 0.65) * (pow(nh, mix(22.0, 70.0, mtWear)) * mix(0.22, 0.75, mtWear)) * (0.3 + 0.7 * key);
  c *= mix(mix(0.74, 0.34, mtLow), 1.0, smoothstep(0.0, 0.6, mtH + mtWear));
  if (mtDark > 0.004) {
    float bloom = mtNoise(vMtP.xz * 6.0 + vMtP.y * 3.0);
    vec3 green = mix(vec3(0.070, 0.235, 0.170), vec3(0.235, 0.480, 0.360), bloom * bloom);
    c = mix(c, green * (ambient * 1.15 + sun), clamp(mtDark * 1.1, 0.0, 0.85));
  }
#elif METAL == 2
  vec3 F0 = vec3(0.955, 0.925, 0.870);
  // Tarnish: black in the cut, a tea-coloured bloom round it.
  float tea = smoothstep(0.35, 0.8, mtTone) * 0.30 * (1.0 - mtWear);
  F0 = mix(F0, vec3(0.80, 0.63, 0.41), tea);
  float cut = smoothstep(0.05, 0.75, mtDark);
  vec3 c = (mtReflect(R, 0.05) + 0.055) * (F0 + (1.0 - F0) * fc) * 1.02 + F0 * (ambient * 0.12 + sun * 0.13);
  c += vec3(1.0, 0.985, 0.95) * (pow(nh, 240.0) * 2.0 + pow(nh, 30.0) * 0.22) * (0.3 + 0.7 * key);
  // Bright, never burnt out: the cuts and the bands stay readable in full light.
  c = 1.03 * (1.0 - exp(-c * 1.42));
  if (cut > 0.004) c = mix(c, vec3(0.030, 0.024, 0.021) * (ambient + sun) + mtStudio((viewMatrix * vec4(R, 0.0)).xyz, 0.4) * 0.035, cut * 0.94);
#else
  vec3 F0 = vec3(1.0, 0.690, 0.200);
  // (Even its dark side is gold, not brown: bullion lights itself from one face to the next.)
  vec3 env = mtReflect(R, 0.12) * 0.90 + vec3(0.135, 0.130, 0.120);
  // Gold darkens to a deep orange, never to grey: light that bounced twice is gold twice.
  float lum = clamp(dot(env, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
  vec3 deep = vec3(0.86, 0.36, 0.045);
  vec3 c = (env * mix(deep, F0, smoothstep(0.02, 0.58, lum)) + deep * 0.055) * 0.96;
  c = mix(c, env * vec3(1.0, 0.90, 0.66), fc * 0.45) + F0 * (ambient * 0.10 + sun * 0.13);
  c += vec3(1.0, 0.90, 0.64) * (pow(nh, 260.0) * 2.2 + pow(nh, 34.0) * 0.25) * (0.3 + 0.7 * key);
  c += vec3(1.0, 0.80, 0.42) * mtWear * 0.10;
  // Down in the punch the light comes in once.
  c = mix(c, vec3(0.42, 0.17, 0.022) * (ambient + sun * 0.8) + env * vec3(0.30, 0.13, 0.02), mtDark * 0.82);
#endif
  return c * ao;
}
#endif
`;
