// Inspects written as key poses of the whole arm (Pose) with their own timing, not on the shared presented pose: the Leek
// Saber's Salute (garden.ts), the Candy Cane's Barber Pole (candycane.ts) and the proposed tools' (spoon.ts, hammer.ts,
// brush.ts, snips.ts: one each, a small job the tool is for, done in front of you). Nothing leaves the hand and the hand
// stays in the lower half of the view, so the course stays in sight.

import { openFinger } from "./common";
import { col, dot, pos, track, Xf, type Ease } from "./kit";
import type { InspectCtx } from "./types";

/** The arm at a key: forearm roll, elbow pitch and yaw, shift (forward, left, up), wrist flex and deviation, and how far
 * the tool is turned about its own length in the fingers (deg, units). */
export type Pose = [roll: number, pitch: number, yaw: number, fwd: number, left: number, up: number, flex: number, dev: number, turn: number];
export const REST: Pose = [0, 0, 0, 0, 0, 0, 0, 0, 0];

const X = new Xf();
const q: Pose = [...REST];

/** Keys [t, pose, ease in]: writes the pose at t into `q`. */
export function keys(ks: [number, Pose, Ease?][]): (t: number) => Pose {
  const ch = REST.map((_, c) => track(ks.map(([t, p, e]) => [t, p[c], e])));
  return (t) => {
    for (let c = 0; c < 9; c++) q[c] = ch[c](t);
    return q;
  };
}

/** Poses the arm; the tool turned in the fingers about its own length, the fingers eased while it turns. */
export function put(W: Float32Array, ctx: InspectCtx, p: Pose, ease = 0): void {
  const a = ctx.arm;
  a.arm(W, p[0], p[1], p[2], [p[3], p[4], p[5]]);
  a.wrist(W, p[6], p[7]);
  if (!ease && !p[8]) return;
  const f = a.frame(W);
  if (ease > 0) for (const n of ["middle", "ring", "pinky"] as const) openFinger(ctx, W, f, n, 0.3 * ease);
  if (p[8]) {
    const kz = col(W, a.kb, 2);
    X.reset().rot([dot(kz, f.ax), dot(kz, f.w), dot(kz, f.n)], p[8], a.toHand(f, pos(W, a.kb)));
    a.knifeXf(W, X, f);
  }
}
