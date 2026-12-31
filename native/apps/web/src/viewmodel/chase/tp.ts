// The chase designs on the gun in the bunny's hands (its knife: tp-blade.ts), as plain geometry in the body's own material: nothing more to draw
// for a player who wears one than for any other camo. RGB: strips of light along the edges that stand out, their colours
// standing still. Cubes: blocks twice the size of first person's, standing still. (Wireframe is lines there too:
// wire.ts on the bunny's own skeletons, player/bunny/model.ts.)

import * as THREE from "three";
import type { CamoStyle } from "../../camo";
import { xform, type V3 } from "../../player/bunny/rig";
import { stillBlocks, type Still } from "./blocks";
import { edgeLines } from "./edges";

/** Colours drawn as they are, lit by themselves (player/materials.ts accent codes). */
export const LIT = -13;
/** Half the width of a strip of light, and how far it lies over the edge. */
const STRIP = 0.1, OVER = 0.03;

/** The strips' colours (glsl.ts chHue, at the brightness the body's glow leaves them). */
export function hue(h: number): V3 {
  const c = [0, 2 / 3, 1 / 3].map((o) => {
    const x = Math.min(1, Math.max(0, Math.abs((((h + o) % 1) + 1) % 1 * 6 - 3) - 1));
    return x * x * (3 - 2 * x);
  });
  const y = Math.min(1, Math.max(0, (c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722 - 0.2) / 0.6)), k = (1.3 + (0.72 - 1.3) * y * y * (3 - 2 * y)) * 0.8;
  return [c[0] * k, c[1] * k, c[2] * k];
}

/** Faces being made: corners, three a triangle, with their colour, bone and accent code. */
export interface Faces {
  pos: number[];
  nrm: number[];
  col: number[];
  bone: number[];
  lit: number[];
}
function quad(f: Faces, q: readonly V3[], n: V3, c: readonly V3[], bone: number, lit = 0): void {
  for (const k of [0, 1, 2, 0, 2, 3]) f.pos.push(...q[k]), f.nrm.push(...n), f.col.push(...c[k]), f.bone.push(bone), f.lit.push(lit);
}

const scaleOf = (m: ArrayLike<number>) => Math.hypot(m[0], m[4], m[8]);
/** From the mesh's space back to the item's own. (`m`, the way there, is a turn, a scale and a move: the transpose over the scale's square undoes it.) */
export const toOwn = (m: ArrayLike<number>) => (p: V3, w = 1): V3 => [0, 1, 2].map((c) => [0, 4, 8].reduce((s, r) => s + m[r + c] * (p[r / 4] - m[r + 3] * w), 0) / scaleOf(m) ** 2) as V3;

/** Cubes' blocks, standing still, as faces. `m`: from the item's own space to the mesh's. */
export function blockFaces(f: Faces, blocks: readonly Still[], style: CamoStyle, m: ArrayLike<number>): void {
  const scale = scaleOf(m), [dark, light, rare, mid] = style.colors.map((h) => new THREE.Color().setHex(h).toArray() as V3);
  const mix = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const turn = (v: V3): V3 => [0, 4, 8].map((k) => (m[k] * v[0] + m[k + 1] * v[1] + m[k + 2] * v[2]) / scale) as V3;
  for (const b of blocks) {
    const o = xform(m, 0, b.o), n = turn(b.n), u = turn(b.u), v: V3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    // (A blade's outer row sticks out past its spine: `lat`, and reaches down to the other side's.)
    const at = (x: number, y: number, z: number): V3 => [0, 1, 2].map((c) => o[c] + (u[c] * x * b.hu + v[c] * (y * b.hv + (y > 0 ? b.lat : 0)) + n[c] * z) * scale) as V3, low = b.lat ? -b.down : 0;
    const top: V3 = b.tone > 1.5 ? rare : b.tone < 0.5 ? mix(mix([0, 0, 0], dark, 2.6), mid, b.tone * 2) : mix(mid, light, b.tone * 2 - 1);
    // (Its walls: in the other blocks' shade toward the foot.)
    const wall = mix([0, 0, 0], top, 0.55), foot = mix([0, 0, 0], top, 0.12);
    quad(f, [at(-1, -1, b.h), at(1, -1, b.h), at(1, 1, b.h), at(-1, 1, b.h)], n, [top, top, top, top], b.bone);
    if (b.h > 0.05 || low)
      for (const [x, y] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
        const p: [number, number] = [x + y, y - x], q: [number, number] = [x - y, y + x];
        quad(f, [at(p[0], p[1], low), at(q[0], q[1], low), at(q[0], q[1], b.h), at(p[0], p[1], b.h)], [0, 1, 2].map((c) => u[c] * x + v[c] * y) as V3, [foot, foot, wall, wall], b.bone);
      }
  }
}

/** `g` (the bunny's gun in its camo's flat colours) with what the design adds; `bake`: the gun's own space to the mesh's. */
export function chaseTpGeometry(g: THREE.BufferGeometry, style: CamoStyle | null, bake: ArrayLike<number>): THREE.BufferGeometry {
  if (style?.kind !== "rgb" && style?.kind !== "relief") return g;
  const toGun = toOwn(bake), out: Faces = { pos: [], nrm: [], col: [], bone: [], lit: [] };
  const SI = g.getAttribute("skinIndex"), Z = g.getAttribute("gunCamo");
  if (style.kind === "rgb") {
    const p = style.p ?? [0, 0, 0.075, 0];
    for (const { a, b, n, vertex } of edgeLines(g, (v) => !!Z && Z.getX(v) > 0.5, { merge: 0.3, major: 2.4 })) {
      const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d), w: V3 = [(n[1] * d[2] - n[2] * d[1]) / l, (n[2] * d[0] - n[0] * d[2]) / l, (n[0] * d[1] - n[1] * d[0]) / l];
      // (Long ones in steps: the colours run along the gun.)
      const steps = Math.max(1, Math.ceil(l / 2.5));
      const at = (k: number, s: number): V3 => [0, 1, 2].map((c) => a[c] + (d[c] * k) / steps + w[c] * s * STRIP + n[c] * OVER) as V3;
      const tone = (k: number) => hue(toGun(at(k, 0))[0] * p[2] * 1.4);
      for (let k = 0; k < steps; k++) quad(out, [at(k, -1), at(k + 1, -1), at(k + 1, 1), at(k, 1)], n, [tone(k), tone(k + 1), tone(k + 1), tone(k)], SI.getX(vertex), LIT);
    }
  } else blockFaces(out, stillBlocks(g, toGun), style, bake);
  const n = g.getAttribute("position").count, m = out.bone.length, whole = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(g.attributes)) {
    const a = attr as THREE.BufferAttribute, k = a.itemSize, array = new (a.array.constructor as new (n: number) => THREE.TypedArray)((n + m) * k);
    array.set(a.array as THREE.TypedArray);
    const own: ArrayLike<number> | null = name === "position" ? out.pos : name === "normal" ? out.nrm : name === "partColor" ? out.col : null;
    if (own) array.set(own, n * k);
    else for (let i = 0; i < m; i++) {
      if (name === "skinIndex") array[(n + i) * k] = out.bone[i];
      else if (name === "skinWeight") array[(n + i) * k] = 1;
      else if (name === "accent") array[(n + i) * k] = out.lit[i];
    }
    whole.setAttribute(name, new THREE.BufferAttribute(array, k, a.normalized));
  }
  whole.boundingBox = g.boundingBox;
  whole.boundingSphere = g.boundingSphere;
  return whole;
}
