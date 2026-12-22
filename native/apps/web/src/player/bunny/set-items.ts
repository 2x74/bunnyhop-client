// The v0.1.0 hats and back items that came out of the fitting room (item-set.ts: Head Start, Stowaway, Seedling, Life
// Ring, Air Mail), drawn in the bunny's bind pose (rig.ts: z up, facing -y, left +x) against the reference head and the
// standard hoodie's back. hats.ts and backs.ts fit them to each head, build and hood.

import * as THREE from "three";
import { add, Builder, cross, norm, ring, scale, sub, type Paint, type Wt } from "./builder";
import { rig, type V3 } from "./rig";

const paint = (color: number): Paint => ({ code: 0, color });
const ink = paint(0x222737), milk = paint(0xffefcf), gold = paint(0xffb738), red = paint(0xdf4930);
const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1];
const head = (): Wt => [[rig().bone("Head1"), 1]];

/** A folded face, wound both ways so it also reads from behind. */
function fold(b: Builder, a: V3, c: V3, d: V3, color: Paint, w: Wt): void {
  const n = norm(cross(sub(c, a), sub(d, a))), r = scale(n, -1);
  b.tri(a, c, d, n, n, n, color, w, w, w);
  b.tri(a, d, c, r, r, r, color, w, w, w);
}

const hatOf = (draw: (b: Builder) => void) => (): THREE.BufferGeometry => {
  const b = new Builder();
  draw(b);
  const g = b.geometry();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 70), 60);
  return g;
};

/** Head Start: a headband above the face, dipping behind the ears to a small knot with two short tails. */
export const dashBand = hatOf((b) => {
  const edge = paint(0xab3628);
  const rows = [[-1.3, 0.03], [-1.29, 0.28], [-1.04, 0.47], [-0.34, 0.49], [0.34, 0.49], [1.04, 0.47], [1.29, 0.25], [1.32, -0.1]].map(([dz, off]) =>
    Array.from({ length: 48 }, (_, i): V3 => {
      const a = (i / 48) * Math.PI * 2;
      const z = 2.05 - 2.16 * Math.sin(a) + dz;
      const r = Math.sqrt(1 - (z / 6) ** 2);
      // Clear of the hoodie's rolled rim at the brow.
      const lip = Math.min(1, Math.max(0, (-Math.sin(a) - 0.15) * 2.1));
      const pad = off + lip * (1.15 + 0.28 * dz);
      return [(5.55 * r + pad) * Math.cos(a), 0.55 + (6.05 * r + pad) * Math.sin(a), 69.35 + z];
    }),
  );
  b.surface(rows, { weight: head, paint: (i) => (i === 3 ? milk : i === 0 || i === 6 ? edge : red) });
  for (const side of [-1, 1]) {
    const tail: V3[] = [[-4.4, 5.05, 69.45], [-5.7, 6.7, 69.6 + side * 0.74], [-6.8, 8.9, 70 + side * 1.4], [-7.4, 11.3, 69.75 + side * 1.72], [-8.3, 13 + side, 69.45 + side * 2.21]];
    b.surface(tail.map((p, i) => ring(p, X, Z, 0.21, i === 0 ? 0.38 : 0.86, 8, 3)), { weight: head, paint: (i) => (i === 0 ? edge : red), capEnd: edge });
  }
  b.surface([-1, -0.65, 0.65, 1].map((z, i) => {
    const r = i === 0 || i === 3 ? 1 : 1.37;
    return ring([-4.35, 5.14, 69.56 + z], X, Y, r, r, 10);
  }), { weight: head, paint: () => red, capStart: edge, capEnd: red });
});

/** Stowaway: a maple leaf caught on the right temple, its points curling off the hood; behind Bun-E's ear cup. */
const leaf = (at: V3) => hatOf((b) => {
  const n = norm(at), u = norm(cross([0, 0, 1], n)), v = cross(n, u);
  const p = (x: number, z: number, h = 0) => add([0, 0.55, 69.35], add(scale(n, 5.96 + h - 0.029 * (x * x + z * z)), add(scale(u, 0.86 * x), scale(v, 0.89 * z))));
  b.tube([p(0, -0.6, -0.6), p(0, -0.6, 0.04)], 0.84, 8, Y, () => paint(0x96341b), head);
  const half = [[0, 5.6], [1.05, 3.75], [2.18, 4.1], [1.82, 1.38], [3.28, 2.62], [3.57, 1.47], [5.15, 1.7], [4.59, 0], [5.09, -0.6], [2.81, -2.16], [3.23, -3.33], [0, -2.73]];
  const vein = paint(0x9a331d), tones = [0xe54c25, 0xf66727, 0xc93e1f, 0xff792b].map(paint);
  for (const s of [-1, 1]) {
    const mid = p(0, -0.63, 0.08);
    const tips: V3[] = half.map(([x, z], i) => p(x * s, z, i % 2 ? 0 : 0.18));
    for (let i = 0; i + 1 < tips.length; i++) fold(b, mid, tips[i], tips[i + 1], tones[(i + (s > 0 ? 1 : 0)) % 4], head());
    b.tube([p(0, -0.9, 0.31), p(s * 3.48, 0.91, 0.17)], 0.075, 5, Y, () => vein, head);
  }
  b.tube([p(-0.58, -5.1, 0.26), p(0, -3, 0.15), p(0, -0.63, 0.32), p(0, 3.9, 0.21)], (i) => 0.18 - i * 0.038, 6, Y, () => vein, head);
});
export const mapleLeaf = leaf([-1, 0.31, 0.16]), mapleLeafBune = leaf([-0.5, 0.82, 0.3]);

/**
 * A back item as drawn: on the standard hoodie, hood up, its middle at height `z`. `swing(w, draw)`: parts that trail
 * behind (`w`: how much, 0 .. 1, at a point) about `pivot`.
 */
export interface SetBack {
  z: number;
  pivot: V3;
  draw(b: Builder, W: () => Wt, swing: (w: (p: V3) => number, draw: () => void) => void): void;
}

/** Life Ring: a squashy canvas ring in four taped bands, a hand line bowing out between them. The hoodie's mark is printed small in
 *  its hole (mesh.ts RING_PRINT). */
export const lifeRing: SetBack = {
  z: 51.5,
  pivot: [0, 10.6, 51.5],
  draw(b, W) {
    const at = (i: number, radius: number, y: number): V3 => {
      const a = ((i - 1.5) * Math.PI) / 16 + 0.12;
      return [radius * Math.sin(a), y, 51.5 + radius * Math.cos(a)];
    };
    const rows = Array.from({ length: 33 }, (_, i) => {
      const p = at(i, 6.4, 10.4), r = i % 8 <= 3 ? 1.98 : 2.1;
      return ring(p, [p[0] / 6.4, 0, (p[2] - 51.5) / 6.4], Y, r, r * 1.05, 14);
    });
    b.surface(rows, { weight: W, paint: (i) => (i % 8 < 3 ? milk : red) });
    for (let j = 0; j < 4; j++) b.tube(Array.from({ length: 9 }, (_, k) => at(8 * j + 3 + k * 0.625, 8.0 + 1.6 * Math.sin((k * Math.PI) / 8), 10.4)), 0.24, 6, Y, () => gold, W);
    for (const s of [-1, 1]) b.tube([[s * 4, 6.2, 58], [s * 4.5, 9, 57], [s * 5, 10, 55]], 1, 8, Y, () => ink, W);
  },
};

/** Seedling: a clay pot in yellow webbing, two leaves on a short stem that trail in the wind. */
export const seedling: SetBack = {
  z: 49,
  pivot: [-0.25, 13, 57],
  draw(b, W, swing) {
    const clay = paint(0xd3693d), rim = paint(0xf49354), earth = paint(0x553127), stem = paint(0x679a38);
    for (const s of [-1, 1]) b.tube([[s * 3, 6.8, 54], [s * 3, 10.5, 49], [s * 2, 11, 46]], 1, 8, X, () => ink, W);
    const cut = [[44, 3.4], [44.4, 3.85], [47.2, 4.37], [47.3, 4.55], [49, 4.84], [49.1, 4.68], [51.8, 5.14], [51.9, 5.72], [53.7, 5.72], [54, 5.42], [54, 4.96], [53.3, 4.86]];
    b.surface(cut.map(([z, r]) => ring([0, 12.1, z], X, Y, r, r * 0.76, 20)), { weight: W, paint: (i) => (i >= 7 ? rim : i >= 2 && i <= 4 ? gold : i === 6 ? earth : clay), capStart: clay, capEnd: earth });
    b.tube([[0, 12, 53], [0.1, 12.8, 56], [-0.25, 13.15, 57.65]], 0.47, 8, X, () => stem, W);
    // The keeper on the webbing.
    b.surface([15.42, 15.83, 15.98].map((y, i) => ring([0, y, 48.13], X, Z, i === 2 ? 1.03 : 1.25, i === 2 ? 0.87 : 1.08, 12, 5)), { weight: W, paint: () => ink, capEnd: gold });
    b.tube([[0, 15.91, 48.15], [0, 16.13, 48.15]], 0.38, 8, X, () => ink, W);
    swing((p) => 0.55 * Math.min(1, Math.abs(p[0] + 0.25) / 7), () => {
      for (const s of [-1, 1]) {
        const rows = [0, 0.22, 0.5, 0.77, 1].map((t) => {
          const p: V3 = [-0.25 + s * t * (s < 0 ? 6.7 : 7.8), 13 + t, 57 + 4 * t + 1.15 * Math.sin(t * Math.PI) + s * 1.4 * t];
          const r = 0.12 + 1.95 * Math.sin(t * Math.PI);
          return ring(p, Y, Z, r * 0.64, r, 8);
        });
        const leaf = paint(s < 0 ? 0x76b634 : 0xa4cf49);
        b.surface(rows, { weight: W, paint: (_, k) => (k < 4 ? leaf : stem), capEnd: leaf });
      }
    });
  },
};

/** Air Mail: a thick envelope tipped onto one corner, a striped edge, a red wax seal; two short loops of webbing. */
export const airMail: SetBack = {
  z: 51,
  pivot: [0, 10, 51],
  draw(b, W) {
    const kraft = paint(0xd8ad74), blue = paint(0x36598a);
    const p = (x: number, y: number, z: number): V3 => [x - 0.13 * z, 10 + y, 51 + z + 0.13 * x];
    for (const s of [-1, 1]) {
      b.tube([p(s * 4.5, -3.7, 7), p(s * 4.5, -1.6, 6.7), p(s * 4.5, 0, 4)], 0.82, 8, X, () => ink, W);
      b.tube([p(s * 4.5, -1.45, 6.51), p(s * 4.5, -1, 5.85)], 0.95, 8, X, () => gold, W);
    }
    const rows = [[-2, 0.6], [-1.5, 0], [0.6, 0], [1, 0.42]].map(([y, t]) => ring([0, 0, 0], X, Z, 8.35 - t, 5.8 - t, 32, 8).map(([x, , z]) => p(x, y, z)));
    b.surface(rows, { weight: W, paint: (i) => (i === 2 ? milk : kraft), capStart: kraft, capEnd: milk });
    for (const s of [-1, 1])
      for (let i = -3; i <= 3; i++) {
        const x = 2.03 * i;
        const a = p(x - 0.9, 1.06, s * 5.24), c = p(x + 0.33, 1.06, s * 5.24), d = p(x + 0.9, 1.06, s * 4.28), e = p(x - 0.33, 1.06, s * 4.28);
        const color = i % 2 ? red : blue;
        fold(b, a, c, d, color, W());
        fold(b, d, e, a, color, W());
      }
    const left = p(-7.83, 1.1, 4.05), right = p(7.83, 1.1, 4.05);
    fold(b, left, right, p(0, 1.32, -1.8), kraft, W());
    fold(b, left, right, p(0, 1.54, -1.17), paint(0xfff9e8), W());
    const seal = [[1.24, 1.58], [1.65, 1.78], [1.95, 1.63], [1.98, 1.29]].map(([y, r]) => ring(p(0, y, -0.87), X, Z, r, r, 18));
    b.surface(seal, { weight: W, paint: () => red, capEnd: paint(0xb53025) });
    b.tube([p(0, 1.82, -0.9), p(0, 2.1, -0.9)], 0.55, 12, X, () => gold, W);
  },
};
