// Gleam (Golden Carrot): laid flat across the view and drawn past slowly while the fingers roll it over, there and back, so
// the light runs along the polish; then the wrist snaps it upright, a beat, and home. Then the Carrot's own
// chain: Hop Flip -> Double Flip -> Toss & Catch (carrot.ts).

import { CARROT_INSPECTS } from "./carrot";
import { bump, E } from "./kit";
import { keys, put, REST, type Pose } from "./tools";
import { inspectSet, type InspectClip } from "./types";

const G = { len: 3.1, enter: 0.45, exit: 2.4, open: 0.6 };
const ACROSS: Pose = [-76, -3, 15, 0.8, -0.2, 2.5, 8, 20, 0];
const DRAWN: Pose = [-62, -6, 3, 1.6, 0.2, 2.6, 14, 24, -200];
const BACK: Pose = [-84, -3, 13, 0.9, -0.1, 2.8, 4, 17, -360];
const PROUD: Pose = [-12, 1, 9, 0.7, 0, 1.5, -2, 6, -360];
const gleam = keys([[0, REST], [0.48, ACROSS], [0.58, ACROSS], [1.18, DRAWN], [1.28, DRAWN], [1.78, BACK], [1.92, BACK], [2.18, PROUD, E.whip], [2.4, PROUD], [G.len, [0, 0, 0, 0, 0, 0, 0, 0, -360]]]);

export const gleamClip: InspectClip = {
  id: "gleam",
  name: "Gleam",
  len: G.len,
  enter: G.enter,
  exit: G.exit,
  open: G.open,
  cues: [{ t: 0.6, type: "spin" }, { t: 2.12, type: "catch" }],
  apply(W, t, ctx) {
    const p = gleam(t);
    // The wrist gives a little as the draw turns back and as it snaps upright.
    p[6] += 2.5 * (bump(t, 1.12, 1.4) + 1.4 * bump(t, 2.12, 2.4));
    const rolling = E.io((t - 0.46) / 0.14) * (1 - E.io((t - 1.76) / 0.16));
    put(W, ctx, p, 0.8 * rolling);
  },
};

export const GOLDEN_INSPECTS = inspectSet("golden", [gleamClip, ...CARROT_INSPECTS.clips]);
