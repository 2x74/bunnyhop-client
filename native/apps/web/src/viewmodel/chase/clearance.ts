// What Cubes' blocks on a first-person gun keep clear of (blocks.ts). Three things:
//   the hands at rest    every block ends short of the glove's surface where the gun is held (handsAtRest)
//   the gun's own parts  a slide, a bolt, a pump that travels: blocks in its way never stand higher than it passes
//                        (partsSwept, every clip of the gun walked through once)
//   what moves by hand   a hand on the slide or round the silencer, a magazine, a shell: blocks give way while it is
//                        there and come back behind it (Yield: a few spheres a frame, the shader does the rest). Lowered
//                        for good, a third of some guns would be flat.
// No DOM: the prebuild worker runs the first two.

import * as THREE from "three";
import { concat, invert34 } from "../../player/bunny/rig";
import type { GloveStyleId } from "../../loadout";
import { GunPoser } from "../guns/pose";
import { gunRig } from "../guns/rig";
import type { GunDef } from "../guns/types";
import { take } from "./prepared";

/** The surface of the hands holding a gun at rest, gun-local (every other vertex). */
export function handsAtRest(def: GunDef, glove: GloveStyleId, g: THREE.BufferGeometry): Float32Array {
  const r = gunRig(), first = r.hands.names.length, poser = new GunPoser(), M = new Float32Array(first * 12), gun = new Float32Array(12), at = new Float32Array(12);
  poser.setGun(def, glove);
  poser.anim.seek("idle", 0);
  poser.update(0);
  invert34(poser.bonesW, r.part("Gun") * 12, gun, 0);
  for (let b = 0; b < first; b++) {
    // (concat can't write over what it reads.)
    concat(poser.bonesW, b * 12, r.hands.inv, b * 12, at, 0);
    concat(gun, 0, at, 0, M, b * 12);
  }
  const P = g.getAttribute("position"), SI = g.getAttribute("skinIndex"), SW = g.getAttribute("skinWeight"), out: number[] = [];
  for (let v = 0; v < P.count; v += 2) {
    if (SI.getX(v) >= first) continue;
    const q = [0, 0, 0], p = [P.getX(v), P.getY(v), P.getZ(v)];
    for (let k = 0; k < 4; k++) {
      const w = SW.getComponent(v, k), o = SI.getComponent(v, k) * 12;
      if (w > 0) for (let c = 0; c < 3; c++) q[c] += w * (M[o + c * 4] * p[0] + M[o + c * 4 + 1] * p[1] + M[o + c * 4 + 2] * p[2] + M[o + c * 4 + 3]);
    }
    out.push(q[0], q[1], q[2]);
  }
  return Float32Array.from(out);
}

/** Every clip a gun plays, for walking through: the clip, an empty reload, the silencer going on. */
export function clipsOf(def: GunDef): ["idle" | "draw" | "fire" | "inspect" | "reload" | "shellStart" | "shellInsert" | "shellEnd" | "pump" | "silencer", boolean, boolean][] {
  return [
    ["draw", false, false], ["fire", false, false], ["inspect", false, false], ["reload", false, false], ["reload", true, false],
    ["shellStart", false, false], ["shellInsert", false, false], ["shellEnd", false, false], ["pump", false, false],
    ...(def.silencer ? ([["silencer", false, true], ["silencer", false, false]] as ["silencer", boolean, boolean][]) : []),
  ];
}

/** Where a part's surface (points in its own space) passes in another's: both by bone number. */
export interface Swept {
  /** The bone whose blocks are asked about. */
  on: number;
  /** Points of the parts that move past it, in that bone's space, where they are apart from where they rest. */
  points: Float32Array;
}

/** Points on the faces of one part, no two further apart than about `step`. */
function surfacePoints(g: THREE.BufferGeometry, bone: number, step = 0.16): number[] {
  const P = g.getAttribute("position").array, SI = g.getAttribute("skinIndex"), out: number[] = [];
  for (let v = 0; v < SI.count; v += 3) {
    if (SI.getX(v) !== bone) continue;
    const o = v * 3, at = (a: number, b: number) => [0, 1, 2].map((c) => P[o + c] * (1 - a - b) + P[o + 3 + c] * a + P[o + 6 + c] * b);
    const side = (a: number, b: number) => Math.hypot(P[o + a * 3] - P[o + b * 3], P[o + a * 3 + 1] - P[o + b * 3 + 1], P[o + a * 3 + 2] - P[o + b * 3 + 2]);
    const n = Math.min(24, Math.max(1, Math.ceil(Math.max(side(0, 1), side(1, 2), side(2, 0)) / step)));
    for (let i = 0; i <= n; i++) for (let j = 0; i + j <= n; j++) out.push(...at(i / n, j / n));
  }
  return out;
}

/** The slide, the bolt or pump and the trigger on their way over the rest of the gun, and the rest of it under them. */
export function partsSwept(def: GunDef, glove: GloveStyleId, g: THREE.BufferGeometry): Swept[] {
  const r = gunRig(), poser = new GunPoser(), movers = (["Slide", "Pump", "Trig"] as const).map((p) => r.part(p)), gun = r.part("Gun");
  const SI = g.getAttribute("skinIndex"), here = new Set<number>();
  for (let v = 0; v < SI.count; v += 3) here.add(SI.getX(v));
  const pairs = movers.filter((b) => here.has(b)).flatMap((b) => [{ on: gun, of: b }, { on: b, of: gun }]);
  if (!pairs.length) return [];
  poser.setGun(def, glove);
  // How each part lies in the other's space, once for every place it goes.
  const seen = pairs.map(() => new Map<string, Float32Array>()), inv = new Float32Array(12);
  const look = () =>
    pairs.forEach(({ on, of }, i) => {
      const M = new Float32Array(12);
      invert34(poser.bonesW, on * 12, inv, 0);
      concat(inv, 0, poser.bonesW, of * 12, M, 0);
      const k = Array.from(M, (x, c) => Math.round(x * (c % 4 === 3 ? 12 : 40))).join();
      if (!seen[i].has(k)) seen[i].set(k, M);
    });
  poser.anim.seek("idle", 0);
  poser.update(0);
  look();
  const rest = seen.map((s) => [...s.keys()][0]);
  for (const [clip, empty, on] of clipsOf(def)) {
    poser.anim.seek(clip, 0, undefined, empty, on);
    poser.update(0);
    const dur = clip === "fire" ? 0.4 : poser.anim.clipDuration;
    for (let t = 0; t < dur; t += 1 / 60) {
      if (clip === "fire") poser.anim.seek("fire", t);
      poser.update(clip === "fire" ? 0 : 1 / 60);
      look();
    }
  }
  const pts = new Map<number, number[]>();
  return pairs.map(({ on, of }, i) => {
    if (!pts.has(of)) pts.set(of, surfacePoints(g, of));
    const p = pts.get(of)!, out: number[] = [];
    for (const [k, M] of seen[i]) {
      if (k === rest[i]) continue;
      for (let v = 0; v < p.length; v += 3) for (let c = 0; c < 3; c++) out.push(M[c * 4] * p[v] + M[c * 4 + 1] * p[v + 1] + M[c * 4 + 2] * p[v + 2] + M[c * 4 + 3]);
    }
    return { on, points: Float32Array.from(out) };
  });
}

// ---------------------------------------------------------------------------------------------
// What gives way under a hand

/** The most spheres a frame (blocks.ts declares as many). */
export const YIELD_MAX = 112;

interface Ball {
  bone: number;
  /** In the bone's bind space (as the mesh's vertices). */
  c: [number, number, number];
  r: number;
}

const balls = new WeakMap<THREE.BufferGeometry, Ball[]>();
/** The hands, the magazine and the shell as spheres, a few in each bone's part, fitted to the mesh. */
function ballsOf(g: THREE.BufferGeometry): Ball[] {
  let l = balls.get(g);
  if (l) return l;
  const p = take(g, "hands") as Float32Array | undefined;
  l = [];
  if (p) for (let i = 0; i < p.length; i += 5) l.push({ bone: p[i], c: [p[i + 1], p[i + 2], p[i + 3]], r: p[i + 4] });
  else l = fitBalls(g);
  balls.set(g, l);
  return l;
}
/** ... for the trip out of the worker (prepared.ts "hands"). */
export const handBalls = (g: THREE.BufferGeometry): Float32Array => Float32Array.from(ballsOf(g).flatMap((b) => [b.bone, ...b.c, b.r]));

function fitBalls(g: THREE.BufferGeometry): Ball[] {
  const r = gunRig(), first = r.hands.names.length, held = [r.part("Mag"), r.part("Aux")];
  const P = g.getAttribute("position"), SI = g.getAttribute("skinIndex"), by = new Map<number, number[]>(), out: Ball[] = [];
  for (let v = 0; v < P.count; v++) {
    const b = SI.getX(v);
    if (b < first || held.includes(b)) by.get(b)?.push(v) ?? by.set(b, [v]);
  }
  for (const [bone, vs] of by) {
    const at = (v: number): [number, number, number] => [P.getX(v), P.getY(v), P.getZ(v)], far = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const name = bone < first ? r.hands.names[bone] : "", k = /_Hand$/.test(name) ? 7 : /_Arm$/.test(name) ? 9 : 4;
    if (bone < first) {
      // A row along the bone's long axis (power iteration): all a finger's joint needs.
      const m = [0, 1, 2].map((c) => vs.reduce((s, v) => s + at(v)[c], 0) / vs.length), C = new Float64Array(9);
      for (const v of vs) {
        const p = at(v);
        for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[a * 3 + b] += (p[a] - m[a]) * (p[b] - m[b]);
      }
      let d = [0.6, 0.55, 0.58];
      for (let go = 0; go < 24; go++) {
        const e = [0, 1, 2].map((a) => C[a * 3] * d[0] + C[a * 3 + 1] * d[1] + C[a * 3 + 2] * d[2]), l = Math.hypot(...e) || 1;
        d = e.map((x) => x / l);
      }
      const t = vs.map((v) => at(v).reduce((s, x, c) => s + (x - m[c]) * d[c], 0)), lo = Math.min(...t), hi = Math.max(...t);
      const off = vs.map((v, a) => Math.hypot(...at(v).map((x, c) => x - m[c] - d[c] * t[a]))).sort((a, b) => a - b), rad = Math.max(0.12, off[Math.floor(off.length * 0.8)]);
      const n = Math.max(1, Math.min(4, Math.round((hi - lo) / (rad * 1.3))));
      for (let a = 0; a < n; a++) {
        const s = n === 1 ? (lo + hi) / 2 : lo + rad * 0.8 + ((hi - lo - rad * 1.6) * a) / (n - 1);
        out.push({ bone, c: [m[0] + d[0] * s, m[1] + d[1] * s, m[2] + d[2] * s], r: rad });
      }
      if (k === 4) continue;
    }
    // A palm, a sleeve, a magazine: broad, so more spread over it.
    // Middles spread over its points (the furthest from the others so far), then settled among them.
    const mid: [number, number, number][] = [at(vs[0])];
    while (mid.length < k) {
      let best = 0, v = vs[0];
      for (const x of vs) {
        const d = Math.min(...mid.map((m) => far(m, at(x))));
        if (d > best) (best = d), (v = x);
      }
      if (best < 0.15) break;
      mid.push(at(v));
    }
    let own: number[][] = [];
    for (let go = 0; go < 5; go++) {
      own = mid.map(() => []);
      for (const v of vs) {
        let n = 0;
        for (let i = 1; i < mid.length; i++) if (far(mid[i], at(v)) < far(mid[n], at(v))) n = i;
        own[n].push(v);
      }
      own.forEach((l, i) => l.length && (mid[i] = [0, 1, 2].map((c) => l.reduce((s, v) => s + at(v)[c], 0) / l.length) as [number, number, number]));
    }
    own.forEach((l, i) => {
      if (l.length) out.push({ bone, c: mid[i], r: Math.max(0.12, l.map((v) => far(mid[i], at(v))).sort((a, b) => a - b)[Math.floor(l.length * 0.94)]) });
    });
  }
  out.length = Math.min(out.length, YIELD_MAX);
  return out;
}

/**
 * The spheres of one frame, in the viewmodel's space: xyz and a radius that grows from nothing as the hand (or the
 * magazine) leaves the place it rests in. At rest there are none: the blocks are shaped round the hold already.
 */
export class Yield {
  readonly spheres = Array.from({ length: YIELD_MAX }, () => new THREE.Vector4());
  count = 0;
  private of: THREE.BufferGeometry | null = null;
  private list: Ball[] = [];
  /** Where each rests: in the gun's space and in the pump's (a support hand that rides it isn't going anywhere). */
  private rest = new Float32Array(0);
  private inv = new Float32Array(24);

  constructor(private poser: GunPoser) {}

  set(def: GunDef, glove: GloveStyleId, g: THREE.BufferGeometry): void {
    if (g === this.of) return;
    this.of = g;
    this.list = ballsOf(g);
    this.rest = new Float32Array(this.list.length * 6);
    const p = new GunPoser();
    p.setGun(def, glove);
    p.anim.seek("idle", 0);
    p.update(0);
    this.places(p, (i, q) => this.rest.set(q, i * 6));
  }

  /** Each sphere's middle in the gun's and in the pump's space. */
  private places(p: GunPoser, each: (i: number, q: number[], x: number, y: number, z: number) => void): void {
    const r = gunRig(), first = r.hands.names.length, W = p.bonesW, B = r.hands.inv, inv = this.inv;
    invert34(W, r.part("Gun") * 12, inv, 0);
    invert34(W, r.part("Pump") * 12, inv, 12);
    this.list.forEach(({ bone, c }, i) => {
      let [x, y, z] = c;
      if (bone < first) {
        const o = bone * 12;
        [x, y, z] = [0, 4, 8].map((k) => B[o + k] * c[0] + B[o + k + 1] * c[1] + B[o + k + 2] * c[2] + B[o + k + 3]);
      }
      const o = bone * 12, [vx, vy, vz] = [0, 4, 8].map((k) => W[o + k] * x + W[o + k + 1] * y + W[o + k + 2] * z + W[o + k + 3]);
      each(i, [0, 4, 8, 12, 16, 20].map((k) => inv[k] * vx + inv[k + 1] * vy + inv[k + 2] * vz + inv[k + 3]), vx, vy, vz);
    });
  }

  /** The poser's pose as it is now. */
  update(): void {
    this.count = 0;
    const a = this.poser.anim;
    // At rest, or only just fired: nothing has left its place.
    if (a.clip === "idle" && !this.settling) return;
    let away = false;
    this.places(this.poser, (i, q, x, y, z) => {
      const R = this.rest, o = i * 6;
      const d = Math.min(Math.hypot(q[0] - R[o], q[1] - R[o + 1], q[2] - R[o + 2]), Math.hypot(q[3] - R[o + 3], q[4] - R[o + 4], q[5] - R[o + 5]));
      const k = Math.min(1, Math.max(0, (d - 0.06) / 0.5));
      if (k <= 0) return;
      away = true;
      this.spheres[this.count++].set(x, y, z, this.list[i].r * k * (2 - k));
    });
    this.settling = away;
  }
  /** A hand still on its way back after its clip ended. */
  private settling = false;
}
