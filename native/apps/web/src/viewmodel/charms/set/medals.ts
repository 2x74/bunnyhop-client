// The medal charms (charm-medal-bronze, -silver, -gold, -diamond): the medal carrot of the boards (ui/medal.ts), struck as
// a real medal. One model, four materials: the medal's own outline, thick, with a raised rim round a sunken field and a
// domed middle, the root's three cuts, two leaves with a ridge, the same on both sides (it turns on its string), and an
// eye of the same metal soldered between the leaves. Diamond is the same outline cut as a stone: flat facets in the
// medal's three blues.
import { KMAT } from "../../knives/types";
import type { Paint } from "../../../player/bunny/builder";
import type { V3 } from "../../../player/bunny/rig";
import { CB, P, type CharmCtx } from "../kit";
import type { CharmDef } from "../meshes";

type P2 = [number, number];

/** The medal's drawing (24 x 24, y down), as cubic curves: start, then control, control, end. */
const ROOT: P2[] = [[17.2, 7], [19.2, 9], [18.9, 11.7], [16.7, 13.8], [13.2, 17], [8.9, 19.7], [3.8, 21.7], [2.9, 22.1], [2.3, 21.4], [2.6, 20.6], [4.5, 15.5], [7.2, 11], [10.3, 7.5], [12.4, 5.2], [15.2, 5], [17.2, 7]];
const LEAF_1: P2[] = [[16.5, 7.5], [16.1, 5.1], [17.5, 2.6], [19, 1.6], [19.9, 3.1], [19.8, 4.6], [18.9, 5.9], [18.2, 6.6], [17.4, 7.2], [16.5, 7.5]];
const LEAF_2: P2[] = [[16.6, 7.6], [17.2, 6.9], [18, 6.4], [18.9, 5.9], [20.2, 4.9], [21.7, 4.8], [23.1, 5.6], [22.1, 7.2], [19.9, 8.6], [16.6, 7.6]];
const CUTS: [P2, P2][] = [[[10.5, 9.0], [13.2, 11.4]], [[7.9, 12.6], [10.3, 14.8]], [[14.2, 15.4], [12.1, 13.4]], [[5.8, 16.3], [7.4, 17.7]]];

/** Drawing units to charm units: upright (the drawing leans 45 degrees), a little stouter than drawn, so it has a body at this size. */
const K = 0.0605, STOUT = 1.24, LEAN = 0.10;
function place([X, Y]: P2): P2 {
  const dx = X - 18.75, dy = Y - 6.0;
  const r = ((dx + dy) / Math.SQRT2) * K * STOUT, u = ((dx - dy) / Math.SQRT2) * K;
  return [r * Math.cos(LEAN) + u * Math.sin(LEAN), u * Math.cos(LEAN) - r * Math.sin(LEAN)];
}
/** The leaves a little larger than drawn, about where they grow: they carry the shape at this size. */
const grow = (c: P2[]): P2[] => c.map(([x, y]) => [17.6 + (x - 17.6) * 1.2, 7 + (y - 7) * 1.2]);
/** `n` points at even distances along closed cubic curves, placed. */
function outline(c: P2[], n: number): P2[] {
  const fine: P2[] = [];
  for (let i = 0; i + 3 < c.length; i += 3)
    for (let j = 0; j < 24; j++) {
      const t = j / 24, s = 1 - t;
      fine.push(place([0, 1].map((a) => s * s * s * c[i][a] + 3 * s * s * t * c[i + 1][a] + 3 * s * t * t * c[i + 2][a] + t * t * t * c[i + 3][a]) as P2));
    }
  const d = [0];
  for (let i = 0; i < fine.length; i++) { const a = fine[i], b = fine[(i + 1) % fine.length]; d.push(d[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const L = d[fine.length];
  return Array.from({ length: n }, (_, k) => {
    const at = (k / n) * L;
    let i = 0;
    while (d[i + 1] < at) i++;
    const f = (at - d[i]) / (d[i + 1] - d[i] || 1), a = fine[i], b = fine[(i + 1) % fine.length];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f] as P2;
  });
}
/** Where a point of the outline is heading: the nearest place on the shape's spine. */
function toSpine(p: P2, a: P2, b: P2): P2 {
  const d: P2 = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] * d[0] + d[1] * d[1])));
  return [a[0] + d[0] * t, a[1] + d[1] * t];
}

/** How far a point is from an outline's nearest side. */
function toEdge(p: P2, o: P2[]): number {
  let e = Infinity;
  for (let i = 0; i < o.length; i++) {
    const q = toSpine(p, o[i], o[(i + 1) % o.length]);
    e = Math.min(e, Math.hypot(p[0] - q[0], p[1] - q[1]));
  }
  return e;
}

interface Part { path: P2[]; from: P2; to: P2; n: number; dome: number; rim: number; thick: number }
const PARTS: Part[] = [
  { path: ROOT, from: [13.9, 10.4], to: [4.0, 20.3], n: 42, dome: 0.085, rim: 0.05, thick: 0.115 },
  { path: grow(LEAF_1), from: [17.3, 6.5], to: [19, 1.5], n: 16, dome: 0.03, rim: 0.03, thick: 0.095 },
  { path: grow(LEAF_2), from: [17.9, 7.1], to: [23.3, 5.4], n: 16, dome: 0.03, rim: 0.03, thick: 0.095 },
];

interface Metal { rim: Paint; field: Paint; body: Paint; cut: Paint }
const metal = (rim: number, body: number, dark: number, cut: number, mat: number = KMAT.polished): Metal => ({ rim: P(rim, mat), field: P(dark, KMAT.satin), body: P(body, mat), cut: P(cut, KMAT.satin) });

/** Struck metal: rim, step, sunken line, dome; both faces alike. */
function struck(c: CharmCtx, m: Metal): void {
  for (const s of PARTS) {
    const o = outline(s.path, s.n), a = place(s.from), b = place(s.to);
    const sp = o.map((p) => toSpine(p, a, b));
    const fine = outline(s.path, 160);
    // A ring `d` in from the edge all round (never past the spine), or a share of the way from there to the spine.
    const starts = new Map<number, number[]>();
    const start = (d: number): number[] => {
      let t = starts.get(d);
      if (!t) starts.set(d, (t = o.map((p, i) => {
        let lo = 0, hi = 0.85;
        for (let j = 0; j < 12; j++) {
          const m = (lo + hi) / 2, x = p[0] + (sp[i][0] - p[0]) * m, z = p[1] + (sp[i][1] - p[1]) * m;
          if (toEdge([x, z], fine) < d) lo = m;
          else hi = m;
        }
        return d > 0 ? hi : 0;
      })));
      return t;
    };
    const ring = (d: number, share: number, y: number): V3[] =>
      o.map((p, i) => {
        const vx = sp[i][0] - p[0], vz = sp[i][1] - p[1];
        const t0 = start(d)[i], t = t0 + (1 - t0) * share;
        return [p[0] + vx * t + c.o[0], y + c.o[1], p[1] + vz * t + c.o[2]] as V3;
      });
    const h = s.thick, r = s.rim;
    // [in from the edge, share to the spine, height, paint of the band that ends here]
    // (The leaves are small: fewer bands say the same there. The whole charm stays under the 3,200 triangles a charm may have.)
    const root = s.path === ROOT;
    const F: [number, number, number, Paint][] = root
      ? [[0, 0, 0.035, m.rim], [0.008, 0, h - 0.02, m.rim], [0.022, 0, h, m.rim], [0.022 + r, 0, h, m.rim], [0.034 + r, 0, h - 0.035, m.field], [0.05 + r, 0, h - 0.035, m.field]]
      : [[0, 0, 0.045, m.rim], [0.016, 0, h, m.rim], [0.022 + r, 0, h, m.rim], [0.04 + r, 0, h - 0.035, m.field]];
    const dome = (sh: number) => h - 0.035 + s.dome * Math.pow(Math.sin((sh * Math.PI) / 2), root ? 0.75 : 1);
    for (const sh of root ? [0.12, 0.34, 0.65, 1] : [0.45, 1]) F.push([(root ? 0.05 : 0.04) + r, sh, dome(sh), m.body]);
    const rows: V3[][] = [], paints: Paint[] = [];
    for (let j = F.length - 1; j >= 0; j--) rows.push(ring(F[j][0], F[j][1], F[j][2])), paints.push(F[j][3]);
    for (let j = 0; j < F.length; j++) rows.push(ring(F[j][0], F[j][1], -F[j][2])), paints.push(F[j][3]);
    // (A band belongs to the ring nearer the middle.)
    const half = F.length;
    c.b.surface(rows, { paint: (i) => (i < half - 1 ? paints[i] : i === half - 1 ? m.rim : paints[i + 1]), weight: () => c.w(CB.body), out: (i, k) => {
      const q = rows[i][k], up = rows[i][k][1] - c.o[1];
      const edge = i >= half - 2 && i <= half + 1 ? 1 : 0.12;
      return [(q[0] - c.o[0] - sp[k][0]) * edge, Math.sign(up) * (edge === 1 ? 0.06 : 1), (q[2] - c.o[2] - sp[k][1]) * edge];
    } });
  }
}

/** The root's cuts: dark strokes let into the dome, on both faces. */
function cuts(c: CharmCtx, paint: Paint): void {
  const s = PARTS[0], o = outline(s.path, 96), a = place(s.from), b = place(s.to);
  const y = (p: P2): number => {
    const m = toSpine(p, a, b), into = Math.hypot(p[0] - m[0], p[1] - m[1]);
    const e = toEdge(p, o);
    const d0 = 0.05 + s.rim, sh = Math.max(0, Math.min(1, (e - d0) / Math.max(1e-3, e - d0 + into)));
    return s.thick - 0.035 + s.dome * Math.pow(Math.sin((sh * Math.PI) / 2), 0.75);
  };
  for (const [p, q] of CUTS)
    for (const side of [-1, 1]) {
      const A = place(p), B = place(q);
      const path = Array.from({ length: 5 }, (_, i) => { const t = i / 4, w: P2 = [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]; return [w[0], side * (y(w) - 0.007), w[1]] as V3; });
      c.tube(path, (i) => [0.017, 0.022, 0.020, 0.014, 0.006][i], paint, CB.body, 4);
    }
}

/** The eye between the leaves the ring runs through (edge on to the viewer, like the bail's loop on the other charms). */
const EYE_R = 0.075;
function eye(c: CharmCtx, paint: Paint): void {
  c.torus([0, 0, 0.05], EYE_R, 0.03, [1, 0, 0], paint, CB.body, 14, 6);
}
const TOP = 0.05 + EYE_R;

// The stone. Facets: flat triangles, each with one of the medal's blues, by how it is turned.
const ICE = [P(0xf4feff), P(0xb4ecff), P(0x6fd0ff), P(0x4f9dff), P(0x7a4dff)];
function cutStone(c: CharmCtx): void {
  const w = c.w(CB.body);
  let seed = 0;
  const tri = (a: V3, b: V3, d: V3, mid: V3, tone?: number): void => {
    const u: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v: V3 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n);
    if (l < 1e-7) return;
    const g: V3 = [(a[0] + b[0] + d[0]) / 3 - mid[0], (a[1] + b[1] + d[1]) / 3 - mid[1], (a[2] + b[2] + d[2]) / 3 - mid[2]];
    const s = n[0] * g[0] + n[1] * g[1] + n[2] * g[2] < 0 ? -1 / l : 1 / l;
    n = [n[0] * s, n[1] * s, n[2] * s];
    // Up and to the left the light ones, down and to the right the deep ones, and a step between neighbours.
    const lit = n[2] * 0.75 - n[0] * 0.55 + [0.22, -0.2, 0.05, -0.32, 0.3][seed++ % 5];
    const p = ICE[tone ?? (lit > 0.42 ? 0 : lit > 0.12 ? 1 : lit > -0.18 ? 2 : lit > -0.5 ? 3 : 4)];
    const add = (q: V3): V3 => [q[0] + c.o[0], q[1] + c.o[1], q[2] + c.o[2]];
    c.b.tri(add(a), add(b), add(d), n, n, n, p, w, w, w);
  };
  for (const s of PARTS) {
    const root = s.path === ROOT, n = root ? 12 : 6;
    const o = outline(s.path, n), a = place(s.from), b = place(s.to);
    const sp = o.map((p) => toSpine(p, a, b));
    const cen: V3 = [(a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2];
    const at = (i: number, t: number, y: number): V3 => [o[i][0] + (sp[i][0] - o[i][0]) * t, y, o[i][1] + (sp[i][1] - o[i][1]) * t];
    const between = (i: number, j: number, t: number, y: number): V3 => { const p = at(i, t, y), q = at(j, t, y); return [(p[0] + q[0]) / 2, y, (p[2] + q[2]) / 2]; };
    const g = 0.035, h1 = root ? 0.135 : 0.1, h2 = root ? 0.185 : 0.125, t1 = root ? 0.44 : 0.5;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      // The girdle.
      const mid: V3 = [cen[0], 0, cen[2]];
      tri(at(i, 0, -g), at(j, 0, -g), at(j, 0, g), mid, 0);
      tri(at(i, 0, -g), at(j, 0, g), at(i, 0, g), mid, 0);
      for (const f of [-1, 1]) {
        // The crown: a kite at every corner, two small ones between; then the table, long facets that meet on a ridge.
        const A = at(i, 0, f * g), B = at(j, 0, f * g), M = between(i, j, t1 * 0.98, f * h1), m = between(i, j, 0, f * g);
        const A1 = at(i, t1 * 0.62, f * (h1 * 0.78)), B1 = at(j, t1 * 0.62, f * (h1 * 0.78));
        tri(A, m, A1, mid);
        tri(m, B, B1, mid);
        tri(m, M, A1, mid);
        tri(m, B1, M, mid);
        const Ra = at(i, 1, f * h2), Rb = at(j, 1, f * h2);
        tri(A1, M, Ra, mid);
        tri(M, B1, Rb, mid);
        tri(M, Rb, Ra, mid);
      }
    }
  }
}

const medal = (id: string, ring: Paint, build: (c: CharmCtx) => void): CharmDef => ({ id, top: TOP, ring, balls: 3, build: (c) => { build(c); eye(c, ring); } });
const BRONZE = metal(0xe9a566, 0xc07a42, 0x6b3a1c, 0x3a1e0e);
const SILVER = metal(0xf4f6fa, 0xc3cad6, 0x6f7683, 0x32363e);
// (The gold of the gun camo and the knife finish: 24 Carrot.)
const GOLD = metal(0xffdc82, 0xffd268, 0xd9861c, 0x7a3f08, KMAT.gold);

/** The four medals, dearest last. */
export const medals: readonly CharmDef[] = [
  medal("charm-medal-bronze", BRONZE.rim, (c) => (struck(c, BRONZE), cuts(c, BRONZE.cut))),
  medal("charm-medal-silver", SILVER.rim, (c) => (struck(c, SILVER), cuts(c, SILVER.cut))),
  medal("charm-medal-gold", GOLD.rim, (c) => (struck(c, GOLD), cuts(c, GOLD.cut))),
  medal("charm-medal-diamond", P(0xeaf4fb, KMAT.polished), cutStone),
];
