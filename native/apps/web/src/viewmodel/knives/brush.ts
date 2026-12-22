// Brush (knife-brush; v0.1.0): maps are made of brushes. A decorator's flat brush: a lacquered beaver-tail
// handle with a hanging hole, a nickel ferrule with two ridges and its pins, and cream bristles loaded with paint in the
// wearer's colour, ragged where it ends. Original design. The paint on the bristles is the "blade": a finish is what the
// brush was last dipped in. The handle and ferrule take hilt skins.
//
// Character: soft at the end. The bristles are bent by one bone (Bfly_Blade, blended in along their length), so they
// trail behind every swing and flick back after it.

import { ring, type Paint } from "../../player/bunny/builder";
import type { V3 } from "../../player/bunny/rig";
import { hump, idleSway, reducedMotion, rise } from "./bayonet";
import { ACCENT, edgeWeight, fixed, withHilt, type KnifeCtx } from "./ctx";
import { straightHold } from "./hold";
import { KMAT, PART, type KnifeDef } from "./types";

const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0];
const HANDLE = fixed(0xc8894a, KMAT.lacquer), HOLE = fixed(0x4a2d18, KMAT.veg);
const NICKEL = fixed(0xb9b6ad, KMAT.satin), PIN = fixed(0x8f8a80, KMAT.satin);
/** The paint: the wearer's colour, wet but not a mirror. */
const PAINT: Paint = { ...ACCENT, mat: KMAT.veg };
const HAIR = fixed(0xf0e2c2, KMAT.veg), HAIR_DARK = fixed(0xd9c598, KMAT.veg);

/** Butt; where the ferrule starts and ends; the bristles' ends. */
const G0 = -3.1, F0 = 2.05, F1 = 3.25, B1 = 6.55;

/** A repeatable 0..1 per column. */
const rnd = (n: number) => {
  const v = Math.sin(n * 91.7 + 3.1) * 43758.5453;
  return v - Math.floor(v);
};

/** The handle's half width and half thickness: a beaver tail in the palm, a waist, shoulders into the ferrule. */
const HW: [number, number, number][] = [
  [G0, 0.2, 0.15], [G0 + 0.05, 0.32, 0.21], [G0 + 0.18, 0.44, 0.25], [-2.5, 0.5, 0.27], [-1.8, 0.54, 0.3], [-1, 0.51, 0.33],
  [-0.1, 0.44, 0.35], [0.7, 0.4, 0.34], [1.35, 0.42, 0.33], [1.7, 0.6, 0.33], [1.92, 0.88, 0.34], [F0 + 0.06, 1.02, 0.35],
];

function build(k: KnifeCtx): void {
  const fp = k.view === "fp";
  // --- Handle.
  {
    const hw = fp ? HW : HW.filter((_, i) => [0, 2, 4, 7, 9, 11].includes(i));
    k.hilt("handle", () => k.surface(hw.map(([z, w, t]) => ring([0, 0, z], X, Y, t, w, fp ? 16 : 8, 2.3)), { paint: () => HANDLE, part: PART.grip, capStart: HANDLE, capEnd: null }));
    // The hanging hole, a dark eye on both faces.
    if (fp)
      for (const f of [-1, 1]) {
        const at = (r: number, x: number) => ring([f * x, 0, -2.45], Y, [0, 0, 1], r * 0.8, r, 12);
        k.surface([at(0.2, 0.262), at(0.17, 0.285), at(0.14, 0.272)], { paint: () => HOLE, part: PART.none, out: () => [f, 0, 0], capStart: null, capEnd: HOLE });
      }
  }
  // --- Ferrule: a flattened nickel band with two rolled ridges, a pin either side of the middle.
  k.hilt("guard", () => {
    const e = 0.055;
    const rows: [number, number][] = fp
      ? [[F0, 0], [F0 + 0.04, e], [F0 + 0.14, e], [F0 + 0.18, 0], [F0 + 0.32, 0], [F0 + 0.37, e], [F0 + 0.44, e], [F0 + 0.49, 0], [F1 - 0.18, 0], [F1 - 0.13, e], [F1 - 0.04, e], [F1, 0]]
      : [[F0, 0.02], [F0 + 0.4, 0.05], [F1, 0.02]];
    k.surface(rows.map(([z, d]) => ring([0, 0, z], X, Y, 0.37 + d, 1.1 + d, fp ? 20 : 10, 3.4)), { paint: () => NICKEL, part: PART.guard, capStart: NICKEL, capEnd: PIN });
  });
  if (fp)
    k.hilt("fitting", () => {
      for (const f of [-1, 1])
        for (const y of [-0.55, 0.55]) {
          const at = (r: number, x: number) => ring([f * x, y, F0 + 0.76], Y, [0, 0, 1], r, r, 8);
          k.surface([at(0.09, 0.36), at(0.075, 0.42), at(0.03, 0.435)], { paint: () => PIN, part: PART.guard, out: () => [f, 0, 0], capStart: null, capEnd: PIN });
        }
    });
  // --- Bristles: columns down the length read as hairs; a little proud of the ferrule, a chisel at the end. The paint
  // has crept up them to a ragged line.
  const m = fp ? 34 : 12;
  const line = Array.from({ length: m }, (_, i) => 4.72 + 0.34 * (rnd(i) - 0.5) + 0.2 * Math.sin(i * 1.3));
  // The ends: worn round at the corners, a little uneven; the same on both faces, so the chisel closes.
  const end = Array.from({ length: m }, (_, i) => {
    const y = Math.sin((i / m) * Math.PI * 2);
    return B1 - 0.3 * Math.abs(y) ** 5 - 0.09 * rnd(Math.round(y * 50) + 60);
  });
  const wid = (z: number) => 1.04 + 0.17 * Math.sin(Math.PI * Math.min(1, (z - F1) / 4.6)) - 0.1 * rise(z, 5.6, B1);
  const thk = (z: number) => 0.34 + 0.07 * hump(z, F1, 5) - 0.27 * rise(z, 4.3, B1);
  const pt = (i: number, z: number, zr = z): V3 => {
    const a = (i / m) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), ex = 2 / 3;
    const groove = i % 2 ? 0.985 : 1.01;
    return [Math.sign(c) * Math.pow(Math.abs(c), ex) * thk(zr) * groove, Math.sign(s) * Math.pow(Math.abs(s), ex) * wid(zr) * groove, z];
  };
  const bend = (z: number) => rise(z, F1 - 0.1, B1 + 0.9) * 1.5;
  const col = Array.from({ length: m }, (_, i) => i);
  {
    const f = fp ? [0, 0.3, 0.65, 1] : [0, 1];
    const rows = f.map((q) => col.map((i) => pt(i, F1 - 0.12 + (line[i] - F1 + 0.12) * q)));
    k.surface(rows, { paint: (_, i): Paint => (i % 2 ? HAIR_DARK : HAIR), part: PART.none, bone: "Bfly_Blade", blend: (r, i) => Math.min(1, bend(rows[r][i][2])), capStart: null, capEnd: null });
  }
  {
    const f = fp ? [0, 0.04, 0.3, 0.55, 0.78, 0.93, 1] : [0, 0.5, 1];
    // The first row tucks the paint's edge just over the hairs.
    const rows = f.map((q, r) => col.map((i) => {
      const z = line[i] - 0.02 + (end[i] - line[i] + 0.02) * q, p = pt(i, z, q === 1 ? B1 : z);
      const fat = r === 0 ? 1 : 1.035;
      return [p[0] * fat, p[1] * (r === 0 ? 1 : 1.012), p[2]] as V3;
    }));
    k.surface(rows, {
      paint: () => PAINT,
      part: PART.blade,
      bone: "Bfly_Blade",
      blend: (r, i) => Math.min(1, bend(rows[r][i][2])),
      fin: (r, i) => {
        const z = rows[r][i][2], u = 0.1 + (0.45 * (z - 4.4)) / (B1 - 4.4), v = Math.max(-1, Math.min(1, rows[r][i][1] / wid(z)));
        return [u, v, edgeWeight(u, Math.abs(v))];
      },
      capStart: null,
      capEnd: PAINT,
    });
  }
  // One run of paint, down the hairs to the ferrule.
  if (fp) {
    const y = 0.5, zs = [4.78, 4.5, 4.1, 3.8, 3.62, 3.52, 3.47];
    const rows = zs.map((z, i) => ring([thk(z) * 0.97, y, z], X, Y, [0.02, 0.045, 0.045, 0.06, 0.085, 0.065, 0.015][i], [0.16, 0.085, 0.06, 0.075, 0.11, 0.08, 0.02][i], 8));
    k.surface(rows, { paint: () => PAINT, part: PART.blade, fin: () => [0.2, 0.3, 0], bone: "Bfly_Blade", blend: (r) => Math.min(1, bend(zs[r])), capStart: null, capEnd: PAINT });
  }
}

/** The bristles trailing the hand: how far they are bent (degrees) `t` seconds into an action, 0 at rest. */
const flick = (t: number, at: number, amp: number) => (t < at ? 0 : amp * Math.exp(-(t - at) * 7) * Math.sin((t - at) * 26));

export const brush: KnifeDef = withHilt({
  id: "brush",
  cosmeticId: "knife-brush",
  name: "Brush",
  rarity: 3,
  blurb: "Maps are made of brushes.",
  build,
  hilt: { handle: "grip", guard: "guard", fitting: "guard" },
  joints: ["Bfly_Blade"],
  pivots: { balance: { p: [0, 0, 2.4], axis: [1, 0, 0] } },
  tp: { o: [4, -1.4, 0], z: [0.53, 0.1, -0.84], y: [1, 0, 0], s: 1.6 },
  hold: straightHold([0, 0, 0.45]),
  habits: ["roll", "look"],
  pose(action, t, s) {
    const rm = reducedMotion(), k = rm ? 0.4 : 1, b = rm ? 0 : 1;
    if (action === "idle") {
      idleSway(s, 1);
      s.angles[0] = b * 1.2 * Math.sin((s.time % 3600) * 1.3 + 0.9);
      return;
    }
    if (action === "draw") {
      // One wipe across as it comes up, the bristles dragging behind.
      const out = hump(t, 0.06, 0.4), back = hump(t, 0.3, 0.7);
      s.arm.a[2] += k * (-16 * out + 9 * back);
      s.wrist[0] += k * (-6 * out + 4 * back);
      s.angles[0] = b * (-12 * hump(t, 0.02, 0.34) + 8 * hump(t, 0.28, 0.56) + flick(t, 0.52, -5));
      return;
    }
    if (action === "slash1" || action === "slash2") {
      // A stroke: the flat of the brush, bristles trailing, then they flick on past.
      const side = action === "slash1" ? 1 : -1;
      const stroke = hump(t, 0.06, 0.44);
      s.wrist[2] += k * side * (16 * stroke - 6 * hump(t, 0, 0.14));
      s.wrist[0] += k * 6 * stroke;
      s.angles[0] = b * side * (15 * hump(t, 0.02, 0.34) + flick(t, 0.3, -8));
      return;
    }
    if (action === "stab") {
      // Dabbed on: the bristles splay to one side against it.
      const dab = hump(t, 0.12, 0.5);
      s.wrist[0] += k * (-5 * hump(t, 0.02, 0.22) + 6 * dab);
      s.angles[0] = b * (12 * dab + flick(t, 0.46, -6));
    }
  },
});
