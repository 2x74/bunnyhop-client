// What the TAS style can be told (a leaf module: settings, the panel and the chat command read it).

/** What flies for you (strafer.ts). */
export type StraferMode = "max" | "keys" | "off";
export const STRAFER_MODES: readonly StraferMode[] = ["max", "keys", "off"];
export const STRAFER_NAMES: Record<StraferMode, string> = { max: "Max gain", keys: "Keys only", off: "Off" };
export const isStraferMode = (v: unknown): v is StraferMode => STRAFER_MODES.includes(v as StraferMode);

/** What the player set for the TAS style (prefs.tas). */
export interface TasOptions {
  strafer: StraferMode;
  /** Ground start: W on the ground runs up to 290 u/s instead of 260 (ground.ts). */
  ground: boolean;
  /** Edge jump: a jump on the last tick of the ground (ground.ts). */
  edge: boolean;
}

/** A TAS run whose strafing was all the tool's: "0 strafes, 0.0% sync" would only read as a mistake, so nothing shows them. */
export const toolStrafed = (style: string, strafes: number): boolean => style === "tas" && strafes === 0;

export const SPEED_MIN = 0.1;
/** What the slower / faster keys go through. A typed !timescale takes anything from 0.1 to 1. */
export const SPEEDS: readonly number[] = [0.1, 0.25, 0.5, 0.75, 1];

/** The next of SPEEDS below (-1) or above (1) `speed`. */
export function nextSpeed(speed: number, dir: number): number {
  const s = dir < 0 ? [...SPEEDS].reverse().find((x) => x < speed - 1e-6) : SPEEDS.find((x) => x > speed + 1e-6);
  return s ?? (dir < 0 ? SPEEDS[0] : SPEEDS[SPEEDS.length - 1]);
}
