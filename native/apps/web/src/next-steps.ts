// "What gets me to the next level or rank": worked out from the player's own profile (GET /players/:id), with no request
// of its own. Which maps to play is next-maps.ts. DOM-free.

import { COSMETICS, type CosmeticDef } from "./progression";
import { fmtPoints, NUMBER_ONE, RANK_GROUPS, type RankGroup } from "./ranking";

export interface NextLevel {
  level: number;
  /** XP still to go, and how much of this level is done (0..1). */
  left: number;
  fraction: number;
  /** What that level unlocks, if anything. */
  unlocks: CosmeticDef[];
}

export function nextLevel(l: { level: number; into: number; need: number }): NextLevel | null {
  if (!(l.need > 0)) return null;
  const level = l.level + 1;
  return { level, left: Math.max(1, Math.ceil(l.need - l.into)), fraction: Math.min(1, l.into / l.need), unlocks: COSMETICS.filter((c) => c.unlock.kind === "level" && c.unlock.level === level) };
}

/** The result says how far the next level is only from here on: after every run it would be noise. */
export const CLOSE_LEVEL = 0.8;
export function closeLevel(l: { level: number; into: number; need: number }): { level: number; left: number } | null {
  const n = nextLevel(l);
  return n && n.fraction >= CLOSE_LEVEL ? { level: n.level, left: n.left } : null;
}

export interface NextRank {
  group: RankGroup;
  /** The last place that has this title now, and the points it needs. */
  place: number;
  points: number;
  /** What is missing: places, points (0: that half is met). */
  placesLeft: number;
  pointsLeft: number;
}

/**
 * The next rank title on the overall board: titles go by place among the ranked players and by a floor of points
 * (ranking.ts RANK_GROUPS). Null without a place yet, and for the top title.
 */
export function nextRank(r: { rank: number | null; ranked: number; points: number; group: { id: string } }): NextRank | null {
  if (!r.rank || r.ranked <= 0) return null;
  const at = RANK_GROUPS.findIndex((g) => g.id === r.group.id);
  // (Unranked with a place: the points are 0 or not known.)
  if (at <= 0) return null;
  const group = RANK_GROUPS[at - 1];
  const place = group.maxRank ?? Math.max(1, Math.floor((group.top ?? 1) * r.ranked));
  return { group, place, points: group.minPoints, placesLeft: Math.max(0, r.rank - place), pointsLeft: Math.max(0, Math.ceil(group.minPoints - r.points)) };
}

/** "Reach #1,750, you're #2,103", "130 more points", "Reach #40 and 500 points, you're #44 with 410". */
export function nextRankText(n: NextRank, r: { rank: number | null; points: number }): string {
  const places = `#${n.place.toLocaleString("en-US")}`;
  const you = `#${(r.rank ?? 0).toLocaleString("en-US")}`;
  if (n.group.id === NUMBER_ONE && !n.pointsLeft) return `Take first place, you're ${you}`;
  if (n.placesLeft && n.pointsLeft) return `Reach ${places} and ${fmtPoints(n.points)} points, you're ${you} with ${fmtPoints(Math.floor(r.points))}`;
  if (n.pointsLeft) return `${fmtPoints(n.pointsLeft)} more ${n.pointsLeft === 1 ? "point" : "points"}`;
  return `Reach ${places}, you're ${you}`;
}
