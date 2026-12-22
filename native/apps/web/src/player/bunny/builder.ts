// Skinned-surface builder for the bunny (mesh.ts): smooth-shaded lofts through rings of points, flat caps, up to four
// bone weights per vertex, a paint per face. Emits one non-indexed BufferGeometry with the attributes the player
// materials read (player/materials.ts):
//   partColor vec3   fixed colour (linear), used when accent == 0
//   accent    float  -1 = spinning propeller (partColor), 0 = partColor, 1 = style accent, 2 = accent + glow, 3 + k = colourway palette slot k,
//                    -2 capybara body, -3 eyes, -4 mouth; -5 maxwell body, -6 eyes, -7 mouth, -8 tail; -9 ponytail
//                    (partColor, movement reactions);
//                    12..15 hat crystal (player/hat-fx.ts: partColor, moving / lit), >= 16 glove faces
//   skinIndex / skinWeight (4 influences)
//   finishUV  vec4   only when a section set `finish` (knife blades, viewmodel/knives/): x along the blade 0 (guard)
//                    .. 1 (tip), y across it -1..1, z part id (viewmodel/knives/types.ts PART: 0 none, 1 blade, 2 guard,
//                    3 grip, 4 glove shell, 5 cuff) plus a fraction (< 0.5, so the part still rounds the same): knife
//                    parts Paint.mat / 16 (hardware material, viewmodel/finishes/detail.ts KMAT), glove shells 0.45 *
//                    knuckle crease (gloves/glsl.ts); w edge / tip weight 0..1 (wear mask). (0, 0, 0, 0) elsewhere.
//                    Garments (player/fabric.ts: hoodie, sleeves, joggers, shoes, visor, face) write z >= 8 per grid
//                    point through surface()'s `fin` option instead.
//   gunCamo   vec3   only on geometry with gun paints tagged for camo (viewmodel/guns/camo-zones.ts GunPaint.camo):
//                    x zone (1 upper, 2 lower, 3 magazine) plus the bright chamfer's strength (< 0.5), y the paint's
//                    shade of the camo, z the baked AO multiplier (guns/ao.ts). (0, 1, 1) on every other vertex.

import * as THREE from "three";
import type { V3 } from "./rig";

/** Weights: [bone, weight] pairs (normalised and truncated to the 4 largest on emit). */
export type Wt = [number, number][];
/** Paint: accent code (see header) and a fixed colour for code 0. */
/**
 * Paint: accent code (see header) and a fixed colour for code 0. `mat`: a knife hardware material
 * (viewmodel/finishes/detail.ts KMAT, 1..6), added to finishUV.z as mat / 16 on sections that write finishUV.
 */
export type Paint = { code: number; color?: number; mat?: number; camo?: CamoTag };
/** A gun paint's camo tag (viewmodel/guns/camo-zones.ts): its zone, the shade of the camo it takes, its chamfer. */
export type CamoTag = { zone: 1 | 2 | 3; shade: number; edge: number };
/** A finishUV value (see header). */
export type Fin = readonly [number, number, number, number];

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Blend between bone a (t = 0) and b (t = 1). */
export const blend = (a: number, b: number, t: number): Wt => (t <= 0.001 ? [[a, 1]] : t >= 0.999 ? [[b, 1]] : [[a, 1 - t], [b, t]]);

/** Piecewise-linear "hat" weights over control points [value, bone] (sorted by value). */
export function hat(x: number, ctl: [number, number][]): Wt {
  if (x <= ctl[0][0]) return [[ctl[0][1], 1]];
  for (let i = 0; i + 1 < ctl.length; i++) {
    const [x0, b0] = ctl[i];
    const [x1, b1] = ctl[i + 1];
    if (x <= x1) return blend(b0, b1, (x - x0) / (x1 - x0));
  }
  return [[ctl[ctl.length - 1][1], 1]];
}

/** Mixes weight sets: sum of w_i * set_i. */
export function mixW(...sets: [Wt, number][]): Wt {
  const m = new Map<number, number>();
  for (const [s, k] of sets) if (k > 0) for (const [b, w] of s) m.set(b, (m.get(b) ?? 0) + w * k);
  return [...m];
}

/** Orthonormal frame around a direction: [t, u, v] with u closest to `ref`. */
export function frame(t: V3, ref: V3): [V3, V3, V3] {
  t = norm(t);
  let u = sub(ref, scale(t, dot(ref, t)));
  if (len(u) < 1e-4) u = sub([0, 0, 1], scale(t, t[2]));
  u = norm(u);
  return [t, u, cross(t, u)];
}

/** Ring of n points around c in the plane (u, v): superellipse |x/ru|^e + |y/rv|^e = 1. */
export function ring(c: V3, u: V3, v: V3, ru: number, rv: number, n: number, e = 2, phase = 0): V3[] {
  const out: V3[] = [];
  for (let k = 0; k < n; k++) {
    const a = phase + (k / n) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const x = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / e) * ru;
    const y = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / e) * rv;
    out.push(add(c, add(scale(u, x), scale(v, y))));
  }
  return out;
}

/** Catmull-Rom through samples ys at uniform spacing, evaluated at fractional index f. */
export function cr(ys: number[], f: number): number {
  const i = clamp(Math.floor(f), 0, ys.length - 2);
  const t = f - i;
  const p0 = ys[Math.max(0, i - 1)], p1 = ys[i], p2 = ys[i + 1], p3 = ys[Math.min(ys.length - 1, i + 2)];
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
}

export class Builder {
  private P: number[] = [];
  private N: number[] = [];
  private C: number[] = [];
  private A: number[] = [];
  private SI: number[] = [];
  private SW: number[] = [];
  private F: number[] = [];
  private hasF = false;
  /** gunCamo (see the header), created at the first camo-tagged vertex and backfilled. */
  private Z: number[] | null = null;
  private col = new THREE.Color();
  /** finishUV for the vertices emitted while set (from the bind-pose position; see the header). null = zeros. */
  finish: ((p: V3) => readonly [number, number, number, number]) | null = null;
  /**
   * Multiplies partColor of the vertices emitted while set (from the bind-pose position). Glove faces don't use
   * partColor for their colour, so the glove builders bake a soft occlusion into it (gloves/fp.ts emit, gloves/glsl.ts).
   */
  tint: ((p: V3) => number) | null = null;
  /**
   * Replaces partColor.g of the vertices emitted while set (from the bind-pose position): hair faces keep their share of
   * the highlight colour there (wigs.ts hair()), and a value per vertex, not per face, gives a streak a soft edge.
   */
  green: ((p: V3) => number) | null = null;

  private vert(p: V3, n: V3, paint: Paint, w: Wt, fe?: Fin): void {
    this.P.push(p[0], p[1], p[2]);
    this.N.push(n[0], n[1], n[2]);
    this.col.set(paint.color ?? 0xffffff);
    const t = this.tint ? this.tint(p) : 1;
    this.C.push(this.col.r * t, this.green ? Math.max(0, Math.min(1, this.green(p))) : this.col.g * t, this.col.b * t);
    this.A.push(paint.code);
    if (paint.camo || this.Z) {
      if (!this.Z) {
        this.Z = [];
        for (let i = 0; i < this.A.length - 1; i++) this.Z.push(0, 1, 1);
      }
      const t = paint.camo;
      if (t) this.Z.push(t.zone + Math.min(0.45, t.edge), t.shade, 1);
      else this.Z.push(0, 1, 1);
    }
    if (fe || this.finish) {
      const f = fe ?? this.finish!(p);
      this.F.push(f[0], f[1], f[2] + (paint.mat ? paint.mat / 16 : 0), f[3]);
      this.hasF = true;
    } else this.F.push(0, 0, 0, 0);
    const ws = w.filter(([, x]) => x > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = ws.reduce((s, [, x]) => s + x, 0) || 1;
    for (let k = 0; k < 4; k++) {
      this.SI.push(ws[k] ? ws[k][0] : 0);
      this.SW.push(ws[k] ? ws[k][1] / sum : 0);
    }
  }

  /** One triangle; fa / fb / fc: explicit finishUV values (else `finish`, else zeros). */
  tri(a: V3, b: V3, c: V3, na: V3, nb: V3, nc: V3, paint: Paint, wa: Wt, wb: Wt, wc: Wt, fa?: Fin, fb?: Fin, fc?: Fin): void {
    const fn = cross(sub(b, a), sub(c, a));
    if (len(fn) < 1e-7) return;
    // Wind counter-clockwise as seen from the side the (averaged) normal points to.
    if (dot(fn, add(add(na, nb), nc)) < 0) {
      [b, c] = [c, b];
      [nb, nc] = [nc, nb];
      [wb, wc] = [wc, wb];
      [fb, fc] = [fc, fb];
    }
    this.vert(a, na, paint, wa, fa);
    this.vert(b, nb, paint, wb, fb);
    this.vert(c, nc, paint, wc, fc);
  }

  /**
   * Smooth surface through rows of points (rows[i][k]); columns wrap when `closed`. Normals are the grid's central
   * differences, oriented away from each row's centroid (or along `out(i, k)` when given). paint / weights per face /
   * vertex. Optional flat caps at the first / last row. `fin`: a finishUV value per grid point and face (garments,
   * player/fabric.ts): (i, k) the point, (fi, fk) the quad it is emitted for, so a material can change from one row of
   * quads to the next (like paint) with no blend across the row between. On a closed surface the quads that wrap round
   * ask for column K (= column 0's point, one turn on), so a coordinate running round the ring keeps counting instead
   * of jumping back. Caps: the rim's values (centre: column 0's), as the first / last row of quads.
   */
  surface(
    rows: V3[][],
    o: {
      closed?: boolean;
      paint: (i: number, k: number) => Paint;
      weight: (p: V3, i: number, k: number) => Wt;
      capStart?: Paint | null;
      capEnd?: Paint | null;
      out?: (i: number, k: number) => V3;
      flat?: boolean;
      fin?: (i: number, k: number, fi: number, fk: number) => Fin;
    },
  ): void {
    const R = rows.length;
    const K = rows[0].length;
    const closed = o.closed ?? true;
    const cen = rows.map((r) => scale(r.reduce((s, p) => add(s, p), [0, 0, 0] as V3), 1 / r.length));
    const W = rows.map((r, i) => r.map((p, k) => o.weight(p, i, k)));
    const N: V3[][] = rows.map((r, i) =>
      r.map((p, k) => {
        const kp = closed ? (k + 1) % K : Math.min(K - 1, k + 1);
        const km = closed ? (k - 1 + K) % K : Math.max(0, k - 1);
        const ip = Math.min(R - 1, i + 1);
        const im = Math.max(0, i - 1);
        let n = cross(sub(r[kp], r[km]), sub(rows[ip][k], rows[im][k]));
        const ref = o.out ? o.out(i, k) : sub(p, cen[i]);
        if (len(n) < 1e-6) n = ref; // poles
        if (dot(n, ref) < 0) n = scale(n, -1);
        return norm(n);
      }),
    );
    const kmax = closed ? K : K - 1;
    const F = o.fin;
    for (let i = 0; i + 1 < R; i++) {
      for (let k = 0; k < kmax; k++) {
        const k1 = (k + 1) % K;
        const a = rows[i][k], b = rows[i][k1], c = rows[i + 1][k1], d = rows[i + 1][k];
        let na = N[i][k], nb = N[i][k1], nc = N[i + 1][k1], nd = N[i + 1][k];
        if (o.flat) {
          let fn = norm(cross(sub(c, a), sub(d, b)));
          if (dot(fn, add(add(na, nb), add(nc, nd))) < 0) fn = scale(fn, -1);
          na = nb = nc = nd = fn;
        }
        const p = o.paint(i, k);
        if (F) {
          const fa = F(i, k, i, k), fb = F(i, k + 1, i, k), fc = F(i + 1, k + 1, i, k), fd = F(i + 1, k, i, k);
          this.tri(a, b, c, na, nb, nc, p, W[i][k], W[i][k1], W[i + 1][k1], fa, fb, fc);
          this.tri(a, c, d, na, nc, nd, p, W[i][k], W[i + 1][k1], W[i + 1][k], fa, fc, fd);
        } else {
          this.tri(a, b, c, na, nb, nc, p, W[i][k], W[i][k1], W[i + 1][k1]);
          this.tri(a, c, d, na, nc, nd, p, W[i][k], W[i + 1][k1], W[i + 1][k]);
        }
      }
    }
    const cap = (i: number, j: number, paint: Paint) => {
      const c = cen[i];
      const n = norm(sub(cen[i], cen[j]));
      const wc = o.weight(c, i, 0);
      const fi = Math.min(i, R - 2);
      for (let k = 0; k < K; k++) {
        const k1 = (k + 1) % K;
        if (!closed && k1 === 0) break;
        if (F) this.tri(c, rows[i][k], rows[i][k1], n, n, n, paint, wc, W[i][k], W[i][k1], F(i, 0, fi, k), F(i, k, fi, k), F(i, k + 1, fi, k));
        else this.tri(c, rows[i][k], rows[i][k1], n, n, n, paint, wc, W[i][k], W[i][k1]);
      }
    };
    if (o.capStart) cap(0, 1, o.capStart);
    if (o.capEnd) cap(R - 1, R - 2, o.capEnd);
  }

  /** Ellipsoid as a surface around `axis` (rows from +axis pole to -axis pole), polar angles aMin..aMax. */
  ellipsoidRows(c: V3, r: V3, axis: V3, uRef: V3, seg: number, rows: number, aMin = 0, aMax = Math.PI): V3[][] {
    const [t, u, v] = frame(axis, uRef);
    const out: V3[][] = [];
    for (let i = 0; i <= rows; i++) {
      const a = aMin + ((aMax - aMin) * i) / rows;
      const row: V3[] = [];
      for (let k = 0; k < seg; k++) {
        const th = (k / seg) * Math.PI * 2;
        const d = add(add(scale(t, Math.cos(a)), scale(u, Math.sin(a) * Math.cos(th))), scale(v, Math.sin(a) * Math.sin(th)));
        row.push([c[0] + d[0] * r[0], c[1] + d[1] * r[1], c[2] + d[2] * r[2]]);
      }
      out.push(row);
    }
    return out;
  }

  /** Tube along an open polyline (rings perpendicular to the path, closed ends). */
  tube(path: V3[], radius: number | ((i: number) => number), sides: number, ref: V3, paint: (i: number) => Paint, weight: (p: V3, i: number) => Wt, caps = true, fin?: (i: number, k: number, fi: number, fk: number) => Fin): void {
    const rows = path.map((p, i) => {
      const d = norm(sub(path[Math.min(path.length - 1, i + 1)], path[Math.max(0, i - 1)]));
      const [, u, v] = frame(d, ref);
      const r = typeof radius === "number" ? radius : radius(i);
      return ring(p, u, v, r, r, sides);
    });
    this.surface(rows, { paint: (i) => paint(i), weight: (p, i) => weight(p, i), capStart: caps ? paint(0) : null, capEnd: caps ? paint(path.length - 2) : null, fin });
  }

  /** Uniformly resize a newly emitted section around a bind-space anchor. */
  scaleSection(firstVertex: number, origin: V3, factor: number): void {
    for (let i = firstVertex * 3; i < this.P.length; i += 3)
      for (let k = 0; k < 3; k++) this.P[i + k] = origin[k] + (this.P[i + k] - origin[k]) * factor;
    // Uniform positive scaling preserves normals and bone weights.
  }

  /** Moves what was emitted from `firstVertex` on: `at` for the points, `dir` (a turn, no scale) for the normals. */
  moveSection(firstVertex: number, at: (p: V3) => V3, dir: (n: V3) => V3): void {
    for (let i = firstVertex * 3; i < this.P.length; i += 3) {
      const p = at([this.P[i], this.P[i + 1], this.P[i + 2]]), n = dir([this.N[i], this.N[i + 1], this.N[i + 2]]);
      for (let k = 0; k < 3; k++) (this.P[i + k] = p[k]), (this.N[i + k] = n[k]);
    }
  }

  get vertexCount(): number {
    return this.P.length / 3;
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute("partColor", new THREE.Float32BufferAttribute(this.C, 3));
    g.setAttribute("accent", new THREE.Float32BufferAttribute(this.A, 1));
    // Floats, not integers: ANGLE on D3D11 (every Windows browser) links a vertex shader for float attributes and compiles
    // it again, inside the first draw and on the GPU's one thread, when an attribute is an integer read as a float. The
    // 0.3-10 s freezes players had when a ghost, bunny or knife first showed fit that. Bone numbers are
    // small, so a float holds them exactly. (test/skin-attributes.test.ts keeps every skinned geometry this way.)
    g.setAttribute("skinIndex", new THREE.Float32BufferAttribute(this.SI, 4));
    g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(this.SW, 4));
    if (this.hasF) g.setAttribute("finishUV", new THREE.Float32BufferAttribute(this.F, 4));
    if (this.Z) g.setAttribute("gunCamo", new THREE.Float32BufferAttribute(this.Z, 3));
    g.computeBoundingBox();
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 38), 56);
    return g;
  }
}

/**
 * The same triangles drawn from shared vertices: a non-indexed geometry (Builder.geometry) indexed, merging only
 * vertices whose every attribute is bit-equal (each value's bytes, so -0 and 0 stay apart). Triangle i is still made of
 * the same three vertex values in the same order (index[3i..3i+2]), so it rasterizes the same, provoking vertex
 * included; the vertex shader runs once per distinct vertex instead of three times a triangle (a bunny body: 33.9k ->
 * 7.4k). Vertices keep the order of their first use. Bounds are kept (the same points). Anything that reads vertex i as
 * corner i % 3 of triangle i / 3 reads index.getX(i) instead (model.ts bodyPoints, glow-geometry.ts shellGeometry).
 * In place: the same geometry object comes back, its attributes replaced. (A new BufferGeometry would take a uuid, four
 * Math.random() calls, and shift every seeded random after it: the replay exporter seeds Math.random so an export is
 * the same every time, and the bunnies' animation phases come from it.) Left as it is when it is indexed already or has
 * interleaved / morph attributes.
 */
export function indexExact(g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (g.index || Object.keys(g.morphAttributes).length) return g;
  const attrs = Object.entries(g.attributes) as [string, THREE.BufferAttribute][];
  if (attrs.some(([, a]) => !(a instanceof THREE.BufferAttribute) || a.array.length !== a.count * a.itemSize)) return g;
  const n = g.getAttribute("position").count;
  // Each attribute as unsigned words (4-byte types by their bits, 2- and 1-byte types widened): a vertex's key.
  const words = attrs.map(([, a]) => {
    const arr = a.array as THREE.TypedArray;
    const w = arr.BYTES_PER_ELEMENT === 4 ? new Uint32Array(arr.buffer, arr.byteOffset, arr.length) : arr;
    return { w, k: a.itemSize };
  });
  const same = (i: number, j: number): boolean => {
    for (const { w, k } of words) for (let c = 0; c < k; c++) if (w[i * k + c] !== w[j * k + c]) return false;
    return true;
  };
  let size = 1;
  while (size < n * 2) size <<= 1;
  const table = new Int32Array(size).fill(-1);
  const remap = new Uint32Array(n);
  const first: number[] = [];
  for (let i = 0; i < n; i++) {
    let h = 0x811c9dc5;
    for (const { w, k } of words) for (let c = 0; c < k; c++) h = Math.imul(h ^ w[i * k + c], 0x01000193);
    h = (h ^ (h >>> 15)) >>> 0;
    let s = h & (size - 1);
    for (;;) {
      const u = table[s];
      if (u < 0) {
        table[s] = first.length;
        remap[i] = first.length;
        first.push(i);
        break;
      }
      if (same(first[u], i)) {
        remap[i] = u;
        break;
      }
      s = (s + 1) & (size - 1);
    }
  }
  for (const [name, a] of attrs) {
    const src = a.array as THREE.TypedArray, k = a.itemSize;
    const dst = new (src.constructor as new (n: number) => THREE.TypedArray)(first.length * k);
    for (let u = 0; u < first.length; u++) for (let c = 0; c < k; c++) dst[u * k + c] = src[first[u] * k + c];
    g.setAttribute(name, new THREE.BufferAttribute(dst, k, a.normalized));
  }
  g.setIndex(new THREE.BufferAttribute(first.length <= 65536 ? new Uint16Array(remap) : remap, 1));
  return g;
}
