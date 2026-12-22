// The menu background's winter pick (ui/featured.ts): Winter maps with snow while the season is on, and the map of the
// day out of a pool. DOM-free (test/winter-background.test.ts).

import { MAX_BACKGROUND_BYTES } from "./menu-maps";
import { WINTER_MAPS, winterSeasonOf } from "./progression";
import type { MapEntry } from "./ui/maps";

/**
 * The Winter maps the menu background picks from in the winter window: ones with falling snow (func_precipitation)
 * whose snow column map takes under 100 ms to trace (research/PRECIPITATION.md) and that are under
 * MAX_BACKGROUND_BYTES. (bhop_ambience_xmas: near the client's memory limit; bhop_jago, bhop_kaunisnimi,
 * bhop_stref_siberia, bhop_monster_jam_xmas: too big; bhop_christmas: a flat, near-white sky behind the menu
 * text; the rest of the collection has no snowfall.)
 */
export const WINTER_BACKGROUNDS: readonly (typeof WINTER_MAPS)[number][] = ["bhop_boxes_snowy", "bhop_frost_bite_v1", "bhop_strafe_winter", "bhop_strafing_in_siberia"];

/** In the winter window (UTC, as Snow Day) with snow on: the maps the background picks from, else null (as always). */
export function winterBackgrounds(maps: readonly MapEntry[], now: number, snowOn: boolean): MapEntry[] | null {
  if (!snowOn || winterSeasonOf(now) === null) return null;
  const pool = WINTER_BACKGROUNDS.map((n) => maps.find((m) => m.name === n)).filter((m): m is MapEntry => !!m && (m.size ?? Infinity) <= MAX_BACKGROUND_BYTES);
  return pool.length ? pool : null;
}

/** The pool's map for today (by UTC day), skipping `last` (it already has "Continue") when there is another. */
export function dailyPick(pool: readonly MapEntry[], last: string | null, now: number): MapEntry | null {
  const left = pool.length > 1 ? pool.filter((m) => m.name !== last) : pool;
  return left.length ? left[Math.floor(now / 86_400_000) % left.length] : null;
}
