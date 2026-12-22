// Snip Snip (Snips). Two off the hedge, quick, then a thick one: open wide, wait, through. Held up for a look at
// the edge, two idle clicks, and home.

import { openFinger } from "./common";
import { bump, E, track } from "./kit";
import { keys, put, REST, type Pose } from "./tools";
import { inspectSet, type InspectClip } from "./types";

const S = { len: 3.1, enter: 0.3, exit: 2.5, open: 0.8 };
const HEDGE1: Pose = [4, 4, 20, 1.6, 0.8, 0.2, 6, 8, 0];
const HEDGE2: Pose = [-8, 8, 6, 1.8, 0.4, 0, 0, 12, 0];
const THICK: Pose = [-22, 0, 16, 2, 0.8, 0.8, 8, 16, 0];
const EDGE: Pose = [30, 5, 24, -1.4, 0.4, 1, 20, -2, 0];
const hedge = keys([[0, REST], [0.36, HEDGE1], [0.56, HEDGE1], [0.74, HEDGE2], [0.92, HEDGE2], [1.22, THICK], [1.72, THICK], [2.08, EDGE], [2.44, EDGE], [S.len, REST]]);
/** How far it is open (deg): slow to open, 50 ms to shut. */
const open = track([[0.14, 0], [0.42, 17], [0.48, 0, E.in2], [0.58, 0], [0.8, 17], [0.86, 0, E.in2], [0.96, 0], [1.34, 28], [1.5, 28.5], [1.57, 0, E.in2], [2.1, 0], [2.2, 9], [2.25, 0, E.in2], [2.3, 0], [2.39, 9], [2.44, 0, E.in2]]);
/** How much each finger gives per degree: the handle swings further the further it is from the bolt. */
const GIVE = { index: 0.008, middle: 0.012, ring: 0.0165, pinky: 0.022 } as const;

export const snipClip: InspectClip = {
  id: "snip-snip",
  name: "Snip Snip",
  len: S.len,
  enter: S.enter,
  exit: S.exit,
  open: S.open,
  cues: [{ t: 0.48, type: "catch" }, { t: 0.86, type: "catch" }, { t: 1.57, type: "flip" }, { t: 2.25, type: "catch" }, { t: 2.44, type: "catch" }],
  apply(W, t, ctx) {
    const p = hedge(t), a = open(t);
    const bite = 0.5 * bump(t, 0.47, 0.64) + 0.5 * bump(t, 0.85, 1.02) + bump(t, 1.55, 1.85);
    p[3] -= 0.35 * bite;
    p[7] -= 5 * bite;
    p[0] += 4 * bite;
    put(W, ctx, p);
    if (ctx.state) ctx.state.angles[0] = a;
    if (a > 0) {
      const f = ctx.arm.frame(W);
      for (const n of ["index", "middle", "ring", "pinky"] as const) openFinger(ctx, W, f, n, GIVE[n] * a);
    }
  },
};

export const SNIPS_INSPECTS = inspectSet("snips", [snipClip]);
