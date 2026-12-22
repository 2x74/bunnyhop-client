// Snips (knife-snips; v0.1.0): garden secateurs. A long curved blade that passes a blunt hook, a bolt, and
// two handles dipped in carrot-orange rubber with a spring between them. One handle sits in the palm with the hook; the
// other lies under the fingers and carries the blade, so they open when the hand does. Original design. The curved blade
// takes finishes; the handles and the bolt take hilt skins.
//
// Character: busy. It snips once on the way up; the slashes open and shut on the way through; the stab goes in open and
// closes.

import { phase } from "../habits";
import { ring, type Paint } from "../../player/bunny/builder";
import type { V3 } from "../../player/bunny/rig";
import { hump, idleSway, reducedMotion, rise } from "./bayonet";
import { ACCENT, fixed, withHilt, type KnifeCtx } from "./ctx";
import { straightHold } from "./hold";
import { KMAT, PART, type KnifeDef, type KnifeState } from "./types";

const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0];
const STEEL = fixed(0xd3d6d6, KMAT.polished), FORGED = fixed(0x55585a, KMAT.satin), SPRING = fixed(0xa9adad, KMAT.satin);
const RUBBER = fixed(0xf07a26, KMAT.grip), RUBBER_DARK = fixed(0xb8520f, KMAT.grip);

/** The bolt is where the rig's Bfly_Blade turns. The moving half is on it. */
const BOLT: V3 = [0, 0.3, 2.35];
const MOVES = "Bfly_Blade";
const bez = (a: V3, b: V3, c: V3, t: number): V3 => {
  const u = 1 - t;
  return [0, 1, 2].map((i) => u * u * a[i] + 2 * u * t * b[i] + t * t * c[i]) as V3;
};

function build(k: KnifeCtx): void {
  const fp = k.view === "fp";
  // --- The cutting blade (moving half): broad at the bolt, its back curving out and round to the point.
  k.blade({
    n: 18,
    m: 12,
    center: (s) => bez([0.075, 0.2, 2.12], [0.075, 0.62, 4.4], [0.05, -0.18, 6.35], s),
    width: (s) => 0.52 * Math.pow(Math.max(0, 1 - s), 0.62) * (0.86 + 0.3 * Math.sin(Math.PI * Math.min(1, s * 1.5))) + 0.015,
    thick: (s) => 0.075 * (1 - 0.5 * s),
    edge: -1,
    ex: 2.6,
    bands: false,
    bone: MOVES,
    paint: (): Paint => STEEL,
    capStart: STEEL,
  });
  // --- The hook (fixed half): dark forged, blunt, curling up beside the blade's edge.
  {
    const n = fp ? 12 : 6;
    const path = Array.from({ length: n + 1 }, (_, i) => {
      const s = i / n;
      return s < 0.35 ? bez([-0.09, 0.3, 2.2], [-0.09, 0.1, 2.6], [-0.09, -0.2, 3.1], s / 0.35) : bez([-0.09, -0.2, 3.1], [-0.09, -0.78, 4.2], [-0.07, -0.16, 5.3], (s - 0.35) / 0.65);
    });
    const w = (s: number) => (s < 0.35 ? 0.36 - 0.06 * s : 0.34 * (1 - 0.72 * ((s - 0.35) / 0.65) ** 1.6));
    const rows = path.map((p, i) => {
      const q = path[Math.min(n, i + 1)], o = path[Math.max(0, i - 1)], d = Math.hypot(q[1] - o[1], q[2] - o[2]) || 1;
      return ring(p, X, [0, (q[2] - o[2]) / d, -(q[1] - o[1]) / d], 0.09, w(i / n), fp ? 10 : 6, 3);
    });
    k.surface(rows, { paint: () => FORGED, part: PART.none, capStart: FORGED, capEnd: FORGED });
  }
  // --- Two handles: the palm's (+y, with the hook) and the fingers' (-y, with the blade), bowed a little and flared at
  // the butt so the hand can't slide off.
  for (const side of [1, -1]) {
    const bone = side < 0 ? MOVES : undefined;
    const cx = (z: number) => side * (0.37 + 0.1 * Math.sin(Math.PI * Math.min(1, Math.max(0, (z + 3.2) / 4.8))) + 0.1 * (1 - rise(z, -3.2, -2.2)));
    const zs = fp ? [-3.15, -3.1, -2.98, -2.7, -2.2, -1.5, -0.7, 0.1, 0.8, 1.25, 1.36, 1.4] : [-3.15, -2.9, -1.5, 0, 1.4];
    const size = (z: number) => {
      const t = Math.min(1, Math.max(0, (z + 3.15) / 0.2)), end = 0.6 + 0.4 * Math.sqrt(t * (2 - t));
      return (0.27 + 0.05 * (1 - rise(z, -3.0, -2.2)) + 0.03 * hump(z, -0.4, 2.2)) * end * (z > 1.3 ? 1 - (z - 1.3) * 2.2 : 1);
    };
    k.hilt("handle", () =>
      k.surface(zs.map((z) => ring([0, cx(z), z], X, Y, size(z) * 1.12, size(z), fp ? 12 : 7, 2.4)), { paint: () => RUBBER, part: PART.grip, bone, capStart: RUBBER_DARK, capEnd: RUBBER_DARK }),
    );
    // Steel out of the rubber and up to the bolt.
    const lay = side < 0 ? 0.075 : -0.09;
    const path = [0, 0.5, 1].map((t) => bez([lay * 0.4, cx(1.3), 1.25], [lay, side * 0.42, 1.75], [lay, 0.3, 2.3], t));
    k.surface(path.map((p, i) => ring(p, X, Y, 0.085, [0.17, 0.22, 0.28][i], fp ? 8 : 6, 3)), { paint: () => (side < 0 ? STEEL : FORGED), part: PART.none, bone, capStart: null, capEnd: null });
  }
  // --- The spring between them, under the bolt.
  if (fp) {
    const turns = 3, n = 24;
    const path = Array.from({ length: n + 1 }, (_, i): V3 => {
      const t = i / n, a = t * turns * Math.PI * 2;
      return [Math.cos(a) * 0.15, -0.33 + 0.66 * t, 1.42 + Math.sin(a) * 0.15];
    });
    k.tube(path, 0.032, 5, Y, () => SPRING);
  }
  // --- The bolt: a wide head in the wearer's colour, a slot across it.
  k.hilt("guard", () => {
    const seg = fp ? 16 : 8;
    const at = (r: number, x: number) => ring([x, BOLT[1], BOLT[2]], Y, [0, 0, 1], r, r, seg);
    k.surface([at(0.36, 0.13), at(0.36, 0.2), at(0.33, 0.245), at(0.12, 0.27)], { paint: () => ACCENT, part: PART.guard, out: (i) => (i < 2 ? [0.2, 0, 0] : [1, 0, 0]), capStart: ACCENT, capEnd: ACCENT });
    k.surface([at(0.3, -0.16), at(0.3, -0.22), at(0.24, -0.26)], { paint: () => ACCENT, part: PART.guard, capStart: ACCENT, capEnd: ACCENT });
  });
  if (fp) k.surface([[0.25], [0.284]].map(([x]) => ring([x, BOLT[1], BOLT[2]], [0, 0.8, 0.6], [0, -0.6, 0.8], 0.24, 0.035, 6, 4)), { paint: () => FORGED, part: PART.none, out: () => [1, 0, 0], capStart: null, capEnd: FORGED });
}

/** Opens the snips `deg` with the hand: the fingers ease off as the handle under them swings out. */
export function openSnips(s: KnifeState, deg: number): void {
  s.angles[0] = deg;
  s.loosen = Math.max(s.loosen, deg / 46);
}

export const snips: KnifeDef = withHilt({
  id: "snips",
  cosmeticId: "knife-snips",
  name: "Snips",
  rarity: 4,
  blurb: "Keep the hedges off the racing line.",
  build,
  hilt: { handle: "grip", guard: "guard" },
  joints: [MOVES],
  pivots: { balance: { p: [0, 0, 2.2], axis: [1, 0, 0] } },
  tp: { o: [4, -1.4, 0], z: [0.53, 0.1, -0.84], y: [1, 0, 0], s: 1.6 },
  hold: straightHold([0, 0, 0.15]),
  habits: [],
  pose(action, t, s) {
    const rm = reducedMotion(), k = rm ? 0.4 : 1;
    if (action === "idle") {
      // Its habit: snip, snip.
      const q = s.play > 0 ? phase(s.rest, 10, 4.5, 0.9) * 0.9 : -1;
      if (q >= 0) {
        const u = q < 0.42 ? q : q - 0.42;
        openSnips(s, s.play * 11 * rise(u, 0.02, 0.26) * (1 - rise(u, 0.28, 0.35)));
        s.arm.o[2] -= s.play * 0.25 * hump(q, 0, 0.85);
      }
      return idleSway(s, 1);
    }
    /** Opens over [a, b], then bites shut in 60 ms. */
    const snip = (a: number, b: number) => rise(t, a, b) * (1 - Math.min(1, Math.max(0, (t - b) / 0.06)));
    if (action === "draw") {
      openSnips(s, rm ? 0 : 20 * snip(0.06, 0.42));
      const bite = hump(t, 0.44, 0.62);
      s.wrist[0] += k * (-5 * hump(t, 0.05, 0.48) + 4 * bite);
      s.arm.a[2] += k * -10 * hump(t, 0.1, 0.55);
      return;
    }
    if (action === "slash1" || action === "slash2") {
      const side = action === "slash1" ? 1 : -1;
      openSnips(s, rm ? 0 : 16 * snip(0, 0.13));
      const cut = hump(t, 0.06, 0.42);
      s.wrist[0] += k * (-5 * hump(t, 0, 0.16) + 7 * cut);
      s.wrist[2] += k * side * 12 * cut;
      return;
    }
    if (action === "stab") {
      openSnips(s, rm ? 0 : 22 * snip(0.02, 0.24));
      s.wrist[0] += k * (-5 * hump(t, 0.02, 0.26) + 5 * hump(t, 0.24, 0.5));
      s.arm.a[2] += k * 14 * hump(t, 0.05, 0.6);
    }
  },
});
