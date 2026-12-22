// Seed Packet (charm-seeds; v0.1.0): a paper packet of carrot seeds, a little puffed, its top folded over
// and stapled, a carrot printed on the front, sowing lines on the back. It rattles every few seconds. Original design.
import { KMAT } from "../../knives/types";
import { ACCENT, CB, P, type CharmCtx, type V3 } from "../kit";
import type { CharmDef } from "../meshes";

const PAPER = P(0xf3e8cf, KMAT.none), FOLD = P(0xe2d2b0, KMAT.none), INK = P(0x4a3f34, KMAT.none), GREEN = P(0x4f9a45, KMAT.none), LEAF = P(0x6fb65c, KMAT.none);
const ORANGE = P(0xf28a2e, KMAT.none), RING = P(0xcc661a, KMAT.none), STAPLE = P(0xc9cccd, KMAT.polished);

const oval = (cx: number, cz: number, rx: number, rz: number, tilt = 0, n = 10): [number, number][] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2, x = Math.cos(a) * rx, z = Math.sin(a) * rz;
    return [cx + x * Math.cos(tilt) - z * Math.sin(tilt), cz + x * Math.sin(tilt) + z * Math.cos(tilt)];
  });
/** A rectangle, its long sides cut into short pieces so it follows the packet's puffed face. */
const box = (x0: number, z0: number, x1: number, z1: number, n = Math.max(1, Math.round((x1 - x0) / 0.11))): [number, number][] => {
  const at = (i: number) => x0 + ((x1 - x0) * i) / n, ks = Array.from({ length: n + 1 }, (_, i) => i);
  return [...ks.map((i): [number, number] => [at(i), z0]), ...ks.reverse().map((i): [number, number] => [at(i), z1])];
};

export const seeds: CharmDef = {
  id: "charm-seeds",
  top: 0,
  balls: 4,
  // The whole packet is the moving part: it shakes about its fold.
  life: { kind: "flick", at: [0, 0, -0.1], axis: [0, 1, 0], rate: 4.5, amount: 0.2 },
  build(c: CharmCtx) {
    const bone = CB.part;
    // The packet: a flat pillow (its Solid without the crimped corners takes the print).
    const C: V3 = [0, 0, -0.84];
    const pack = c.ball(C, [0.5, 0.125, 0.7], { paint: PAPER, bone, uRef: [1, 0, 0], e: 7, ez: 8, seg: 24, rows: 12 });
    // The fold over the top, front and back, and its staple.
    c.ball([0, 0, -0.12], [0.505, 0.08, 0.13], { paint: FOLD, bone, uRef: [1, 0, 0], e: 7, ez: 5, seg: 20, rows: 6 });
    c.tube([[-0.13, -0.075, -0.13], [-0.12, -0.092, -0.13], [0.12, -0.092, -0.13], [0.13, -0.075, -0.13]], 0.016, STAPLE, bone, 5, [0, 0, 1]);
    const F = { dir: [0, 1, 0] as V3, ex: [1, 0, 0] as V3, bone };
    const at: V3 = [0, -0.1, 0];
    // A band in the wearer's colour with the name on it (two strokes of print), the carrot under it.
    c.decal(pack, at, box(-0.42, -0.55, 0.42, -0.33), ACCENT, { ...F, rings: 3, lift: 0.006 });
    c.decal(pack, at, box(-0.3, -0.46, 0.3, -0.42), PAPER, { ...F, rings: 1, lift: 0.012 });
    // Leaves first, then the root over them.
    for (const [x, t, p] of [[-0.12, 0.45, GREEN], [0.12, -0.45, GREEN], [0, 0, LEAF]] as const) c.decal(pack, at, oval(x, -0.72 + (t ? -0.02 : 0.02), 0.045, 0.135, t), p, { ...F, rings: 1, lift: 0.007 });
    const root: [number, number][] = [[-0.17, -0.86], [-0.13, -0.97], [-0.075, -1.13], [-0.02, -1.29], [0.02, -1.29], [0.075, -1.13], [0.13, -0.97], [0.17, -0.86], [0.13, -0.81], [0, -0.795], [-0.13, -0.81]];
    c.decal(pack, at, root, ORANGE, { ...F, rings: 2, lift: 0.012 });
    for (const [x, z, w] of [[-0.075, -0.92, 0.06], [0.05, -1.02, 0.05], [-0.02, -1.13, 0.035]] as const) c.decal(pack, at, box(x - w, z - 0.011, x + w, z + 0.011), RING, { ...F, rings: 1, lift: 0.017 });
    // Net weight, bottom left.
    c.decal(pack, at, box(-0.4, -1.43, -0.18, -1.4), INK, { ...F, rings: 1, lift: 0.007 });
    // The back: how to sow them.
    const B = { dir: [0, -1, 0] as V3, ex: [-1, 0, 0] as V3, bone, rings: 1, lift: 0.007 };
    c.decal(pack, [0, 0.1, 0], box(-0.34, -0.5, 0.1, -0.45), INK, B);
    [0.34, 0.3, 0.34, 0.16].forEach((w, i) => c.decal(pack, [0, 0.1, 0], box(-0.34, -0.7 - i * 0.13, w, -0.675 - i * 0.13), INK, B));
  },
};
