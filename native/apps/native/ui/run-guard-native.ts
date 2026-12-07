// Long run guard in the native menu (the website's run-guard.ts, 0.0.46). Past "Protect runs longer than" (Settings →
// Keys, cl_holdrestart_after, 5 minutes by default, 0 = off):
//  - a typed command that ends or taints the run wants typing again ("Your run is 32:10.000 in. Type !noclip again
//    to noclip"), as stages' !s did;
//  - a pause-menu row that ends or taints it asks once with a yes / no dialog.
// The host guards its own keys with the hold and the spectate menu with a second pick (src/run_guard.hpp).
// This copies the website's rule, GUARD_TABLE wording and dialog text. When the vendored web has run-guard.ts, import
// guardNeeded, AskAgain, againLine and endRunDialog from it and keep only the native wiring here.

import { holdNeeded } from "../../web/src/restart-hold";
import { formatTime } from "../../web/src/timer";

export type GuardEffect = "ends" | "taints";

/** The run as the host last reported it. `run` is the timer's start tick: a new attempt disarms "type it again". */
export interface RunClock {
  /** Seconds on a running clock; 0 when none runs (before the start, after a finish, spectating). */
  seconds: number;
  run: number;
  /** The attempt is already practice. */
  practicing: boolean;
  practiceOn: boolean;
  /** A clean Segmented run: its checkpoint loads keep it real. */
  segmenting: boolean;
  /** Infinite: noclip is the style's flight, not practice. */
  flying: boolean;
  checkpoints: number;
}

export interface GuardPrefs {
  /** Hold to restart (cl_holdrestart): every guarded action asks on any running clock. */
  always: boolean;
  /** Protect runs longer than, in minutes (cl_holdrestart_after); 0 = off. */
  afterMin: number;
}

/** Web guardNeeded for every action but the restart keys: only on a running clock, a taint never on practice. */
export function guardNeeded(
  effect: GuardEffect,
  run: { seconds: number; practicing: boolean },
  p: GuardPrefs,
): boolean {
  if (run.seconds <= 0) return false;
  if (effect === "taints" && run.practicing) return false;
  return holdNeeded(p.always, p.afterMin, run.seconds);
}

/** How long a typed "again" stays armed (web AGAIN_MS). */
export const AGAIN_MS = 10_000;

/** Web AskAgain: the first ask arms `key` for this run; the same key again on the same run within the window goes. */
export class AskAgain {
  private armed: { key: string; run: number; at: number } | null = null;

  constructor(readonly windowMs = AGAIN_MS) {}

  confirm(key: string, run: number, now: number): boolean {
    const armed = this.armed;
    this.armed = null;
    if (armed && armed.key === key && armed.run === run && now - armed.at < this.windowMs) return true;
    this.armed = { key, run, at: now };
    return false;
  }
}

export function againLine(runSeconds: number, command: string | null, verb: string): string {
  return `Your run is ${formatTime(runSeconds)} in. Type ${command ?? "it"} again to ${verb}`;
}

export function endRunDialog(
  runSeconds: number,
  effect: GuardEffect,
): { title: string; body: string; confirm: string } {
  return effect === "ends"
    ? { title: `End your ${formatTime(runSeconds)} run?`, body: "This run is lost.", confirm: "End run" }
    : {
        title: `Make your ${formatTime(runSeconds)} run practice?`,
        body: "It won't be submitted.",
        confirm: "Practice",
      };
}

export const spectateAgainLine = (runSeconds: number): string =>
  `Your run is ${formatTime(runSeconds)} in. Do that again to spectate`;

/** A typed practice command the guard asks about (web chat-game.ts TYPED_GUARD). */
export const TYPED_PRACTICE: Partial<
  Record<string, { tool: "practice" | "noclip" | "teleport"; command: string; verb: string }>
> = {
  toggle: { tool: "practice", command: "!practice", verb: "turn on practice" },
  on: { tool: "practice", command: "!practice on", verb: "turn on practice" },
  noclip: { tool: "noclip", command: "!noclip", verb: "noclip" },
  tele: { tool: "teleport", command: "!tele", verb: "teleport" },
  prev: { tool: "teleport", command: "!prevcp", verb: "teleport" },
  next: { tool: "teleport", command: "!nextcp", verb: "teleport" },
};

/** Web practiceTaints for a typed command: whether it would turn this real timed run into practice. */
export function typedPracticeTaints(tool: "practice" | "noclip" | "teleport", clock: RunClock): boolean {
  if (clock.seconds <= 0 || clock.practicing) return false;
  if (tool === "practice") return !clock.practiceOn;
  if (tool === "noclip") return !clock.flying;
  return !clock.segmenting && clock.checkpoints > 0;
}

const NO_RUN: RunClock = {
  seconds: 0,
  run: -1,
  practicing: false,
  practiceOn: false,
  segmenting: false,
  flying: false,
  checkpoints: 0,
};

/** The guard's state and its three ways to ask. */
export class NativeRunGuard {
  private clock: RunClock = NO_RUN;
  private again = new AskAgain();

  constructor(
    private readonly deps: {
      prefs: () => GuardPrefs;
      confirm: (dialog: { title: string; body: string; confirm: string; danger: boolean }) => Promise<boolean>;
      now?: () => number;
    },
  ) {}

  /** The host's report (with each chat line, and the timer while the menu is open). */
  update(value: unknown): void {
    if (!value || typeof value !== "object") return;
    const v = value as Record<string, unknown>;
    const number = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
    this.clock = {
      seconds: Math.max(0, number(v.seconds)),
      run: number(v.run),
      practicing: v.practicing === true,
      practiceOn: v.practiceOn === true,
      segmenting: v.segmenting === true,
      flying: v.flying === true,
      checkpoints: Math.max(0, number(v.checkpoints)),
    };
  }

  /** The pause screen's view: only the clock and practice change, the rest stays from the last chat report. */
  timer(seconds: number, running: boolean, practicing: boolean): void {
    this.clock = { ...this.clock, seconds: running ? Math.max(0, seconds) : 0, practicing };
  }

  /** The map was left: nothing to protect. */
  clear(): void {
    this.clock = NO_RUN;
  }

  get runSeconds(): number {
    return this.clock.seconds;
  }

  needed(effect: GuardEffect): boolean {
    return guardNeeded(effect, this.clock, this.deps.prefs());
  }

  /** True: go now. False: the first ask on a long run; `reply` has said to type it again. */
  typed(
    key: string,
    effect: GuardEffect,
    command: string | null,
    verb: string,
    reply: (text: string) => void,
  ): boolean {
    if (!this.needed(effect)) return true;
    if (this.again.confirm(key, this.clock.run, this.now())) return true;
    reply(againLine(this.clock.seconds, command, verb));
    return false;
  }

  /** A typed practice command (!practice, !noclip, !tele ...): asks only when it would make the run practice. */
  typedPractice(action: string, reply: (text: string) => void): boolean {
    const guarded = TYPED_PRACTICE[action];
    if (!guarded || !typedPracticeTaints(guarded.tool, this.clock)) return true;
    return this.typed(action, "taints", guarded.command, guarded.verb, reply);
  }

  /** !spec <name>: spectating ends the run, so a long one asks for the same pick again (web net/mp.ts). */
  spectate(reply: (text: string) => void): boolean {
    if (!this.needed("ends")) return true;
    if (this.again.confirm("spec", this.clock.run, this.now())) return true;
    reply(spectateAgainLine(this.clock.seconds));
    return false;
  }

  /** A pause-menu row: runs `go` now, or after a yes in the dialog. */
  async menu(effect: GuardEffect, go: () => void): Promise<void> {
    if (!this.needed(effect)) {
      go();
      return;
    }
    if (await this.deps.confirm({ ...endRunDialog(this.clock.seconds, effect), danger: true })) go();
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }
}
