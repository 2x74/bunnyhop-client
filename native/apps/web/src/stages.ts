// Stages (0.0.46): !s <n> / !stage <n> teleports to the start of stage n, !stages lists them with your PB's split at
// each. DOM-free (apps/api/test/stages.test.ts); chat-commands.ts has the commands, chat-game.ts wires them to the game
// and practice-mode/controller.ts does the teleport.
//
// Numbering is the HUD's (session.ts "Stage 3/8"): stage 1 is the start zone, and the track's stage zones sorted by
// index are stages 2, 3, ... So !s 1 is an ordinary restart (a real run), and !s 3 goes to the second stage zone.
//
// The timer rule, the same as a checkpoint teleport typed in chat (practice-mode/attempt.ts, rules.ts): the attempt
// becomes practice and the timer goes idle, so the teleport can never give a ranked full-map time; a restart (R, !r,
// !s 1) is a real run again. Like the restart keys after "Hold after" (restart-hold.ts, 5 minutes by default), a timed
// run that long asks first: the command has to be typed again within STAGE_CONFIRM_MS.

import { holdNeeded } from "./restart-hold";
import { AGAIN_MS } from "./run-guard";
import { formatTime } from "./timer";
import { trackOf, type Zone } from "./zones";

/** How long a "type it again" stays armed: the long run guard's window (run-guard.ts, which lists !s too). */
export const STAGE_CONFIRM_MS = AGAIN_MS;

export interface Stage {
  /** What players type and the HUD shows: 2 for the first stage zone (stage 1 is the start). */
  n: number;
  /** The zone's own index (what the timer's splits and the PB's splits carry). */
  index: number;
  zone: Zone;
}

/** The stage zones of `track` as stages 2, 3, ...: one per distinct index, lowest index first (the first box of each). */
export function stagesOf(zones: readonly Zone[], track: number): Stage[] {
  const byIndex = new Map<number, Zone>();
  for (const z of zones) {
    if (z.kind !== "stage" || trackOf(z) !== track) continue;
    const i = z.index ?? 0;
    if (!byIndex.has(i)) byIndex.set(i, z);
  }
  return [...byIndex.entries()].sort((a, b) => a[0] - b[0]).map(([index, zone], k) => ({ n: k + 2, index, zone }));
}

/**
 * Where a stage teleport puts the player: the middle of the zone's box, feet just above its bottom. The core's noclip
 * exit (practice-mode/noclip.ts) moves the hull out of a wall or floor if it lands in one.
 */
export function stagePoint(z: Zone): [number, number, number] {
  return [(z.mins[0] + z.maxs[0]) / 2, (z.mins[1] + z.maxs[1]) / 2, z.mins[2] + 2];
}

/** What !s / !stage does with what was typed. */
export type StagePlan =
  | { do: "say"; text: string }
  /** Stage 1: an ordinary restart onto the track. */
  | { do: "restart" }
  /** Asks first (a long timed run); the same command again within STAGE_CONFIRM_MS goes. */
  | { do: "confirm"; n: number; text: string }
  | { do: "go"; stage: Stage };

export const NO_STAGES = "This map has no stage zones yet. Contributors can add them with the zone editor, ask in the Discord if you'd like to zone it";

export function stagePlan(o: {
  arg: string;
  stages: readonly Stage[];
  /** Why practice can't be used here (the tutorial, a gauntlet), or null. */
  unavailable: string | null;
  /** A real timed run is going: the timer started and the attempt isn't practice. */
  timedRun: boolean;
  /** Seconds on that run's clock. */
  runSeconds: number;
  /** Settings → Keys → Hold to restart, and Hold after (minutes, 0 = never). */
  holdAlways: boolean;
  holdAfterMin: number;
  /** This same stage was asked for within STAGE_CONFIRM_MS and answered with "confirm". */
  confirmed: boolean;
}): StagePlan {
  const arg = o.arg.trim();
  if (!o.stages.length) return { do: "say", text: NO_STAGES };
  const last = o.stages[o.stages.length - 1].n;
  if (!arg) return { do: "say", text: `Type !s and a stage number, 1 to ${last}. !stages lists them` };
  if (!/^\d{1,3}$/.test(arg)) return { do: "say", text: `Use !s <stage>, 1 to ${last}` };
  const n = Number(arg);
  if (n < 1 || n > last) return { do: "say", text: `This map has stages 1 to ${last}` };
  if (n === 1) return { do: "restart" };
  if (o.unavailable) return { do: "say", text: o.unavailable };
  if (o.timedRun && !o.confirmed && holdNeeded(o.holdAlways, o.holdAfterMin, o.runSeconds)) {
    return { do: "confirm", n, text: `Your run is ${formatTime(o.runSeconds)} in. Type !s ${n} again to leave it for stage ${n}` };
  }
  return { do: "go", stage: o.stages.find((s) => s.n === n)! };
}

/**
 * !stages: the stages with your PB's time at each (the PB's splits, [index, ticks since the start]). Stages your PB
 * has no split for are listed bare.
 */
export function stagesLine(stages: readonly Stage[], pbSplits: readonly (readonly [number, number])[] | undefined, tickInterval: number): string {
  if (!stages.length) return NO_STAGES;
  const parts = ["1 start"];
  for (const s of stages) {
    const t = pbSplits?.find((p) => p[0] === s.index)?.[1];
    parts.push(t !== undefined ? `${s.n} at ${formatTime(t * tickInterval)}` : String(s.n));
  }
  const pb = pbSplits?.length ? "Stages, with your PB's time at each: " : "Stages: ";
  return `${pb}${parts.join(", ")}. !s <n> takes you to one as practice`;
}

/** The line after a stage teleport. `restartKey`: the restart bind's label, if any. */
export function stageLine(n: number, total: number, restartKey: string | null): string {
  return `Stage ${n} of ${total}, practice. ${restartKey ? `Press ${restartKey}` : "Type !r"} for a real run`;
}

/** The HUD's number for each split zone of `zones` (by track): its ordinal + 1 among the track's distinct indices. */
export function splitLabels(zones: readonly Zone[]): Map<Zone, string> {
  const out = new Map<Zone, string>();
  for (const t of new Set(zones.map(trackOf))) {
    const idx = [...new Set(zones.filter((z) => (z.kind === "stage" || z.kind === "checkpoint") && trackOf(z) === t).map((z) => z.index ?? 0))].sort((a, b) => a - b);
    for (const z of zones) if ((z.kind === "stage" || z.kind === "checkpoint") && trackOf(z) === t) out.set(z, `${z.kind === "checkpoint" ? "CP" : ""}${idx.indexOf(z.index ?? 0) + (z.kind === "stage" ? 2 : 1)}`);
  }
  return out;
}
