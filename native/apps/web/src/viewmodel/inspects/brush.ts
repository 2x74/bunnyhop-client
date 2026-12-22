// Two Coats (Brush). Painted across the view at the height of the hand, one way and back; the bristles lie over behind
// each stroke and come upright as it lifts. A flick to finish.

import { E, track } from "./kit";
import { keys, put, REST, type Pose } from "./tools";
import { inspectSet, type InspectClip } from "./types";

const C = { len: 3.0, enter: 0.32, exit: 2.4, open: 0.8 };
const RIGHT: Pose = [22, -6, 2, 2, -1, 0.6, -8, 14, 0];
const LEFT: Pose = [-2, 2, 20, 2, 1.4, 1.4, 12, 8, 0];
const RIGHT2: Pose = [22, -11, 0, 2, -1.2, 0, -8, 16, 0];
const coats = keys([[0, REST], [0.4, RIGHT], [0.96, LEFT], [1.12, [0, 0, 20, 1.9, 1.4, 1.1, 10, 6, 0]], [1.7, RIGHT2], [1.92, [10, 2, 6, 0.8, -0.2, 0.8, -6, -4, 0]], [2.06, [6, 0, 8, 1.2, 0, 0.8, 0, 16, 0], E.in2], [2.4, [4, 0, 5, 0.6, 0, 0.5, 0, 2, 0]], [C.len, REST]]);
/** The bristles (deg, + over toward the palm side): behind the first stroke, over for the second, flicked, damped. */
const bristle = track([[0.36, 0], [0.56, 14, E.out2], [0.86, 13], [1.0, 3], [1.16, -2], [1.34, -14, E.out2], [1.6, -13], [1.74, -2], [1.86, 0], [1.98, 9], [2.09, -11, E.out2], [2.19, 7], [2.3, -4], [2.42, 2], [2.56, 0]]);

export const coatsClip: InspectClip = {
  id: "two-coats",
  name: "Two Coats",
  len: C.len,
  enter: C.enter,
  exit: C.exit,
  open: C.open,
  cues: [{ t: 0.45, type: "spin" }, { t: 1.2, type: "spin" }, { t: 2.06, type: "flip" }],
  apply(W, t, ctx) {
    put(W, ctx, coats(t));
    if (ctx.state) ctx.state.angles[0] = bristle(t);
  },
};

export const BRUSH_INSPECTS = inspectSet("brush", [coatsClip]);
