// What a hand does with a knife it has held still for a while (v0.1.0): every so often, one small habit, on top of the
// breathing and the wrist's drift (math.ts idleSway, idle.ts). Each knife has its own, by its weight and its handle
// (KnifeDef.habits). They stay where the knife already is: nothing rises, nothing comes further into the view.
//
// Timed by how long the hand has rested (KnifeState.rest) and scaled by KnifeState.play (Bob amount, reduced motion, and
// gone within a blink when a swing starts), so the same replay shows the same habits. Allocation-free.

import type { KnifeState } from "./knives/types";
import { smooth } from "./math";

/**
 * regrip  the fingers let go one after the other and take the handle again, the knife shifting a little in the fist
 * roll    the fingertips roll the handle a quarter turn and back
 * heft    weighed: the hand gives, and the knife bobs back up behind it
 * look    the wrist turns the flat to the light and back
 */
export type Habit = "regrip" | "roll" | "heft" | "look";
const LEN: Record<Habit, number> = { regrip: 1.05, roll: 1.2, heft: 1.15, look: 1.9 };
export const DEFAULT_HABITS: readonly Habit[] = ["regrip", "look"];
/** The first one after this long at rest, then one every EVERY seconds. */
const FIRST = 4.5, EVERY = 9.5;

/** 0..1 through something that starts `at` s into a round of `every` and lasts `len`; -1 outside it. */
export function phase(rest: number, every: number, at: number, len: number): number {
  const u = (rest % every) - at;
  return u > 0 && u < len ? u / len : -1;
}
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const hump = (x: number, a: number, b: number) => Math.sin(Math.PI * clamp01((x - a) / (b - a))) ** 2;

const M = new Float32Array(12);
/** The knife turned `deg` about its own length and slid `up` along it, in the hand. */
function shift(s: KnifeState, deg: number, up: number): void {
  if (s.local) return;
  const a = (deg * Math.PI) / 180, c = Math.cos(a), n = Math.sin(a);
  M[0] = c, M[1] = -n, M[2] = 0, M[3] = 0, M[4] = n, M[5] = c, M[6] = 0, M[7] = 0, M[8] = 0, M[9] = 0, M[10] = 1, M[11] = up;
  s.local = M;
}

export function playHabits(list: readonly Habit[], s: KnifeState): void {
  if (!list.length || s.rest < FIRST) return;
  const n = Math.floor((s.rest - FIRST) / EVERY), h = list[n % list.length];
  const q = phase(s.rest - FIRST, EVERY, 0, LEN[h]), w = s.play;
  if (q < 0) return;
  if (h === "regrip" || h === "roll") {
    const roll = h === "roll", deep = roll ? 0.34 : 0.3;
    for (let i = 0; i < 4; i++) s.fingers[i] += w * deep * hump(q, 0.02 + 0.07 * (3 - i), 0.66 + 0.09 * (3 - i));
    const turn = roll ? smooth(clamp01((q - 0.16) / 0.3)) - smooth(clamp01((q - 0.52) / 0.3)) : hump(q, 0.14, 0.86);
    shift(s, w * (roll ? 46 : -10) * turn, w * (roll ? 0.04 : 0.12) * hump(q, 0.1, 0.8));
    s.thumb[0] -= w * 9 * hump(q, 0.1, 0.8);
    s.thumb[1] -= w * 6 * hump(q, 0.1, 0.8);
    s.wrist[0] += w * 2.2 * hump(q, 0.1, 0.9);
    s.arm.o[2] -= w * 0.16 * hump(q, 0.05, 0.95);
  } else if (h === "heft") {
    const give = hump(q, 0, 0.5), back = hump(q, 0.42, 0.86);
    s.arm.o[2] -= w * (0.6 * give + 0.05 * back);
    s.wrist[0] += w * (3.4 * hump(q, 0.06, 0.6) - 1.4 * back);
    s.fingers[0] += w * 0.1 * give, s.fingers[3] += w * 0.14 * give;
  } else {
    const turn = smooth(clamp01(q / 0.34)) - smooth(clamp01((q - 0.62) / 0.38));
    s.arm.a[2] -= w * 13 * turn;
    s.arm.a[0] += w * 1.4 * turn;
    s.arm.o[2] -= w * 0.3 * turn;
    // (The wrist takes the lean back: the blade turns where it stands, not toward the middle of the view.)
    s.wrist[2] += w * 9 * turn;
  }
}
