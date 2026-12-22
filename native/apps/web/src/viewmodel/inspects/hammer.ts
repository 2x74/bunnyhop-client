// Tap, Tap, Knock (Carrot Hammer). A look at the face, two small taps to set the nail, a wind-up that takes its time,
// and the hit: it stops dead and the hammer jumps in the hand.

import { bump, E, track } from "./kit";
import { keys, put, REST, type Pose } from "./tools";
import { inspectSet, type InspectClip } from "./types";

const K = { len: 3.15, enter: 0.3, exit: 2.6, open: 0.8, t1: 1.12, t2: 1.42, hit: 2.12 };
const LOOK: Pose = [4, 3, 22, 1.4, -1, -0.2, 24, 8, -62];
const NAIL: Pose = [-56, -16, 1, -0.2, 0.6, 2.4, 5, 20, 0];
const WIND: Pose = [-44, 5, 5, -1.2, -1.6, 2.0, 3, -5, 0];
const knockTo = keys([[0, REST], [0.34, LOOK, E.out2], [0.66, LOOK], [0.98, NAIL], [2.42, NAIL], [K.len, REST]]);
/** How far it is drawn back from the nail, 0 on it .. 1 wound up. */
const back = track([[0.7, 0], [0.96, 0.34], [K.t1, 0, E.in2], [1.26, 0.3, E.out2], [K.t2, 0, E.in2], [1.56, 0.12, E.out2], [1.92, 1], [1.99, 1.03], [K.hit, 0, E.in2], [2.24, 0.17, E.out2], [2.42, 0.03]]);

export const knockClip: InspectClip = {
  id: "tap-tap-knock",
  name: "Tap, Tap, Knock",
  len: K.len,
  enter: K.enter,
  exit: K.exit,
  open: K.open,
  cues: [{ t: K.t1, type: "catch" }, { t: K.t2, type: "catch" }, { t: K.hit, type: "catch" }],
  apply(W, t, ctx) {
    const p = knockTo(t), b = back(t) * (1 - E.io((t - 2.42) / 0.3));
    for (let c = 0; c < 8; c++) p[c] += (WIND[c] - NAIL[c]) * b;
    // The jolt of each contact runs back into the arm.
    const jolt = 0.25 * bump(t, K.t1, K.t1 + 0.14) + 0.25 * bump(t, K.t2, K.t2 + 0.14) + bump(t, K.hit, K.hit + 0.3);
    p[5] -= 0.35 * jolt;
    p[3] -= 0.3 * jolt;
    p[6] += 5 * jolt;
    put(W, ctx, p, E.io(t / 0.16) * (1 - E.io((t - 0.84) / 0.12)));
  },
};

export const HAMMER_INSPECTS = inspectSet("hammer", [knockClip]);
