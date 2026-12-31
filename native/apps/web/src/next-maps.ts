// Next maps: what to play after this one, from the maps you've finished. One rule for every place that shows it (the
// result after a run, the map list's For you, the pause menu, the profile, the home screen): the tiles are
// ui/map-tile.ts. DOM-free.

import { GRADUATE_CLEARS, suggestNextMaps, type SuggestMap } from "./progression";
import { clampTier, TIERS, tierNum, type Tier } from "./tiers";

/**
 * The first maps in the order a new player should meet them: the share of first visits that finish it (research, two
 * weeks to 2026-12-21: 35, 22, 17, 17 and 17 %). bhop_lol_aria, bhop_lol_canyon and
 * bhop_lol_updraft (2026-12-23) have no numbers yet, so they come last. The same maps as ui/first-map.ts FIRST_MAPS.
 */
export const STARTERS = ["bhop_lol_meadow", "bhop_easyhop", "bhop_ambience", "bhop_2_easy", "bh_aztec", "bhop_lol_aria", "bhop_lol_canyon", "bhop_lol_updraft"] as const;

const doneIn = (maps: SuggestMap[], cleared: ReadonlySet<string>, tier: Tier) => {
  const pool = maps.filter((m) => clampTier(m.tier) === tier);
  return { done: pool.filter((m) => cleared.has(m.name)).length, need: Math.min(GRADUATE_CLEARS, pool.length) };
};

/**
 * Up to `n` maps to play next. Until you've finished GRADUATE_CLEARS maps of Tier 1 the starters come first; after that
 * progression.ts suggestNextMaps: the most played maps of the lowest tier you haven't moved up from. `skip`: the map
 * you're on.
 */
export function nextMaps(maps: SuggestMap[], cleared: ReadonlySet<string>, n = 3, skip: string | null = null): string[] {
  const pool = skip ? maps.filter((m) => m.name !== skip) : maps;
  const known = new Set(pool.map((m) => m.name));
  const first = doneIn(maps, cleared, 1);
  const starters = first.done < first.need ? STARTERS.filter((m) => known.has(m) && !cleared.has(m)) : [];
  return [...new Set([...starters, ...suggestNextMaps(pool, cleared, n + starters.length).map((s) => s.map)])].slice(0, n);
}

/** How many more maps of your tier until the next one is suggested; null once every tier is behind you. */
export function moveUp(maps: SuggestMap[], cleared: ReadonlySet<string>): { tier: Tier; left: number; done: number; next: Tier } | null {
  for (const [i, tier] of TIERS.entries()) {
    const { done, need } = doneIn(maps, cleared, tier);
    const next = TIERS.slice(i + 1).find((t) => maps.some((m) => clampTier(m.tier) === t));
    if (done < need) return next ? { tier, left: need - done, done, next } : null;
  }
  return null;
}

/** "2 more Tier 2 maps and you move up to Tier 3"; `short`: "2 more Tier 2 maps to move up". */
export function moveUpText(m: ReturnType<typeof moveUp>, short = false): string | null {
  if (!m) return null;
  const maps = `Tier ${tierNum(m.tier)} ${m.left === 1 ? "map" : "maps"}`;
  const start = m.done ? `${m.left} more ${maps}` : `Finish ${m.left} ${maps}`;
  return short ? `${start} to move up` : `${start} and you move up to Tier ${tierNum(m.next)}`;
}

/** What a finish is, as the result sees it (next-map-mode.ts). */
export interface FinishKind {
  /** A practice run (practice mode, third person, a tutorial lesson, the debug hook). */
  practice: boolean;
  multiplayer: boolean;
  /** A !race duel on the board. */
  racing: boolean;
  gauntlet: boolean;
  /** A set is being played in order on this map: it has its own next map (queue-mode.ts). */
  queued: boolean;
}

/** The result offers the next map only after a run that counts, on your own. */
export const offersNextMap = (f: FinishKind): boolean => !(f.practice || f.multiplayer || f.racing || f.gauntlet || f.queued);
