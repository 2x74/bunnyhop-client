// A map's medal times and your own medal there (v0.1.2, medals.ts), per style, from what the page already read: the maps
// list or the map's page in that style. Main course only.

import { api, readMedalTimes } from "./api";
import { hasMedals, medalFor, medalRank, nextMedal, type Medal, type MedalResult, type MedalTimes } from "./medals";
import { accountMedal, getPB, pbMs, placeOf } from "./pb";

/** The map's four times in a style, or null: it has none there, or neither its page nor the maps list was read in it yet. */
export const medalTimes = (map: string, style: string): MedalTimes | null => readMedalTimes.get(style)?.get(map) ?? null;

/** The medal you hold on a map in a style: the server's, or what your best time on this device is good for. */
export function myMedal(map: string, style: string): Medal | null {
  const held = accountMedal(map, style);
  const t = medalTimes(map, style);
  const pb = t && getPB(map, style);
  const own = pb ? medalFor(pbMs(pb), t) : null;
  return medalRank(own) > medalRank(held) ? own : held;
}

/** Your best there is the board's record: its medal wears the crown, as on every board. */
export const myRecord = (map: string, style: string): boolean => placeOf(map, style)?.rank === 1;

/**
 * What a finish does for your medal (the result card, hud/result.ts), before your best is changed by it. Null: a bonus, a
 * style without medals (Slow-Mo, TAS, Segmented), or a map with no times in this style.
 */
export function medalResult(map: string, style: string, track: number, ms: number): MedalResult | null {
  const times = hasMedals(style, track) ? medalTimes(map, style) : null;
  if (!times) return null;
  const before = myMedal(map, style), got = medalFor(ms, times);
  return { times, before, now: medalRank(got) > medalRank(before) ? got : before };
}

/** Reads a map's times in a style picked in game, when nothing did yet. */
export function readMedals(map: string, style: string): void {
  if (hasMedals(style) && !medalTimes(map, style) && api.available()) void api.mapDetail(map, style).catch(() => null);
}

/** Any map has times in this style: false with an API without medals, or before the maps list is in. */
export const anyMedals = (style: string): boolean => (readMedalTimes.get(style)?.size ?? 0) > 0;

/**
 * For "Next medal closest": your time over the next medal's (1.04: 4% to cut), so a long map and a short one compare.
 * A map without a time of yours comes after those, and one with nothing left to earn (or no medals) last.
 */
export function nextMedalGap(map: string, style: string): number {
  const t = medalTimes(map, style);
  const next = t && nextMedal(myMedal(map, style), t);
  if (!next) return Infinity;
  const pb = getPB(map, style);
  return pb ? pbMs(pb) / next.ms : Number.MAX_VALUE;
}
