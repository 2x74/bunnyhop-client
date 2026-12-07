// Long run guard (0.0.46): one rule for every action that ends or taints a timed run. Past "Protect runs longer than"
// (Settings → Keys, cl_holdrestart_after, 5 minutes by default, 0 = off) such an action asks first, the same way for
// every action of its kind:
//  - a key: the half-second hold with the ring around the crosshair that R already had (restart-guard.ts);
//  - a typed chat command: the same command again within AGAIN_MS ("Type !practice again ...", like !s in stages.ts);
//  - a pause-menu click: one yes / no dialog (menu.ts);
//  - spectating in a room: the same pick again (net/mp.ts).
// DOM-free (apps/api/test/run-guard.test.ts), and written so the native client can copy it: GUARD_TABLE is the list of
// actions, guardNeeded() the rule. Nothing here reaches the simulation or the replay: it only delays *when* an
// existing action runs.

import { holdNeeded } from "./restart-hold";
import { formatTime } from "./timer";

/**
 * What an action does to the run in progress. "ends": the run is over (restart, style switch, leaving the map,
 * spectating); guarded on any running clock, practice attempts included, like the restart keys always were.
 * "taints": the attempt carries on as practice (practice mode, noclip, a checkpoint or stage teleport); a practice
 * attempt has nothing left to lose, so only a real timed run is guarded.
 */
export type GuardEffect = "ends" | "taints";

/** How the action asks. */
export type GuardAsk = "hold" | "again" | "dialog";

export type GuardAction =
  // keys (restart-guard.ts)
  | "restart"
  | "restartBonus"
  | "restartMain"
  | "cycleStyle"
  | "practice"
  | "noclip"
  | "cpTeleport"
  | "cpPrev"
  | "cpNext"
  // typed chat commands (chat-game.ts)
  | "typedPractice"
  | "typedNoclip"
  | "typedTeleport"
  | "typedStyle"
  | "typedStage"
  | "typedZones"
  // pause menu (menu.ts)
  | "menuRestart"
  | "menuTrack"
  | "menuStyle"
  | "menuPractice"
  | "menuLeave"
  // rooms (net/mp.ts)
  | "spectate";

export interface GuardRow {
  action: GuardAction;
  /** What the player does. */
  what: string;
  effect: GuardEffect;
  ask: GuardAsk;
  /** The restart keys: "Hold to restart" (cl_holdrestart) makes them hold always, even before a run starts. */
  restartKey?: boolean;
  /** Where the input lives (bind id, command or menu row). */
  where: string;
  /** What it did before 0.0.46. */
  before: string;
}

/** Every guarded action. Not guarded on purpose: checkpoint save (never touches the run), practice timescale (also in
 * rooms since 0.0.46: it needs practice mode on, so the "practice" rows above already asked before any timed run could
 * reach it; practice-mode/timescale.ts), !r / !b / !m typed (a restart by name is the point of typing it), third person (refused during a timed run), the gun menu (refused on
 * ranked maps), the in-game Main menu bind (its own hold, leave-confirm.ts), Exit game (its own dialog). */
export const GUARD_TABLE: readonly GuardRow[] = [
  { action: "restart", what: "Restart", effect: "ends", ask: "hold", restartKey: true, where: "bind restart (R)", before: "hold" },
  { action: "restartBonus", what: "Next track / bonus", effect: "ends", ask: "hold", restartKey: true, where: "bind restartBonus (B)", before: "hold" },
  { action: "restartMain", what: "Main track", effect: "ends", ask: "hold", restartKey: true, where: "bind restartMain (M)", before: "hold" },
  { action: "cycleStyle", what: "Next style", effect: "ends", ask: "hold", where: "bind cycleStyle (F3)", before: "none" },
  { action: "practice", what: "Practice mode on", effect: "taints", ask: "hold", where: "bind practice (unbound)", before: "none" },
  { action: "noclip", what: "Noclip", effect: "taints", ask: "hold", where: "bind noclip (Z)", before: "only with the !cp menu open" },
  { action: "cpTeleport", what: "Checkpoint teleport", effect: "taints", ask: "hold", where: "bind cpTeleport (X)", before: "only with the !cp menu open" },
  { action: "cpPrev", what: "Previous checkpoint", effect: "taints", ask: "hold", where: "bind cpPrev (unbound)", before: "only with the !cp menu open" },
  { action: "cpNext", what: "Next checkpoint", effect: "taints", ask: "hold", where: "bind cpNext (unbound)", before: "only with the !cp menu open" },
  { action: "typedPractice", what: "!practice", effect: "taints", ask: "again", where: "chat / console !practice", before: "none" },
  { action: "typedNoclip", what: "!noclip", effect: "taints", ask: "again", where: "chat / console !noclip", before: "none" },
  { action: "typedTeleport", what: "!tele, !prevcp, !nextcp", effect: "taints", ask: "again", where: "chat / console", before: "none" },
  { action: "typedStyle", what: "Style commands (!n, !sw, !style ...)", effect: "ends", ask: "again", where: "chat / console", before: "none" },
  { action: "typedStage", what: "!s <n>", effect: "taints", ask: "again", where: "chat (stages.ts stagePlan)", before: "again (stages lane, 0.0.46)" },
  { action: "typedZones", what: "!zones (turns on practice mode)", effect: "taints", ask: "again", where: "chat / console !zones (Contributors)", before: "none: practice mode on at once" },
  { action: "menuRestart", what: "Pause menu: Restart", effect: "ends", ask: "dialog", where: "pause rail", before: "none" },
  { action: "menuTrack", what: "Pause menu: Main track, a bonus", effect: "ends", ask: "dialog", where: "pause rail, Style & bonus tab", before: "none" },
  { action: "menuStyle", what: "Pause menu: a style", effect: "ends", ask: "dialog", where: "Style tab", before: "none" },
  { action: "menuPractice", what: "Pause menu: Practice", effect: "taints", ask: "dialog", where: "pause rail", before: "none" },
  { action: "menuLeave", what: "Pause menu: Main menu (and Backspace), a map, a server, the Daily, leaving a room", effect: "ends", ask: "dialog", where: "pause rail, map browser, servers", before: "none" },
  { action: "spectate", what: "Spectate (N, !spec, the scoreboard)", effect: "ends", ask: "again", where: "net/mp.ts startSpectate", before: "none" },
];

const ROWS: ReadonlyMap<GuardAction, GuardRow> = new Map(GUARD_TABLE.map((r) => [r.action, r]));

export const guardRow = (a: GuardAction): GuardRow => ROWS.get(a)!;
export const isGuardAction = (a: string): a is GuardAction => ROWS.has(a as GuardAction);

/** The run the rule looks at. */
export interface RunState {
  /** Seconds on the clock of a running timer (0 when none runs: before the start, after a finish, spectating). */
  runSeconds: number;
  /** The attempt is already practice (practice mode, a teleport, noclip ...). */
  practicing: boolean;
}

/** The two settings: Hold to restart (cl_holdrestart) and Protect runs longer than (cl_holdrestart_after, minutes). */
export interface GuardPrefs {
  always: boolean;
  afterMin: number;
}

/**
 * Whether `a` asks first now. The restart keys keep their old rule exactly (holdNeeded). Every other action asks only
 * while a clock runs, once it has run `afterMin` minutes (or always with Hold to restart on); taints never ask on a
 * practice attempt. Callers decide separately whether the action would act at all (a gated practice key, Infinite's
 * noclip, a Segmented checkpoint load): those never ask.
 */
export function guardNeeded(a: GuardAction, run: RunState, p: GuardPrefs): boolean {
  const row = guardRow(a);
  if (row.restartKey) return holdNeeded(p.always, p.afterMin, run.runSeconds);
  if (run.runSeconds <= 0) return false;
  if (row.effect === "taints" && run.practicing) return false;
  return holdNeeded(p.always, p.afterMin, run.runSeconds);
}

/** How long a typed "again" (or a second spectate pick) stays armed. stages.ts uses the same window. */
export const AGAIN_MS = 10_000;

/**
 * The "type it again" half: the first ask arms `key` for this run, the same key again within AGAIN_MS on the same run
 * goes. Anything else disarms it.
 */
export class AskAgain {
  private armed: { key: string; run: string | number; at: number } | null = null;

  constructor(readonly windowMs = AGAIN_MS) {}

  /** True: go now. False: armed, the caller says to do it again. `run`: which run (RunSession.runKey). */
  confirm(key: string, run: string | number, now: number): boolean {
    const a = this.armed;
    this.armed = null;
    if (a && a.key === key && a.run === run && now - a.at < this.windowMs) return true;
    this.armed = { key, run, at: now };
    return false;
  }

  reset(): void {
    this.armed = null;
  }
}

/** The line a typed command answers with the first time: "Your run is 32:10 in. Type !noclip again to noclip". */
export function againLine(runSeconds: number, command: string | null, verb: string): string {
  return `Your run is ${formatTime(runSeconds)} in. Type ${command ?? "it"} again to ${verb}`;
}

/** The pause-menu dialog. */
export function endRunDialog(runSeconds: number, effect: GuardEffect): { title: string; body: string; confirm: string } {
  return effect === "ends"
    ? { title: `End your ${formatTime(runSeconds)} run?`, body: "This run is lost.", confirm: "End run" }
    : { title: `Make your ${formatTime(runSeconds)} run practice?`, body: "It won't be submitted.", confirm: "Practice" };
}
