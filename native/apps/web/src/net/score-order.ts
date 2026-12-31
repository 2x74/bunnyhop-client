// The room scoreboard's order (net/mp.ts): fastest PB first; equal PBs by who set theirs first, as every leaderboard
// orders ties (time, then achieved_at: apps/api src/boards.ts); then by name. A fun style's PBs (Slow-Mo, TAS) come after
// the rest: they count nowhere but on their own board, and an assembled run is no faster than one played. No PB last.
// DOM-free (tests import it).

import { isFunStyle } from "../styles";

export interface ScoreKey {
  /** PB in the style the player is in, seconds, or null. */
  pb: number | null;
  /** When that PB was set (ms); null or absent: unknown (an older server, or no PB). */
  pbAt?: number | null;
  /** The style they're in. */
  style?: string;
  name: string;
}

/** Array.sort comparator. Times are compared in whole milliseconds, like the boards. */
export function scoreOrder(a: ScoreKey, b: ScoreKey): number {
  const ms = (t: number | null) => (t === null ? Infinity : Math.round(t * 1000));
  const last = (k: ScoreKey) => (k.pb === null ? 2 : isFunStyle(k.style ?? "") ? 1 : 0);
  return last(a) - last(b) || (a.pb !== null && b.pb !== null ? ms(a.pb) - ms(b.pb) : 0) || (a.pb !== null ? (a.pbAt ?? Infinity) - (b.pbAt ?? Infinity) : 0) || a.name.localeCompare(b.name);
}
