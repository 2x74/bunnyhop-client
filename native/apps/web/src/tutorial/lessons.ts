// Lesson copy. One goal per lesson and one short line telling you how; everything else is shown in the map (painted
// titles, the strafe line, gates and the exit lighting up) or by the demo ghost. The coach's nudges (coach.ts) only
// appear when something's going wrong. {jump}, {forward}, {left}, {right} become the player's bound keys.

import type { LessonId } from "./data";
import type { Nudge } from "./coach";

export interface LessonCopy {
  title: string;
  /** The instruction per step (lesson 2 has two: left, then right). Legit Scroll has its own for lesson 1. */
  steps: string[];
  legit?: string[];
  /** Strafe guide (crosshair arcs) on by default. */
  guide: boolean;
  /** Landing marker (where this hop comes down) on by default. */
  landing: boolean;
}

export const LESSONS: Record<LessonId, LessonCopy> = {
  jump: { title: "Jump", steps: ["Hold {jump} to keep jumping"], legit: ["Scroll to jump each time you land"], guide: false, landing: false },
  strafe: { title: "Strafe in the air", steps: ["In the air: hold {left}, move the mouse left", "Now {right}, mouse right"], guide: true, landing: false },
  speed: { title: "Build speed", steps: ["Switch sides each jump to build speed"], guide: true, landing: false },
  final: { title: "Put it together", steps: ["Jump at the orange edges"], guide: false, landing: true },
};

/** When the lesson's goal is met (the exit lights up). */
export const EXIT_OPEN = "The exit is open, hop through";

export const NUDGES: Record<Nudge, string> = {
  forward: "Let go of {forward} in the air",
  opposite: "Mouse and key the same way",
  "mouse-left": "Move the mouse left too",
  "mouse-right": "Move the mouse right too",
  "key-left": "Hold {left} while you turn left",
  "key-right": "Hold {right} while you turn right",
  slower: "Turn a little slower and smoother",
  "keep-holding": "Keep holding it, no need to tap",
  "scroll-on-land": "Scroll right as you touch down",
  edge: "Jump at the edge, not before",
  "jump-first": "",
  "run-first": "",
};

// ---- Phones (touch/controls.ts): the same rooms and goals, said for thumbs. Jump is a switch unless the player made it
// a hold (touch/settings.ts jumpToggle); swiping turns the view and the style strafes with it (styles.ts, Mobile).

export interface TouchWays {
  /** Jump is a switch: a tap turns the hopping on. */
  jumpToggle: boolean;
}

const PHONE_STEPS: Record<LessonId, (w: TouchWays) => string[]> = {
  // (Hopping from a standstill goes nowhere, on a phone as on a computer: the run-up comes first.)
  jump: (w) => [w.jumpToggle ? "Run, then tap Jump" : "Run, then hold Jump"],
  strafe: () => ["In the air, swipe left", "Now swipe right"],
  speed: () => ["Swipe side to side to build speed"],
  final: () => ["Jump at the orange edges"],
};

/** The nudges a phone can get, and what they say there. The others are about keys and a mouse, and never show. */
const PHONE_NUDGES: Partial<Record<Nudge, (w: TouchWays) => string>> = {
  slower: () => "Swipe a little slower",
  "keep-holding": (w) => (w.jumpToggle ? "One tap, then leave Jump on" : "Keep holding Jump"),
  edge: () => "Jump at the edge, not before",
  // (Swiping on the ground: the same first step as lesson 1.)
  "jump-first": (w) => PHONE_STEPS.jump(w)[0],
  "run-first": (w) => (w.jumpToggle ? "Turn Jump off to run" : "Let go of Jump to run"),
};

/** A lesson's instructions, one per step: a computer's (with {key} names, Legit Scroll's own for lesson 1) or a phone's. */
export function lessonSteps(id: LessonId, o: { legit?: boolean; touch?: TouchWays | null }): string[] {
  if (o.touch) return PHONE_STEPS[id](o.touch);
  const copy = LESSONS[id];
  return (o.legit && copy.legit) || copy.steps;
}

/** A nudge's line; "" when it has nothing true to say on this device. */
export function nudgeLine(n: Nudge, touch?: TouchWays | null): string {
  return touch ? (PHONE_NUDGES[n]?.(touch) ?? "") : NUDGES[n];
}

/** The control a phone lesson points at while its goal is open (mode.ts lights it): what a sentence would otherwise say. */
export type TouchPoint = "jump" | "stick" | "swipe-left" | "swipe-right" | "swipe";

/**
 * What to point at while a lesson's goal is open. Standing: the stick (the run-up), or Jump while it hops on the spot
 * (off, to run). Running: Jump, until the hopping is on; then the lesson's own move. `step`: the goal being worked on
 * (goals.ts ids); `hopping`: in the air or mid-chain; `moving`: at a run's speed.
 */
export function touchPoint(id: LessonId, step: string | null, s: { hopping: boolean; moving: boolean }): TouchPoint | null {
  if (!s.moving) return s.hopping ? "jump" : "stick";
  if (!s.hopping) return "jump";
  if (id === "strafe") return step === "right" ? "swipe-right" : "swipe-left";
  if (id === "speed") return "swipe";
  return null;
}
