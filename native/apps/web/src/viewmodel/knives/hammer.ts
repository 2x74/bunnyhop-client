// Carrot Hammer (knife-hammer; v0.1.0): a mapper's hammer. An ash handle with its butt dipped in paint and,
// where the steel should be, a stubby carrot: the crown cut flat for the face (orange rind, paler flesh, the yellow
// core), the root running out behind and drooping like a claw. The handle comes through the top, held by a wedge.
// Original design. The head is the "blade" (a finish paints the rind); the handle takes hilt skins.
//
// Character: all its weight is at the far end. The draw lifts it held close under the head and lets it slide out through
// the fist until it stops with a thud; the slashes arrive late and carry on; the stab is a knock.

import { ring, type Paint } from "../../player/bunny/builder";
import type { V3 } from "../../player/bunny/rig";
import { hump, idleSway, localXf, reducedMotion, rise } from "./bayonet";
import { ACCENT, CARROT, CARROT_DARK, edgeWeight, fixed, withHilt, type KnifeCtx } from "./ctx";
import { straightHold } from "./hold";
import { KMAT, PART, type KnifeDef } from "./types";

const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1];
const ASH = fixed(0xd8b57e, KMAT.veg), ASH_DARK = fixed(0xb88f56, KMAT.veg), WEDGE = fixed(0x7a5230, KMAT.veg);
const FLESH = fixed(0xffa04a, KMAT.veg), CORE = fixed(0xffcf6b, KMAT.veg);

/** Butt; the head's axis; the handle's top, standing proud of the head. */
const G0 = -3.0, H = 5.95, TOP = 6.98;
/** The head runs across the handle: the cut face on the knuckle side (-y), the root out behind (+y). */
const F0 = -1.62, F1 = 2.75;

/** The carrot's radius and how far its axis droops, along the head (y). */
const rad = (y: number) => {
  const t = (y - F0) / (F1 - F0);
  return 0.86 * Math.pow(Math.max(0, 1 - Math.pow(t, 1.7)), 0.8) + 0.03;
};
const droop = (y: number) => H - 0.13 * Math.max(0, y - 0.2) ** 2;

function build(k: KnifeCtx): void {
  const fp = k.view === "fp";
  // --- Handle: oval, waisted above the fist, a swell at the butt, its end dipped in the wearer's colour.
  {
    const seg = fp ? 14 : 7;
    const ry = (z: number) => {
      const t = Math.min(1, Math.max(0, (z - G0) / 0.24)), end = 0.72 + 0.28 * Math.sqrt(t * (2 - t));
      return (0.43 + 0.07 * Math.exp(-(((z + 2.5) / 0.7) ** 2)) + 0.03 * Math.exp(-(((z + 0.4) / 0.9) ** 2)) - 0.11 * rise(z, 1.2, 3.4)) * end;
    };
    const row = (z: number) => ring([0, 0, z], X, Y, ry(z) * 0.82, ry(z), seg, 2.3);
    const DIP = -1.95;
    k.hilt("pommel", () => {
      const zs = fp ? [G0, G0 + 0.04, G0 + 0.12, G0 + 0.24, -2.4, DIP] : [G0, G0 + 0.2, DIP];
      k.surface(zs.map(row), { paint: () => ACCENT, part: PART.grip, capStart: ACCENT, capEnd: null });
    });
    k.hilt("handle", () => {
      const zs = fp ? [DIP, -1.2, -0.4, 0.4, 1.2, 2, 2.8, 3.6, H - 0.6] : [DIP, -0.4, 1.2, 3, H - 0.6];
      k.surface(zs.map(row), { paint: () => ASH, part: PART.grip, capStart: null, capEnd: null });
    });
    // The end of it through the head, with its wedge.
    k.surface([H + 0.5, TOP - 0.05, TOP].map((z, i) => ring([0, 0, z], X, Y, i === 2 ? 0.24 : 0.28, i === 2 ? 0.32 : 0.36, seg, 2.3)), { paint: () => ASH, part: PART.none, capStart: null, capEnd: ASH_DARK });
    if (fp) k.surface([TOP - 0.02, TOP + 0.035].map((z) => ring([0, 0, z], X, Y, 0.05, 0.27, 6, 3)), { paint: () => WEDGE, part: PART.none, capStart: null, capEnd: WEDGE });
  }
  // --- Head: the carrot, its creases pinched in like the Carrot Blade's.
  const seg = fp ? 18 : 9;
  const ys = fp ? [F0 + 0.07, -1.35, -1.05, -0.98, -0.9, -0.5, -0.1, 0.32, 0.4, 0.48, 0.85, 1.2, 1.27, 1.34, 1.7, 2.0, 2.06, 2.12, 2.4, 2.6, F1] : [F0 + 0.07, -1.0, -0.2, 0.4, 1.2, 2.0, F1];
  const crease = new Set(fp ? [3, 8, 12, 16] : []);
  const at = (y: number, r: number, n = seg): V3[] => ring([0, y, droop(y)], X, Z, r, r, n);
  const u = (y: number) => 0.04 + (0.8 * (y - F0)) / (F1 - F0);
  const body = [at(F0, rad(F0) - 0.07), ...ys.map((y, i) => at(y, rad(y) * (crease.has(i) ? 0.955 : 1)))];
  k.surface(body, {
    paint: (i): Paint => (crease.has(i - 1) || crease.has(i) ? CARROT_DARK : CARROT),
    part: PART.blade,
    fin: (i, kk) => {
      const y = i ? ys[i - 1] : F0, v = Math.max(-1, Math.min(1, (body[i][kk][2] - droop(y)) / Math.max(0.05, rad(y))));
      return [u(y), v, edgeWeight(u(y), Math.abs(v))];
    },
    capStart: null,
    capEnd: CARROT_DARK,
  });
  // The cut face, set a hair back: flesh, then the core (lobed, like a real one).
  const R = rad(F0) - 0.07, n = fp ? 18 : 9;
  const core = (f: number) => Array.from({ length: n }, (_, i): V3 => {
    const a = (i / n) * Math.PI * 2, r = R * (0.42 + 0.06 * Math.cos(a * 5)) * f;
    return [Math.cos(a) * r, F0, droop(F0) + Math.sin(a) * r];
  });
  k.surface([at(F0, R, n), core(1), core(0.01)], { paint: (i) => (i ? CORE : FLESH), flat: true, out: () => [0, -1, 0], capStart: null, capEnd: null });
}

const L = new Float32Array(12);

export const hammer: KnifeDef = withHilt({
  id: "hammer",
  cosmeticId: "knife-hammer",
  name: "Carrot Hammer",
  rarity: 3,
  blurb: "Every map starts with one.",
  build,
  hilt: { handle: "grip", pommel: "pommel" },
  pivots: { balance: { p: [0, 0.1, 4.9], axis: [1, 0, 0] } },
  tp: { o: [4, -1.4, 0], z: [0.53, 0.1, -0.84], y: [1, 0, 0], s: 1.6 },
  hold: straightHold([0, 0, 0.1]),
  habits: ["heft", "roll"],
  pose(action, t, s) {
    const rm = reducedMotion(), k = rm ? 0.4 : 1;
    if (action === "idle") return idleSway(s, 0.7);
    if (action === "draw") {
      // Comes up held short, slides out through the fist, stops hard, and the head nods once.
      const out = Math.min(1, Math.max(0, (t - 0.16) / 0.2)), slide = out * out;
      if (!rm && slide < 1) s.local = localXf(L, [1, 0, 0], 0, [0, 0, 0], [0, 0, -2.7 * (1 - slide)]);
      s.loosen = rm ? 0 : 0.32 * (1 - rise(t, 0.33, 0.42));
      const thud = hump(t, 0.35, 0.62), after = hump(t, 0.56, 0.86);
      s.arm.o[2] += k * (0.5 * hump(t, 0.02, 0.38) - 0.55 * thud + 0.12 * after);
      s.wrist[0] += k * (7 * thud - 2 * after);
      return;
    }
    if (action === "slash1" || action === "slash2") {
      // The head lags behind the wrist, then carries it on past the end of the swing.
      const side = action === "slash1" ? 1 : -1;
      const lag = hump(t, 0, 0.2), carry = hump(t, 0.12, 0.6), back = hump(t, 0.5, 0.86);
      s.wrist[0] += k * (-10 * lag + 11 * carry - 2 * back);
      s.wrist[2] += k * side * (-8 * lag + 12 * carry);
      s.arm.o[2] += k * -0.4 * carry;
      return;
    }
    if (action === "stab") {
      // A knock: cocked back, down on it, and it bounces.
      const cock = hump(t, 0, 0.28), knock = hump(t, 0.16, 0.42), bounce = hump(t, 0.36, 0.6);
      s.wrist[0] += k * (-14 * cock + 17 * knock - 7 * bounce);
      s.arm.o[2] += k * (0.5 * cock - 0.7 * knock);
    }
  },
});
