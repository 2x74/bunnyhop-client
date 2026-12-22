// Egg Timer (charm-eggtimer; v0.1.0): a wind-up kitchen timer in the shape of the thing it times. The base
// in the wearer's colour with a pointer on it, a chrome ring, and a cream top half with minute marks that goes round one
// tick a second. The long red mark is time up. Original design.
import { KMAT } from "../../knives/types";
import { ACCENT, CB, P, WHITE, type CharmCtx, type V3 } from "../kit";
import type { CharmDef } from "../meshes";

const SHELL = P(0xf4ead6), MARK = P(0x3a302a), RED = P(0xd8382c), CHROME = P(0xcfd2d4, KMAT.polished), FOOT = P(0x3a302a, KMAT.grip);
/** Where the halves meet, and how many ticks go round. */
const SEAM = -0.86, TICKS = 20;

export const eggtimer: CharmDef = {
  id: "charm-eggtimer",
  top: 0,
  life: { kind: "tick", at: [0, 0, SEAM], axis: [0, 0, 1], rate: 1, amount: (Math.PI * 2) / TICKS },
  build(c: CharmCtx) {
    // The top half (bone 4: it ticks round).
    const top = c.turned([[0.04, 0], [0.17, -0.025], [0.33, -0.13], [0.46, -0.31], [0.54, -0.53], [0.575, -0.74], [0.575, -0.8]], { paint: SHELL, bone: CB.part, seg: 24, sub: 2 });
    c.torus([0, 0, SEAM + 0.03], 0.565, 0.042, [0, 0, 1], CHROME, CB.body, 24, 6);
    // The base, flat underneath, on a rubber foot.
    const base = c.turned([[0.58, SEAM], [0.575, -0.98], [0.53, -1.18], [0.45, -1.34], [0.4, -1.41], [0.4, -1.41]], { paint: ACCENT, seg: 24, sub: 2, capTop: false });
    c.turned([[0.36, -1.4], [0.36, -1.46], [0.33, -1.47]], { paint: FOOT, seg: 18, sub: 1 });
    // Marks round the shell's rim: every fifth is longer, the first is red and longest.
    for (let i = 0; i < TICKS; i++) {
      const a = -Math.PI / 2 + (i / TICKS) * Math.PI * 2, dir: V3 = [-Math.cos(a), -Math.sin(a), 0], ex: V3 = [-Math.sin(a), Math.cos(a), 0];
      const w = i === 0 ? 0.036 : 0.017, h = i === 0 ? 0.26 : i % 5 === 0 ? 0.17 : 0.1, z = -0.74 + h / 2;
      c.decal(top, [Math.cos(a) * 0.5, Math.sin(a) * 0.5, z], [[-w, -h / 2], [w, -h / 2], [w, h / 2], [-w, h / 2]], i === 0 ? RED : MARK, { dir, ex, rings: 1, lift: 0.008, bone: CB.part });
    }
    // The pointer on the base, under the ring, on the side you see and the other.
    for (const s of [-1, 1]) c.decal(base, [0, s * 0.5, -1.0], [[-0.1, -0.09], [0.1, -0.09], [0, 0.09]], WHITE, { dir: [0, -s, 0], ex: [-s, 0, 0], rings: 2, lift: 0.01 });
  },
};
