// Wooden Spoon (knife-spoon; v0.1.0): the prize for coming last. A plain olive-wood kitchen spoon: a round
// handle a little fatter where you hold it, a slim neck, an egg-shaped bowl hollowed on the side that faces you, stained
// orange up to where the carrot soup came to, one side of the rim scorched on a pan. A loop of string in the
// wearer's colour through the butt.
// Original design. The bowl is the "blade" (a finish paints it); the handle takes hilt skins.
//
// Character: weighs nothing. The draw comes up twirling between finger and thumb; the slashes are smacks with the flat
// of the bowl; the stab is a poke.

import { ring, type Paint } from "../../player/bunny/builder";
import type { V3 } from "../../player/bunny/rig";
import { hump, idleSway, localXf, reducedMotion, rise } from "./bayonet";
import { ACCENT, edgeWeight, fixed, withHilt, type KnifeCtx } from "./ctx";
import { straightHold } from "./hold";
import { KMAT, PART, type KnifeDef } from "./types";

const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0];
const WOOD = fixed(0xcd9a5e, KMAT.veg), PALE = fixed(0xd9ad74, KMAT.veg), DARK = fixed(0xb07c46, KMAT.veg);
const SCORCH = fixed(0x5a3a24, KMAT.veg), SINGED = fixed(0x94643a, KMAT.veg), BRAND = fixed(0x6b4326, KMAT.veg);
const SOUP = fixed(0xdf7a33, KMAT.veg), SOUP_LINE = fixed(0xb95a20, KMAT.veg);

/** Butt, where the neck runs into the bowl, the bowl's tip (knife-local z). */
const G0 = -3.0, B0 = 4.0, B1 = 8.2;
/** The bowl faces you: its hollow is on this side of the knife (x). */
const FACE = 1;
const NECK = 0.25;

/** The bowl's half width along it (0 the neck .. 1 the tip): an egg with its fat end out, run into the neck. */
const wide = (s: number) => {
  const q = s < 0.6 ? (0.6 - s) / 0.56 : (s - 0.6) / 0.4;
  const egg = 1.24 * Math.pow(Math.max(0, 1 - q * q), 0.5);
  const run = NECK + 0.5 * rise(s, 0, 0.3);
  return s < 0.3 ? Math.max(run * (1 - s / 0.3) + egg * (s / 0.3), NECK) : Math.max(egg, 0.02);
};
/** The bowl leans back a touch from the neck and lifts again at the tip. */
const lean = (s: number) => -FACE * 0.16 * Math.sin(Math.PI * Math.min(1, s * 1.05));
const deep = (s: number) => NECK * (1 - rise(s, 0, 0.18)) + rise(s, 0, 0.18) * Math.min(0.26 + 0.42 * Math.sin(Math.PI * Math.min(1, Math.pow(s, 0.85))), wide(s) * 0.92 + 0.01);

function build(k: KnifeCtx): void {
  const fp = k.view === "fp";
  // --- Handle: round, a swell in the fist, slimming to the neck.
  {
    const seg = fp ? 14 : 7;
    const zs = fp ? [G0, G0 + 0.04, G0 + 0.12, G0 + 0.28, -1.9, -0.9, 0.1, 1.1, 2.1, 3.1, B0 + 0.1] : [G0, G0 + 0.15, -1.6, 0.4, 2.2, B0 + 0.1];
    const r = (z: number) => {
      const t = Math.min(1, Math.max(0, (z - G0) / 0.28)), end = 0.6 + 0.4 * Math.sqrt(t * (2 - t));
      return (0.37 + 0.05 * Math.exp(-(((z + 0.9) / 1.7) ** 2)) - (0.37 - NECK) * rise(z, 0.8, 3.7)) * end;
    };
    const rows = zs.map((z) => ring([0, 0, z], X, Y, r(z), r(z) * 1.08, seg));
    k.hilt("handle", () => k.surface(rows, { paint: () => WOOD, part: PART.grip, capStart: DARK, capEnd: WOOD }));
  }
  // --- The string through the butt.
  {
    const n = fp ? 12 : 7;
    const loop: V3[] = Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2;
      return [0.05 * Math.sin(a * 2), Math.sin(a) * 0.3 * (1 + 0.25 * Math.cos(a)), G0 - 0.5 + Math.cos(a) * 0.62];
    });
    k.loop(loop, 0.05, fp ? 5 : 4, [1, 0, 0], () => ACCENT);
  }
  // --- Bowl: each row runs round the back (the outside), over the rim, down the hollow and up to the other rim.
  const ss = fp
    ? [0, 0.05, 0.1, 0.16, 0.22, 0.28, 0.34, 0.355, 0.42, 0.5, 0.58, 0.66, 0.74, 0.81, 0.87, 0.92, 0.955, 0.98, 0.994, 1]
    : [0, 0.14, 0.28, 0.34, 0.42, 0.58, 0.74, 0.87, 0.95, 1];
  const back = fp ? 9 : 5, inner = fp ? 9 : 5, RIM = 0.08;
  const rows: V3[][] = [], outs: V3[][] = [], fins: [number, number, number][][] = [];
  for (const s of ss) {
    const z = B0 + (B1 - B0) * s, w = wide(s), d = deep(s), cx = lean(s), u = 0.04 + 0.66 * s;
    const h = rise(s, 0.12, 0.4) * (1 - 0.9 * rise(s, 0.84, 1)) * Math.max(0, d - 0.07), lip = Math.min(0.1, w * 0.3);
    const row: V3[] = [], out: V3[] = [], fin: [number, number, number][] = [];
    const push = (x: number, y: number, o: V3) => {
      row.push([cx + x, y, z]), out.push(o);
      const v = Math.max(-1, Math.min(1, y / w));
      fin.push([u, v, edgeWeight(u, Math.abs(v))]);
    };
    for (let j = 0; j <= back; j++) {
      const a = (j / back) * Math.PI;
      push(-FACE * d * Math.sin(a), -Math.cos(a) * w, [-FACE * (Math.sin(a) + 0.02), -Math.cos(a), 0]);
    }
    for (let j = 0; j <= inner; j++) {
      const a = Math.PI - (j / inner) * Math.PI, c = -Math.cos(a);
      push(FACE * (Math.min(RIM, w * 0.5) + (NECK * Math.sin(a) - RIM) * (1 - rise(s, 0, 0.16))) - FACE * h * Math.pow(Math.sin(a), 0.7), c * (w - lip), [FACE, 0, 0]);
    }
    rows.push(row), outs.push(out), fins.push(fin);
  }
  // Stained up to where the soup came to; the lip of the bowl caught the pan once.
  const paint = (i: number, kk: number): Paint => {
    const s = ss[i];
    const inside = kk > back;
    if (s >= 0.95) return SCORCH;
    if (s >= 0.915) return SINGED;
    if (inside && kk > back + 1 && kk < back + inner + 1 && s >= 0.33) return s < 0.35 ? SOUP_LINE : SOUP;
    return inside ? PALE : WOOD;
  };
  k.surface(rows, { paint, part: PART.blade, fin: (i, kk) => fins[i][kk], out: (i, kk) => outs[i][kk], capStart: null, capEnd: SCORCH });
  // --- A bunny burnt into the back of the bowl, where the maker's mark goes.
  if (fp) {
    const on = (y: number, z: number): V3 => {
      const s = (z - B0) / (B1 - B0), v = Math.min(0.99, Math.abs(y) / wide(s));
      return [lean(s) - FACE * (deep(s) * Math.sqrt(1 - v * v) + 0.012), y, z];
    };
    const spot = (cy: number, cz: number, ry: number, rz: number, tilt: number) => {
      const n = 10, c = Math.cos(tilt), q = Math.sin(tilt);
      const at = (f: number): V3[] => Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2, y = Math.cos(a) * ry * f, z = Math.sin(a) * rz * f;
        return on(cy + y * c + z * q, cz + z * c - y * q);
      });
      k.surface([at(1), at(0.02)], { paint: () => BRAND, part: PART.blade, fin: () => [0.4, 0, 0], out: () => [-FACE, 0, 0], capStart: null, capEnd: null });
    };
    const m = B0 + (B1 - B0) * 0.54;
    spot(0, m, 0.24, 0.2, 0), spot(-0.13, m + 0.42, 0.075, 0.27, -0.16), spot(0.17, m + 0.4, 0.075, 0.27, 0.42);
  }
}

const L = new Float32Array(12);

export const spoon: KnifeDef = withHilt({
  id: "spoon",
  cosmeticId: "knife-spoon",
  name: "Wooden Spoon",
  rarity: 2,
  blurb: "For coming last. Still smells of soup.",
  build,
  hilt: { handle: { role: "grip", alt: [DARK] } },
  pivots: { balance: { p: [0, 0, 3.2], axis: [1, 0, 0] } },
  tp: { o: [4, -1.4, 0], z: [0.53, 0.1, -0.84], y: [1, 0, 0], s: 1.6 },
  hold: straightHold([0, 0, 0.2]),
  habits: ["roll", "heft"],
  pose(action, t, s) {
    const rm = reducedMotion(), k = rm ? 0.4 : 1;
    if (action === "idle") return idleSway(s, 1.1);
    if (action === "draw") {
      // Up twirling about its own length between finger and thumb, the fingers eased, and it lands face to you.
      const e = rise(t, 0.08, 0.52);
      if (!rm && e > 0 && e < 1) s.local = localXf(L, [0, 0, 1], 360 * (e - 1), [0, 0, 0]);
      s.loosen = rm ? 0 : 0.4 * rise(t, 0.04, 0.14) * (1 - rise(t, 0.44, 0.56));
      s.wrist[0] += k * (-7 * hump(t, 0.05, 0.45) + 4 * hump(t, 0.46, 0.8));
      s.arm.o[2] += k * 0.5 * hump(t, 0.06, 0.6);
      return;
    }
    if (action === "slash1" || action === "slash2") {
      // A smack: the wrist cocks back and the flat of the bowl leads.
      const side = action === "slash1" ? 1 : -1;
      const cock = hump(t, 0, 0.18), smack = hump(t, 0.1, 0.36), back = hump(t, 0.32, 0.66);
      s.wrist[1] += k * side * (-7 * cock + 10 * smack - 4 * back);
      s.arm.a[2] += k * side * -34 * hump(t, 0.02, 0.48);
      s.wrist[0] += k * (-6 * cock + 6 * smack);
      return;
    }
    if (action === "stab") {
      // A poke: out quick, a small wag at full reach.
      const poke = hump(t, 0.1, 0.52);
      s.arm.o[0] += k * 1.1 * poke;
      s.wrist[0] += k * (-5 * hump(t, 0.02, 0.2) + 5 * poke);
      s.wrist[1] += k * 5 * (hump(t, 0.46, 0.62) - hump(t, 0.56, 0.74));
    }
  },
});
