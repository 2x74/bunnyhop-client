// The model's own edges, for the design lit along them (RGB: camo.ts "rgb", loadout.ts FINISH_STYLE of the same name). The
// builders' meshes (player/bunny/builder.ts) are quads split into triangles, flat caps and rounded corners. This finds
// the edges a person would draw: where the surface really turns, one line per rounded corner or bevel, never a diagonal,
// and only lines of some length (a small part's outline would be a clutter of light).
//
// The result is one vec4 attribute (`edgeDist`), worked out once per geometry and only when RGB is worn: per vertex, its
// distance (model units) to up to four edges of the quad it belongs to. Distances to a line are linear across a flat
// triangle, so the fragment shader gets the exact distance and draws a strip of any width it likes, antialiased, in the
// same draw call as the gun. EDGE_FAR = no edge there; under LOOSE = how far it is from the loose end of its one line.

import * as THREE from "three";
import type { V3 } from "../../player/bunny/rig";
import { take } from "./prepared";

export const EDGE_FAR = 50;
/** From here down: the way from a line's loose end, below zero (glsl.ts chStrip). Far from zero: past a face's rim distances run a little under it. */
const LOOSE = -64;

export interface EdgeOptions {
  /** Corners and bevels closer than this (model units) count as one, and get one line. */
  merge?: number;
  /** The least turn (degrees) the surface makes at an edge, its merged neighbours included. */
  turn?: number;
  /** Edges in a run shorter than this (model units) are left out. */
  major?: number;
  /** Only edges between points this accepts (vertex numbers). */
  keep?: (vertex: number) => boolean;
  /**
   * A round blade has no edges to light: this many lines of its mesh instead, evenly round it, followed from its foot to
   * its point (they wind where the mesh does). `along`: how far along the blade a vertex is, 0 .. 1.
   */
  lines?: { count: number; along: (vertex: number) => number };
}

const cos = (deg: number) => Math.cos((deg * Math.PI) / 180);

/** An edge between two welded points, the triangles on it, how far the surface turns there, and its line's length if it stays. */
interface Edge { a: number; b: number; f: number[]; turn: number; run: number; on: boolean }
/** Two triangles in a row that share an edge (the diagonal), corners in order p0 p1 p2 p3; or a triangle by itself. */
interface Quad { t: number[]; p: number[]; e: (number | undefined)[] }
interface Found {
  /** The triangles looked at, and their normals. */
  tris: number[];
  N: Float32Array;
  /** The welded points (three numbers each) and which one each vertex is. */
  pts: number[];
  weld: Int32Array;
  edges: Edge[];
  quads: Quad[];
  /** An edge's direction, away from its end `from`. */
  dir: (e: Edge, from: number) => number[];
}

/**
 * Per-vertex edge distances of the triangles `pick` accepts (by their first vertex). Non-indexed geometry in the
 * builders' order (a quad is two triangles in a row). Pure: no DOM, no materials.
 */
export function edgeDistances(g: THREE.BufferGeometry, pick: (vertex: number) => boolean, o: EdgeOptions = {}): Float32Array {
  const major = o.major ?? 1.6, out = new Float32Array(g.getAttribute("position").count * 4).fill(EDGE_FAR), found = findEdges(g, pick, o);
  if (!found) return out;
  const { tris, pts, weld, edges, quads, dir } = found;
  // Every vertex's distance to the lines of its own quad.
  const slot4 = [0, 2, 1, 3], slot3 = [0, 1, 2];
  const lit = (i: number | undefined) => i !== undefined && edges[i].on && edges[i].run >= major;
  // How many lines meet at a point: a line's loose end is rounded off.
  const meet = new Map<number, number>();
  edges.forEach((e, i) => {
    if (lit(i)) for (const p of [e.a, e.b]) meet.set(p, (meet.get(p) ?? 0) + 1);
  });
  for (const q of quads) {
    const slots = q.p.length === 4 ? slot4 : slot3;
    // (Where a quad has one line only: the way from that end goes into the place of the side it ends on, below zero.)
    const one = q.p.length === 4 && q.e.filter(lit).length === 1 ? q.e.findIndex(lit) : -1;
    if (one >= 0)
      for (const [corner, side] of [[one, (one + 3) % 4], [(one + 1) % 4, (one + 1) % 4]]) {
        const p = q.p[corner];
        if (meet.get(p) !== 1) continue;
        const d = dir(edges[q.e[one]!], p);
        for (const ti of q.t)
          for (let c = 0; c < 3; c++) {
            const v = tris[ti] * 3 + c, w = weld[v];
            out[v * 4 + slots[side]] = LOOSE - Math.max(0, (pts[w * 3] - pts[p * 3]) * d[0] + (pts[w * 3 + 1] - pts[p * 3 + 1]) * d[1] + (pts[w * 3 + 2] - pts[p * 3 + 2]) * d[2]);
          }
      }
    q.e.forEach((ei, k) => {
      const e = ei === undefined ? null : edges[ei];
      if (!e || !lit(ei)) return;
      const ax = pts[e.a * 3], ay = pts[e.a * 3 + 1], az = pts[e.a * 3 + 2];
      const [dx, dy, dz] = dir(e, e.a);
      for (const ti of q.t)
        for (let c = 0; c < 3; c++) {
          const v = tris[ti] * 3 + c, w = weld[v];
          const x = pts[w * 3] - ax, y = pts[w * 3 + 1] - ay, z = pts[w * 3 + 2] - az;
          const d = Math.hypot(y * dz - z * dy, z * dx - x * dz, x * dy - y * dx);
          out[v * 4 + slots[k]] = d;
        }
    });
  }
  return out;
}

/** The same edges as lines, those that stand out only (third person, chase/tp.ts): ends, the way out, a vertex on them. */
export function edgeLines(g: THREE.BufferGeometry, pick: (vertex: number) => boolean, o: EdgeOptions = {}): { a: V3; b: V3; n: V3; vertex: number }[] {
  const major = o.major ?? 1.6, found = findEdges(g, pick, o);
  if (!found) return [];
  const { tris, N, pts, weld, edges } = found, at = (p: number): V3 => [pts[p * 3], pts[p * 3 + 1], pts[p * 3 + 2]];
  return edges.flatMap((e) => {
    if (!e.on || e.run < major) return [];
    const [f, k] = [e.f[0], e.f[e.f.length - 1]], a = at(e.a), b = at(e.b);
    // The other face falls away from the first one's plane: a corner, not a groove.
    const lone = [0, 1, 2].map((c) => weld[tris[k] * 3 + c]).find((p) => p !== e.a && p !== e.b);
    const over = f === k || lone === undefined ? -1 : [0, 1, 2].reduce((s, c) => s + N[f * 3 + c] * (pts[lone * 3 + c] - a[c]), 0);
    if (over > 1e-3) return [];
    const n: V3 = [N[f * 3] + N[k * 3], N[f * 3 + 1] + N[k * 3 + 1], N[f * 3 + 2] + N[k * 3 + 2]], l = Math.hypot(...n);
    return l < 0.05 ? [] : [{ a, b, n: [n[0] / l, n[1] / l, n[2] / l] as V3, vertex: tris[f] * 3 }];
  });
}

function findEdges(g: THREE.BufferGeometry, pick: (vertex: number) => boolean, o: EdgeOptions): Found | null {
  const merge = o.merge ?? 0.17, turn = o.turn ?? 24;
  const P = g.getAttribute("position").array as Float32Array;
  const nv = P.length / 3, nt = Math.floor(nv / 3);
  const tris: number[] = [];
  for (let t = 0; t < nt; t++) if (pick(t * 3)) tris.push(t);
  if (!tris.length) return null;

  // Weld: vertices at one place are one point.
  const weld = new Int32Array(nv).fill(-1);
  const at = new Map<string, number>();
  const pts: number[] = [], from: number[] = [];
  const key = (v: number) => `${Math.round(P[v * 3] * 2000)},${Math.round(P[v * 3 + 1] * 2000)},${Math.round(P[v * 3 + 2] * 2000)}`;
  for (const t of tris)
    for (let k = 0; k < 3; k++) {
      const v = t * 3 + k, s = key(v);
      let id = at.get(s);
      if (id === undefined) at.set(s, (id = pts.length / 3)), from.push(v), pts.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
      weld[v] = id;
    }
  const np = pts.length / 3;

  // Face normals, and the triangles on either side of every edge.
  const N = new Float32Array(tris.length * 3);
  const edges: Edge[] = [];
  const byEnds = new Map<number, number>();
  const edgeId = (a: number, b: number) => byEnds.get(a < b ? a * np + b : b * np + a);
  tris.forEach((t, i) => {
    const o3 = t * 9;
    const ux = P[o3 + 3] - P[o3], uy = P[o3 + 4] - P[o3 + 1], uz = P[o3 + 5] - P[o3 + 2];
    const vx = P[o3 + 6] - P[o3], vy = P[o3 + 7] - P[o3 + 1], vz = P[o3 + 8] - P[o3 + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    (nx /= l), (ny /= l), (nz /= l);
    N.set([nx, ny, nz], i * 3);
    for (let k = 0; k < 3; k++) {
      const a = weld[t * 3 + k], b = weld[t * 3 + ((k + 1) % 3)];
      if (a === b) continue;
      const ek = a < b ? a * np + b : b * np + a;
      let e = byEnds.get(ek);
      if (e === undefined) byEnds.set(ek, (e = edges.length)), edges.push({ a: Math.min(a, b), b: Math.max(a, b), f: [], turn: 0, run: 0, on: false });
      edges[e].f.push(i);
    }
  });
  for (const e of edges) {
    // An open edge (the surface ends there) is an edge; one more than two faces share is a joint.
    if (e.f.length === 1) e.turn = 90;
    else {
      let least = 1;
      for (let i = 1; i < e.f.length; i++) {
        const a = e.f[0] * 3, b = e.f[i] * 3;
        least = Math.min(least, N[a] * N[b] + N[a + 1] * N[b + 1] + N[a + 2] * N[b + 2]);
      }
      e.turn = (Math.acos(Math.max(-1, Math.min(1, least))) * 180) / Math.PI;
    }
  }

  const quads: Quad[] = [];
  for (let i = 0; i < tris.length; i++) {
    const A = [0, 1, 2].map((k) => weld[tris[i] * 3 + k]);
    if (i + 1 < tris.length && tris[i + 1] === tris[i] + 1) {
      const B = [0, 1, 2].map((k) => weld[tris[i + 1] * 3 + k]);
      const shared = A.filter((p) => B.includes(p)), lone = A.find((p) => !B.includes(p)), other = B.find((p) => !A.includes(p));
      if (shared.length === 2 && lone !== undefined && other !== undefined) {
        const p = [shared[0], lone, shared[1], other];
        quads.push({ t: [i, i + 1], p, e: p.map((x, k) => edgeId(x, p[(k + 1) % 4])) });
        // The diagonal of a quad is never an edge, however the quad is bent.
        const d = edgeId(shared[0], shared[1]);
        if (d !== undefined) edges[d].turn = 0;
        i++;
        continue;
      }
    }
    quads.push({ t: [i], p: A, e: A.map((x, k) => edgeId(x, A[(k + 1) % 3])) });
  }

  // Across a quad from each edge: the opposite one, and how far.
  const across: [number, number][][] = edges.map(() => []);
  const mid = (e: Edge, k: number) => (pts[e.a * 3 + k] + pts[e.b * 3 + k]) / 2;
  for (const q of quads) {
    if (q.p.length !== 4) continue;
    for (const [i, j] of [[0, 2], [1, 3]]) {
      const a = q.e[i], b = q.e[j];
      if (a === undefined || b === undefined || a === b) continue;
      const A = edges[a], B = edges[b];
      const d = Math.hypot(mid(A, 0) - mid(B, 0), mid(A, 1) - mid(B, 1), mid(A, 2) - mid(B, 2));
      across[a].push([b, d]);
      across[b].push([a, d]);
    }
  }
  // A rounded corner is several small turns side by side: added up, and only the sharpest of them (its middle) is kept.
  edges.forEach((e, i) => {
    if (o.lines || e.turn < 4 || (o.keep && !(o.keep(from[e.a]) && o.keep(from[e.b])))) return;
    let sum = e.turn, best = true;
    const seen = new Set([i]);
    const walk = (j: number, left: number, depth: number) => {
      for (const [n, d] of across[j]) {
        if (seen.has(n) || d > left || depth > 6) continue;
        seen.add(n);
        const near = edges[n];
        sum += near.turn;
        if (near.turn > e.turn + 0.5 || (Math.abs(near.turn - e.turn) <= 0.5 && n < i)) best = false;
        walk(n, left - d, depth + 1);
      }
    };
    walk(i, merge, 0);
    e.on = best && sum >= turn;
  });

  if (o.lines) {
    const u = from.map(o.lines.along), up: [number, number][] = [];
    // From each point the way on toward the tip: a side of a quad (never its diagonal), the one that climbs most.
    for (const q of quads)
      for (const i of q.e) {
        const e = i === undefined ? null : edges[i];
        if (!e || e.a === e.b || (q.p.length === 4 ? false : e.f.length > 2)) continue;
        const [a, b] = u[e.a] < u[e.b] ? [e.a, e.b] : [e.b, e.a], climb = u[b] - u[a];
        if (climb > 1e-3 && (!up[a] || climb > u[edges[up[a][0]].a === a ? edges[up[a][0]].b : edges[up[a][0]].a] - u[a] + 1e-4)) up[a] = [i!, b];
      }
    // The foot's ring, in order round its middle.
    const low = Math.min(...u), foot = u.flatMap((x, i) => (x < low + 0.004 && up[i] ? [i] : [])), c = [0, 1, 2].map((k) => foot.reduce((m, i) => m + pts[i * 3 + k], 0) / (foot.length || 1));
    const tip = u.indexOf(Math.max(...u)), ax = [0, 1, 2].map((k) => pts[tip * 3 + k] - c[k]), first = foot.length ? [0, 1, 2].map((k) => pts[foot[0] * 3 + k] - c[k]) : [1, 0, 0];
    const side = [ax[1] * first[2] - ax[2] * first[1], ax[2] * first[0] - ax[0] * first[2], ax[0] * first[1] - ax[1] * first[0]], sl = Math.hypot(...side) || 1, fl = Math.hypot(...first) || 1;
    const angle = (i: number) => Math.atan2([0, 1, 2].reduce((m, k) => m + ((pts[i * 3 + k] - c[k]) * side[k]) / sl, 0), [0, 1, 2].reduce((m, k) => m + ((pts[i * 3 + k] - c[k]) * first[k]) / fl, 0));
    foot.sort((a, b) => angle(a) - angle(b));
    for (let n = 0; n < o.lines.count && foot.length; n++)
      for (let p = foot[Math.round((n * foot.length) / o.lines.count) % foot.length], go = 0; up[p] && go < 400; go++) {
        edges[up[p][0]].on = true;
        p = up[p][1];
      }
  }

  // Runs: edges that carry on into each other (within 40 degrees) are one line; its length says whether it stays.
  const ends = new Map<number, number[]>();
  edges.forEach((e, i) => {
    if (!e.on) return;
    for (const p of [e.a, e.b]) {
      const l = ends.get(p);
      if (l) l.push(i);
      else ends.set(p, [i]);
    }
  });
  const root = edges.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  const dir = (e: Edge, from: number) => {
    const to = e.a === from ? e.b : e.a;
    const x = pts[to * 3] - pts[from * 3], y = pts[to * 3 + 1] - pts[from * 3 + 1], z = pts[to * 3 + 2] - pts[from * 3 + 2], l = Math.hypot(x, y, z) || 1;
    return [x / l, y / l, z / l];
  };
  const straight = -cos(40);
  for (const [p, l] of ends)
    for (let i = 0; i < l.length; i++)
      for (let j = i + 1; j < l.length; j++) {
        const a = dir(edges[l[i]], p), b = dir(edges[l[j]], p);
        if (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < straight) root[find(l[i])] = find(l[j]);
      }
  const length = new Map<number, number>();
  edges.forEach((e, i) => {
    if (!e.on) return;
    const r = find(i);
    length.set(r, (length.get(r) ?? 0) + Math.hypot(pts[e.a * 3] - pts[e.b * 3], pts[e.a * 3 + 1] - pts[e.b * 3 + 1], pts[e.a * 3 + 2] - pts[e.b * 3 + 2]));
  });
  edges.forEach((e, i) => (e.run = e.on ? length.get(find(i))! : 0));
  return { tris, N, pts, weld, edges, quads, dir };
}

/** Adds `edgeDist` to a gun (its camo-tagged parts), once. Any other program ignores the attribute. */
export function ensureGunEdges(g: THREE.BufferGeometry, scale = 1): void {
  const Z = g.getAttribute("gunCamo");
  if (!Z || g.index || g.getAttribute("edgeDist")) return;
  add(g, () => {
    const out = edgeDistances(g, (v) => Z.getX(v) > 0.5, { merge: 0.17 * scale, major: 1.6 * scale });
    roundGrooves(g, (v) => Z.getX(v) > 0.5 && Z.getY(v) < 0.72, out);
    return out;
  });
}

/** Adds `edgeDist` to a knife (its blade), once. */
export function ensureBladeEdges(g: THREE.BufferGeometry, scale = 1): void {
  const F = g.getAttribute("finishUV");
  if (!F || g.index || g.getAttribute("edgeDist")) return;
  add(g, () => {
    const pick = (v: number) => Math.abs(F.getZ(v) - 1) < 0.5;
    if (isRound(g, pick)) return edgeDistances(g, pick, { major: 0, lines: { count: 4, along: (v) => F.getX(v) } });
    // (Both rims of a thin blade keep their line, down to the hair between them at its edge: merged like a gun's corners,
    // one would cancel the other and the light jump from side to side.)
    return edgeDistances(g, pick, {
      merge: 0.012 * scale,
      turn: 20,
      major: 0.9 * scale,
      // The outline only: a groove or a spine line lit as well would fill a narrow blade with light.
      keep: (v) => Math.abs(F.getY(v)) > 0.82 || F.getX(v) > 0.86 || F.getX(v) < 0.02,
    });
  });
}

/** A carrot, a cane, a mallet's head: round all along, no blade. From the coated faces alone. */
export function isRound(g: THREE.BufferGeometry, pick: (v: number) => boolean): boolean {
  const P = g.getAttribute("position"), F = g.getAttribute("finishUV"), pts: number[][] = [], foot = [0, 0, 0, 0], tip = [0, 0, 0, 0];
  for (let v = 0; v < P.count; v++) {
    if (!pick(v)) continue;
    const p = [P.getX(v), P.getY(v), P.getZ(v)], u = F.getX(v), to = u < 0.2 ? foot : u > 0.8 ? tip : null;
    pts.push([...p, u]);
    if (to) (to[0] += p[0]), (to[1] += p[1]), (to[2] += p[2]), to[3]++;
  }
  if (!foot[3] || !tip[3]) return false;
  const c = foot.slice(0, 3).map((x) => x / foot[3]), d = tip.slice(0, 3).map((x, k) => x / tip[3] - c[k]), l = Math.hypot(...d) || 1, a = d.map((x) => x / l);
  let lo = 1e9, hi = -1e9, near = 1e9, far = 0;
  for (const p of pts) {
    const q = [0, 1, 2].map((k) => p[k] - c[k]), s = q[0] * a[0] + q[1] * a[1] + q[2] * a[2], out = Math.sqrt(Math.max(0, q[0] ** 2 + q[1] ** 2 + q[2] ** 2 - s * s));
    (lo = Math.min(lo, s)), (hi = Math.max(hi, s));
    // Its lower half, without what closes its foot: how near its line the surface comes, and how far from it.
    if (p[3] > 0.06 && p[3] < 0.3) (near = Math.min(near, out)), (far = Math.max(far, out));
  }
  return near > far * 0.5 && far < (hi - lo) / 4;
}

/**
 * A drawn groove (shapes.ts groove: a thin dark bar a gun wears, lit as a whole) ends round: it knows how far each point
 * is from its two ends and from its two sides (glsl.ts chBar).
 */
function roundGrooves(g: THREE.BufferGeometry, pick: (vertex: number) => boolean, out: Float32Array): void {
  const P = g.getAttribute("position"), up: number[] = [], at = new Map<string, number>(), vs: number[] = [], id: number[] = [];
  const root = (i: number): number => (up[i] === i ? i : (up[i] = root(up[i])));
  for (let v = 0; v < P.count; v += 3) {
    if (!pick(v)) continue;
    let first = -1;
    for (let c = 0; c < 3; c++) {
      const k = [P.getX(v + c), P.getY(v + c), P.getZ(v + c)].map((x) => Math.round(x * 2000)).join();
      let i = at.get(k);
      if (i === undefined) at.set(k, (i = up.length)), up.push(i);
      if (first < 0) first = i;
      else up[root(i)] = root(first);
      vs.push(v + c), id.push(i);
    }
  }
  const bars = new Map<number, number[]>();
  vs.forEach((v, n) => {
    const r = root(id[n]);
    bars.get(r)?.push(v) ?? bars.set(r, [v]);
  });
  for (const bar of bars.values()) {
    const get = (v: number, c: number) => P.getComponent(v, c), box = [0, 1, 2].map((c) => ({ c, lo: Math.min(...bar.map((v) => get(v, c))), hi: Math.max(...bar.map((v) => get(v, c))) }));
    const [long, high] = box.sort((a, b) => b.hi - b.lo - (a.hi - a.lo));
    if (long.hi - long.lo < 8 * (high.hi - high.lo)) continue;
    for (const v of bar) out.set([LOOSE - (get(v, long.c) - long.lo), LOOSE - (long.hi - get(v, long.c)), get(v, high.c) - high.lo, high.hi - get(v, high.c)], v * 4);
  }
}

/**
 * The attribute holds EDGE_FAR less the distance, and glsl.ts turns it back: a mesh without it then reads about zero,
 * which is "no edge near", and the material sets no default value. (A default is the graphics context's own state, one per
 * attribute place for all programs: fifty in it gave every bunny without a finish of its own, drawn with another program,
 * a gold body as soon as a player with RGB was in the room.)
 */
function add(g: THREE.BufferGeometry, make: () => Float32Array): void {
  const near = () => make().map((d) => EDGE_FAR - d);
  g.setAttribute("edgeDist", new THREE.BufferAttribute((take(g, "edges") as Float32Array | undefined) ?? near(), 4));
}
/** The distances back out of the attribute. */
export const edgeDistancesOf = (g: THREE.BufferGeometry): Float32Array => (g.getAttribute("edgeDist").array as Float32Array).map((n) => EDGE_FAR - n);
