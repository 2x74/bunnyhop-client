// Barber Pole (Candy Cane Shiv). Held across the view and rolled between the thumb and the fingers: the stripes climb the
// cane. The crook is the heavy side, so the turn drags as it climbs and hurries as it falls, and at the end it swings
// past the bottom and rocks to a stop.

import { openFinger } from "./common";
import { bump, col, D2R, dot, E, track, Xf } from "./kit";
import { keys, put, REST, type Pose } from "./tools";
import { inspectSet, type InspectClip } from "./types";
import { hopFlip } from "./carrot";

const B = { len: 3.2, enter: 0.32, exit: 2.6, open: 0.8, on: 0.5, off: 2.2 };
const ACROSS: Pose = [-58, -2, 11, 0.6, 0, 2.2, 10, 13, 0];
const NEARER: Pose = [-62, -2, 13, 0.1, 0.2, 2.5, 13, 9, 0];
const pole = keys([[0, REST], [0.18, [6, -3, 2, 0, 0, -0.3, -2, 6, 0]], [0.52, ACROSS], [B.off, NEARER], [2.5, ACROSS], [B.len, REST]]);
/** Turns of the cane (deg): wound back a little by the fingers, three turns running down, a rock either side of home. */
const turn = track([[0.3, 0], [B.on, 26, E.io], [0.72, -80, E.in2], [1.36, -760, E.lin], [B.off, -1100, E.out2], [2.36, -1068], [2.52, -1086], [2.68, -1080]]);
/** The crook's pull: slower going up, quicker coming down (deg of lead over an even turn). */
const PULL = 16;
/** Out of the palm toward the fingertips while it rolls, and a little down, so the crook goes round clear of the sleeve. */
const OUT = 0.8, DOWN = 0.35;
const X = new Xf();

export const barberPole: InspectClip = {
  id: "barber-pole",
  name: "Barber Pole",
  len: B.len,
  enter: B.enter,
  exit: B.exit,
  open: B.open,
  cues: [{ t: B.on + 0.04, type: "spin" }, { t: 1.2, type: "spin" }, { t: B.off, type: "catch" }],
  apply(W, t, ctx) {
    const p = pole(t), a = turn(t);
    const rolling = E.io((t - 0.66) / 0.2) * (1 - E.io((t - 1.9) / 0.3));
    p[8] = a + rolling * PULL * Math.sin(a * D2R);
    // The hand gives a little with each time the crook comes round, and as it drops home.
    p[5] += rolling * 0.12 * Math.cos(a * D2R) - 0.25 * bump(t, B.off - 0.06, B.off + 0.3);
    put(W, ctx, p);
    const loose = E.io((t - 0.42) / 0.24) * (1 - E.io((t - B.off - 0.04) / 0.24));
    if (!loose) return;
    const f = ctx.arm.frame(W), kz = col(W, ctx.arm.kb, 2);
    openFinger(ctx, W, f, "index", 0.22 * loose);
    openFinger(ctx, W, f, "middle", 0.26 * loose);
    openFinger(ctx, W, f, "ring", 0.34 * loose);
    openFinger(ctx, W, f, "pinky", 0.42 * loose);
    const d = -DOWN * loose;
    X.reset().move([dot(kz, f.ax) * d, dot(kz, f.w) * d, dot(kz, f.n) * d + OUT * loose]);
    ctx.arm.knifeXf(W, X, f);
  },
};

export const CANDYCANE_INSPECTS = inspectSet("candycane", [barberPole, hopFlip]);
