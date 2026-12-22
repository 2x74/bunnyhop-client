// Taste (Wooden Spoon). A quick scoop, then slowly: it's full. Brought in, tipped, and a small nod.

import { bump, E } from "./kit";
import { keys, put, REST, type Pose } from "./tools";
import { inspectSet, type InspectClip } from "./types";

const T = { len: 3.1, enter: 0.3, exit: 2.5, open: 0.8 };
const SCOOP: Pose = [-14, -15, 10, 1.4, 0.5, -0.6, 4, 21, -24];
const LEVEL: Pose = [-54, -14, 9, 0.6, -1.6, 3.4, 25, 19, -58];
const SIP: Pose = [-55, -13, 19, -1.6, -2.7, 3.5, 27, 12, -50];
const TIP: Pose = [-48, -10, 21, -1.9, -2.6, 3.5, 24, -1, -44];
const taste = keys([[0, REST], [0.34, SCOOP], [0.86, LEVEL], [1.28, LEVEL], [1.62, SIP], [1.84, TIP, E.out], [2.1, TIP], [2.42, [-30, -8, 12, -0.4, -1, 1.2, 10, 6, -20]], [T.len, REST]]);

export const tasteClip: InspectClip = {
  id: "taste",
  name: "Taste",
  len: T.len,
  enter: T.enter,
  exit: T.exit,
  open: T.open,
  cues: [{ t: 0.3, type: "spin" }],
  apply(W, t, ctx) {
    const p = taste(t);
    // Carried like something that spills: a slow tremble that dies as it reaches the lips; then two nods.
    const full = E.io((t - 0.7) / 0.2) * (1 - E.io((t - 1.35) / 0.25));
    p[7] += full * 1.6 * Math.sin(t * 17);
    p[0] += full * 1.4 * Math.sin(t * 13 + 1);
    const nod = bump(t, 2.36, 2.6) + 0.8 * bump(t, 2.56, 2.84);
    p[5] -= 0.45 * nod;
    p[7] += 6 * nod;
    put(W, ctx, p, E.io(t / 0.2) * (1 - E.io((t - 0.75) / 0.2)) + E.io((t - 2.1) / 0.15) * (1 - E.io((t - 2.75) / 0.2)));
  },
};

export const SPOON_INSPECTS = inspectSet("spoon", [tasteClip]);
