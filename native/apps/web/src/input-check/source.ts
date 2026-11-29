// Where the input check's measurements come from. The screen (screen.ts) only talks to this interface, so a client
// that reads input another way (the desktop client: SDL / raw mouse, natively) can supply the same numbers through its
// own bridge. browser-source.ts is the website's, over the game's own Input class.

import type { CheckStats, StepId } from "./rules";

/** What the screen needs while a step runs, to say how far along it is and to end it by itself. */
export interface CheckProgress {
  /** The mouse is captured (pointer lock, or the desktop's relative mode). */
  captured: boolean;
  /** Milliseconds of mouse movement, half-second windows with a readable report rate, and the rate so far (Hz). */
  motionMs: number;
  pollWindows: number;
  pollHz: number;
  /** Horizontal direction changes of at least FLICK_COUNTS (the flicks step). */
  reversals: number;
  /** Full presses (down and up) of each movement key. */
  taps: Record<"forward" | "back" | "left" | "right", number>;
  /** Wheel notches. */
  notches: number;
}

/** Why the mouse was released during a capture. */
export type ReleaseReason = "esc" | "focus" | "refused";

export interface InputCheckSource {
  /** Why the check can't run here (a sentence for the player), or null when it can. */
  unavailable(): string | null;
  /** The element the screen puts in its dialog (the browser locks the pointer to it; may be an empty element). */
  readonly stage: HTMLElement;
  /** A new capture: counters back to zero. */
  reset(): void;
  /** The step now running (rules for what counts as progress differ per step). */
  setStep(step: StepId | null): void;
  /**
   * Captures the mouse (from a click: browsers need the user's gesture). Resolves null once captured, else why not,
   * in a sentence for the player.
   */
  capture(): Promise<string | null>;
  /** Releases the mouse (the capture can resume with capture()). */
  release(): void;
  /** Called when the mouse is released by something else than release(): Esc, focus lost. */
  onRelease: ((why: ReleaseReason) => void) | null;
  /** Called up to ten times a second while captured. */
  onProgress: ((p: CheckProgress) => void) | null;
  /** Enter pressed while captured (the screen skips the step). */
  onSkip: (() => void) | null;
  progress(): CheckProgress;
  /** Everything measured since reset(), with the step results the screen kept. */
  stats(steps: CheckStats["steps"]): CheckStats;
  /** Lines about this machine and its settings for the copied report (browser, GPU, display, input settings). */
  environment(): string[];
  /** Ends the capture for good (the dialog closed). */
  dispose(): void;
}

/** A horizontal movement this many counts one way, then the other, is a flick's turn (the flicks step). */
export const FLICK_COUNTS = 150;

let override: (() => InputCheckSource) | null = null;

/** A client with its own input (the desktop client) registers its source here; the website uses the browser's. */
export function setInputCheckSource(make: (() => InputCheckSource) | null): void {
  override = make;
}

/** The source for a new check: the registered one, else null (the caller makes the browser's). */
export const registeredSource = (): InputCheckSource | null => (override ? override() : null);
