// The blade of the knife in a bunny's hand in RGB and Cubes: plain geometry in the body's own material, like the gun it
// holds (tp.ts). Nobody else pays for a player who wears one: no program of its own (linking one, 165 KB of it, stopped
// a Radeon 780M's page for more than half a second when such a player joined) and no draw more than any other bunny.
//
// RGB: the blade is cut along a line near its outline, what lies outside it is lit by itself, in colours that stand
// still. Cubes: first person's blocks on a dark blade, standing still. Made in the prebuild worker (models.ts), put
// together with the rest of the body here.

import * as THREE from "three";
import { CAMO_STYLE } from "../../camo";
import { glowAs } from "../../player/glow-geometry";
import { concat, rig as bunnyRig, type V3 } from "../../player/bunny/rig";
import { finHalf } from "../finishes/shader";
import type { KnifeDef } from "../knives/types";
import { TP_CARROT } from "../knives/ctx";
import { tpFrame } from "../knives/tp-parts";
import { stillBladeBlocks } from "./blocks";
import { isRound } from "./edges";
import { isReady, take, type ChasePart, type Instances } from "./prepared";
import { blockFaces, hue, LIT, toOwn, type Faces } from "./tp";
import { triangleParts } from "./wire";

export type BladeDesign = "rgb" | "relief";
export const bladePart = (d: BladeDesign): ChasePart => `blade:${d}`;

/** How far the light reaches in from the outline (the knife's own units), and a stretch of one colour. */
const RIM = 0.1, STEP = 1 / 12;
/** A round blade has four lines along it instead, as in first person, each half this wide. */
const LINE = 0.055;

/** A corner on the way through the cuts: place, normal, and the finish's coordinates (along, across, the edge's weight). */
type Corner = number[];
const U = 6, V = 7, EDGE = 8;

/** A face's two sides of the line where `f` is zero: under it, over it. */
function cut(face: readonly Corner[], f: (c: Corner) => number): [Corner[], Corner[]] {
  const under: Corner[] = [], over: Corner[] = [], d = face.map(f);
  face.forEach((a, i) => {
    const j = (i + 1) % face.length, b = face[j];
    (d[i] < 0 ? under : over).push(a);
    if (d[i] < 0 === d[j] < 0) return;
    const k = d[i] / (d[i] - d[j]), m = a.map((x, c) => x + (b[c] - x) * k);
    under.push(m);
    over.push(m);
  });
  return [under, over];
}

/** What takes the place of the blade's faces of `g`, a bunny's body with its finish coordinates (ensureBunnyLayout). */
export function bladeFaces(g: THREE.BufferGeometry, design: BladeDesign, knife: KnifeDef): Instances {
  const I = g.index!, P = g.getAttribute("position"), N = g.getAttribute("normal"), F = g.getAttribute("finishUV"), SI = g.getAttribute("skinIndex");
  // The knife by itself, three corners a face.
  const kinds = triangleParts(g, "bunny"), own: number[] = [];
  kinds.forEach((k, t) => (k === 0 || k === 3) && own.push(I.getX(t * 3), I.getX(t * 3 + 1), I.getX(t * 3 + 2)));
  const alone = new THREE.BufferGeometry();
  for (const [name, a] of [["position", P], ["normal", N], ["skinIndex", SI], ["finishUV", F]] as const) alone.setAttribute(name, new THREE.Float32BufferAttribute(own.flatMap((v) => Array.from({ length: a.itemSize }, (_, c) => a.getComponent(v, c))), a.itemSize));
  const blade = (i: number) => Math.round(F.getZ(own[i])) === 1;
  const out: Faces = { pos: [], nrm: [], col: [], bone: [], lit: [] };
  const [w0, w1] = finHalf(knife.cosmeticId) ?? [0, 0], rad = (u: number) => (w0 ? w0 + (w1 - w0) * u : 0.8 * Math.max(1 - u, 0) ** 0.85 + 0.04);
  const put = (face: readonly Corner[], bone: number, lit: boolean, tone: (c: Corner) => V3) => {
    for (let k = 1; k + 1 < face.length; k++) {
      const q = [face[0], face[k], face[k + 1]], [a, b] = [1, 2].map((i) => [0, 1, 2].map((c) => q[i][c] - q[0][c]));
      if (Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]) < 1e-5) continue;
      for (const c of q) out.pos.push(c[0], c[1], c[2]), out.nrm.push(c[3], c[4], c[5]), out.col.push(...tone(c)), out.bone.push(bone), out.lit.push(lit ? LIT : 0);
    }
  };
  const faces = (each: (face: Corner[], bone: number) => void) => {
    for (let i = 0; i < own.length; i += 3)
      if (blade(i)) each([0, 1, 2].map((c) => ((v) => [P.getX(v), P.getY(v), P.getZ(v), N.getX(v), N.getY(v), N.getZ(v), F.getX(v), F.getY(v), F.getW(v)])(own[i + c])), SI.getX(own[i]));
  };
  const linear = (hex: number) => new THREE.Color().setHex(hex).toArray() as V3;
  const r = bunnyRig(), M = new Float32Array(12);
  concat(r.bind, r.bone("R_Hand") * 12, tpFrame(knife.tp ?? TP_CARROT), 0, M, 0);
  const toKnife = toOwn(M);
  if (design === "rgb") {
    const [dark] = CAMO_STYLE["camo-rgb"].colors.map(linear), lit = (c: Corner) => hue((2.3 + c[U] * 8.9) * 0.075);
    // What is lit of a piece lies under one of these: near the outline, or near the planes through a round blade's axis.
    const lines: ((c: Corner) => number)[][] = isRound(alone, blade)
      ? [0, 1].map((ax) => [-1, 1].map((side) => (c) => side * toKnife([c[0], c[1], c[2]])[ax] - LINE))
      : [1, -1].map((side) => [(c) => (1 - side * c[V]) * rad(c[U]) - RIM]);
    faces((face, bone) => {
      // (In steps along the blade: the colours run with it, and the line near the outline bends.)
      for (let k = Math.floor(Math.min(...face.map((c) => c[U])) / STEP) + 1, rest = face; rest.length > 2; k++) {
        const [piece, on] = cut(rest, (c) => c[U] - k * STEP);
        rest = on;
        let left = [piece];
        for (const line of lines)
          left = left.flatMap((p) => {
            const off: Corner[][] = [];
            for (const f of line) {
              const [under, over] = cut(p, f);
              off.push(over);
              p = under;
            }
            put(p, bone, true, lit);
            return off;
          });
        for (const p of left) put(p, bone, false, () => dark);
      }
    });
  } else {
    // The dark steel the blocks stand on; what they leave bare, the cutting edge, is lighter (finishes/shader.ts CHASE_FLOOR).
    const [dark] = CAMO_STYLE["camo-relief"].colors.map(linear), steel: V3 = [0.24, 0.27, 0.33];
    faces((face, bone) => put(face, bone, false, (c) => ((k) => [0, 1, 2].map((i) => dark[i] * 1.6 + (steel[i] - dark[i] * 1.6) * k) as V3)(Math.min(1, Math.max(0, (c[EDGE] - 0.2) / 0.6)))));
    blockFaces(out, stillBladeBlocks(alone, toKnife), CAMO_STYLE["camo-relief"], M);
  }
  const f = (a: number[], itemSize: number) => ({ array: Float32Array.from(a), itemSize });
  return { count: out.bone.length, attributes: { position: f(out.pos, 3), normal: f(out.nrm, 3), partColor: f(out.col, 3), accent: f(out.lit, 1), skinIndex: f(out.bone, 1) } };
}

const dressed = new WeakMap<THREE.BufferGeometry, Map<BladeDesign, THREE.BufferGeometry>>();
/** The body `g` with its knife's blade in the design; `g` as it is while that is being made (prepared.ts). */
export function dressedBody(g: THREE.BufferGeometry, design: BladeDesign, knife: KnifeDef): THREE.BufferGeometry {
  let m = dressed.get(g);
  if (!m) dressed.set(g, (m = new Map()));
  let b = m.get(design);
  if (b) return b;
  if (!isReady(g, bladePart(design))) return g;
  const add = (take(g, bladePart(design)) as Instances | undefined) ?? bladeFaces(g, design, knife), I = g.index!, F = g.getAttribute("finishUV"), n = F.count, ix: number[] = [];
  for (let c = 0; c < I.count; c += 3) if (Math.round(F.getZ(I.getX(c))) !== 1) ix.push(I.getX(c), I.getX(c + 1), I.getX(c + 2));
  for (let i = 0; i < add.count; i++) ix.push(n + i);
  b = new THREE.BufferGeometry();
  b.setIndex(ix);
  for (const [name, a] of Object.entries(g.attributes)) {
    const from = add.attributes[name], size = a.itemSize, array = new Float32Array((n + add.count) * size);
    array.set(a.array as Float32Array);
    if (from) for (let i = 0; i < add.count; i++) for (let c = 0; c < from.itemSize; c++) array[(n + i) * size + c] = from.array[i * from.itemSize + c];
    // (One bone each, and still the blade: a hilt or Wireframe gloves go by that.)
    else if (name === "skinWeight" || name === "finishUV") for (let i = 0; i < add.count; i++) array[(n + i) * size + (name === "finishUV" ? 2 : 0)] = 1;
    b.setAttribute(name, new THREE.BufferAttribute(array, size, a.normalized));
  }
  b.boundingBox = g.boundingBox;
  b.boundingSphere = g.boundingSphere;
  glowAs(b, g);
  m.set(design, b);
  return b;
}
