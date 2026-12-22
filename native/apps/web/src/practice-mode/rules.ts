// Practice rules: where practice works, what a practice chat command does, the third person rule. DOM-free
// (apps/api/test/practice.test.ts). Manual turn controls live in turn-binds.ts.

/** Practice tools: checkpoints and noclip. They work in any attempt, also in rooms; a teleport or noclip makes it practice. */
export const PRACTICE_TOOLS = ["noclip", "cpSave", "cpTeleport", "cpPrev", "cpNext"] as const;
export type PracticeTool = (typeof PRACTICE_TOOLS)[number];
export const isPracticeTool = (a: string): a is PracticeTool => (PRACTICE_TOOLS as readonly string[]).includes(a);

export interface PracticeContext {
  /**
   * Playing in a multiplayer room (?server=). Practice works there too (0.0.36): the others see a "practice" tag on
   * your name (room roster `practice`), and a practice attempt is never submitted, so the room never announces it.
   */
  inRoom: boolean;
  /** On the tutorial map (it has its own lesson practice). */
  tutorial: boolean;
  /** In a gauntlet attempt (gauntlet/mode.ts): its runs are its splits, and practice never submits. */
  gauntlet?: boolean;
}

/**
 * Why practice (practice mode, checkpoints, noclip) can't be used here, or null if it can. Rooms allow it since 0.0.36
 * (players asked for checkpoints and Segmented on servers); the tutorial runs its own lessons (they're already practice).
 */
export function practiceUnavailable(c: PracticeContext): string | null {
  if (c.tutorial) return "Practice isn't available in the tutorial.";
  if (c.gauntlet) return "No practice during a gauntlet.";
  return null;
}

/**
 * Third person can't be turned on during a ranked run: from the run's first tick until it finishes or restarts. It
 * stays available everywhere else: before you leave the start zone, after a finish, in practice mode, on any attempt
 * that is already practice, and turning it off is always allowed.
 */
export function thirdPersonBlocked(o: { turningOn: boolean; runStarted: boolean; unranked: boolean }): boolean {
  return o.turningOn && o.runStarted && !o.unranked;
}

/** A practice command typed in chat (chat-commands.ts PracticeCommand). */
export type PracticeChatCommand = "toggle" | "on" | "off" | "menu" | "noclip" | "save" | "tele" | "prev" | "next" | "delete" | "clear";

/**
 * What a practice chat command does: say why it can't ("unavailable": the tutorial, a gauntlet), turn practice
 * mode on or off ("toggle": !practice), or use the tool ("do"). Like the keys, the tools work in any attempt: !cp
 * never touches the run, and !tele / !noclip turn the attempt into practice (attempt.ts), with one line saying so.
 */
export function practiceCommandPlan(o: { cmd: PracticeChatCommand; unavailable: boolean }): "unavailable" | "toggle" | "do" {
  if (o.unavailable) return "unavailable";
  return o.cmd === "toggle" ? "toggle" : "do";
}

/**
 * Whether a bound practice key acts now (CS:S: during a run you open the checkpoint menu or type the command). Saving
 * always does: it never touches the run. A teleport or noclip from a key would turn a real timed run into practice, so
 * during one ("timedRun": the timer has started and the attempt isn't practice yet) the key only acts while the !cp
 * menu is open; otherwise it says how ("hint"). Before the start, after a finish and on practice attempts keys act.
 * Typed commands (!tele, !noclip) always act: typing is deliberate.
 */
export function practiceKeyGate(o: { tool: PracticeTool; timedRun: boolean; menuOpen: boolean; segmenting?: boolean; flying?: boolean }): "act" | "hint" {
  if (o.tool === "cpSave" || !o.timedRun || o.menuOpen) return "act";
  // Infinite (styles.ts StyleDef.airJump): noclip is part of the style, so its key acts as on the native client.
  if (o.flying && o.tool === "noclip") return "act";
  // A clean Segmented run (styles.ts isSegmented): checkpoint loads are the style, and keep the run real. Noclip doesn't.
  if (o.segmenting && o.tool !== "noclip") return "act";
  return "hint";
}

/** The hint a gated key gives (once per run). */
export const PRACTICE_KEY_HINT = "Type !cp to use checkpoints and noclip during a run.";

/**
 * Whether a practice action would turn a real timed run into practice right now: then the long run guard
 * (run-guard.ts) asks first. A key only when it would act (practiceKeyGate); typed commands always act. Never: saving
 * a checkpoint, noclip in Infinite (part of the style), a Segmented run's checkpoint loads (they keep the run real),
 * a teleport with no checkpoint saved (it does nothing), turning practice mode off.
 */
export function practiceTaints(o: {
  action: PracticeTool | "practice";
  timedRun: boolean;
  typed: boolean;
  practiceOn: boolean;
  menuOpen: boolean;
  segmenting?: boolean;
  flying?: boolean;
  hasCheckpoint: boolean;
}): boolean {
  if (!o.timedRun) return false;
  if (o.action === "practice") return !o.practiceOn;
  if (o.action === "cpSave") return false;
  if (!o.typed && practiceKeyGate({ tool: o.action, timedRun: o.timedRun, menuOpen: o.menuOpen }) !== "act") return false;
  if (o.action === "noclip") return !o.flying;
  return !o.segmenting && o.hasCheckpoint;
}

/**
 * No slide (0.0.46, teto: "stopping dead when you land", for KZ-style blocks): whether the player stops dead now.
 * Only in practice mode (never a timed run that can count), on the tick after the one that touched the ground: a tick
 * lands the player at its end, so the jump of a hop (autobhop, or a press in time) can only come on the next one. Until
 * 0.1.0 the landing tick itself decided, and every hop stopped. The stop itself is a speed set outside the
 * simulation, the one a checkpoint teleport with Keep speed off uses (controller.ts): the attempt's replay is then
 * practice-only (attempt.ts speedReset), as after such a teleport. The simulation and what is recorded are untouched.
 */
export function noSlideLanding(o: { enabled: boolean; practiceMode: boolean; justLanded: boolean; grounded: boolean; jumped: boolean; teleported: boolean; speed: number }): boolean {
  return o.enabled && o.practiceMode && o.justLanded && o.grounded && !o.jumped && !o.teleported && o.speed > 0;
}

/**
 * What turning third person on says: how to get back (players hit T by accident and got stuck there), and that the run
 * won't count when this is what made it so. `key`: the player's own key for it, or the one they just pressed.
 */
export const thirdPersonLine = (o: { key: string | null; counts: boolean }): string =>
  `Third person. ${o.counts ? "This run won't count. " : ""}${o.key ? `Press ${o.key}` : "Type thirdperson in the console"} to go back.`;
