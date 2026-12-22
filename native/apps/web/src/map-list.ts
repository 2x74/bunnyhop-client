// The map list's rules (ui/maps.ts draws the list): which maps a search, tier and set leave on it, the die's random
// pick from them, their order, and the "done" counts per tier. DOM-free.

export interface ListFilter {
  /** The search, lower case and trimmed ("" = none). */
  q: string;
  /** A tier key ("1" – "7", "x" = unrated) or "all". */
  tier: string;
  /** The map is in the set on show (all maps, Favorites, a group or a collection). */
  inSet: (name: string) => boolean;
  tierKey: (name: string) => string;
}

export interface ListMap {
  name: string;
  title?: string;
  author?: string | null;
}

/** The map stays on the list under the search, the tier and the set. */
export function listed(m: ListMap, f: ListFilter): boolean {
  if (f.q && !`${m.name} ${m.title ?? ""} ${m.author ?? ""}`.toLowerCase().includes(f.q)) return false;
  if (f.tier !== "all" && f.tierKey(m.name) !== f.tier) return false;
  return f.inSet(m.name);
}

/**
 * The die: one of the maps on the list, never the one already selected (unless it's the only one). Null when the list
 * is empty.
 */
export function randomMap(names: readonly string[], selected: string | null, rand: () => number = Math.random): string | null {
  const pool = names.length > 1 ? names.filter((n) => n !== selected) : names;
  return pool.length ? pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))] : null;
}

/** A tier key's place: T1 to T10, then unrated. */
const TIER_ORDER = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "x"];

/**
 * Maps done per tier, for the list's tier headings ("Tier 2, Easy  34 of 120 done") and the tier buttons' tooltips:
 * tiers with maps only, easiest first, unrated last. `done`: a PB in the page's style.
 */
export function doneByTier(names: readonly string[], tierKey: (name: string) => string, done: (name: string) => boolean): { tier: string; done: number; total: number }[] {
  const by = new Map<string, { tier: string; done: number; total: number }>();
  for (const n of names) {
    const tier = tierKey(n);
    const t = by.get(tier) ?? { tier, done: 0, total: 0 };
    t.total++;
    if (done(n)) t.done++;
    by.set(tier, t);
  }
  return [...by.values()].sort((a, b) => TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier));
}

/**
 * "Nobody's finished yet" (the set menu): a ranked map with no player on its main-track board in the page's style,
 * from the maps index the list already has (api.maps(style): `runners`, `wr`). An older API without `runners` puts
 * nothing in the set. Players hidden from the boards aren't in the index's count, so they never show here either.
 */
export function nobodyFinished(m: { ranked?: boolean; runners?: number; wr?: unknown } | null | undefined): boolean {
  return !!m && !!m.ranked && m.runners === 0 && !m.wr;
}

export interface OrderedMap {
  name: string;
  tier: number | null;
  /** Players on its board. */
  players: number;
}
const mostPlayed = (a: OrderedMap, b: OrderedMap) => b.players - a.players || a.name.localeCompare(b.name);

/** "Easiest first": tier by tier, unrated maps (null) last; inside a tier the most played first. */
export function easiestFirst(a: OrderedMap, b: OrderedMap): number {
  return (a.tier ?? 99) - (b.tier ?? 99) || mostPlayed(a, b);
}

/** "Hardest first": the highest tier down, unrated maps (null) last; inside a tier the most played first. */
export function hardestFirst(a: OrderedMap, b: OrderedMap): number {
  return (b.tier ?? 0) - (a.tier ?? 0) || mostPlayed(a, b);
}
