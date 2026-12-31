// The 3D design in first person: real blocks standing off a gun's or a knife's own surface. Square cells of one size on
// every item, each a box at its own height, so walls slide past each other as the hand sways, tall blocks hide and shade
// low ones, and the outline against the sky is really broken. (Third person, cards and phones draw the flat version,
// glsl.ts chRelief, on the item's plain surface.)
//
// Where the blocks go comes from the model, worked out once per geometry and only when the design is worn:
//   a gun          every coated part (camo-zones.ts), seen from its sides, its top, its bottom and its rear, in cells
//                  fitted to the part so they end where it ends. A part that leans (a grip, a stock) has a grid that
//                  leans with it. No blocks where something uncoated lies on top (pins, sights, the bolt, the port),
//                  none on the muzzle's face, none higher than the line of sight, none into the hands' hold.
//   a flat blade   rows along the spine on both faces, down to the cutting edge, which stays clear; the outer row
//                  also sticks out past the spine. A curved blade's rows follow its curve.
//   a round blade  rings of blocks round it, fewer as it thins.
//   anything else  like a gun's part.
//
// One instanced box a block, on the viewmodel's own skeleton (a slide's blocks ride the slide). Each block knows its
// neighbours' heights, so the hard shadows and the dark in the gaps are worked out exactly in the shader, for the
// heights as they are in that frame: a slow wave may lift and sink the blocks as it passes along the item.

import * as THREE from "three";
import type { V3 } from "../../player/bunny/rig";
import { CAMO_STYLE } from "../../camo";
import { vmRig } from "../rig";
import { chaseStill } from "../finishes/shader";
import type { GloveStyleId } from "../../loadout";
import { gunRig } from "../guns/rig";
import type { GunDef } from "../guns/types";
import { handsAtRest, partsSwept, YIELD_MAX, type Swept, type Yield } from "./clearance";
import { take, type Instances } from "./prepared";

/** A cell's side (model units), and what one may be stretched to end where its part ends. */
const CELL = 0.4;
/** The gap between two blocks, and the width of the bevel round a block's top. */
const GAP = 0.03, BEVEL = 0.024;
/**
 * The heights over the surface, how often each comes up, and the wave's push (units; + lifts). Clear steps: neighbours
 * never share one. The wave draws them apart (low ones sink, tall ones rise), so no block ever passes another and the
 * rare tallest stay the tallest.
 */
const LEVELS: readonly { h: number; p: number; wave: number }[] = [
  { h: 0.025, p: 0.2, wave: 0.02 },
  { h: 0.12, p: 0.2, wave: -0.045 },
  { h: 0.22, p: 0.3, wave: 0.05 },
  { h: 0.33, p: 0.26, wave: 0.09 },
  { h: 0.47, p: 0.04, wave: 0.09 },
];
/** Two neighbours never come nearer in height than this, wherever the wave is (unless something holds both down). */
const APART = 0.03;
/** The least room between a block and what moves past it. */
const CLEAR = 0.04;
/** A hook's one row: a block's length along it and its most across, the heights' scale, how far one sticks out. */
const HOOK = { along: 0.54, wide: 0.78, scale: 0.85, tab: 0.08 };
/** The blocks' height between a folding knife's closed handles (the Bunnyfly's: under their outer faces, wave and all). */
const FOLDED = 0.55;
/** BlockShell.tall for the turn between the blade and each handle (degrees, 0 = open, 180 = shut): they tuck in on the way. */
export function foldedTall(...turns: number[]): number {
  const shut = Math.max(...turns.map((a) => 180 - Math.abs(180 - (((a % 360) + 360) % 360)))), t = Math.min(1, Math.max(0, (shut - 70) / 80));
  return 1 - (1 - FOLDED) * t * t * (3 - 2 * t);
}
/** No block there. */
const NONE = -9;

/** The light, in the item's own space (x forward, y left, z up): high up on the left, so of a block on a gun's side the
 * top wall is brightest, its face bright and the wall toward the player dark. */
const LIGHT: V3 = norm([-0.13, 0.6, 0.78]);

export function norm(a: V3): V3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

// ---------------------------------------------------------------------------------------------
// The item's surface

export interface Surface {
  /** Corners, three a triangle, in the item's space (a gun's: x forward, y left, z up; a knife's: z along the blade). */
  pos: Float32Array;
  /** Outward normal per triangle. */
  nrm: Float32Array;
  bone: Uint16Array;
  /** 1 where the design goes. */
  coat: Uint8Array;
}

/** What is seen of the surface from one side: per texel the outermost triangle and how far out it lies. */
export class DepthMap {
  readonly tri: Int32Array;
  readonly out: Float32Array;
  private readonly w: number;
  private readonly h: number;
  private readonly a0: number;
  private readonly b0: number;
  constructor(s: Surface, readonly n: V3, readonly a: V3, readonly b: V3, skip: (t: number) => boolean, private readonly texel = 0.045) {
    const nt = s.bone.length;
    let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
    for (let t = 0; t < nt; t++) {
      if (!s.coat[t]) continue;
      for (let c = 0; c < 3; c++) {
        const o = t * 9 + c * 3, p: V3 = [s.pos[o], s.pos[o + 1], s.pos[o + 2]], x = dot(p, a), y = dot(p, b);
        (a0 = Math.min(a0, x)), (a1 = Math.max(a1, x)), (b0 = Math.min(b0, y)), (b1 = Math.max(b1, y));
      }
    }
    this.a0 = a0;
    this.b0 = b0;
    const w = (this.w = Math.max(1, Math.ceil((a1 - a0) / texel))), h = (this.h = Math.max(1, Math.ceil((b1 - b0) / texel)));
    this.tri = new Int32Array(w * h).fill(-1);
    this.out = new Float32Array(w * h).fill(-1e9);
    for (let t = 0; t < nt; t++) {
      const o = t * 9;
      if (s.nrm[t * 3] * n[0] + s.nrm[t * 3 + 1] * n[1] + s.nrm[t * 3 + 2] * n[2] < 0.05 || skip(t)) continue;
      const q = [0, 3, 6].map((c): V3 => [s.pos[o + c], s.pos[o + c + 1], s.pos[o + c + 2]]);
      const x = q.map((p) => (dot(p, a) - a0) / texel), y = q.map((p) => (dot(p, b) - b0) / texel), z = q.map((p) => dot(p, n));
      const area = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]);
      if (Math.abs(area) < 1e-6) continue;
      const i0 = Math.max(0, Math.floor(Math.min(x[0], x[1], x[2]))), i1 = Math.min(w - 1, Math.floor(Math.max(x[0], x[1], x[2])));
      const j0 = Math.max(0, Math.floor(Math.min(y[0], y[1], y[2]))), j1 = Math.min(h - 1, Math.floor(Math.max(y[0], y[1], y[2])));
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const px = i + 0.5, py = j + 0.5;
          const l1 = ((px - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (py - y[0])) / area, l2 = ((x[1] - x[0]) * (py - y[0]) - (px - x[0]) * (y[1] - y[0])) / area;
          if (l1 < -1e-4 || l2 < -1e-4 || l1 + l2 > 1.0001) continue;
          const d = z[0] + (z[1] - z[0]) * l1 + (z[2] - z[0]) * l2, k = j * w + i;
          if (d > this.out[k]) (this.out[k] = d), (this.tri[k] = t);
        }
    }
  }
  /** The texel under a point, or -1. */
  at(p: V3): number {
    const i = Math.floor((dot(p, this.a) - this.a0) / this.texel), j = Math.floor((dot(p, this.b) - this.b0) / this.texel);
    return i < 0 || j < 0 || i >= this.w || j >= this.h ? -1 : j * this.w + i;
  }
}

/** Parts of the coated surface: corners in one place on one bone belong together. */
function components(s: Surface): Int32Array {
  const nt = s.bone.length, up = new Int32Array(nt).map((_, i) => i), at = new Map<string, number>();
  const root = (i: number): number => {
    while (up[i] !== i) i = up[i] = up[up[i]];
    return i;
  };
  for (let t = 0; t < nt; t++) {
    if (!s.coat[t]) continue;
    for (let c = 0; c < 3; c++) {
      const o = t * 9 + c * 3, k: string = `${s.bone[t]}:${Math.round(s.pos[o] * 1000)},${Math.round(s.pos[o + 1] * 1000)},${Math.round(s.pos[o + 2] * 1000)}`, f = at.get(k);
      if (f === undefined) at.set(k, t);
      else up[root(t)] = root(f);
    }
  }
  const out = new Int32Array(nt).fill(-1);
  for (let t = 0; t < nt; t++) if (s.coat[t]) out[t] = root(t);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Blocks

export interface Block {
  /** Its middle on the surface, the way along (u) and out (n); across is n x u. */
  o: V3;
  u: V3;
  n: V3;
  hu: number;
  hv: number;
  bone: number;
  /** The most it may stand off, how far it reaches in, and how far it sticks out past an outline, across. */
  cap: number;
  down: number;
  lat: number;
  /** The heights' scale (a thin blade's are lower). */
  scale: number;
  grid: number;
  i: number;
  j: number;
  h: number;
  wave: number;
  tone: number;
  /** Next to a hand or a travelling part: it keeps still. */
  touched?: boolean;
  /** A low tile of a quarter cell, in the cells of grid `of` that no block covers: always this high. */
  flat?: number;
  of?: number;
  /** The surface under it: its mean way out, and how far its middle lies under `o` (stones.ts sets stones along it). */
  lie?: { n: V3; back: number };
}
/** Other cells than Cubes' own, whole ones only (stones.ts): their size, and how much of one has to lie on the item. */
export interface Fine { cell: number; fill: number }
type Near = (b: Block, di: number, dj: number) => Block | undefined;

const hash = (a: number, b: number, c: number, d = 0): number => {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7 + d * 19.19) * 43758.5453;
  return s - Math.floor(s);
};

export class Blocks {
  readonly all: Block[] = [];
  private readonly cells = new Map<string, Block>();
  /** Blocks round per row, on rings (0: a plain grid). */
  private readonly round = new Map<string, number>();
  private grids = 0;
  grid(): number {
    return ++this.grids;
  }
  add(b: Omit<Block, "h" | "wave" | "tone">): void {
    const k: Block = { ...b, h: 0, wave: 0, tone: 0 };
    this.all.push(k);
    this.cells.set(`${b.grid}:${b.i},${b.j}`, k);
  }
  ring(grid: number, i: number, count: number): void {
    this.round.set(`${grid}:${i}`, count);
  }
  near: Near = (b, di, dj) => {
    const here = this.round.get(`${b.grid}:${b.i}`);
    if (!here) return this.cells.get(`${b.grid}:${b.i + di},${b.j + dj}`) ?? (b.of === undefined ? undefined : this.cells.get(`${b.of}:${Math.floor((b.i + di) / 2)},${Math.floor((b.j + dj) / 2)}`));
    const there = this.round.get(`${b.grid}:${b.i + di}`);
    if (!there) return undefined;
    const j = Math.round((((b.j + dj + here) % here) / here) * there) % there;
    return this.cells.get(`${b.grid}:${b.i + di},${j}`);
  };

  drop(gone: (b: Block) => boolean): void {
    for (let i = this.all.length - 1; i >= 0; i--) {
      const b = this.all[i];
      if (!gone(b)) continue;
      this.all.splice(i, 1);
      this.cells.delete(`${b.grid}:${b.i},${b.j}`);
    }
  }

  has(grid: number, i: number, j: number): boolean {
    return this.cells.has(`${grid}:${i},${j}`);
  }
  /** Whole patches only: no block by itself. */
  whole(): void {
    for (let go = 0; go < 2; go++) this.drop((b) => !this.near(b, 1, 0) && !this.near(b, -1, 0) && !this.near(b, 0, 1) && !this.near(b, 0, -1));
    const patch = new Map<number, number>();
    for (const b of this.all) patch.set(b.grid, (patch.get(b.grid) ?? 0) + 1);
    this.drop((b) => b.flat === undefined && patch.get(b.grid)! < 3);
  }

  /** Each block's height: a level of its own, never a neighbour's; the rare tallest carry the rare colour. */
  raise(): void {
    this.whole();
    const pick = (r: number) => {
      let k = 0;
      while (k < LEVELS.length - 1 && r >= LEVELS[k].p) r -= LEVELS[k++].p;
      return k;
    };
    for (const b of this.all) {
      if (b.flat !== undefined) {
        b.h = Math.min(b.flat, b.cap);
        b.tone = 0.12 + 0.3 * hash(b.grid, b.i, b.j, 7);
        continue;
      }
      const by = [this.near(b, -1, 0), this.near(b, 0, -1), this.near(b, 1, 0), this.near(b, 0, 1)].filter((x): x is Block => !!x && x.tone !== 0);
      let k = 0;
      for (let go = 0; go < 9; go++) {
        k = pick(hash(b.grid, b.i, b.j, go));
        const h = LEVELS[k].h * b.scale;
        if (h > b.cap && go < 8) continue;
        if (by.every((x) => Math.abs(x.h - h) > 0.055 * b.scale)) break;
      }
      const top = k === LEVELS.length - 1;
      b.h = Math.min(LEVELS[k].h * b.scale, b.cap);
      const w = LEVELS[k].wave * b.scale * (0.85 + 0.3 * hash(b.grid, b.i, b.j, 41));
      b.wave = b.touched && b.cap < 0.4 ? 0 : Math.max(0.02 - b.h, Math.min(w, b.cap - b.h));
      b.tone = top && b.h > LEVELS[k].h * b.scale * 0.9 ? 2 : 0.04 + 0.9 * Math.min(1, b.h / (LEVELS[3].h * b.scale)) + 0.06 * hash(b.grid, b.i, b.j, 7);
    }
    // One that is held down doesn't let a lower neighbour rise past it. (The crest is a little further on for the next
    // block: up to a sixth of its push.)
    for (let go = 0; go < 3; go++)
      for (const b of this.all)
        for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const x = this.near(b, i, j);
          if (x && x.h > b.h + APART) b.wave = Math.max(0.01 - b.h, Math.min(b.wave, x.h + (x.wave > 0 ? 0.84 : 1) * x.wave - b.h - APART));
        }
  }
}

/** Boxes over the coated parts, one grid a part and side. `axis`: the item's side axis (the grids lean only about it). */
export function coverParts(s: Surface, out: Blocks, o: { side: V3; fwd: V3; sides: ("+s" | "-s" | "+c" | "-c" | "-f" | "+f")[]; cap: (dir: string, p: V3) => number; skip: (t: number, bone: number) => boolean; scale: number; cell?: number; fill?: number }): void {
  const cell = o.cell ?? CELL, fill = o.fill ?? 0.52;
  const comp = components(s), nt = s.bone.length;
  const list = new Map<number, number[]>();
  for (let t = 0; t < nt; t++) if (comp[t] >= 0) list.get(comp[t])?.push(t) ?? list.set(comp[t], [t]);
  const up = cross(o.fwd, o.side);
  const maps = new Map<string, DepthMap>();
  // The frame of each part and its extents there.
  interface Part { id: number; tris: number[]; f: V3; c: V3; lo: V3; hi: V3; bone: number; turn: number }
  const parts: Part[] = [], small = new Set<number>();
  for (const [id, tris] of list) {
    let sn = 0, cs = 0, all = 0;
    for (const t of tris) {
      const n: V3 = [s.nrm[t * 3], s.nrm[t * 3 + 1], s.nrm[t * 3 + 2]];
      if (Math.abs(dot(n, o.side)) > 0.3) continue;
      const p = t * 9, e1: V3 = [s.pos[p + 3] - s.pos[p], s.pos[p + 4] - s.pos[p + 1], s.pos[p + 5] - s.pos[p + 2]], e2: V3 = [s.pos[p + 6] - s.pos[p], s.pos[p + 7] - s.pos[p + 1], s.pos[p + 8] - s.pos[p + 2]];
      const x = cross(e1, e2), area = Math.hypot(x[0], x[1], x[2]) / 2, ph = Math.atan2(dot(n, up), dot(n, o.fwd)) * 4;
      (sn += Math.sin(ph) * area), (cs += Math.cos(ph) * area), (all += area);
    }
    let turn = all > 0 && Math.hypot(sn, cs) / all > 0.55 ? Math.atan2(sn, cs) / 4 : 0;
    if (Math.abs(turn) < 0.035) turn = 0;
    const f = add([o.fwd[0] * Math.cos(turn), o.fwd[1] * Math.cos(turn), o.fwd[2] * Math.cos(turn)], up, Math.sin(turn)), c = cross(f, o.side);
    const lo: V3 = [1e9, 1e9, 1e9], hi: V3 = [-1e9, -1e9, -1e9];
    for (const t of tris)
      for (let k = 0; k < 3; k++) {
        const p: V3 = [s.pos[t * 9 + k * 3], s.pos[t * 9 + k * 3 + 1], s.pos[t * 9 + k * 3 + 2]];
        [f, o.side, c].forEach((ax, a) => ((lo[a] = Math.min(lo[a], dot(p, ax))), (hi[a] = Math.max(hi[a], dot(p, ax)))));
      }
    const size = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]].sort((a, b) => b - a);
    if (size[1] < cell * 0.7) small.add(id);
    else parts.push({ id, tris, f, c, lo, hi, bone: s.bone[tris[0]], turn });
  }
  for (const p of parts)
    for (const d of o.sides) {
      const sg = d[0] === "+" ? 1 : -1, ax = d[1] === "s" ? o.side : d[1] === "c" ? p.c : p.f;
      const n: V3 = [ax[0] * sg, ax[1] * sg, ax[2] * sg];
      // Along the item where that lies in the face, else across it.
      const u = d[1] === "f" ? o.side : p.f, v = cross(n, u);
      const along = d[1] === "f" ? 1 : 0, over = d[1] === "c" ? 1 : 2;
      const Lu = p.hi[along] - p.lo[along], Lv = p.hi[over] - p.lo[over];
      const nu = Math.max(1, Math.round(Lu / cell)), nv = Math.max(1, Math.round(Lv / cell)), pu = Lu / nu, pv = Lv / nv;
      if (pu < cell * 0.62 || pv < cell * 0.62) continue;
      const mk = `${d}:${d[1] === "s" ? 0 : p.turn.toFixed(2)}:${s.bone[p.tris[0]]}`;
      let map = maps.get(mk);
      if (!map) maps.set(mk, (map = new DepthMap(s, n, u, v, (t) => o.skip(t, p.bone))));
      const grid = out.grid(), mu = (p.lo[along] + p.hi[along]) / 2, ov = d[1] === "c" ? o.side : p.c, mv = (p.lo[over] + p.hi[over]) / 2, sv = dot(ov, v) > 0 ? 1 : -1;
      for (let i = 0; i < nu; i++)
        for (let j = 0; j < nv; j++) {
          const cu = mu + (i - (nu - 1) / 2) * pu, cv = mv * sv + (j - (nv - 1) / 2) * pv;
          const mid = add([u[0] * cu, u[1] * cu, u[2] * cu], v, cv);
          let own = 0, bare = 0, hi = -1e9, lo = 1e9, sum = 0;
          const m: V3 = [0, 0, 0];
          const N = 7;
          for (let a = 0; a < N; a++)
            for (let b = 0; b < N; b++) {
              const k: number = map.at(add(add(mid, u, ((a + 0.5) / N - 0.5) * pu), v, ((b + 0.5) / N - 0.5) * pv));
              const t = k < 0 ? -1 : map.tri[k];
              if (t < 0) continue;
              if (!s.coat[t]) bare++;
              else if (comp[t] === p.id || (small.has(comp[t]) && s.bone[t] === p.bone)) own++, (hi = Math.max(hi, map.out[k])), (lo = Math.min(lo, map.out[k])), (sum += map.out[k]), (m[0] += s.nrm[t * 3]), (m[1] += s.nrm[t * 3 + 1]), (m[2] += s.nrm[t * 3 + 2]);
            }
          if (own < N * N * fill || bare > N * N * 0.1) continue;
          const o3 = add(mid, n, hi);
          out.add({ o: o3, u, n, hu: (pu - GAP) / 2, hv: (pv - GAP) / 2, bone: p.bone, cap: o.cap(d, o3), down: Math.min(0.5, hi - lo + 0.16), lat: 0, scale: o.scale, grid, i, j, lie: { n: norm(m), back: hi - sum / own } });
        }
    }
}

/** Rows along a flat blade's spine, on both faces. Knife space: z along, y across, x through. */
export function coverFlat(s: Surface, F: Float32Array, tris: number[], out: Blocks, bone: number, scale: number, fine?: Fine): void {
  const unit = fine?.cell ?? CELL, fill = fine?.fill ?? 0.72;
  const map = [1, -1].map((sg) => new DepthMap(s, [sg, 0, 0], [0, 0, 1], [0, 1, 0], (t) => s.bone[t] !== bone, 0.03));
  // The spine is the side with no edge (the finish's own coordinates: along 0..1, across -1..1, the edge's weight).
  const edge = [0, 0];
  let z0 = 1e9, z1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const t of tris)
    for (let c = 0; c < 3; c++) {
      const f = (t * 3 + c) * 4, o = t * 9 + c * 3, k = F[f + 1] > 0 ? 0 : 1;
      if (F[f] < 0.6 && Math.abs(F[f + 1]) > 0.9) edge[k] = Math.max(edge[k], F[f + 3]);
      (z0 = Math.min(z0, s.pos[o + 2])), (z1 = Math.max(z1, s.pos[o + 2])), (y0 = Math.min(y0, s.pos[o + 1])), (y1 = Math.max(y1, s.pos[o + 1]));
    }
  // A blade sharp on both sides keeps both clear.
  const both = Math.min(edge[0], edge[1]) > 0.5, up = edge[0] > edge[1] ? -1 : 1;
  // Its outline on the spine's side, and whether that runs straight (as far as three quarters of the way out).
  const covered = (p: V3) => {
    const k = map[0].at(p);
    return k >= 0 && map[0].tri[k] >= 0 && s.coat[map[0].tri[k]] === 1;
  };
  const top: V3[] = [];
  for (let z = z0 + 0.1; z < z0 + (z1 - z0) * 0.72; z += 0.1)
    for (let y = up > 0 ? y1 : y0, k = 0; k < 400; k++, y -= up * 0.02) {
      if (!covered([0, y, z])) continue;
      top.push([0, y, z]);
      break;
    }
  if (top.length < 4) return;
  // A line through it that a notch, a thorn or a rounded heel doesn't pull off; curved is what leans and bows.
  const line = (of: V3[]) => {
    const z = of.reduce((m, p) => m + p[2], 0) / of.length, y = of.reduce((m, p) => m + p[1], 0) / of.length;
    const lean = of.reduce((m, p) => m + (p[2] - z) * (p[1] - y), 0) / (of.reduce((m, p) => m + (p[2] - z) ** 2, 0) || 1);
    return { lean, at: (v: number) => y + lean * (v - z) };
  };
  let fit = line(top);
  for (let go = 0; go < 3; go++) {
    const off = top.map((p) => Math.abs(p[1] - fit.at(p[2]))), lim = Math.max(0.03, 1.4 * [...off].sort((a, b) => a - b)[off.length >> 1]);
    fit = line(top.filter((_, i) => off[i] <= lim));
  }
  const third = (k: number) => top.slice(Math.floor((top.length * k) / 3), Math.floor((top.length * (k + 1)) / 3)).map((p) => p[1]).sort((a, b) => a - b), mid = (v: number[]) => v[v.length >> 1];
  const all = line(top), curved = Math.abs(all.lean) > 0.07 && Math.abs(mid(third(1)) - (mid(third(0)) + mid(third(2))) / 2) > 0.08;
  const hook = curved && !fine;
  let path: V3[];
  if (!curved) path = [[0, fit.at(z0), z0], [0, fit.at(z1), z1]];
  else {
    // Curved: along the spine's own points.
    const by = new Map<number, V3>();
    for (const t of tris)
      for (let c = 0; c < 3; c++) {
        const f = (t * 3 + c) * 4, o = t * 9 + c * 3, k = Math.round(F[f] * 40);
        if (F[f + 1] * up > 0.9 && !by.has(k)) by.set(k, [0, s.pos[o + 1], s.pos[o + 2]]);
      }
    path = [...by].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
    if (path.length < 3) return;
  }
  const len = [0];
  for (let i = 1; i < path.length; i++) len.push(len[i - 1] + Math.hypot(...add(path[i], path[i - 1], -1)));
  // (A hook's blocks are larger, one row of them as wide as it is: small ones read as teeth.)
  const total = len[len.length - 1] - 0.06, count = Math.max(1, Math.round(total / (hook ? HOOK.along : unit))), pitch = total / count;
  const at = (d: number): V3 => {
    let i = 1;
    while (i < path.length - 1 && len[i] < d) i++;
    return add(path[i - 1], add(path[i], path[i - 1], -1), (d - len[i - 1]) / (len[i] - len[i - 1] || 1));
  };
  // Every station: its place on the spine, the way along and inward, and how wide the blade is there.
  const clear = 0.12;
  const stations = Array.from({ length: count }, (_, i) => {
    const a = at(0.05 + i * pitch), d = add(at(0.05 + (i + 1) * pitch), a, -1), u = norm(d), c = add(a, d, 0.5), k = cross([1, 0, 0], u);
    let inn: V3 = k[1] * up > 0 ? [-k[0], -k[1], -k[2]] : k, width = 0;
    if (curved) {
      // (On a curve: the side the blade is on.)
      if (!covered(add(c, inn, 0.2))) inn = [-inn[0], -inn[1], -inn[2]];
    }
    for (let w = 0.1; w < 4; w += 0.03) if (covered(add(c, inn, w))) width = w;
      else if (curved) break;
    return { c, u, inn, width };
  });
  // The rows' width: near one cell, whichever covers the blade best.
  let row = unit, best = -1;
  for (let w = unit * 0.78; w <= unit * 1.16; w += 0.01) {
    const covers = stations.reduce((m, q) => m + Math.max(0, Math.floor((q.width - clear * (both ? 2 : 1)) / w)) * w, 0) * (1 - Math.abs(w - unit) * 0.7);
    if (covers > best) (best = covers), (row = w);
  }
  if (hook) scale = HOOK.scale;
  const grid = out.grid() * 2 + 5000, low = out.grid() * 2 + 5000, cell = row;
  const starts = stations.map(({ width }) => (both ? (width - Math.floor((width - 2 * clear) / cell) * cell) / 2 : 0));
  stations.forEach(({ c, u, inn, width }, i) => {
    const first = starts[i], rows = Math.max(1, Math.floor((width - clear) / HOOK.wide)), row = hook ? Math.min(HOOK.wide, (width - clear) / rows) : cell;
    if (row < unit * 0.6) return;
    for (let j = 0; j < (hook ? rows : 16) && first + (j + 1) * row < width - clear + 0.03; j++) {
      const o2 = add(c, inn, first + (j + 0.5) * row);
      let own = 0, bare = 0, thick = 0, sum = 0;
      const m: V3 = [0, 0, 0];
      for (let x = 0; x < 7; x++)
        for (let y = 0; y < 7; y++) {
          const k = map[0].at(add(add(o2, u, ((x + 0.5) / 7 - 0.5) * pitch), inn, ((y + 0.5) / 7 - 0.5) * row)), t: number = k < 0 ? -1 : map[0].tri[k];
          if (t < 0) continue;
          if (!s.coat[t]) bare++;
          else own++, (thick = Math.max(thick, map[0].out[k])), (sum += map[0].out[k]), (m[0] += s.nrm[t * 3]), (m[1] += s.nrm[t * 3 + 1]), (m[2] += s.nrm[t * 3 + 2]);
        }
      if (own < 49 * fill || bare > 3) continue;
      // The outer row sticks out past the spine, both faces alike, so it stays one solid block through the blade.
      const r = hash(grid, i, j, 3), lat = j || both ? 0 : r < 0.4 ? 0 : hook ? HOOK.tab * (r < 0.75 ? 0.5 : 1) : r < 0.75 ? 0.09 : 0.2;
      for (const [f, sg] of [[0, 1], [1, -1]] as const) {
        const n: V3 = [sg, 0, 0], back = map[f].at(o2), surf = f ? (back < 0 ? thick : Math.max(thick, map[f].out[back])) : thick;
        // (Across is n x u: the box is turned so that points out past the spine.)
        const flip = dot(cross(n, u), inn) > 0;
        out.add({ o: add(o2, n, surf), u: flip ? [-u[0], -u[1], -u[2]] : u, n, hu: (pitch - GAP) / 2, hv: (row - GAP) / 2, bone, cap: 0.5, down: surf + 0.01, lat, scale, grid: grid + f, i: flip ? -i : i, j: -j, lie: { n: norm([Math.abs(m[0]) * sg, m[1], m[2]]), back: surf - sum / own } });
      }
    }
  });
  if (curved || fine) return;
  // What no block covers on a broad blade (round the cleaver's clover, its heel): low tiles of a quarter cell, only
  // where one lies on the blade whole, and never on the cutting edge. (On a narrow one they'd be crumbs.)
  out.whole();
  const S = 5, tu = pitch / 2, tv = row / 2;
  // Where the blade begins and ends across, from a point on the spine's line (whatever hole lies between).
  const span = (c: V3, inn: V3): [number, number] => {
    let lo = 9, hi = -9;
    for (let w = -0.1; w < 4; w += 0.03) if (covered(add(c, inn, w))) (lo = Math.min(lo, w)), (hi = w);
    return [lo, hi];
  };
  stations.forEach(({ c, u, inn, width }, i) => {
    for (let j = 0; starts[i] + j * row < width; j++) {
      const n0: V3 = [1, 0, 0], flip0 = dot(cross(n0, u), inn) > 0;
      if (out.has(grid, flip0 ? -i : i, -j)) continue;
      for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const from = starts[i] + (j + b * 0.5) * row, o2 = add(add(c, u, (a - 0.5) * tu), inn, from + tv / 2);
        if ([a - 1, a - 0.5, a].some((e) => { const [lo, hi] = span(add(c, u, e * tu), inn); return hi - lo < 3 * CELL || from + tv > hi - clear || (both && from < lo + clear); })) continue;
        let on = true, hi = -1e9, lo = 1e9;
        for (let x = 0; on && x < S; x++)
          for (let y = 0; on && y < S; y++) {
            const q = add(add(o2, u, ((x + 0.5) / S - 0.5) * tu), inn, ((y + 0.5) / S - 0.5) * tv), k = map[0].at(q);
            on = covered(q);
            if (on) (hi = Math.max(hi, map[0].out[k])), (lo = Math.min(lo, map[0].out[k]));
          }
        if (!on || hi - lo > 0.07) continue;
        for (const [f, sg] of [[0, 1], [1, -1]] as const) {
          const n: V3 = [sg, 0, 0], flip = dot(cross(n, u), inn) > 0, back = map[f].at(o2), surf = f && back >= 0 ? Math.max(hi, map[f].out[back]) : hi;
          out.add({ o: add(o2, n, surf), u: flip ? [-u[0], -u[1], -u[2]] : u, n, hu: (tu - GAP) / 2, hv: (tv - GAP) / 2, bone, cap: 0.5, down: surf - lo + 0.03, lat: 0, scale, grid: low + f, i: 2 * (flip ? -i : i) + (flip ? 1 - a : a), j: -2 * j + 1 - b, flat: 0.05, of: grid + f });
        }
      }
    }
  });
}

/** Rings of blocks round a round blade (a carrot). Knife space. */
export function coverRound(s: Surface, tris: number[], out: Blocks, bone: number, scale: number, unit = CELL): void {
  let z0 = 1e9, z1 = -1e9;
  for (const t of tris) for (let c = 0; c < 3; c++) (z0 = Math.min(z0, s.pos[t * 9 + c * 3 + 2])), (z1 = Math.max(z1, s.pos[t * 9 + c * 3 + 2]));
  const n = Math.round((z1 - z0) / unit), pitch = (z1 - z0) / n, grid = out.grid();
  // Its two radii where a ring sits: the surface's widest there.
  const radii = (z: number): [number, number] => {
    let rx = 0, ry = 0;
    for (const t of tris)
      for (let c = 0; c < 3; c++) {
        const a = t * 9 + c * 3, b = t * 9 + ((c + 1) % 3) * 3, za = s.pos[a + 2] - z, zb = s.pos[b + 2] - z;
        if (za * zb > 0) continue;
        const k = za === zb ? 0 : za / (za - zb);
        rx = Math.max(rx, Math.abs(s.pos[a] + (s.pos[b] - s.pos[a]) * k));
        ry = Math.max(ry, Math.abs(s.pos[a + 1] + (s.pos[b + 1] - s.pos[a + 1]) * k));
      }
    return [rx, ry];
  };
  for (let i = 0; i < n; i++) {
    const z = z0 + (i + 0.5) * pitch, [rx, ry] = radii(z), r = (rx + ry) / 2;
    if (r < 0.15) continue;
    const count = Math.max(4, Math.round((2 * Math.PI * r) / unit)), size = Math.min(unit * 1.1, (2 * Math.PI * r) / count + 0.02);
    out.ring(grid, i, count);
    for (let j = 0; j < count; j++) {
      // (Counting against the angle: that way is n x u.)
      const a = 0.2 - (j / count) * Math.PI * 2, nn = norm([Math.cos(a) / rx, Math.sin(a) / ry, 0]);
      out.add({ o: [Math.cos(a) * rx, Math.sin(a) * ry, z], u: [0, 0, 1], n: nn, hu: (pitch - GAP) / 2, hv: (size - GAP) / 2, bone, cap: 0.5, down: Math.min(0.3, r * 0.8), lat: 0, scale: scale * Math.min(1, 0.45 + r), grid, i, j });
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Geometry

/** A box standing on z = 0 .. 2: base, the bevel's foot, the top; x and y are its sides' signs. No underside. */
const BOX = (() => {
  const P: number[] = [], N: number[] = [], I: number[] = [];
  const quad = (a: V3, b: V3, c: V3, d: V3, n: V3) => {
    const k = P.length / 3;
    P.push(...a, ...b, ...c, ...d);
    for (let i = 0; i < 4; i++) N.push(...n);
    I.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  quad([-1, -1, 2], [1, -1, 2], [1, 1, 2], [-1, 1, 2], [0, 0, 1]);
  const s = Math.SQRT1_2;
  for (const [x, y] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
    // Corners of that side, counterclockwise seen from outside.
    const a: [number, number] = [x + y, y - x], b: [number, number] = [x - y, y + x];
    quad([a[0], a[1], 0], [b[0], b[1], 0], [b[0], b[1], 1], [a[0], a[1], 1], [x, y, 0]);
    quad([a[0], a[1], 1], [b[0], b[1], 1], [b[0], b[1], 2], [a[0], a[1], 2], [x * s, y * s, s]);
  }
  return { position: new THREE.Float32BufferAttribute(P, 3), normal: new THREE.Float32BufferAttribute(N, 3), index: I };
})();

/** A height (-2 .. 2) and the wave's push (-0.24 .. 0.24) in one float. */
const pack = (b: Block | undefined): number => (b ? Math.round((b.h + 2) * 1024) + (Math.max(-0.24, Math.min(0.24, b.wave)) + 0.25) * 1.9 : 0);

/** The light in a block's axes, the item's far side lit like its near one. */
function lightAt(b: Block, light: V3, side: V3): V3 {
  const s = dot(light, side), l = dot(b.n, side) * s < -0.1 ? add(light, side, -2 * s) : light;
  return [dot(l, b.u), dot(l, cross(b.n, b.u)), dot(l, b.n)];
}

function toGeometry(blocks: Blocks, light: V3, side: V3, toBind: (p: V3, w: number) => V3): THREE.InstancedBufferGeometry {
  const all = blocks.all, n = all.length;
  const a = { bkO: new Float32Array(n * 4), bkU: new Float32Array(n * 4), bkN: new Float32Array(n * 4), bkH: new Float32Array(n * 4), bkA: new Float32Array(n * 4), bkB: new Float32Array(n * 4) };
  all.forEach((b, i) => {
    a.bkO.set([...toBind(b.o, 1), b.bone], i * 4);
    a.bkU.set([...toBind(b.u, 0), b.hu], i * 4);
    a.bkN.set([...toBind(b.n, 0), b.hv], i * 4);
    a.bkH.set([pack(b), b.down, b.tone, b.lat], i * 4);
    const near = blocks.near;
    a.bkA.set([pack(near(b, -1, 0)), pack(near(b, 1, 0)), pack(near(b, 0, -1)), pack(near(b, 0, 1))], i * 4);
    const l = lightAt(b, light, side), x = l[0] < 0 ? -1 : 1, y = l[1] < 0 ? -1 : 1, wide = Math.abs(l[0]) > Math.abs(l[1]);
    a.bkB.set([pack(near(b, x, y)), pack(near(b, wide ? 2 * x : 0, wide ? 0 : 2 * y)), pack(near(b, wide ? 2 * x : x, wide ? y : 2 * y)), 0], i * 4);
  });
  return boxes({ count: n, attributes: Object.fromEntries(Object.entries(a).map(([k, array]) => [k, { array, itemSize: 4 }])) });
}

function boxes(i: Instances): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", BOX.position);
  g.setAttribute("normal", BOX.normal);
  g.setIndex(BOX.index);
  g.instanceCount = i.count;
  for (const [k, a] of Object.entries(i.attributes)) g.setAttribute(k, new THREE.InstancedBufferAttribute(a.array, a.itemSize));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 64);
  return g;
}
let none: THREE.InstancedBufferGeometry | null = null;
/** One block of no size: the program and its buffers are set up while the real ones are being made (prepared.ts). */
export const noBlocks = (): THREE.InstancedBufferGeometry => (none ??= boxes({ count: 1, attributes: Object.fromEntries(["bkO", "bkU", "bkN", "bkH", "bkA", "bkB"].map((k) => [k, { array: new Float32Array(4), itemSize: 4 }])) }));

const made = new WeakMap<THREE.BufferGeometry, THREE.InstancedBufferGeometry>();
/** The blocks of `g`: those it has, else the worker's, else made here. */
function madeOnce(g: THREE.BufferGeometry, make: () => THREE.InstancedBufferGeometry): THREE.InstancedBufferGeometry {
  let out = made.get(g);
  if (!out) {
    const p = take(g, "blocks") as Instances | undefined;
    made.set(g, (out = p ? boxes(p) : make()));
  }
  return out;
}

/** What a gun's blocks have to know beyond its mesh. */
export interface GunBlocks {
  /** First gun bone, and the bones that come and go (a shell, a silencer): seen on their own. */
  first: number;
  loose: readonly number[];
  /** What the blocks keep clear of (clearance.ts): the hands' surface at rest, gun-local, and the gun's own parts on their way. */
  hands?: () => Float32Array;
  parts?: () => Swept[];
}

/** The blocks of a gun: one in the hands (guns/rig.ts gunGeometry) or alone (guns/meshes.ts gunModelGeometry). */
export const gunBlocks = (g: THREE.BufferGeometry, o: GunBlocks): THREE.InstancedBufferGeometry => madeOnce(g, () => coverGun(g, o));
/** ... of a gun alone. */
export const modelBlocks = (g: THREE.BufferGeometry): THREE.InstancedBufferGeometry => gunBlocks(g, { first: 0, loose: [] });

function coverGun(g: THREE.BufferGeometry, o: GunBlocks): THREE.InstancedBufferGeometry {
  const Z = g.getAttribute("gunCamo"), SI = g.getAttribute("skinIndex");
  const s = surfaceOf(g, (v) => SI.getX(v) >= o.first, (v) => !!Z && Z.getX(v) > 0.5, (p) => p);
  let sight = -1e9;
  for (let t = 0; t < s.bone.length; t++) if (!s.coat[t] && !o.loose.includes(s.bone[t])) for (let c = 0; c < 3; c++) if (Math.abs(s.pos[t * 9 + c * 3 + 1]) < 0.35) sight = Math.max(sight, s.pos[t * 9 + c * 3 + 2]);
  const blocks = new Blocks();
  coverParts(s, blocks, {
    side: [0, 1, 0],
    fwd: [1, 0, 0],
    sides: ["+s", "-s", "+c", "-c", "-f"],
    scale: 1,
    // Another part's own pieces never hide this one's surface when they come and go.
    skip: (t, bone) => s.bone[t] !== bone && (o.loose.includes(s.bone[t]) || o.loose.includes(bone)),
    cap: (d, p) => (d === "+c" ? (p[2] > sight - 1 ? Math.max(0.1, sight - 0.03 - p[2]) : 0.5) : d === "-c" ? 0.24 : d === "-f" ? 0.2 : 0.5),
  });
  sightLine(blocks, s, sight, o.loose);
  if (o.hands) keepClear(blocks, o.hands());
  for (const p of o.parts?.() ?? []) keepOut(blocks, p.on, p.points);
  blocks.raise();
  return toGeometry(blocks, LIGHT, [0, 1, 0], (p) => p);
}

/** A block standing still: a box on the surface at `o`, `u` along it, `n` out of it, across n x u. */
export type Still = Pick<Block, "o" | "u" | "n" | "hu" | "hv" | "h" | "down" | "lat" | "bone" | "tone">;
/**
 * The bunny's gun (third person, chase/tp.ts): cells twice as large, heights to match, at rest. `toGun`: from the mesh's
 * space to the gun's own.
 */
export function stillBlocks(g: THREE.BufferGeometry, toGun: (p: V3, w?: number) => V3): readonly Still[] {
  const Z = g.getAttribute("gunCamo"), blocks = new Blocks();
  const s = surfaceOf(g, () => true, (v) => !!Z && Z.getX(v) > 0.5, toGun);
  coverParts(s, blocks, { side: [0, 1, 0], fwd: [1, 0, 0], sides: ["+s", "-s", "+c", "-c", "-f"], scale: 1.5, cell: CELL * 2, skip: (t, bone) => s.bone[t] !== bone, cap: (d) => (d[1] === "s" ? 0.75 : 0.4) });
  blocks.raise();
  return blocks.all;
}

/** The blocks of a gun in the hands: clear of them and of the gun's own travelling parts. */
export function fpGunBlocks(def: GunDef, glove: GloveStyleId, g: THREE.BufferGeometry): THREE.InstancedBufferGeometry {
  const r = gunRig();
  return gunBlocks(g, { first: r.hands.names.length, loose: [r.part("Aux"), r.part("Sil")], hands: () => handsAtRest(def, glove, g), parts: () => partsSwept(def, glove, g) });
}

/** The blocks of a knife's blade: in the hand (mesh.ts viewmodelGeometry) or `alone` (mesh.ts knifeAloneGeometry). */
export const knifeBlocks = (g: THREE.BufferGeometry, alone = false): THREE.InstancedBufferGeometry => madeOnce(g, () => coverKnife(g, alone));

const SAME = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
function coverKnife(g: THREE.BufferGeometry, alone: boolean): THREE.InstancedBufferGeometry {
  // (A knife alone is built in its own frame already.)
  const r = vmRig(), k = alone ? 0 : r.bone("Knife_Handle") * 12, I = alone ? SAME : r.inv, B = alone ? SAME : r.bind;
  const arms = new Set((["Root34", "Root36"] as const).flatMap((n) => r.subtree(r.bone(n))));
  const FU = g.getAttribute("finishUV"), SI = g.getAttribute("skinIndex");
  const local = (p: V3, w = 1): V3 => [0, 4, 8].map((c) => I[k + c] * p[0] + I[k + c + 1] * p[1] + I[k + c + 2] * p[2] + I[k + c + 3] * w) as V3;
  const blocks = coverBlades(g, (v) => !arms.has(SI.getX(v)) || Math.round(FU.getZ(v)) === 1, local);
  // The light as the hand holds a knife: along the blade from its tip, and onto its broad side.
  return toGeometry(blocks, norm([0.62, 0.45, 0.64]), [1, 0, 0], (p, w) => [0, 4, 8].map((c) => B[k + c] * p[0] + B[k + c + 1] * p[1] + B[k + c + 2] * p[2] + B[k + c + 3] * w) as V3);
}

/** The bunny's knife (third person, chase/tp-blade.ts) by itself, at rest. `toKnife`: from the mesh's space to the knife's own. */
export const stillBladeBlocks = (g: THREE.BufferGeometry, toKnife: (p: V3, w?: number) => V3): readonly Still[] => coverBlades(g, () => true, toKnife).all;

function coverBlades(g: THREE.BufferGeometry, item: (v: number) => boolean, local: (p: V3, w?: number) => V3): Blocks {
  const F: number[] = [], FU = g.getAttribute("finishUV");
  const s = surfaceOf(g, item, (v) => Math.round(FU.getZ(v)) === 1, local, (v) => F.push(FU.getX(v), FU.getY(v), FU.getZ(v), FU.getW(v)));
  const blocks = new Blocks(), by = new Map<number, number[]>(), uv = Float32Array.from(F);
  for (let t = 0; t < s.bone.length; t++) if (s.coat[t]) by.get(s.bone[t])?.push(t) ?? by.set(s.bone[t], [t]);
  for (const [bone, tris] of by) {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const t of tris) for (let c = 0; c < 9; c++) (lo[c % 3] = Math.min(lo[c % 3], s.pos[t * 9 + c])), (hi[c % 3] = Math.max(hi[c % 3], s.pos[t * 9 + c]));
    const [x, y, z] = [0, 1, 2].map((a) => (hi[a] - lo[a]) / 2);
    if (x < 0.22 && y > x * 1.6) coverFlat(s, uv, tris, blocks, bone, 0.72);
    else if (Math.min(x, y) > Math.max(x, y) * 0.6 && z > 2 * Math.max(x, y)) coverRound(s, tris, blocks, bone, 0.75);
    else {
      const only = { ...s, coat: s.coat.map((c, t) => (c && s.bone[t] === bone ? 1 : 0)) };
      coverParts(only, blocks, { side: [1, 0, 0], fwd: [0, 0, 1], sides: ["+s", "-s", "+c", "-c", "+f"], scale: 0.8, skip: () => false, cap: () => 0.5 });
    }
  }
  blocks.raise();
  return blocks;
}

export function surfaceOf(g: THREE.BufferGeometry, item: (v: number) => boolean, coat: (v: number) => boolean, place: (p: V3, w?: number) => V3, each?: (v: number) => void): Surface {
  const P = g.getAttribute("position"), N = g.getAttribute("normal"), SI = g.getAttribute("skinIndex");
  const pos: number[] = [], nrm: number[] = [], bone: number[] = [], on: number[] = [];
  for (let v = 0; v < P.count; v += 3) {
    if (!item(v)) continue;
    const m: V3 = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      pos.push(...place([P.getX(v + c), P.getY(v + c), P.getZ(v + c)]));
      (m[0] += N.getX(v + c)), (m[1] += N.getY(v + c)), (m[2] += N.getZ(v + c));
      each?.(v + c);
    }
    nrm.push(...norm(place(norm(m), 0)));
    bone.push(SI.getX(v));
    on.push(coat(v) ? 1 : 0);
  }
  return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), bone: Uint16Array.from(bone), coat: Uint8Array.from(on) };
}

/** Half the width of the lane under the sights. */
const LANE = 0.18;
/**
 * Room for the sights: along the middle of the gun's top nothing stands up into the line over them (at the most a flat
 * tile), and right beside a sight, on the top or a flank, the blocks stay low, so its post stands free.
 */
export function sightLine(blocks: Blocks, s: Surface, sight: number, loose: readonly number[]): void {
  const posts: V3[] = [];
  for (let t = 0; t < s.bone.length; t++) {
    if (s.coat[t] || loose.includes(s.bone[t])) continue;
    for (let c = 0; c < 9; c += 3) if (s.pos[t * 9 + c + 2] > sight - 0.12 && Math.abs(s.pos[t * 9 + c + 1]) < 0.5) posts.push([s.pos[t * 9 + c], s.pos[t * 9 + c + 1], s.pos[t * 9 + c + 2]]);
  }
  for (const b of blocks.all) {
    const v = cross(b.n, b.u), half = (a: number) => Math.abs(b.u[a]) * b.hu + Math.abs(v[a]) * b.hv;
    const top = b.n[2] > 0.7, high = b.o[2] + half(2);
    if (top ? b.o[2] < sight - 1 : high < sight - 0.3) continue;
    if (top && Math.abs(b.o[1]) - half(1) < LANE) b.cap = Math.min(b.cap, Math.max(0.04, sight - 0.16 - b.o[2]));
    if (posts.some((p) => Math.abs(p[0] - b.o[0]) < half(0) + 0.3 && Math.abs(p[1] - b.o[1]) < half(1) + (top ? 0.3 : 0.45))) b.cap = Math.min(b.cap, top ? Math.max(0.04, sight - 0.3 - b.o[2]) : 0.13);
  }
}

/** The blocks near each of `points`, found through a grid of cells: the way out of the block to it, if it lies over it. */
function over(blocks: readonly Block[], points: Float32Array, margin: number, see: (b: Block, h: number) => void): void {
  const K = 0.5, at = new Map<number, number[]>(), key = (x: number, y: number, z: number) => (Math.floor(x / K) + 512) * 1048576 + (Math.floor(y / K) + 512) * 1024 + Math.floor(z / K) + 512;
  for (let i = 0; i < points.length; i += 3) {
    const k = key(points[i], points[i + 1], points[i + 2]);
    at.get(k)?.push(i) ?? at.set(k, [i]);
  }
  for (const b of blocks) {
    const v = cross(b.n, b.u), c = add(b.o, b.n, 0.2);
    for (let x = -K; x <= K; x += K)
      for (let y = -K; y <= K; y += K)
        for (let z = -K; z <= K; z += K)
          for (const i of at.get(key(c[0] + x, c[1] + y, c[2] + z)) ?? []) {
            const q = add([points[i], points[i + 1], points[i + 2]], b.o, -1);
            if (Math.abs(dot(q, b.u)) < b.hu + margin && Math.abs(dot(q, v)) < b.hv + margin) see(b, dot(q, b.n));
          }
  }
}

/** Lowers every block under a hand, and leaves out the ones it touches. */
function keepClear(blocks: Blocks, hands: Float32Array): void {
  over(blocks.all, hands, 0.05, (b, h) => {
    if (h > -0.3 && h - CLEAR < b.cap) (b.cap = h - CLEAR), (b.touched = true);
  });
  // (What the hand touches keeps a tile flush with the part.)
  blocks.drop((b) => b.cap < -0.16);
  for (const b of blocks.all) b.cap = Math.max(b.cap, 0.01);
}

/** Lowers every block in the way of a part that travels (a slide's rear, a bolt's handle): `points` are where it goes. */
export function keepOut(blocks: Blocks, bone: number, points: Float32Array): void {
  const lo = new Map<Block, number>(), hi = new Map<Block, number>();
  over(blocks.all.filter((b) => b.bone === bone), points, 0.02, (b, h) => {
    if (h < 0) return;
    lo.set(b, Math.min(lo.get(b) ?? 9, h));
    hi.set(b, Math.max(hi.get(b) ?? 0, h));
  });
  // (What stays under a block's lowest tile is hidden inside it.)
  for (const [b, h] of lo) if (hi.get(b)! > 0.1 && h - CLEAR < b.cap) (b.cap = Math.max(0.01, h - CLEAR)), (b.touched = true);
}

// ---------------------------------------------------------------------------------------------
// Drawing

const linear = (hex: number): string => {
  const c = new THREE.Color().setHex(hex);
  return `vec3(${c.r.toFixed(5)}, ${c.g.toFixed(5)}, ${c.b.toFixed(5)})`;
};
const [DARK, LIGHT_TONE, RARE, MID] = CAMO_STYLE["camo-relief"].colors.map(linear);

const VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
attribute vec4 bkO;
attribute vec4 bkU;
attribute vec4 bkN;
attribute vec4 bkH;
attribute vec4 bkA;
attribute vec4 bkB;
uniform float uChT;
uniform float uBkWave;
uniform float uBkTall;
uniform vec3 uBkL;
uniform vec3 uBkS;
uniform vec3 uBkAlong;
#ifdef BK_YIELD
// Hands, a magazine, a shell on the move (clearance.ts Yield), in the viewmodel's space.
uniform vec4 uBkHand[${YIELD_MAX}];
uniform int uBkHands;
#endif
varying vec3 vQ;
varying vec3 vQN;
varying vec3 vWN;
varying vec3 vWP;
varying vec3 vLit;
varying vec3 vWL;
varying vec4 vOwn;
varying vec4 vNear;
varying vec3 vFar;
// The wave: one slow crest along the item every 7 s, 16 units apart, a couple of blocks wide.
float bkWave(float s) {
  float d = (fract(s / 16.0 - uChT / 7.0) - 0.5) * 16.0;
  return exp(-d * d * 0.16) * uBkWave;
}
// A packed neighbour's height now, s its place along the item.
highp float bkHeight(highp float p, float s) {
  if (p < 0.5) return ${NONE.toFixed(1)};
  highp float q = floor(p);
  return (q / 1024.0 - 2.0 + ((p - q) / 1.9 - 0.25) * bkWave(s)) * uBkTall;
}
void main() {
  vec3 u = bkU.xyz, n = bkN.xyz, v = cross(n, u);
  vec2 hs = vec2(bkU.w, bkN.w), pitch = 2.0 * hs + ${GAP.toFixed(3)};
  float s = dot(bkO.xyz, uBkAlong);
  vec2 ds = pitch * vec2(dot(u, uBkAlong), dot(v, uBkAlong));
  float H = bkHeight(bkH.x, s);
  vec3 L = uBkL;
  float lk = dot(uBkL, uBkS);
  if (dot(n, uBkS) * lk < -0.1) L -= 2.0 * lk * uBkS;
  vLit = vec3(dot(L, u), dot(L, v), dot(L, n));
  vec2 sg = vec2(vLit.x < 0.0 ? -1.0 : 1.0, vLit.y < 0.0 ? -1.0 : 1.0);
  bool wide = abs(vLit.x) > abs(vLit.y);
  vNear = vec4(bkHeight(bkA.x, s - ds.x), bkHeight(bkA.y, s + ds.x), bkHeight(bkA.z, s - ds.y), bkHeight(bkA.w, s + ds.y));
  vec2 c2 = wide ? vec2(2.0 * sg.x, 0.0) : vec2(0.0, 2.0 * sg.y), c3 = wide ? vec2(2.0 * sg.x, sg.y) : vec2(sg.x, 2.0 * sg.y);
  vFar = vec3(bkHeight(bkB.x, s + dot(ds, sg)), bkHeight(bkB.y, s + dot(ds, c2)), bkHeight(bkB.z, s + dot(ds, c3)));
#ifdef BK_YIELD
  if (uBkHands > 0) {
    // The block goes down as far as what is over it asks, to flush at the most.
    mat4 bm = getBoneMatrix(bkO.w);
    vec3 po = (bm * vec4(bkO.xyz, 1.0)).xyz, pu = mat3(bm) * u, pv = mat3(bm) * v, pn = mat3(bm) * n;
    float room = H;
    for (int i = 0; i < ${YIELD_MAX}; i++) {
      if (i >= uBkHands) break;
      vec3 d = uBkHand[i].xyz - po;
      vec2 off = max(abs(vec2(dot(d, pu), dot(d, pv))) - hs, 0.0);
      float r2 = uBkHand[i].w * uBkHand[i].w - dot(off, off), z = dot(d, pn);
      if (r2 > 0.0 && z > -uBkHand[i].w) room = min(room, z - sqrt(r2) - ${CLEAR.toFixed(3)});
    }
    H = max(room, min(H, 0.012));
  }
#endif
  float inset = position.z > 1.5 ? ${BEVEL.toFixed(3)} : 0.0;
  vec3 q = vec3(position.xy * (hs - inset), position.z < 0.5 ? -bkH.y : H - (position.z < 1.5 ? ${BEVEL.toFixed(3)} : 0.0));
  if (position.y > 0.0) q.y += bkH.w;
  vQ = q;
  vQN = normal;
  vOwn = vec4(hs, H, bkH.z);
  vec4 p = vec4(bkO.xyz + u * q.x + v * q.y + n * q.z, 1.0);
  vec3 wn = u * normal.x + v * normal.y + n * normal.z;
  mat4 M = modelMatrix;
#ifdef USE_SKINNING
  M = M * (bindMatrixInverse * getBoneMatrix(bkO.w) * bindMatrix);
#endif
  vec4 w = M * p;
  vWP = w.xyz;
  vWN = mat3(M) * wn;
  vWL = mat3(M) * L;
  gl_Position = projectionMatrix * (viewMatrix * w);
}
`;

const FRAG = /* glsl */ `
uniform vec3 uMapLight;
#ifdef BK_FLASH
uniform vec4 uGunFlash;
uniform vec3 uGunFlashPos;
#endif
varying vec3 vQ;
varying vec3 vQN;
varying vec3 vWN;
varying vec3 vWP;
varying vec3 vLit;
varying vec3 vWL;
varying vec4 vOwn;
varying vec4 vNear;
varying vec3 vFar;
// How much the block c cells away, H high, stands in the light of p: 0 or 1, soft over a pixel (w).
float bkBlocked(vec3 p, vec3 l, vec2 c, float H, vec2 pitch, float w) {
  if (H < -1.0) return 0.0;
  vec2 lo = (c - 0.5) * pitch - p.xy, hi = lo + pitch;
  vec2 inv = 1.0 / (l.xy + vec2(l.x < 0.0 ? -1e-3 : 1e-3, l.y < 0.0 ? -1e-3 : 1e-3));
  vec2 a = lo * inv, b = hi * inv, mn = min(a, b), mx = max(a, b);
  float t0 = max(max(mn.x, mn.y), 0.0), t1 = min(mx.x, mx.y);
  return smoothstep(-w, w, min(t1 - t0, (H - p.z) / max(l.z, 0.08) - t0));
}
void main() {
  vec3 n = normalize(vQN), l = normalize(vLit), p = vQ, N = normalize(vWN), V = normalize(cameraPosition - vWP), Lw = normalize(vWL);
  vec2 hs = vOwn.xy, pitch = 2.0 * hs + ${GAP.toFixed(3)}, sg = vec2(l.x < 0.0 ? -1.0 : 1.0, l.y < 0.0 ? -1.0 : 1.0);
  vec3 fw = fwidth(vQ);
  float px = max(fw.x, max(fw.y, fw.z)), w = clamp(px / max(length(l.xy), 0.3), 0.004, 0.2);
  float d = dot(n, l);
  // Light: hard shadows of the blocks toward it.
  float sh = 1.0;
  if (d > 0.0) {
    vec3 q = p + n * 0.004;
    bool wide = abs(l.x) > abs(l.y);
    sh *= 1.0 - bkBlocked(q, l, vec2(sg.x, 0.0), sg.x < 0.0 ? vNear.x : vNear.y, pitch, w);
    sh *= 1.0 - bkBlocked(q, l, vec2(0.0, sg.y), sg.y < 0.0 ? vNear.z : vNear.w, pitch, w);
    sh *= 1.0 - bkBlocked(q, l, sg, vFar.x, pitch, w);
    sh *= 1.0 - bkBlocked(q, l, wide ? vec2(2.0 * sg.x, 0.0) : vec2(0.0, 2.0 * sg.y), vFar.y, pitch, w);
    sh *= 1.0 - bkBlocked(q, l, wide ? vec2(2.0 * sg.x, sg.y) : vec2(sg.x, 2.0 * sg.y), vFar.z, pitch, w);
  }
  // The dark between blocks.
  float ao = 1.0, wall = 1.0 - smoothstep(0.2, 0.5, n.z);
  if (wall > 0.5) {
    float H = abs(n.x) > abs(n.y) ? (n.x < 0.0 ? vNear.x : vNear.y) : (n.y < 0.0 ? vNear.z : vNear.w);
    float open = p.z - max(H, 0.0);
    ao = H < -1.0 ? mix(0.4, 1.0, smoothstep(-0.05, 0.25, p.z)) : mix(0.05, 1.0, smoothstep(-0.02, 0.26, open));
  } else {
    vec4 e = max(vec4(p.x + hs.x, hs.x - p.x, p.y + hs.y, hs.y - p.y), 0.0), up = max(vNear - vOwn.z, 0.0);
    vec4 a = 1.0 - 0.62 * up / (up + e * 1.5 + 0.03);
    ao = a.x * a.y * a.z * a.w;
  }
  bool rare = vOwn.w > 1.5;
  float t = min(vOwn.w, 1.0);
  vec3 tone = rare ? ${RARE} : t < 0.5 ? mix(${DARK} * 2.6, ${MID}, t * 2.0) : mix(${MID}, ${LIGHT_TONE}, t * 2.0 - 1.0);
  bool bevel = n.z > 0.5 && n.z < 0.9;
  vec3 alb = tone * (wall > 0.5 ? 0.7 : 1.0);
  float key = smoothstep(0.0, 0.8, d) * sh;
  vec3 ambient = mix(vec3(0.30, 0.27, 0.26), vec3(0.70, 0.76, 0.88), N.y * 0.5 + 0.5) * 0.36;
  vec3 col = alb * (ambient * ao + key * vec3(1.5, 1.44, 1.33) * mix(0.6, 1.0, ao));
  // A thin bright line where the light catches a block's edge; a low satin on the tops.
  if (bevel) col += (tone * 0.9 + 0.10) * smoothstep(0.35, 0.95, d) * sh;
  float hl = max(dot(N, normalize(Lw + V)), 0.0);
  col += (tone * 0.5 + 0.12) * pow(hl, 36.0) * 0.5 * sh * ao * step(0.0, d);
  col += pow(1.0 - max(dot(N, V), 0.0), 4.0) * 0.07 * ao * vec3(0.8, 0.88, 1.0);
#ifdef BK_FLASH
  if (uGunFlash.a > 0.001) {
    vec3 fd = uGunFlashPos - vWP;
    float fl = length(fd);
    col += uGunFlash.rgb * uGunFlash.a * (0.35 + 0.65 * max(dot(N, fd / max(fl, 1e-3)), 0.0)) * alb * ao * 2.2 / (1.0 + fl * fl / 90.0);
  }
#endif
  gl_FragColor = vec4(col * (vec3(1.0) + uMapLight), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** A uniform worked out when it is uploaded. */
const read = (f: () => number): THREE.IUniform<number> => ({ get value() { return f(); }, set value(_: number) { /* read-only */ } });

/** The blocks of a first-person viewmodel, on its own skeleton. Costs nothing until the design is worn. */
export class BlockShell {
  private mesh: THREE.Mesh | null = null;
  /** The slow wave (dev lab, model sheets: off). Reduced motion and Potato stop it whatever this says, at once. */
  wave = true;
  /** How far the blocks stand out: 1, less while a folding knife's handles close over them (foldedTall). */
  tall = 1;

  /**
   * `skeleton`: null = a model without one. `uniforms`: the viewmodel's own (map light, muzzle light, clock). `of`: whose
   * axes the item has (a knife in the hand's bind space, or alone in its own). `hands`: what the blocks give way to (a
   * gun's in the hands).
   */
  constructor(private root: THREE.Object3D, private skeleton: THREE.Skeleton | null, private uniforms: Record<string, THREE.IUniform>, private of: "gun" | "knife" | "knife alone", private hands: Yield | null = null) {}

  /** Shows these blocks (null: none). */
  dress(g: THREE.InstancedBufferGeometry | null): void {
    if (!g) {
      if (this.mesh) this.mesh.visible = false;
      return;
    }
    if (!this.mesh) {
      const m = (this.mesh = this.skeleton ? new THREE.SkinnedMesh(g, this.material()) : new THREE.Mesh(g, this.material()));
      if (m instanceof THREE.SkinnedMesh) {
        m.bindMode = THREE.DetachedBindMode;
        m.bind(this.skeleton!, new THREE.Matrix4());
        m.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 64);
      }
      m.frustumCulled = false;
      m.name = "blocks";
      this.root.add(m);
    }
    this.mesh.geometry = g;
    this.mesh.visible = true;
  }

  /** One of no size with this shell's program, which is kept: compiled ahead of the first item worn (warmLoadouts). */
  sample(): THREE.Object3D {
    if (!this.mesh) this.dress(noBlocks()), this.dress(null);
    return this.mesh!.clone();
  }

  dispose(): void {
    (this.mesh?.material as THREE.Material | undefined)?.dispose();
  }

  private material(): THREE.ShaderMaterial {
    const u = this.uniforms;
    let light = LIGHT, side: V3 = [0, 1, 0], along: V3 = [1, 0, 0];
    if (this.of !== "gun") {
      const r = vmRig(), alone = this.of === "knife alone", o = alone ? 0 : r.bone("Knife_Handle") * 12, b = alone ? SAME : r.bind, turn = (p: V3): V3 => [0, 4, 8].map((c) => b[o + c] * p[0] + b[o + c + 1] * p[1] + b[o + c + 2] * p[2]) as V3;
      (light = turn(norm([0.62, 0.45, 0.64]))), (side = turn([1, 0, 0])), (along = turn([0, 0, 1]));
    }
    const own = { uBkL: { value: new THREE.Vector3(...light) }, uBkS: { value: new THREE.Vector3(...side) }, uBkAlong: { value: new THREE.Vector3(...along) }, uBkWave: read(() => (this.wave && !chaseStill() ? 1 : 0)), uBkTall: read(() => this.tall), ...(this.hands ? { uBkHand: { value: this.hands.spheres }, uBkHands: read(() => this.hands!.count) } : {}) };
    return new THREE.ShaderMaterial({
      name: "blocks",
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uMapLight: u.uMapLight, uChT: u.uChT, ...(u.uGunFlash ? { uGunFlash: u.uGunFlash, uGunFlashPos: u.uGunFlashPos } : {}), ...own },
      defines: { ...(u.uGunFlash ? { BK_FLASH: 1 } : {}), ...(this.hands ? { BK_YIELD: 1 } : {}) },
    });
  }
}
