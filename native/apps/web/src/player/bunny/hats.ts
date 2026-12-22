// Hats (progression.ts slot "hat": the owner's three and the Supporter's three): built in code like crown.ts, in the
// bunny's bind pose and skinned to the head bone, sharing the bunny's skeleton and material (one extra draw call, only
// for bunnies wearing one).
//
//   - Founder Crown: violet band with rounded scallops and orange tips, a carrot on the front, cyan side gems: the
//     Founder colours (outfit-founder violet, fin-founder / trail-founder orange, ghost-founder cyan), so it never reads
//     as one of the gold / silver / bronze rank crowns.
//   - Tiny Top Hat: a small black top hat with an orange band, perched on the front of the hood between the ears.
//   - Carrot Beanie: an orange ribbed beanie pulled over the hood (the ears come through), green leafy pom-pom.
//   - The Supporter's three (the Geode set; a supporter owns all of them and picks one), crystal in aqua and amethyst,
//     moving and lit by player/hat-fx.ts (accent codes 12-15; held still in Potato mode):
//     - Gem Orbit: four gems in our own cuts (a silver pyramid, an amethyst diamond, a five-sided emerald, an eight-sided
//       sapphire), flat facets in three tones, circling above the ears; the ring turns, each gem spins and
//       bobs, and one at a time pops and catches a white shine (hold, burst, shine, rest).
//     - Halo: a thick faceted ring (hexagonal section) floating above the ear tips, tipped back toward the third-person
//       camera, three amethyst insets; a short arc of light goes round it every 7 s.
//     - Circlet: a band of dark amethyst glass round the hood with one angular crest over the forehead and a small
//       chevron at the back; a light sweeps to and fro along the aqua line across its front.
//
//   - Silver Wreath (First T10, v0.0.37): the first hat earned by playing; static silver leaves (wreath below).
//   - Santa Hat (Sleigh Ride, v0.0.44): red felt pulled over the hood with a white fur band, its fat cone flopped over
//     to one side in front of the ears, a pom-pom on the tip (santaHat below).
//   - More Supporter hats, asked for by supporters: Propeller Cap, Capybara and Maxwell (moving, accent -1..-8); the
//     Space Buns and Ponytail wigs (wigs.ts: the player's hair colour; the ponytail swings) and the Half Oni Mask
//     (oni-mask.ts). On the standard bunny a wig is built for the bare head (the hood is down: mesh.ts), on Plush and
//     Bun-E for their hoods: headwearKey picks the build.
//
// headwear() is the one rule for what a bunny wears on its head: the hat when one is on, else the rank crown.

import * as THREE from "three";
import { add, Builder, cross, dot, frame, indexExact, norm, ring, scale, sub, type Paint, type Wt } from "./builder";
import { crownGeometry } from "./crown";
import { oniMask } from "./oni-mask";
import { ponytail, ponytailDown, spaceBuns, spaceBunsDown } from "./wigs";
import { long, longDown, spiky, spikyDown } from "./hair-styles";
import { kitsuneMask, kitsuneMaskFace } from "./kitsune-mask";
import { dashBand, mapleLeaf, mapleLeafBune } from "./set-items";
import { isWig } from "../../loadout";
import { MASK_HAT } from "../../progression";
import type { BunnyLook } from "./look";
import { JAW_ITEMS, onJaw } from "./hat-fit";
import { rig, type V3 } from "./rig";
import { AURORA_C, AURORA_TILT, HALO_C, HALO_N, ORBIT_C, ORBIT_R, PROPELLER_C, orbitAngle } from "../hat-fx";
import type { CosmeticLoadout } from "../../loadout";

const fixed = (color: number): Paint => ({ code: 0, color });

/** The hood (mesh.ts): centre and radii; -y is the face side. */
const HOOD_C: V3 = [0, 0.55, 69.35];
const HOOD_R: V3 = [5.55, 6.05, 6.0];

function headWeight(): Wt {
  return [[rig().bone("Head1"), 1]];
}

function founderCrown(): THREE.BufferGeometry {
  const W = headWeight();
  const b = new Builder();
  const LAVENDER = 0xa77cff, DEEP = 0x2a1660, ORANGE = 0xff7a1a, CYAN = 0x3ff0ff, LEAF = 0x3fbf5a;
  // Laid out at the rank crown's size, then grown about the bottom of the band (M): ~20% wider so it still sits on the
  // hood (the bottom ring stays just inside the hood's surface), ~60% taller so the scallops clear the ears' bases and
  // read at third-person distance. Gems grow 40% (uniformly, so they stay round).
  const A: V3 = [0, 0.45, 73.15];
  const M = (p: V3): V3 => [A[0] + (p[0] - A[0]) * 1.2, A[1] + (p[1] - A[1]) * 1.2, A[2] + (p[2] - A[2]) * 1.6];
  const G = 1.4;
  const c = (z: number): V3 => [0, 0.45, z];
  const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0];
  const N = 96;
  const R = (z: number, ru: number, rv: number) => ring(c(z), X, Y, ru, rv, N).map(M);
  // Rounded points, tiara-like: five across the front (the tallest centred on the face, at 270 degrees) and one at the
  // back, none over the ears (they come up through the band at about -10..65 and 115..190 degrees): the rank crowns
  // have five evenly spaced sharp spikes. [angle (deg), half width (deg), height]
  const POINTS: [number, number, number][] = [[214, 14, 2.0], [242, 14, 2.4], [270, 14, 2.9], [298, 14, 2.4], [326, 14, 2.0], [90, 18, 2.0]];
  const angDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
  const lobes = (k: number) => Math.max(0, ...POINTS.map(([a, hw, ht]) => ht * Math.pow(Math.max(0, Math.cos((Math.PI / 2) * Math.min(1, angDiff((k / N) * 360, a) / hw))), 0.85)));
  const band = [R(73.5, 3.55, 3.85), R(74.4, 3.64, 3.94), R(75.2, 3.72, 4.02)];
  const top = ring(c(75.2), X, Y, 3.8, 4.1, N).map((p, k): V3 => M([p[0], p[1], p[2] + lobes(k)]));
  // Orange band rising into lavender scallops (reads against the violet Founder hoodie), deep violet rolled rim.
  b.surface([...band, top], { paint: (i) => fixed(i < 2 ? ORANGE : LAVENDER), weight: () => W });
  b.surface([R(73.3, 3.5, 3.8), R(73.5, 3.74, 4.04), R(73.8, 3.7, 4.0)], { paint: () => fixed(DEEP), weight: () => W });
  const ball = (p: V3, r: V3, color: number) => b.surface(b.ellipsoidRows(p, scale(r, G), [0, 0, 1], [1, 0, 0], 10, 6), { paint: () => fixed(color), weight: () => W, closed: true });
  for (const [a, , ht] of POINTS) {
    const r = (a * Math.PI) / 180;
    ball(M([3.8 * 1.02 * Math.cos(r), 0.45 + 4.1 * 1.02 * Math.sin(r), 75.2 + ht + 0.2]), [0.42, 0.42, 0.42], CYAN);
  }
  // The front: a cyan gem with a little carrot top (two green leaves) above it; deep violet side gems.
  const front = M([0, 0.45 - 4.15, 74.35]);
  ball(front, [0.72, 0.42, 0.85], CYAN);
  for (const sx of [-1, 1]) ball(add(front, [0.42 * sx, 0.07, 1.47]), [0.2, 0.2, 0.5], LEAF);
  for (const sx of [-1, 1]) ball(M([3.35 * sx, 0.45 - 2.3, 74.35]), [0.42, 0.42, 0.42], DEEP);
  const g = b.geometry();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 70), 60);
  return g;
}

function topHat(): THREE.BufferGeometry {
  const W = headWeight();
  const b = new Builder();
  const BLACK = 0x231d33, BAND = 0xff7a1a, SHEEN = 0x3a3150;
  // Perched on the front of the hood, in front of the ears (their fronts are at y ~0.35): the brim is an oval, wide
  // across and shallow front-to-back, so its back edge stays clear of them; tipped a little forward and to one side.
  const axis = norm([0.12, -0.15, 1]);
  const base: V3 = [0, -2.6, 75.1];
  const u = norm([1, 0, -axis[0]]);
  const v = norm([0, 1, -axis[1]]);
  /** Height and width scale; front-to-back (v) the brim and crown grow less (SV). */
  const S = 1.65, SV = 1.15;
  const at = (h: number): V3 => add(base, scale(axis, h * S));
  const N = 28;
  // Brim: a thin disc with a slight curl at the sides.
  const brim = (h: number, r: number) => ring(at(h), u, v, r * 1.12 * S, r * SV, N);
  // (Flat rings: `out` says which way each faces, else their normals flip at random.)
  const down = scale(axis, -1);
  b.surface([[...Array(N)].map(() => at(-0.05)), brim(-0.05, 1.4), brim(-0.05, 2.25)], { paint: () => fixed(BLACK), weight: () => W, out: () => down });
  const lip = [brim(-0.05, 2.25), brim(0.12, 2.38), brim(0.2, 2.15), brim(0.18, 1.3)];
  b.surface(lip, { paint: () => fixed(BLACK), weight: () => W, out: (i, k) => (i < 2 ? add(lip[i][k], scale(at(0), -1)) : axis) });
  // Crown of the hat: slightly flared towards the top, an orange band near the brim.
  const cyl = (h: number, r: number) => ring(at(h), u, v, r * S, r * (SV + 0.15), N);
  const rows = [cyl(0.15, 1.3), cyl(0.3, 1.3), cyl(0.75, 1.31), cyl(0.85, 1.32), cyl(2.9, 1.42), cyl(3.05, 1.4)];
  b.surface(rows, { paint: (i) => fixed(i === 1 || i === 2 ? BAND : i >= 4 ? SHEEN : BLACK), weight: () => W, capEnd: fixed(BLACK) });
  const g = b.geometry();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 70), 60);
  return g;
}

function beanie(): THREE.BufferGeometry {
  const W = headWeight();
  const b = new Builder();
  const ORANGE = 0xff7a1a, RIB = 0xe8650e, CUFF = 0xd95a0c, LEAF = 0x3fbf5a, LEAF2 = 0x2f9a48;
  // Pulled over the hood, tipped back so the front edge sits above the face.
  const axis = norm([0, 0.32, 1]);
  const r: V3 = [HOOD_R[0] + 0.32, HOOD_R[1] + 0.32, HOOD_R[2] + 0.3];
  const SEG = 32;
  const shell = (d: number, a: number): V3[] => b.ellipsoidRows(HOOD_C, [r[0] + d, r[1] + d, r[2] + d], axis, [1, 0, 0], SEG, 1, a, a)[0];
  const rows = b.ellipsoidRows(HOOD_C, r, axis, [1, 0, 0], SEG, 10, 0, 0.98);
  b.surface(rows, { paint: (_i, k) => fixed(k % 2 ? RIB : ORANGE), weight: () => W });
  // Folded cuff: a thicker band hugging the edge (follows the dome from the rim up), rolled lips top and bottom.
  b.surface([shell(0, 0.99), shell(0.42, 0.985), shell(0.5, 0.92), shell(0.5, 0.82), shell(0.4, 0.765), shell(0, 0.76)], {
    paint: () => fixed(CUFF),
    weight: () => W,
  });
  // Pom-pom: a carrot top of leaves (a few flattened blobs) at the crown.
  const tip = add(HOOD_C, [axis[0] * r[0], axis[1] * r[1], axis[2] * r[2]]);
  const blob = (p: V3, s: V3, color: number) => b.surface(b.ellipsoidRows(p, s, [0, 0, 1], [1, 0, 0], 10, 6), { paint: () => fixed(color), weight: () => W, closed: true });
  const P = 1.35; // pom-pom size (owner call: readable at third-person distance)
  blob(add(tip, [0, 0, 0.55 * P]), [0.95 * P, 0.95 * P, 0.8 * P], LEAF);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    blob(add(tip, [Math.cos(a) * 0.75 * P, Math.sin(a) * 0.75 * P, 0.9 * P]), [0.42 * P, 0.42 * P, 0.7 * P], k % 2 ? LEAF2 : LEAF);
  }
  const g = b.geometry();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 70), 60);
  return g;
}

/**
 * Santa Hat (Sleigh Ride, v0.0.44): one soft, stuffed hat pulled down over the hood. A plump cuff of white fur goes
 * round the head, on the hood's rim at the front and lower at the nape; the red felt is a single surface from under
 * that band, over the crown, up into a fat cone that rises in front of the ears (their roots come out through it, as
 * they do through the beanie) and flops over to the bunny's right, the pom-pom hanging beside the head by the band.
 * The red and the fur are the Santa Hat avatar decoration's (supporter-looks.ts SANTA_HAT), as is the fat comma shape.
 * Built on the hood ellipsoid like the beanie, so the Plush and Bun-E fits (hat-fit.ts, bands and caps) carry it as
 * they carry that.
 */
const SANTA = {
  red: 0xe23b3b,
  fur: 0xf4f1eb,
  furShade: 0xe4ded2,
  /** The hat's axis, tipped back: the band sits on the rim over the face and low at the nape. */
  axis: norm([0, 0.53, 1]),
  /** The band's polar angle about that axis (on the unit sphere, before the hood's radii). */
  band: 1.0,
  /** How far the felt stands off the hood. */
  off: 0.4,
  /** The side the cone flops to: -1 the bunny's right (the side the Loadout shows). */
  side: -1,
  /**
   * The cone's spine and radius, [x toward the flop side, y, z, radius]: up out of the crown in front of the ears, over
   * in an arc, down beside the head. Below the crown it is inside the head and the felt lies on the hood instead.
   */
  spine: [
    [0, 2.05, 72.2, 5.0],
    [0.1, 0.6, 75.4, 3.1],
    [1.1, 0.1, 77.6, 2.45],
    [3.4, -0.6, 78.3, 1.85],
    [5.7, -1.0, 77.0, 1.4],
    [6.9, -0.9, 75.0, 1.0],
  ] as [number, number, number, number][],
  /** The pom-pom's radius. */
  pom: 1.9,
};
function santaHat(): THREE.BufferGeometry {
  const W = headWeight();
  const b = new Builder();
  const [, U, V] = frame(SANTA.axis, [1, 0, 0]);
  /** A point `d` off the hood at polar angle a, azimuth th about the hat's axis, and the hood's outward normal there. */
  const on = (a: number, th: number, d: number): [V3, V3] => {
    const u: V3 = add(add(scale(SANTA.axis, Math.cos(a)), scale(U, Math.sin(a) * Math.cos(th))), scale(V, Math.sin(a) * Math.sin(th)));
    const q: V3 = [u[0] * HOOD_R[0], u[1] * HOOD_R[1], u[2] * HOOD_R[2]];
    const n = norm([q[0] / HOOD_R[0] ** 2, q[1] / HOOD_R[1] ** 2, q[2] / HOOD_R[2] ** 2]);
    return [add(add(HOOD_C, q), scale(n, d)), n];
  };
  /**
   * Felt over a head: p, or where p is inside the hood grown by `d`, the point on it straight out from the hood's
   * centre, with a soft fillet (`k`, as a fraction of the hood's radius) where the cone leaves the head.
   */
  const drape = (p: V3, d: number, k = 0.2): V3 => {
    const q = sub(p, HOOD_C);
    const s = Math.hypot(q[0] / (HOOD_R[0] + d), q[1] / (HOOD_R[1] + d), q[2] / (HOOD_R[2] + d));
    const h = Math.max(0, k - Math.abs(s - 1)) / k;
    return add(HOOD_C, scale(q, (Math.max(s, 1) + (h * h * k) / 4) / Math.max(s, 1e-6)));
  };
  const SEG = 44;
  const az = (k: number) => (k / SEG) * Math.PI * 2;

  // The felt: from under the band, over the crown and along the cone to its tip, one surface. Rings round the spine
  // (a Catmull-Rom curve through SANTA.spine, frames carried along it without twist), draped over the head.
  const keys = SANTA.spine.map(([x, y, z, r]) => [x * SANTA.side, y, z, r]);
  const at = (t: number): number[] => {
    const n = keys.length - 1;
    const f = Math.min(n - 1e-9, Math.max(0, t * n)), i = Math.floor(f), u = f - i;
    const p0 = keys[Math.max(0, i - 1)], p1 = keys[i], p2 = keys[i + 1], p3 = keys[Math.min(n, i + 2)];
    return p1.map((_, c) => 0.5 * (2 * p1[c] + (p2[c] - p0[c]) * u + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * u * u + (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * u * u * u));
  };
  const ROWS = 36;
  const felt: V3[][] = [[...Array(SEG)].map((_, k) => on(SANTA.band + 0.05, az(k), SANTA.off)[0])];
  let tan: V3 = SANTA.axis, u: V3 = U, last: V3 | null = null;
  let tip: V3 = [0, 0, 0], tipDir: V3 = [0, 0, 1];
  for (let i = 0; i <= ROWS; i++) {
    const t = i / ROWS;
    const c = at(t), c0 = at(Math.max(0, t - 0.01)), c1 = at(Math.min(1, t + 0.01));
    const o: V3 = [c[0], c[1], c[2]];
    const along = norm(sub([c1[0], c1[1], c1[2]], [c0[0], c0[1], c0[2]]));
    // The rings start in the band's plane and turn to face along the spine, by at most 0.65 rad for each radius the
    // spine has moved on: rings that turned with the spine would cross each other on the inside of the bend and where
    // the felt lies on the head, and the felt would fold through itself there.
    let d: V3 = SANTA.axis;
    if (last) {
      const ax = cross(tan, along), sn = Math.hypot(...ax), turn = Math.atan2(sn, dot(tan, along));
      const most = (0.65 * Math.hypot(...sub(o, last))) / c[3];
      d = turn <= most || sn < 1e-9 ? along : norm(add(scale(tan, Math.cos(most)), scale(cross(scale(ax, 1 / sn), tan), Math.sin(most))));
    }
    last = o;
    // Carry the frame from the last ring's facing to this one's (the rotation that takes one to the other).
    const ax = cross(tan, d), sn = Math.hypot(...ax), cs = dot(tan, d);
    if (sn > 1e-6) {
      const e = scale(ax, 1 / sn);
      u = norm(add(add(scale(u, cs), scale(cross(e, u), sn)), scale(e, dot(e, u) * (1 - cs))));
    }
    tan = d;
    const v = cross(d, u);
    felt.push([...Array(SEG)].map((_, k) => drape(add(o, add(scale(u, c[3] * Math.cos(az(k))), scale(v, c[3] * Math.sin(az(k))))), SANTA.off)));
    tip = o;
    tipDir = along;
  }
  b.surface(felt, { paint: () => fixed(SANTA.red), weight: () => W, capStart: null, capEnd: fixed(SANTA.red) });

  // The band: a plump, even cuff of fur lying on the head along the felt's edge, flat against the hood, taller and
  // flatter than the hood's own rolled rim under it (smooth like that rim: the fur is in its shading).
  const BAND = 64, CS = 12;
  const bandRows: V3[][] = [];
  for (let k = 0; k <= BAND; k++) {
    const th = (k / BAND) * Math.PI * 2;
    const [p, n] = on(SANTA.band, th, SANTA.off - 0.1);
    const [p2] = on(SANTA.band, th + 0.01, SANTA.off - 0.1);
    const T = norm(sub(p2, p));
    const A = norm(cross(n, T)); // along the head's surface, toward the crown or the nape
    const row: V3[] = [];
    for (let j = 0; j < CS; j++) {
      const f = (j / CS) * Math.PI * 2;
      const out = Math.sin(f) > 0 ? Math.pow(Math.sin(f), 0.7) * 0.8 : Math.sin(f) * 0.12;
      row.push(add(add(p, scale(n, out)), scale(A, Math.sign(Math.cos(f)) * Math.pow(Math.abs(Math.cos(f)), 0.8) * 1.18)));
    }
    bandRows.push(row);
  }
  b.surface(bandRows, { paint: (_i, k) => fixed(Math.sin(((k + 0.5) / CS) * Math.PI * 2) < 0.1 ? SANTA.furShade : SANTA.fur), weight: () => W });

  // The pom-pom: a plain round ball on the tip.
  const PC = add(tip, scale(tipDir, SANTA.pom * 0.8));
  b.surface(b.ellipsoidRows(PC, [SANTA.pom, SANTA.pom, SANTA.pom], [0, 0, 1], [1, 0, 0], 24, 14), { paint: () => fixed(SANTA.fur), weight: () => W, closed: true });
  const g = b.geometry();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 70), 60);
  return g;
}

/** Supporter crystal colours (the Geode set): three flat values per crystal plus one pale highlight facet. */
const GEM = { pale: 0xd6fff8, aqua: 0x5ff2df, aqua2: 0x34c9c6, teal: 0x167a8c, violet: 0x9a7cff, violet2: 0x7258ea, violet3: 0x45329e };
/** Accent codes for moving / glowing crystal (player/hat-fx.ts). */
const FX = { aurora: 11, orbit: 12, halo: 13, haloInset: 14, line: 15 } as const;
const fx = (code: number, color: number): Paint => ({ code, color });

/**
 * A crystal point: a ring of `sides` facets between two tips (double-terminated, like a quartz point), flat-shaded.
 * c: centre, t: long axis (unit), r: girdle radius, below / above: tip distances, band: height of the straight sides.
 * paint(row, k): row 0 the lower point, 1 the sides, 2 the upper point; k the facet round it.
 */
function crystal(b: Builder, c: V3, t: V3, r: number, below: number, above: number, band: number, sides: number, paint: (row: number, k: number) => Paint, W: Wt, twist = 0): void {
  const [, u, v] = frame(t, Math.abs(t[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]);
  const at = (h: number): V3 => add(c, scale(t, h));
  const rows = [
    ring(at(-below), u, v, 0, 0, sides),
    ring(at(-band / 2), u, v, r, r, sides, 2, twist),
    ring(at(band / 2), u, v, r * 1.04, r * 1.04, sides, 2, twist),
    ring(at(above), u, v, 0, 0, sides),
  ];
  b.surface(rows, { paint, weight: () => W, flat: true, out: (i, k) => (i === 0 ? scale(t, -1) : i === 3 ? t : sub(rows[i][k], at(0))) });
}

/** Facet tones round a crystal: light, mid and a dark side plane, so the form reads from any side in flat light. */
const tones = (light: number, mid: number, dark: number) => [light, mid, dark, dark, mid, light];

/**
 * A cut gem round a vertical axis at c: a pointed pavilion below the girdle, a crown above it closing to a flat table
 * (table radius 0 = a point). Flat-shaded; paint(row, k): row 0 the pavilion, 1 the crown, 2 the table.
 */
function cut(b: Builder, c: V3, sides: number, r: number, below: number, above: number, table: number, paint: (row: number, k: number) => Paint, W: Wt, twist = 0): void {
  const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0];
  const S = 2.05; // gem size (third-person distance)
  [r, below, above, table] = [r * S, below * S, above * S, table * S];
  const at = (z: number): V3 => [c[0], c[1], c[2] + z];
  const rows = [ring(at(-below), X, Y, 0, 0, sides, 2, twist), ring(at(0), X, Y, r, r, sides, 2, twist), ring(at(above), X, Y, table, table, sides, 2, twist)];
  if (table > 0) rows.push(ring(at(above), X, Y, 0, 0, sides, 2, twist));
  b.surface(rows, { paint: (i, k) => paint(i, k), weight: () => W, flat: true, out: (i, k) => (i === 0 ? [0, 0, -1] : i === 3 ? [0, 0, 1] : sub(rows[i][k], at(i === 2 ? above - 1 : 0))) });
}

/** The Gem Orbit's four gems: our own cuts, each in three flat tones of its colour (light, mid, dark). */
const ORBIT_GEMS: { cut: (b: Builder, c: V3, W: Wt) => void }[] = (() => {
  // The dark tone is the mid one about 35% darker, so every gem keeps three readable facet values.
  const dim = (c: number) => (Math.round(((c >> 16) & 255) * 0.65) << 16) | (Math.round(((c >> 8) & 255) * 0.65) << 8) | Math.round((c & 255) * 0.65);
  const T = (light: number, mid: number) => (row: number, k: number, n: number) => {
    const dark = dim(mid);
    // Facets lit from the upper left: the ones facing it light, the far ones dark; the pavilion a step darker.
    const a = ((k + 0.5) / n) * Math.PI * 2;
    const f = Math.cos(a - 2.4);
    const t = f > 0.35 ? light : f > -0.35 ? mid : dark;
    return fx(FX.orbit, row === 0 ? (t === light ? mid : dark) : t);
  };
  const silver = T(0xf2f5fa, 0xc3cad6);
  const amethyst = T(0xd9b8ff, 0x9b5cf5);
  const emerald = T(0x8ff7cf, 0x22c98e);
  const sapphire = T(0x9cc8ff, 0x3f7ef0);
  return [
    // A pyramid on a shallow base (silver).
    { cut: (b, c, W) => cut(b, c, 4, 1.15, 0.45, 1.35, 0, (i, k) => silver(i, k, 4), W, Math.PI / 4) },
    // A tall diamond, point up and down (amethyst).
    { cut: (b, c, W) => cut(b, c, 4, 0.85, 1.3, 1.3, 0, (i, k) => amethyst(i, k, 4), W) },
    // A five-sided cut with a flat table (emerald).
    { cut: (b, c, W) => cut(b, c, 5, 1.1, 1.14, 0.6, 0.62, (i, k) => emerald(i, k, 5), W, Math.PI / 2) },
    // An eight-sided brilliant (sapphire).
    { cut: (b, c, W) => cut(b, c, 8, 1.15, 1.14, 0.54, 0.66, (i, k) => sapphire(i, k, 8), W, Math.PI / 8) },
  ];
})();

function gemOrbit(): THREE.BufferGeometry {
  const W = headWeight();
  const b = new Builder();
  // Four gems in a ring round the ears (hat-fx.ts ORBIT_C / ORBIT_R): the ring turns, each gem spins
  // on its own axis and bobs, and one at a time pops and catches a shine. Built at rest; the shader moves them.
  ORBIT_GEMS.forEach((g, i) => {
    const a = orbitAngle(i);
    g.cut(b, add(ORBIT_C, [Math.cos(a) * ORBIT_R, Math.sin(a) * ORBIT_R, 0]), W);
  });
  const g = b.geometry();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 70), 60);
  return g;
}

function halo(): THREE.BufferGeometry {
  const W = headWeight();
  const b = new Builder();
  // A faceted ring (a hexagonal section, flat-shaded: pale mint top bevels, aqua sides, a dark teal underside)
  // floating just over the ear tips, tipped back toward the third-person camera; three amethyst segments are inset
  // in it. A short arc of light goes round it every few seconds (hat-fx.ts).
  const [, u, v] = frame(HALO_N, [1, 0, 0]);
  // (v0.0.41: R 3.4 -> 5 and a thicker section, 0.92 x 0.64 -> 1.2 x 0.9: from 300 units at 1080p the old ring was
  // about 24 px wide and 10 tall, the new one about 34 by 19.)
  const R = 5, N = 48;
  const at = (a: number, dr: number, dn: number): V3 => add(add(HALO_C, scale(HALO_N, dn)), add(scale(u, Math.cos(a) * (R + dr)), scale(v, Math.sin(a) * (R + dr))));
  const SEC = 6;
  const sec: [number, number][] = Array.from({ length: SEC }, (_, j) => [Math.cos((j / SEC) * Math.PI * 2) * 1.2, Math.sin((j / SEC) * Math.PI * 2) * 0.9]);
  const rows: V3[][] = [];
  for (let i = 0; i <= N; i++) rows.push(sec.map(([dr, dn]) => at((i / N) * Math.PI * 2, dr, dn)));
  // Face k of the section sits between points k and k + 1: its direction is (k + 0.5) * 60 degrees (0 = outward).
  const faceTone = (k: number, top: number, out: number, inn: number, under: number) => {
    const s = Math.sin(((k + 0.5) / SEC) * Math.PI * 2), c = Math.cos(((k + 0.5) / SEC) * Math.PI * 2);
    return s > 0.6 ? top : s < -0.6 ? under : c > 0 ? out : inn;
  };
  const inset = (i: number) => [8, 24, 40].some((m) => Math.abs(i - m) <= 1);
  // A dark amethyst seam either side of each inset, so it reads as set into the ring rather than painted on.
  const seam = (i: number) => [8, 24, 40].some((m) => Math.abs(i - m) === 2);
  b.surface(rows, {
    closed: true,
    paint: (i, k) =>
      seam(i)
        ? fx(FX.haloInset, faceTone(k, GEM.violet3, 0x2a1f66, 0x2a1f66, 0x1c1446))
        : inset(i)
          ? fx(FX.haloInset, faceTone(k, 0xb9a6ff, GEM.violet, GEM.violet2, GEM.violet3))
          : fx(FX.halo, faceTone(k, 0x9ff3e8, GEM.aqua, GEM.aqua2, 0x0f5f6c)),
    weight: () => W,
    flat: true,
    out: (i, k) => sub(rows[i][k], at((i / N) * Math.PI * 2, 0, 0)),
  });
  const g = b.geometry();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 70), 60);
  return g;
}

function circlet(): THREE.BufferGeometry {
  const W = headWeight();
  const b = new Builder();
  // A faceted headband of dark amethyst glass round the hood: one angular crest over the forehead, a thin band that
  // dips toward the nape (under the ears) and a small chevron at the back for the third-person camera. An aqua line is
  // set across the front, broken either side of the crest, with a light that sweeps to and fro along it (hat-fx.ts).
  // Few segments on purpose, so it reads as cut facets.
  const K = 26;
  const rAt = (z: number) => Math.sqrt(Math.max(0.04, 1 - ((z - HOOD_C[2]) / HOOD_R[2]) ** 2));
  /** Band point at angle th (0 = the front, -y) and height z, `out` units off the hood (its radius taken at zr). */
  const pt = (th: number, z: number, zr: number, out: number): V3 => {
    const k = rAt(zr);
    return [HOOD_C[0] + Math.sin(th) * (HOOD_R[0] * k + out), HOOD_C[1] - Math.cos(th) * (HOOD_R[1] * k + out), z];
  };
  // Per angle: the band's foot height (front high, back low), its height (the plate in front), how far it stands off.
  const front = (th: number) => Math.pow(Math.max(0, Math.cos(th)), 1.6);
  const foot = (th: number) => 72.0 + 1.9 * (0.5 + 0.5 * Math.cos(th));
  const ang = (th: number) => Math.abs(Math.atan2(Math.sin(th), Math.cos(th)));
  const crest = (th: number) => Math.max(0, 1 - ang(th) / 0.62);
  const back = (th: number) => Math.max(0, 1 - (Math.PI - ang(th)) / 0.42);
  // (v0.1.0: 0.42 -> 0.95 round the sides and a taller chevron: it was a line from anywhere but close in front.)
  const tall = (th: number) => 0.95 + 0.35 * front(th) + 1.9 * crest(th) + 1.15 * back(th);
  // Rows across the band, bottom to top: [height fraction, standoff]; the line is the strip between rows 3 and 4.
  const prof: [number, number][] = [[0, 0.05], [0, 0.42], [0.3, 0.5], [0.44, 0.56], [0.54, 0.56], [0.72, 0.5], [1, 0.4], [1, 0.02]];
  const rows: V3[][] = prof.map(([f, o]) =>
    Array.from({ length: K }, (_, j) => {
      const th = (j / K) * Math.PI * 2;
      const zb = foot(th), h = tall(th);
      // Lean the plate in a little less than the dome does, so it stands up like a visor.
      // (No higher than the hood's shoulder: past its top the crest hooked forward.)
      return pt(th, zb + f * h, zb + Math.min(f * h * 0.55, 0.95), o + 0.1 * front(th) * f);
    }),
  );
  const DARK = 0x231b52, MID = 0x342a78, LIGHT = 0x4d3fa6, RIM = 0x8f72ff;
  b.surface(rows, {
    closed: true,
    flat: true,
    paint: (i, k) => {
      const th = ((k + 0.5) / K) * Math.PI * 2;
      // The line: across the forehead, broken either side of the crest.
      if (i === 3) return front(th) > 0.12 && Math.abs(ang(th) - 0.5) > 0.09 ? fx(FX.line, GEM.aqua) : fixed(RIM);
      if (i === 5) return fixed(RIM); // top bevel
      // The lower edge goes darker under the crest, to part it from a hood trim of the same amethyst.
      if (i === 0 || i === 1) return fixed(front(th) > 0.5 ? 0x150f33 : DARK);
      if (i === 6) return fixed(DARK);
      return fixed(k % 2 ? MID : i < 3 ? DARK : LIGHT);
    },
    weight: () => W,
    out: (i, k) => sub(rows[i][k], [HOOD_C[0], HOOD_C[1], rows[i][k][2] - (i === 0 ? 1 : i === prof.length - 1 ? -1 : 0)]),
  });
  const g = b.geometry();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 70), 60);
  return g;
}

// ---------------------------------------------------------------------------------------------
// High Roller

/** A gold coin standing on edge at c, its faces toward `t` (flat-shaded rim, a raised face disc each side). */
function coin(b: Builder, c: V3, t: V3, W: Wt): void {
  const [, u, v] = frame(t, [0, 0, 1]);
  const R = 1.95, H = 0.27, N = 20;
  const at = (h: number): V3 => add(c, scale(t, h));
  const GOLD = 0xffcf4a, RIM = 0xc9921f, FACE = 0xffe08a, EDGE = 0xa8761a;
  const rows = [ring(at(-H), u, v, 0, 0, N), ring(at(-H), u, v, R, R, N), ring(at(H), u, v, R, R, N), ring(at(H), u, v, 0, 0, N)];
  b.surface(rows, { paint: (i, k) => fx(FX.orbit, i === 1 ? (k % 2 ? RIM : EDGE) : GOLD), weight: () => W, flat: true, out: (i, k) => (i === 0 ? scale(t, -1) : i === 3 ? t : sub(rows[i][k], at(0))) });
  for (const sgn of [-1, 1]) {
    const f = [ring(at(sgn * H), u, v, R * 0.66, R * 0.66, N), ring(at(sgn * (H + 0.09)), u, v, R * 0.6, R * 0.6, N), ring(at(sgn * (H + 0.09)), u, v, 0, 0, N)];
    b.surface(f, { paint: (i) => fx(FX.orbit, i === 0 ? RIM : FACE), weight: () => W, flat: true, out: (i, k) => (i === 2 ? scale(t, sgn) : sub(f[i][k], at(0))) });
    // A small bar across each face (a stamped mark), our own and plain.
    const m = [ring(add(at(sgn * (H + 0.09)), scale(v, 0.55)), u, t, 0.17, 0.08, 6), ring(add(at(sgn * (H + 0.09)), scale(v, -0.55)), u, t, 0.17, 0.08, 6)];
    b.surface(m, { paint: () => fx(FX.orbit, RIM), weight: () => W, capStart: fx(FX.orbit, RIM), capEnd: fx(FX.orbit, RIM) });
  }
}

function luckyCoins(): THREE.BufferGeometry {
  const W = headWeight();
  const b = new Builder();
  // Four gold coins on the Gem Orbit's ring (hat-fx.ts code 12: the ring turns, each coin flips on its own axis and
  // bobs, one at a time pops and catches a shine), faces turned outward at rest.
  for (let i = 0; i < 4; i++) {
    const a = orbitAngle(i);
    coin(b, add(ORBIT_C, [Math.cos(a) * ORBIT_R, Math.sin(a) * ORBIT_R, 0]), [Math.cos(a), Math.sin(a), 0], W);
  }
  const g = b.geometry();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 70), 60);
  return g;
}

function dealerVisor(): THREE.BufferGeometry {
  const W = headWeight();
  const b = new Builder();
  // A dealer's eyeshade: a black band round the hood with gold piping and a gold slide buckle at the back, and a curved
  // shade of green celluloid over the forehead: a real slab (v0.0.42; it was a single sheet, a green line from most
  // angles) dipping toward its front edge, a paler bevel and gold piping along that edge, a darker underside.
  const K = 32;
  const rAt = (z: number) => Math.sqrt(Math.max(0.04, 1 - ((z - HOOD_C[2]) / HOOD_R[2]) ** 2));
  const pt = (th: number, z: number, out: number): V3 => {
    const k = rAt(z);
    return [HOOD_C[0] + Math.sin(th) * (HOOD_R[0] * k + out), HOOD_C[1] - Math.cos(th) * (HOOD_R[1] * k + out), z];
  };
  const foot = (th: number) => 72.3 + 1.5 * (0.5 + 0.5 * Math.cos(th));
  const BAND = 0x111216, GOLD = 0xe0b13a, SHADE = 0x1e9a5a, SHADE2 = 0x167a47, EDGE = 0x5fd896;
  const BH = 0.95;
  const prof: [number, number][] = [[0, 0.04], [0, 0.34], [0.14, 0.4], [0.86, 0.4], [1, 0.34], [1, 0.04]];
  const band = prof.map(([f, o]) => Array.from({ length: K }, (_, j) => {
    const th = (j / K) * Math.PI * 2;
    return pt(th, foot(th) + f * BH, o);
  }));
  b.surface(band, { closed: true, paint: (i) => fixed(i === 2 || i === 4 ? GOLD : BAND), weight: () => W, out: (i, k) => sub(band[i][k], [HOOD_C[0], HOOD_C[1], band[i][k][2]]) });
  // The slide buckle at the back of the band (what the chase camera sees).
  {
    const c = pt(Math.PI, foot(Math.PI) + BH / 2, 0.46);
    const frameRing = ring(c, [1, 0, 0], [0, 0, 1], 0.72, 0.5, 16, 4);
    b.tube([...frameRing, frameRing[0]], 0.11, 6, [0, 1, 0], () => fixed(GOLD), () => W, false);
    b.tube([add(c, [0, 0.02, -0.5]), add(c, [0, 0.06, 0.5])], 0.08, 6, [1, 0, 0], () => fixed(GOLD), () => W);
  }
  // The shade: from the band's front, out and forward, dipping toward its edge, round the front 150 degrees.
  const S = 16, A = (75 * Math.PI) / 180, T = 0.2;
  const R = [0, 0.3, 0.6, 0.86, 1];
  const at = (r: number, j: number, lift: number): V3 => {
    const th = -A + (2 * A * j) / S;
    const base = pt(th, foot(th) + BH * 0.72, 0.38);
    const outDir: V3 = norm([Math.sin(th), -Math.cos(th), 0]);
    const reach = 3.5 * (0.72 + 0.28 * Math.cos(th)) * r;
    // Thinner toward the edge; the ends of the arc taper into the band.
    const thick = lift * T * (1 - 0.45 * r) * Math.min(1, (1 - Math.abs(th) / A) * 5 + 0.25);
    return add(base, add(scale(outDir, reach), [0, 0, -1.25 * r * r + 0.22 * r + thick]));
  };
  const top = R.map((r) => Array.from({ length: S + 1 }, (_, j) => at(r, j, 1)));
  const under = R.map((r) => Array.from({ length: S + 1 }, (_, j) => at(r, j, -1)));
  b.surface(top, { closed: false, paint: (i) => fixed(i === 3 ? EDGE : i === 1 ? SHADE2 : SHADE), weight: () => W, out: () => [0, 0, 1] });
  b.surface(under, { closed: false, paint: () => fixed(SHADE2), weight: () => W, out: () => [0, 0, -1] });
  // Its front edge, closed, with the piping along it; and the two ends.
  b.surface([top[R.length - 1], under[R.length - 1]], { closed: false, paint: () => fixed(EDGE), weight: () => W, out: (_i, k) => sub(top[R.length - 1][k], top[R.length - 2][k]) });
  b.tube(top[R.length - 1].map((p, j) => scale(add(p, under[R.length - 1][j]), 0.5)), 0.13, 6, [0, 0, 1], () => fixed(GOLD), () => W);
  for (const j of [0, S]) b.surface([top.map((row) => row[j]), under.map((row) => row[j])], { closed: false, paint: () => fixed(SHADE2), weight: () => W, out: () => [j === 0 ? -1 : 1, 0, 0] });
  const g = b.geometry();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 70), 60);
  return g;
}

// ---------------------------------------------------------------------------------------------
// Borealis

function auroraRibbon(): THREE.BufferGeometry {
  const W = headWeight();
  const b = new Builder();
  // A ribbon of light floating round the ears: a wavy band (it rises and dips three times round), green at its foot
  // into teal and violet at its top, self-lit with a swell flowing round it (hat-fx.ts code 11).
  // (v0.0.41: a curtain, not a strip: R 3.6 -> 4.8, H 1.35 -> 3.8, deeper waves. The strip read as a squiggle.)
  const R = 7.1, N = 72, H = 3.1;
  const rows: V3[][] = [0, 0.33, 0.66, 1].map((f) =>
    Array.from({ length: N }, (_, j) => {
      const a = (j / N) * Math.PI * 2;
      const r = R + 0.45 * Math.sin(a * 2 + 0.6);
      return add(AURORA_C, [Math.cos(a) * r, Math.sin(a) * r, 0.6 * Math.sin(a * 3) + (f - 0.5) * H * (0.8 + 0.2 * Math.cos(a * 3)) - AURORA_TILT * Math.sin(a) * r]);
    }),
  );
  const COL = [0x3ff0a0, 0x2fd6c8, 0x8a6bff];
  b.surface(rows, { closed: true, paint: (i) => fx(FX.aurora, COL[i]), weight: () => W, out: (i, k) => sub(rows[i][k], [AURORA_C[0], AURORA_C[1], rows[i][k][2]]) });
  const g = b.geometry();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 70), 60);
  return g;
}

/** A toy cap over the hood; the rotor sits forward of the ears so it can turn freely. */
function propellerCap(): THREE.BufferGeometry {
  const b = new Builder(), W = headWeight();
  const RED = 0xec2342, BLUE = 0x128ad1, YELLOW = 0xffcf3d, GREEN = 0x21ae70;
  const colors = [RED, GREEN, BLUE, YELLOW, RED, GREEN];
  // Follow the hood closely, like the Carrot Beanie, with openings around the ear roots.
  // Lift only the forehead over the hood trim: shearing the whole dome pushed the back into the hood.
  const dome = (x: number, y: number): V3 => {
    const radius2 = (x / 5.85) ** 2 + ((y - 0.55) / 6.35) ** 2;
    // Add 0.6 units at the crown, tapering to zero at the fitted rim and bill seam.
    const lift = 0.6 * Math.max(0, 1 - radius2 / (0.83 ** 2));
    return [x, y, 69.45 + 0.24 * Math.max(0, 0.55 - y) + 6.65 * Math.sqrt(Math.max(0, 1 - radius2)) + lift];
  };
  const normal = (p: V3): V3 => {
    const radius2 = (p[0] / 5.85) ** 2 + ((p[1] - 0.55) / 6.35) ** 2;
    const slope = 6.65 / Math.sqrt(Math.max(0.001, 1 - radius2)) + (radius2 < 0.83 ** 2 ? 1.2 / (0.83 ** 2) : 0);
    return norm([slope * p[0] / (5.85 ** 2), slope * (p[1] - 0.55) / (6.35 ** 2) + (p[1] < 0.55 ? 0.24 : 0), 1]);
  };
  const holes = [-1, 1].map(side => Array.from({ length: 32 }, (_, k): V3 => {
    const a = k / 32 * Math.PI * 2;
    return dome(side * 2.65 + 1.95 * Math.cos(a), 1.6 + 1.25 * Math.sin(a));
  }));
  // Subtract a convex opening by keeping each outside half-plane fragment. Intersections
  // are projected back onto the dome, giving the opening a continuous, curved edge.
  const subtractHole = (polygon: V3[], hole: V3[]): V3[][] => {
    // Most dome triangles miss the opening entirely; avoid splitting those into slivers.
    if (hole.some((a, i) => {
      const c = hole[(i + 1) % hole.length];
      return polygon.every(p => (c[0] - a[0]) * (p[1] - a[1]) - (c[1] - a[1]) * (p[0] - a[0]) <= 0);
    })) return [polygon];
    let inside = polygon;
    const outside: V3[][] = [];
    for (let i = 0; i < hole.length && inside.length; i++) {
      const a = hole[i], c = hole[(i + 1) % hole.length];
      const distance = (p: V3) => (c[0] - a[0]) * (p[1] - a[1]) - (c[1] - a[1]) * (p[0] - a[0]);
      const keep: V3[] = [], cut: V3[] = [];
      for (let j = 0; j < inside.length; j++) {
        const p = inside[j], q = inside[(j + 1) % inside.length];
        const dp = distance(p), dq = distance(q);
        (dp >= 0 ? keep : cut).push(p);
        if ((dp >= 0) !== (dq >= 0)) {
          const t = dp / (dp - dq);
          const hit = dome(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t);
          keep.push(hit); cut.push(hit);
        }
      }
      if (cut.length >= 3) outside.push(cut);
      inside = keep;
    }
    return outside;
  };
  const SEG = 72, ROWS = 14;
  const point = (i: number, k: number): V3 => {
    const r = 0.83 * Math.sin(i / ROWS * Math.PI / 2), a = k / SEG * Math.PI * 2;
    return dome(5.85 * r * Math.cos(a), 0.55 + 6.35 * r * Math.sin(a));
  };
  for (let i = 0; i < ROWS; i++) for (let k = 0; k < SEG; k++) {
    const a = point(i, k), c = point(i + 1, k + 1);
    for (const triangle of [[a, point(i, k + 1), c], [a, c, point(i + 1, k)]]) {
      let parts = [triangle];
      for (const hole of holes) parts = parts.flatMap(p => subtractHole(p, hole));
      for (const poly of parts) for (let j = 1; j + 1 < poly.length; j++) {
        const [p, q, r] = [poly[0], poly[j], poly[j + 1]];
        b.tri(p, q, r, normal(p), normal(q), normal(r), fixed(colors[Math.floor(k / 12)]), W, W, W);
      }
    }
  }
  for (const hole of holes) {
    const path = [...hole, hole[0]].map(p => add(p, [0, 0, 0.06]));
    b.tube(path, 0.065, 8, [0, 0, 1], () => fixed(BLUE), () => W, false);
  }
  const edge = Array.from({ length: SEG + 1 }, (_, k) => point(ROWS, k));
  b.tube(edge, 0.09, 8, [0, 0, 1], () => fixed(BLUE), () => W, false);
  const blob = (p: V3, size: V3, paint: Paint) => b.surface(b.ellipsoidRows(p, size, [0, 0, 1], [1, 0, 0], 24, 8), { paint: () => paint, weight: () => W, closed: true });
  // A baseball-cap bill: a broad rounded rectangle projecting from the forehead,
  // with almost straight sides, rounded front corners and a gentle crosswise bend.
  const bill = Array.from({ length: 7 }, (_, row) => {
    const f = row / 6;
    return Array.from({ length: 33 }, (_, k): V3 => {
      const t = -1 + 2 * k / 32;
      const arc = t * Math.PI / 2;
      const x = 4.35 * Math.sin(arc);
      const y = 0.55 - 6.35 * 0.83 * Math.sqrt(1 - (x / (5.85 * 0.83)) ** 2);
      const base = dome(x, y);
      // An elliptical nose meets the side edges tangentially, without pointed corners.
      const tip: V3 = [4.45 * Math.sin(arc), -6.8 - 2.2 * Math.cos(arc), 73.95 - 0.65 * Math.sin(arc) ** 2];
      return [base[0] + (tip[0] - base[0]) * f, base[1] + (tip[1] - base[1]) * f, base[2] + (tip[2] - base[2]) * f];
    });
  });
  const underside = bill.map(row => row.map(p => add(p, [0, 0, -0.16])));
  b.surface(bill, { closed: false, paint: () => fixed(BLUE), weight: () => W, out: () => [0, 0, 1] });
  b.surface(underside, { closed: false, paint: () => fixed(0x086dab), weight: () => W, out: () => [0, 0, -1] });
  b.surface([bill[6], underside[6]], { closed: false, paint: () => fixed(BLUE), weight: () => W, out: () => [0, -1, 0] });
  for (const k of [0, 32]) b.surface([bill.map(row => row[k]), underside.map(row => row[k])], {
    closed: false, paint: () => fixed(BLUE), weight: () => W, out: () => [k === 0 ? -1 : 1, 0, 0],
  });
  // (v0.1.0: the rotor is half as wide again and its blades thicker, on a stouter spindle further forward: it was two
  // slivers that vanished past a few steps away.)
  const PY = PROPELLER_C[1], FOOT = dome(0, PY)[2];
  blob([0, PY, FOOT + 0.1], [0.8, 0.8, 0.42], fixed(RED));
  b.surface([ring([0, PY, FOOT], [1, 0, 0], [0, 1, 0], 0.26, 0.26, 12), ring(PROPELLER_C, [1, 0, 0], [0, 1, 0], 0.26, 0.26, 12)], {
    paint: () => fixed(0xffe6a0), weight: () => W, capEnd: fixed(YELLOW),
  });
  for (const [f, color] of [[0.42, 0x7657cd], [0.78, YELLOW]]) blob([0, PY, FOOT + (PROPELLER_C[2] - FOOT) * f], [0.42, 0.42, 0.4], fixed(color));
  // Accent -1 rotates position and normal in the shared hat shader, before head skinning. A blade each way, one of each
  // colour, twisted like a rotor's.
  for (const side of [-1, 1]) {
    const c = add(PROPELLER_C, [side * 2.35, 0, 0]), tw = 0.32 * side, u: V3 = [0, Math.cos(tw), Math.sin(tw)], n: V3 = [0, -Math.sin(tw), Math.cos(tw)];
    const rows = b.ellipsoidRows([0, 0, 0], [1, 1, 1], [0, 0, 1], [1, 0, 0], 18, 8).map((row) => row.map(([x, y, z]): V3 => add(c, add([x * 2.35, 0, 0], add(scale(u, y * (0.62 + 0.3 * x * side)), scale(n, z * 0.17))))));
    b.surface(rows, { paint: () => ({ code: -1, color: side > 0 ? BLUE : RED }), weight: () => W });
  }
  blob(add(PROPELLER_C, [0, 0, 0.12]), [0.52, 0.52, 0.4], fixed(YELLOW));
  const g = b.geometry();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 70), 60);
  return g;
}

/** A sleepy capybara loaf resting on the forehead, forward of the bunny ear roots. */
function capybara(): THREE.BufferGeometry {
  const b = new Builder(), W = headWeight();
  const FUR = 0xa97848, HEAD = 0xb88955, MUZZLE = 0xc99c68, DARK = 0x493020, EAR = 0x805232;
  // Slightly squared volumes give the capybara its barrel body and blunt muzzle.
  const blob = (c: V3, r: V3, color: number, square = 1, seg = 24, rows = 12, code = -2) => {
    const points = b.ellipsoidRows([0, 0, 0], [1, 1, 1], [0, 0, 1], [1, 0, 0], seg, rows)
      .map(row => row.map(p => p.map((v, i) => c[i] + Math.sign(v) * Math.pow(Math.abs(v), square) * r[i]) as V3));
    // The longer rump narrows between the bunny ear roots.
    if (color === FUR && c[0] === 0) for (const row of points) for (const p of row) {
      p[0] *= 1 - 0.38 * Math.max(0, Math.min(1, (p[1] + 0.5) / 2.1));
    }
    b.surface(points, { closed: true, paint: () => ({ code, color }), weight: () => W, out: (i, k) => sub(points[i][k], c) });
  };
  blob([0, -0.55, 76.95], [2.25, 2.25, 1.85], FUR, 0.82);
  // Four tucked paws make the contact with the curved hood intentional.
  for (const side of [-1, 1]) {
    blob([side * 1.35, -0.2, 75.5], [0.65, 0.85, 0.65], FUR);
    blob([side * 1.55, -3.25, 75.65], [0.62, 0.9, 1.05], HEAD);
  }
  blob([0, -3.45, 77.65], [2.2, 1.65, 1.65], HEAD, 0.72);
  blob([0, -4.75, 77.2], [1.85, 0.85, 1.05], MUZZLE, 0.66);
  for (const side of [-1, 1]) {
    // Small round ears, with recessed-looking warm brown centres.
    blob([side * 1.6, -2.9, 79.1], [0.55, 0.4, 0.65], FUR);
    blob([side * 1.6, -3.23, 79.17], [0.32, 0.12, 0.39], EAR);
    // The shared shader opens these sleepy lids with horizontal bhop speed.
    blob([side * 1.65, -4.77, 78.25], [0.26, 0.15, 0.37], DARK, 1, 16, 8, -3);
    blob([side * 0.57, -5.59, 77.55], [0.16, 0.07, 0.11], DARK, 1, 12, 6);
  }
  // A flat resting mouth becomes a small surprised "o" at high speed.
  const mouth = Array.from({ length: 25 }, (_, i): V3 => {
    const a = i / 24 * Math.PI * 2;
    return [0.42 * Math.cos(a), -5.61, 76.86 + 0.32 * Math.sin(a)];
  });
  b.tube(mouth, 0.055, 8, [0, -1, 0], () => ({ code: -4, color: DARK }), () => W);
  const g = b.geometry();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 70), 60);
  return g;
}

/** Maxwell the tuxedo cat loaf perched on the forehead, with iconic eyes and bhop-driven spin, hop and facial reactions. */
function maxwell(): THREE.BufferGeometry {
  const b = new Builder(), W = headWeight();
  const FUR = 0x161820, HEAD = 0x1d202a, EAR_OUT = 0x12141b, EAR_IN = 0x2a262c, WHITE = 0xf0f3f8, CREAM = 0xdad5cd, NOSE = 0x322b30, EYE_RIM = 0x8e9682, PUPIL = 0x090a0d;
  const blob = (c: V3, r: V3, color: number, square = 1, seg = 24, rows = 12, code = -5) => {
    const points = b.ellipsoidRows([0, 0, 0], [1, 1, 1], [0, 0, 1], [1, 0, 0], seg, rows)
      .map(row => row.map(p => p.map((v, i) => c[i] + Math.sign(v) * Math.pow(Math.abs(v), square) * r[i]) as V3));
    if (color === FUR && c[0] === 0) for (const row of points) for (const p of row) {
      // Taper the rear of the cat loaf between the bunny ear roots and arch the back like the classic low-poly Maxwell loaf.
      p[0] *= 1 - 0.38 * Math.max(0, Math.min(1, (p[1] + 0.5) / 2.2));
      if (p[2] > c[2]) p[2] += 0.34 * Math.max(0, 1 - ((p[1] + 0.4) / 1.95) ** 2);
    }
    b.surface(points, { closed: true, paint: () => ({ code, color }), weight: () => W, out: (i, k) => sub(points[i][k], c) });
  };
  // Arched tuxedo cat loaf body and shoulders centered around the forehead pivot so it can spin cleanly in place.
  blob([0, -0.7, 76.92], [2.1, 2.22, 1.82], FUR, 0.76);
  for (const side of [-1, 1]) {
    blob([side * 1.28, -2.42, 76.34], [0.74, 0.94, 0.96], HEAD, 0.84);
    // Four tucked white socks resting cleanly on the curved hood.
    blob([side * 1.32, -0.45, 75.46], [0.56, 0.78, 0.56], WHITE, 0.82);
    blob([side * 1.08, -3.12, 75.48], [0.56, 0.8, 0.54], WHITE, 0.78);
  }
  // Prominent white tuxedo chest bib under the chin.
  blob([0, -2.52, 76.42], [1.38, 0.8, 1.1], WHITE, 0.84);
  blob([0, -2.84, 75.78], [1.16, 0.68, 0.62], WHITE, 0.84);
  // Broad low-poly rounded cat head and snout bridge.
  blob([0, -3.32, 77.72], [1.94, 1.46, 1.42], HEAD, 0.82);
  blob([0, -4.28, 77.42], [1.34, 0.68, 0.74], HEAD, 0.78);
  // Plump cream/white peanut whisker pads and chin under the dark face.
  for (const side of [-1, 1]) blob([side * 0.58, -4.68, 76.96], [0.68, 0.52, 0.44], CREAM, 0.8);
  blob([0, -4.58, 76.64], [0.58, 0.42, 0.28], WHITE, 0.85);
  blob([0, -5.12, 77.22], [0.28, 0.16, 0.17], NOSE, 0.75, 14, 8);
  for (const side of [-1, 1]) {
    // Wide-set pointed cat ears angled slightly outward like the Source Dingus / Maxwell mesh.
    const earRows = [0, 0.28, 0.62, 0.88, 1].map(f => {
      const s = 1 - 0.86 * Math.pow(f, 1.15);
      const c: V3 = [side * (1.26 + 0.64 * f), -3.14 - 0.12 * f, 78.66 + 1.72 * f];
      return ring(c, norm([side * 0.92, 0.16, -0.34]), norm([-side * 0.16, 0.98, -0.1]), 0.68 * s, 0.4 * s, 16, 1.65);
    });
    b.surface(earRows, { closed: true, paint: () => ({ code: -5, color: EAR_OUT }), weight: () => W, capEnd: { code: -5, color: EAR_OUT } });
    const innerRows = [0.08, 0.45, 0.82].map(f => {
      const s = 1 - 0.82 * f;
      const c: V3 = [side * (1.28 + 0.56 * f), -3.4 - 0.08 * f, 78.78 + 1.38 * f];
      return ring(c, [1, 0, 0], [0, 0, 1], 0.34 * s, 0.4 * s, 12, 1.6);
    });
    b.surface(innerRows, { closed: true, paint: () => ({ code: -5, color: EAR_IN }), weight: () => W, capEnd: { code: -5, color: EAR_IN } });
    // Maxwell's iconic eyes: pale sage-grey outer iris ring, huge dark glossy oval eye, and off-center white catchlight.
    blob([side * 0.94, -4.52, 77.78], [0.46, 0.2, 0.39], EYE_RIM, 0.86, 16, 8, -6);
    blob([side * 0.95, -4.64, 77.78], [0.35, 0.16, 0.31], PUPIL, 0.88, 16, 8, -6);
    blob([side * 0.82, -4.77, 77.91], [0.13, 0.08, 0.12], WHITE, 0.9, 12, 6, -6);
    blob([side * 1.07, -4.75, 77.67], [0.065, 0.05, 0.06], WHITE, 0.9, 10, 6, -6);
    // Crisp white whiskers fanning out from each cheek and brow.
    b.tube([[side * 0.85, -4.42, 78.26], [side * 1.35, -4.3, 78.58], [side * 1.82, -4.15, 78.78]], 0.032, 6, [0, 0, 1], () => ({ code: -5, color: WHITE }), () => W);
    b.tube([[side * 1.05, -4.68, 77.06], [side * 1.72, -4.56, 77.12], [side * 2.38, -4.38, 77.14]], 0.04, 6, [0, 0, 1], () => ({ code: -5, color: WHITE }), () => W);
    b.tube([[side * 1.02, -4.64, 76.88], [side * 1.68, -4.52, 76.82], [side * 2.28, -4.34, 76.74]], 0.038, 6, [0, 0, 1], () => ({ code: -5, color: WHITE }), () => W);
  }
  // Small mouth under the peanut whisker pads that opens into a surprised "o" at high speed.
  const mouth = Array.from({ length: 21 }, (_, i): V3 => {
    const a = i / 20 * Math.PI * 2;
    return [0.32 * Math.cos(a), -4.94, 76.76 + 0.24 * Math.sin(a)];
  });
  b.tube(mouth, 0.046, 8, [0, -1, 0], () => ({ code: -7, color: NOSE }), () => W);
  // Curled dark tail tucked closely behind the rump so it clears the bunny ears while spinning.
  const tail: V3[] = [
    [0, 1.18, 75.84],
    [0.52, 1.42, 75.92],
    [1.04, 1.32, 76.06],
    [1.36, 0.92, 76.22],
    [1.44, 0.38, 76.38],
  ];
  b.tube(tail, i => 0.34 - 0.025 * i, 10, [0, 0, 1], i => ({ code: -8, color: i >= 4 ? WHITE : EAR_OUT }), () => W);
  const g = b.geometry();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 70), 60);
  return g;
}
/**
 * Silver Wreath (First T10, v0.0.37): two branches of small silver leaves round the hood, from a join at the back to
 * a gap over the brow, lower at the front than at the back like a worn wreath. Leaves alternate above and below a thin
 * stem and shrink towards the front. Two tones (light face out, a cooler shade in); static, no hat-fx.
 */
function wreath(): THREE.BufferGeometry {
  const W = headWeight();
  const b = new Builder();
  // (v0.1.0: metal, hat-detail.ts, a little darker than it was: flat near-white leaves were lost on a pale hood.)
  const SILVER = 0xd3dae6, SILVER2 = 0xa3adc0, SHADE = 0x6f788c, STEM = 0x596176;
  // Where the Circlet sits: high at the front, low at the nape; the branches stop short of the face opening. a: 90 deg = the back, 270 = the face.
  const Z = (a: number) => 72.9 - 0.85 * Math.sin(a);
  /** On the hood (HOOD_C / HOOD_R) at the wreath's height, a little proud of it. */
  const pos = (a: number): V3 => {
    const z = Z(a);
    const f = Math.sqrt(Math.max(0.04, 1 - ((z - HOOD_C[2]) / HOOD_R[2]) ** 2));
    return [(HOOD_R[0] * f + 0.18) * Math.cos(a), HOOD_C[1] + (HOOD_R[1] * f + 0.18) * Math.sin(a), z];
  };
  /** The hood's outward normal there (the ellipsoid's gradient), so the leaves lie along it. */
  const outAt = (a: number): V3 => {
    const p = pos(a);
    return norm([p[0] / HOOD_R[0] ** 2, (p[1] - HOOD_C[1]) / HOOD_R[1] ** 2, (p[2] - HOOD_C[2]) / HOOD_R[2] ** 2]);
  };
  const rad = (d: number) => (d * Math.PI) / 180;
  // (v0.0.41, for play distance: the branches reach further round to the brow, GAP 52 -> 36; the leaves are a third
  // longer and wider and lift off the hood, LIFT, so their points show round the head's outline. Lying flat they were
  // silver on a pale hood, seen as a few spikes at one temple.)
  const BACK = 90, GAP = 36, STEPS = 12, LIFT = 0.5;
  for (const dir of [1, -1]) {
    const end = BACK + dir * (180 - GAP);
    // The stem.
    const path: V3[] = [];
    for (let i = 0; i <= 24; i++) path.push(pos(rad(BACK + ((end - BACK) * i) / 24)));
    b.tube(path, 0.15, 6, [0, 0, 1], () => fixed(STEM), () => W);
    // The leaves, base on the stem, pointing the way the branch grows.
    for (let i = 0; i < STEPS; i++) {
      const s = (i + 0.5) / STEPS;
      const a = rad(BACK + (end - BACK) * s);
      const base = pos(a);
      const grow = norm(sub(pos(a + dir * 0.02), pos(a - dir * 0.02)));
      const out = outAt(a);
      let up = norm(cross(out, grow));
      if (up[2] < 0) up = scale(up, -1);
      const side = i % 2 ? -1 : 1;
      const tilt = rad(44);
      const d = norm(add(add(scale(grow, Math.cos(tilt)), scale(up, side * Math.sin(tilt))), scale(out, LIFT)));
      // Slim and pointed (widest a third of the way up), folded along the midrib so the two halves catch light apart.
      const L = 3.4 - 1.0 * s, Wd = 0.34 * L, T = 0.09, FOLD = 0.35;
      const across = norm(cross(out, d));
      const SEG = 8;
      const rows: V3[][] = [];
      for (let r = 0; r <= 7; r++) {
        const t = r / 7;
        const q = add(add(base, scale(d, L * t)), scale(out, 0.14 * Math.sin(Math.PI * t)));
        const w = Wd * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.75)), 0.9);
        rows.push([...Array(SEG)].map((_, k) => {
          const th = (k / SEG) * Math.PI * 2, c = Math.cos(th), sn = Math.sin(th);
          return add(q, add(scale(across, w * c), scale(out, T * sn + FOLD * w * (1 - Math.abs(c)) * (sn > 0 ? 1 : 0.6))));
        }));
      }
      b.surface(rows, { flat: true, paint: (_, k) => fixed(k < SEG / 2 ? (k === 1 || k === 2 ? SILVER : SILVER2) : SHADE), weight: () => W });
    }
  }
  const g = b.geometry();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 70), 60);
  return g;
}

/**
 * Starfish (Tidepool, Supporter, v0.0.38): a coral starfish clinging to the side of the hood like a hair clip,
 * five plump arms curving with the hood, a paler bumpy line down each. Static.
 */
function starfish(): THREE.BufferGeometry {
  const W = headWeight();
  const b = new Builder();
  const CORAL = 0xff7f6e, CORAL2 = 0xe25c4c, PALE = 0xffd8cc;
  const rad = (d: number) => (d * Math.PI) / 180;
  /** A point on the hood (a: around it, 270 deg = the face; z: height), `out` units proud of it. */
  const on = (a: number, z: number, out: number): V3 => {
    const f = Math.sqrt(Math.max(0.04, 1 - ((z - HOOD_C[2]) / HOOD_R[2]) ** 2));
    return [(HOOD_R[0] * f + out) * Math.cos(a), HOOD_C[1] + (HOOD_R[1] * f + out) * Math.sin(a), z];
  };
  const normalAt = (p: V3): V3 => norm([p[0] / HOOD_R[0] ** 2, (p[1] - HOOD_C[1]) / HOOD_R[1] ** 2, (p[2] - HOOD_C[2]) / HOOD_R[2] ** 2]);
  // (v0.1.0: on the side, below the right ear. On the front corner, 212 at 75.3, the ears hid it from the chase camera.)
  const A0 = rad(168), Z0 = 71.6;
  const centre = on(A0, Z0, 0.25);
  const n0 = normalAt(centre);
  // Tangent frame at the centre: e1 round the hood, e2 up it.
  const e1 = norm(cross([0, 0, 1], n0));
  const e2 = norm(cross(n0, e1));
  // (v0.0.42: plump arms with a ridge, a row of pale bumps down each instead of candy stripes, the tips lifting off
  // the hood; a size up. Wet, under a glossy coat: hat-detail.ts.)
  const R = 3.7;
  const bead = (p: V3, n: V3, r: number) => b.surface(b.ellipsoidRows(p, [r, r, r * 0.8], n, e1, 8, 4, 0, Math.PI * 0.62), { paint: () => fixed(PALE), weight: () => W, closed: true });
  for (let k = 0; k < 5; k++) {
    const th = rad(90 + k * 72 + 8);
    const dir = norm(add(scale(e1, Math.cos(th)), scale(e2, Math.sin(th))));
    const rows: V3[][] = [];
    const tops: [V3, V3, number][] = [];
    const STEPS = 9;
    for (let i = 0; i <= STEPS; i++) {
      const t = i / STEPS;
      // Follow the hood: step along the tangent, then pull back onto the surface; the last third curls up off it.
      const flat = add(centre, scale(dir, R * t));
      const back = sub(flat, scale(n0, (0.35 * t * t - 0.3 * Math.max(0, t - 0.62) ** 1.5 * 3) * R));
      const n = normalAt(back);
      const w = 1.0 * (1 - 0.82 * Math.pow(t, 1.25)) + 0.07;
      const h = 0.78 * (1 - 0.72 * t) + 0.07;
      const across = norm(cross(n, dir));
      const c = add(back, scale(n, h * 0.5));
      // A rounded triangle in section: flat underneath, a ridge along the top.
      rows.push(ring(c, across, n, w, h, 12, 2).map((q, j) => (j >= 1 && j <= 5 ? add(q, scale(n, h * 0.22 * (1 - Math.abs(j - 3) / 2.5))) : q)));
      tops.push([add(c, scale(n, h * 1.2)), n, w]);
    }
    b.surface(rows, { paint: (_i, j) => fixed(j >= 1 && j <= 4 ? CORAL : CORAL2), weight: () => W, capEnd: fixed(CORAL) });
    // Bumps down the ridge, smaller toward the tip.
    for (const i of [2, 3, 4, 5, 6, 7]) bead(tops[i][0], tops[i][1], 0.2 * tops[i][2] + 0.07);
  }
  // The middle: a dome joining the arms, a ring of bumps round one in the centre.
  const mid = add(centre, scale(n0, 0.3));
  b.surface(b.ellipsoidRows(mid, [1.3, 1.3, 0.75], n0, e1, 12, 6), { paint: (i) => fixed(i < 4 ? CORAL : CORAL2), weight: () => W, closed: true });
  bead(add(mid, scale(n0, 0.7)), n0, 0.26);
  for (let k = 0; k < 5; k++) {
    const th = rad(90 + k * 72 + 44);
    bead(add(mid, add(scale(n0, 0.56), scale(add(scale(e1, Math.cos(th)), scale(e2, Math.sin(th))), 0.7))), n0, 0.17);
  }
  const g = b.geometry();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 70), 60);
  return g;
}

/**
 * Pencil (Workbench, Contributor, v0.0.38): a yellow carpenter's pencil tucked behind the left ear, lying level along
 * the side of the hood with its sharpened tip forward: hexagonal body, bare wood cone, graphite point,
 * brass ferrule and a pink eraser at the back. Static.
 */
function pencil(): THREE.BufferGeometry {
  const W = headWeight();
  const b = new Builder();
  const YELLOW = 0xffc23d, YELLOW2 = 0xe8a92e, WOOD = 0xe8c79a, LEAD = 0x2a2a2e, BRASS = 0xc9a24a, BRASS2 = 0x9a7a30, PINK = 0xf29bae;
  const rad = (d: number) => (d * Math.PI) / 180;
  // On the side of the hood, under the ear's base: the point it rests on, `out` units proud of the surface.
  const a0 = rad(174), z0 = 71.9;
  const f = Math.sqrt(1 - ((z0 - HOOD_C[2]) / HOOD_R[2]) ** 2);
  const rest: V3 = [HOOD_R[0] * f * Math.cos(a0), HOOD_C[1] + HOOD_R[1] * f * Math.sin(a0), z0];
  const nrm = norm([rest[0] / HOOD_R[0] ** 2, (rest[1] - HOOD_C[1]) / HOOD_R[1] ** 2, (rest[2] - HOOD_C[2]) / HOOD_R[2] ** 2]);
  const R = 0.42;
  /** The hood's cloth stands proud of HOOD_R here (its side panel): measured, so the pencil rests on it. */
  const OUT = 0.6;
  const mid = add(rest, scale(nrm, R + OUT));
  // Along the hood toward the face (-y), tipped up a little in the bind pose so it lies level with the head as posed;
  // the eraser end is behind.
  const axis = norm([-0.05, -1, 0.2]);
  const [, u, v] = frame(axis, nrm);
  const L0 = -4.0; // the eraser's back, from mid
  const at = (t: number): V3 => add(mid, scale(axis, L0 + t));
  const hex = (t: number, r: number) => ring(at(t), u, v, r, r, 6, 2, Math.PI / 6);
  const round = (t: number, r: number) => ring(at(t), u, v, r, r, 14);
  // Eraser and ferrule (round), with two raised ridges on the ferrule.
  b.surface([round(0, 0.2), round(0.12, 0.36), round(0.6, 0.39)], { paint: () => fixed(PINK), weight: () => W, capStart: fixed(PINK) });
  const fer = [round(0.6, 0.45), round(0.75, 0.47), round(0.85, 0.45), round(1.0, 0.45), round(1.1, 0.47), round(1.2, 0.45)];
  b.surface(fer, { paint: (i) => fixed(i === 1 || i === 4 ? BRASS2 : BRASS), weight: () => W, capStart: fixed(BRASS), capEnd: fixed(BRASS) });
  // The painted hexagonal body, flat faces in two tones.
  b.surface([hex(1.2, R), hex(6.8, R)], { flat: true, paint: (_i, k) => fixed(k % 2 ? YELLOW2 : YELLOW), weight: () => W });
  // The sharpened end: bare wood, then the graphite point.
  b.surface([hex(6.8, R), hex(7.4, 0.3), hex(8.0, 0.12)], { paint: () => fixed(WOOD), weight: () => W });
  b.surface([hex(8.0, 0.12), hex(8.3, 0.04)], { paint: () => fixed(LEAD), weight: () => W, capEnd: fixed(LEAD) });
  const g = b.geometry();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 70), 60);
  return g;
}

const BUILD: Record<string, () => THREE.BufferGeometry> = {
  "hat-pencil": pencil,
  "hat-wreath": wreath,
  "hat-starfish": starfish,
  "hat-propeller": propellerCap,
  "hat-capybara": capybara,
  "hat-maxwell": maxwell,
  "hat-space-buns": spaceBuns,
  "hat-ponytail": ponytail,
  // The wigs on the bare head (hood down), keyed by headwearKey.
  "hat-space-buns@down": spaceBunsDown,
  "hat-ponytail@down": ponytailDown,
  "hat-oni-mask": oniMask,
  // v0.0.42 (kitsune-mask.ts): pushed up on the side of the head, or (loadout.maskOn) over the face.
  "hat-kitsune-mask": () => kitsuneMask(),
  "hat-kitsune-mask@bune": () => kitsuneMask(undefined, true),
  "hat-kitsune-mask@face": () => kitsuneMaskFace(),
  // v0.0.42 (hair-styles.ts): Spiky Hair and Long Hair, hood up and (the standard bunny) on the bare head.
  "hat-spiky": spiky,
  "hat-spiky@down": spikyDown,
  "hat-long": long,
  "hat-long@down": longDown,
  "hat-founder-crown": founderCrown,
  "hat-tophat": topHat,
  "hat-beanie": beanie,
  "hat-santa": santaHat,
  "hat-gem-orbit": gemOrbit,
  "hat-halo": halo,
  "hat-circlet": circlet,
  "hat-dealer-visor": dealerVisor,
  "hat-lucky-coins": luckyCoins,
  "hat-aurora": auroraRibbon,
  // v0.1.0 (set-items.ts).
  "hat-dash": dashBand,
  "hat-maple": mapleLeaf,
  "hat-maple@bune": mapleLeafBune,
};

const cache = new Map<string, THREE.BufferGeometry>();

/** The builder for a geometry key: a hat's own, or with "@jaw" the same carried onto the jaw (hat-fit.ts onJaw). */
const JAW = "@jaw";
function maker(key: string): (() => THREE.BufferGeometry) | null {
  if (!key.endsWith(JAW)) return BUILD[key] ?? null;
  const make = BUILD[key.slice(0, -JAW.length)];
  return make ? () => onJaw(make()) : null;
}

/** A hat's geometry (built once each, indexed: builder.ts indexExact); null for an unknown id. */
export function hatGeometry(id: string): THREE.BufferGeometry | null {
  const make = maker(id);
  if (!make) return null;
  let g = cache.get(id);
  if (!g) cache.set(id, (g = indexExact(make())));
  return g;
}

/** Every hat geometry key built here (its own builds; "@jaw" keys add the jaw items, hat-fit.ts JAW_ITEMS). */
export const hatKeys = (): string[] => [...Object.keys(BUILD), ...JAW_ITEMS.map((id) => id + JAW)];

/** A hat's triangles as built: non-indexed (what hatGeometry indexes), not cached. */
export const hatTriangles = (id: string): THREE.BufferGeometry | null => maker(id)?.() ?? null;

/** A hat this build can draw (headwear() falls back to the crown otherwise). */
export const isHat = (id: string | null | undefined): boolean => !!id && !!BUILD[id];

/** Already built (or seeded) for this hat id. */
export const hasHatGeometry = (id: string): boolean => cache.has(id);

/** A hat built elsewhere (prebuild.ts, in a worker), unless one is already there. */
export function seedHatGeometry(id: string, g: THREE.BufferGeometry): void {
  if (maker(id) && !cache.has(id)) cache.set(id, g);
}

/**
 * What a bunny wears on its head: the hat when one is on (the owner's, the Supporter's), else the rank crown
 * for overall #1-#3, else nothing. A hat wins over the crown its wearer holds (owner call, v0.0.6).
 */
export function headwear(l: CosmeticLoadout | null | undefined, look: BunnyLook = "bunny"): THREE.BufferGeometry | null {
  return (l?.hat ? hatGeometry(headwearKey(l.hat, look, l)) : null) ?? (l?.crown ? crownGeometry(l.crown) : null);
}

/**
 * The geometry key of a hat on a look: a wig on the standard bunny is the hood-down build ("<id>@down"), an item on its
 * lower face (hat-fit.ts JAW_ITEMS) the one carried onto its jaw ("<id>@jaw"); the Kitsune Mask worn over the face
 * (`l.maskOn`) is its "@face" build on every look, and pushed up on Bun-E its "@bune" one (behind the ear cup), as Stowaway is.
 */
export const headwearKey = (hat: string, look: BunnyLook, l?: { maskOn?: boolean } | null): string =>
  hat === MASK_HAT ? (l?.maskOn ? `${hat}@face` : look === "bune" ? `${hat}@bune` : hat) : look === "bune" && hat === "hat-maple" ? `${hat}@bune` : look !== "bunny" ? hat : isWig(hat) ? `${hat}@down` : JAW_ITEMS.includes(hat) ? `${hat}${JAW}` : hat;
