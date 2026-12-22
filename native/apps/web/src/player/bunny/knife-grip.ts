// The bunny's right hand closed round a knife's handle (third person). The hand's own animation leaves the thumb and
// the index nearly straight along the blade, where every guard cut through them; here the three digits (thumb, index,
// and the mitt of the other fingers) are posed on the hand as a fist: rigid with it, so the grip is the same standing,
// running, ducked, in the air and on a ghost. 9 matrix products a frame, no allocation.
//
// Directions are per segment in R_Hand's bind frame: x along the fingers, -y the palm's side, -z the thumb's side.

import { concat, rig, type Rig, type V3 } from "./rig";

/** Segment directions, root to tip. The handle runs through at (.53, .1, -.84) (viewmodel/knives TpSpec z). */
const FIST: Record<string, readonly [V3, V3, V3]> = {
  Finger1: [[0.95, -0.3, 0], [0.05, -0.97, 0.22], [-0.86, -0.45, 0.22]],
  Finger2: [[0.84, -0.54, 0], [-0.1, -0.98, 0.12], [-0.93, -0.34, 0.1]],
  Finger0: [[0.76, -0.64, -0.1], [0.93, -0.36, 0.05], [0.96, 0.02, 0.28]],
};

const unit = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** Shortest rotation taking unit a to unit b, as 3x3 rows. */
function swing(a: V3, b: V3): number[] {
  const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0];
  const c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2], k = 1 / (1 + c);
  return [x * x * k + c, x * y * k - z, x * z * k + y, x * y * k + z, y * y * k + c, y * z * k - x, x * z * k - y, y * z * k + x, z * z * k + c];
}

interface Grip {
  hand: number;
  bones: number[];
  /** Per bone, 3x4: the fist's pose of it over the hand's bind (model space), so S[bone] = S[hand] * this. */
  pose: Float32Array;
}

function build(r: Rig): Grip {
  const hand = r.bone("R_Hand"), h = hand * 12, B = r.bind;
  // A hand-frame direction in model space.
  const out = (d: V3): V3 => unit([B[h] * d[0] + B[h + 1] * d[1] + B[h + 2] * d[2], B[h + 4] * d[0] + B[h + 5] * d[1] + B[h + 6] * d[2], B[h + 8] * d[0] + B[h + 9] * d[1] + B[h + 10] * d[2]]);
  const bones: number[] = [], mats: number[] = [];
  for (const [f, dirs] of Object.entries(FIST)) {
    const names = [f, `${f}1`, `${f}2`];
    const at = names.map((n) => r.at(`R_${n}`));
    let joint: V3 = at[0];
    for (let k = 0; k < 3; k++) {
      const a = at[k], b = k < 2 ? at[k + 1] : null, p = at[Math.max(0, k - 1)];
      // The last segment runs on along the one before it, like the hand's mesh (gloves/tp.ts).
      const bind = unit(b ? [b[0] - a[0], b[1] - a[1], b[2] - a[2]] : [a[0] - p[0], a[1] - p[1], a[2] - p[2]]);
      const R = swing(bind, out(dirs[k]));
      // R about the segment's joint, moved to where the segments before it put that joint.
      const mv = (v: V3): V3 => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
      const ra = mv(a);
      bones.push(r.bone(`R_${names[k]}`));
      mats.push(R[0], R[1], R[2], joint[0] - ra[0], R[3], R[4], R[5], joint[1] - ra[1], R[6], R[7], R[8], joint[2] - ra[2]);
      if (b) {
        const s = mv([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
        joint = [joint[0] + s[0], joint[1] + s[1], joint[2] + s[2]];
      }
    }
  }
  return { hand, bones, pose: Float32Array.from(mats) };
}

let grip: Grip | null = null;

/** Closes the right hand round the knife's handle: writes its digits' skinning matrices from the hand's. */
export function gripKnife(S: Float32Array): void {
  const g = (grip ??= build(rig()));
  for (let i = 0; i < g.bones.length; i++) concat(S, g.hand * 12, g.pose, i * 12, S, g.bones[i] * 12);
}
