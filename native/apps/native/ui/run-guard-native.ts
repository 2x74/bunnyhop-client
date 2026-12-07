// Long run guard in the native menu: the website's rule (run-guard.ts) with the native client's wiring. Past "Protect
// runs longer than" (Settings → Keys, cl_holdrestart_after, 5 minutes by default, 0 = off):
//  - a typed command that ends or taints the run wants typing again ("Your run is 32:10.000 in. Type !noclip again
//    to noclip");
//  - a pause-menu row that ends or taints it asks once with a yes / no dialog.
// The host guards its own keys with the hold and the spectate menu with a second pick (src/run_guard.hpp).

import {
  AskAgain,
  againLine,
  endRunDialog,
  guardNeeded as websiteGuardNeeded,
  guardRow,
  type GuardAction,
  type GuardPrefs,
} from "../../web/src/run-guard";
import { practiceTaints } from "../../web/src/practice-mode/rules";
import { formatTime } from "../../web/src/timer";

export {
  AGAIN_MS,
  AskAgain,
  againLine,
  endRunDialog,
  type GuardAction,
  type GuardPrefs,
} from "../../web/src/run-guard";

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

/** The website's guardNeeded on the host's clock. */
export function guardNeeded(
  action: GuardAction,
  run: { seconds: number; practicing: boolean },
  p: GuardPrefs,
): boolean {
  return websiteGuardNeeded(action, { runSeconds: run.seconds, practicing: run.practicing }, p);
}

export const spectateAgainLine = (runSeconds: number): string =>
  `Your run is ${formatTime(runSeconds)} in. Do that again to spectate`;

type TypedTool = "practice" | "noclip" | "cpTeleport" | "cpPrev" | "cpNext";

/** A typed practice command the guard asks about (the website's chat-game.ts TYPED_GUARD). */
export const TYPED_PRACTICE: Partial<
  Record<string, { action: GuardAction; tool: TypedTool; command: string; verb: string }>
> = {
  toggle: { action: "typedPractice", tool: "practice", command: "!practice", verb: "turn on practice" },
  on: { action: "typedPractice", tool: "practice", command: "!practice on", verb: "turn on practice" },
  noclip: { action: "typedNoclip", tool: "noclip", command: "!noclip", verb: "noclip" },
  tele: { action: "typedTeleport", tool: "cpTeleport", command: "!tele", verb: "teleport" },
  prev: { action: "typedTeleport", tool: "cpPrev", command: "!prevcp", verb: "teleport" },
  next: { action: "typedTeleport", tool: "cpNext", command: "!nextcp", verb: "teleport" },
};

/** The website's practiceTaints for a typed command: whether it would turn this real timed run into practice. */
export function typedPracticeTaints(tool: TypedTool, clock: RunClock): boolean {
  return practiceTaints({
    action: tool,
    timedRun: clock.seconds > 0 && !clock.practicing,
    typed: true,
    practiceOn: clock.practiceOn,
    menuOpen: false,
    segmenting: clock.segmenting,
    flying: clock.flying,
    hasCheckpoint: clock.checkpoints > 0,
  });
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

  /** A real timed run is going (the clock runs and the attempt isn't practice), and which attempt it is. */
  get timedRun(): { seconds: number; run: number } | null {
    if (this.clock.seconds <= 0 || this.clock.practicing) return null;
    return { seconds: this.clock.seconds, run: this.clock.run };
  }

  needed(action: GuardAction): boolean {
    return guardNeeded(action, this.clock, this.deps.prefs());
  }

  /** True: go now. False: the first ask on a long run; `reply` has said to type it again. */
  typed(
    key: string,
    action: GuardAction,
    command: string | null,
    verb: string,
    reply: (text: string) => void,
  ): boolean {
    if (!this.needed(action)) return true;
    if (this.again.confirm(key, this.clock.run, this.now())) return true;
    reply(againLine(this.clock.seconds, command, verb));
    return false;
  }

  /** A typed practice command (!practice, !noclip, !tele ...): asks only when it would make the run practice. */
  typedPractice(action: string, reply: (text: string) => void): boolean {
    const guarded = TYPED_PRACTICE[action];
    if (!guarded || !typedPracticeTaints(guarded.tool, this.clock)) return true;
    return this.typed(action, guarded.action, guarded.command, guarded.verb, reply);
  }

  /** !spec <name>: spectating ends the run, so a long one asks for the same pick again (web net/mp.ts). */
  spectate(reply: (text: string) => void): boolean {
    if (!this.needed("spectate")) return true;
    if (this.again.confirm("spec", this.clock.run, this.now())) return true;
    reply(spectateAgainLine(this.clock.seconds));
    return false;
  }

  /** A pause-menu row: runs `go` now, or after a yes in the dialog. */
  async menu(action: GuardAction, go: () => void): Promise<void> {
    if (!this.needed(action)) {
      go();
      return;
    }
    const dialog = endRunDialog(this.clock.seconds, guardRow(action).effect);
    if (await this.deps.confirm({ ...dialog, danger: true })) go();
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }
}
