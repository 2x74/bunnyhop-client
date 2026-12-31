// Where the touch controls sit, DOM-free: the defaults for a screen, or the player's own places (settings.ts `spots`),
// always whole and clear of the notch.

import type { Control, Spot } from "./settings";

export interface Screen {
  w: number;
  h: number;
  /** The part clear of the notch and the home bar, in px of the screen. */
  safe: { left: number; top: number; right: number; bottom: number };
}

/** A control's circle, px. */
export interface Place {
  x: number;
  y: number;
  r: number;
}

export const CONTROLS: readonly Control[] = ["stick", "jump", "duck", "inspect", "swing", "gun"];
export const CONTROL_NAMES: Record<Control, string> = { stick: "Stick", jump: "Jump", duck: "Crouch", inspect: "Inspect", swing: "Swing", gun: "Gun mode" };

/** Default radii on a 390 px high screen. */
const RADIUS: Record<Control, number> = { stick: 58, jump: 60, duck: 36, inspect: 23, swing: 28, gun: 26 };
/** px between a control and the safe edge. */
const EDGE = 4;

const scale = (s: Screen) => Math.min(1.3, Math.max(0.85, Math.min(s.h / 390, s.w / 780)));

function home(c: Control, s: Screen, swapped: boolean): { x: number; y: number } {
  const k = scale(s);
  const R = RADIUS;
  const floor = s.safe.bottom;
  // From the outer edge inwards (on the stick's side or the jump's), and up from the floor.
  const at: Record<Control, [side: "stick" | "jump", inward: number, up: number]> = {
    stick: ["stick", 26 + R.stick, 22 + R.stick],
    // Right above the stick: the same thumb slides up onto it (controls.ts).
    duck: ["stick", 26 + R.stick, 22 + 2 * R.stick + 14 + R.duck],
    jump: ["jump", 26 + R.jump, 22 + R.jump],
    inspect: ["jump", 26 + R.jump, 22 + 2 * R.jump + 16 + R.inspect],
    // On Jump's shoulder, towards the middle.
    swing: ["jump", 26 + R.jump + 72, 22 + R.jump + 72],
    // Under it, beside Jump.
    gun: ["jump", 26 + R.jump + 102, 22 + R.jump],
  };
  const [side, inward, up] = at[c];
  const left = (side === "stick") !== swapped;
  return { x: left ? s.safe.left + inward * k : s.safe.right - inward * k, y: floor - up * k };
}

/** Where control `c` goes on this screen. */
export function place(c: Control, s: Screen, spot: Spot | undefined, swapped: boolean): Place {
  const r = RADIUS[c] * scale(s) * (spot?.size ?? 1);
  const at = spot ? { x: spot.x * s.w, y: spot.y * s.h } : home(c, s, swapped);
  const keep = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
  return { x: keep(at.x, s.safe.left + r + EDGE, s.safe.right - r - EDGE), y: keep(at.y, s.safe.top + r + EDGE, s.safe.bottom - r - EDGE), r };
}

/** The spot that puts a control's centre at x, y. */
export const spotAt = (x: number, y: number, size: number, s: Screen): Spot => ({ x: x / s.w, y: y / s.h, size });
