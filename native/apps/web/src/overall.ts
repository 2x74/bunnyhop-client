// Your overall standing (place, points, rank title) before and after a run: what the result says about it (hud/earned.ts).
//
// No request of its own. After every verified run online.ts reads your profile again anyway; the profile this page had
// before it is the "before". A deep link straight into a map can finish a run with no profile read yet: then there is
// no old place to count from, and only a new title is said. DOM-free (test/earned.test.ts).

import type { Profile } from "./api";
import { nextRank } from "./next-steps";
import { RANK_GROUPS, rankGroupById, type RankGroup } from "./ranking";

export interface Standing {
  rank: number | null;
  ranked: number;
  points: number;
  group: { id: string };
}

/** How far along the way to the next title: the bar on the result. */
export interface TitleProgress {
  next: RankGroup;
  /** 0..1 from where the current title starts to where the next one does (the half that is further behind). */
  fraction: number;
  /** "39 points to Elite", "12 places to Elite". */
  text: string;
}

export interface StandingChange {
  /** The old overall place and the new one, when the run moved you up. `from` null: your first place on the board. */
  places: { from: number | null; to: number } | null;
  /** The old title and the new one. `from` null: not known, or your first. */
  title: { from: RankGroup | null; to: RankGroup } | null;
  /** The way to the next title, as the run left it and as it found it (null: no title above, or not known). */
  progress: TitleProgress | null;
  was: TitleProgress | null;
  /** Your title now. */
  group: RankGroup;
}

const n = (v: number, one: string) => `${v.toLocaleString("en-US")} ${one}${v === 1 ? "" : "s"}`;
const at = (id: string) => RANK_GROUPS.findIndex((g) => g.id === id);
/** The last place that can hold a title among this many players. */
const lastPlace = (g: RankGroup, ranked: number) => g.maxRank ?? Math.max(1, Math.floor((g.top ?? 1) * ranked));
const clamp = (x: number) => Math.max(0, Math.min(1, x));

export function titleProgress(s: Standing): TitleProgress | null {
  const next = nextRank(s);
  if (!next) return null;
  const here = RANK_GROUPS[at(s.group.id)];
  // Titles need a place and points. The bar shows the half that holds you back; a half that is met is full.
  const byPoints = next.pointsLeft ? (s.points - here.minPoints) / (next.points - here.minPoints) : 1;
  const from = lastPlace(here, s.ranked);
  const byPlace = next.placesLeft ? (from - s.rank!) / Math.max(1, from - next.place) : 1;
  const left = [next.pointsLeft ? n(next.pointsLeft, "point") : "", next.placesLeft ? n(next.placesLeft, "place") : ""].filter(Boolean).join(" and ");
  return { next: next.group, fraction: clamp(Math.min(byPoints, byPlace)), text: `${left} to ${next.group.name}` };
}

/**
 * What a run did to your standing; null: nothing to say. Only ever upwards: a place lost to other players in the meantime
 * isn't this run's news, and places gained without points gained were given by others too. `titleUp`: the title is better
 * than the last one this device knew (audio/index.ts rankGroupImproved), for when there is no "before".
 */
export function standingChange(before: Standing | null, after: Standing, titleUp: boolean): StandingChange | null {
  const now = at(after.group.id);
  const was = before ? at(before.group.id) : -1;
  const up = now >= 0 && (titleUp || (was >= 0 && now < was)) && !(was >= 0 && was <= now);
  const title = up ? { from: was >= 0 ? RANK_GROUPS[was] : null, to: RANK_GROUPS[now] } : null;
  const gained = before && after.rank && after.points > before.points && (before.rank === null || after.rank < before.rank);
  const places = gained ? { from: before.rank, to: after.rank! } : null;
  if (!title && !places) return null;
  return { places, title, progress: titleProgress(after), was: before && titleProgress(before), group: rankGroupById(after.group.id) };
}

// ---------------------------------------------------------------------------------------------
// This page's last known standing, and the news after a run

interface Seen {
  id: string;
  standing: Standing;
  achievements: ReadonlySet<string>;
}
let seen: Seen | null = null;
let shares: Profile["achievementShares"] = null;

const seenOf = (p: Profile): Seen => ({ id: p.player.id, standing: { rank: p.rank.rank, ranked: p.rank.ranked, points: p.rank.points, group: { id: p.rank.group.id } }, achievements: new Set(p.achievements.map((a) => a.id)) });

/** Every fresh own profile passes through here (ui/account-state.ts onMyProfile). */
export function noteStanding(p: Profile): void {
  if (!p.mine) return;
  seen = seenOf(p);
  shares = p.achievementShares;
}
/** How many players have each achievement, as your own profile last said (achievement-share.ts). */
export const knownShares = (): Profile["achievementShares"] => shares;
/** What this page knows right now: take it before the profile is read again. */
export const knownStanding = (): Seen | null => seen;

export interface StandingNews {
  run: string;
  change: StandingChange | null;
  /**
   * Achievements the run earned that its own verdict didn't list: the server gives them a moment after it says
   * "verified", so an answer fetched in between misses them.
   */
  late: string[];
}

/** Given in the last few minutes, and not for older runs when a set arrived. */
const LATE_MS = 5 * 60_000;

export function standingNews(run: string, before: Seen | null, p: Profile, told: readonly string[], titleUp: boolean, now = Date.now()): StandingNews {
  const same = before?.id === p.player.id ? before : null;
  const late = same ? p.achievements.filter((a) => !a.past && !same.achievements.has(a.id) && !told.includes(a.id) && now - Date.parse(a.unlockedAt) < LATE_MS).map((a) => a.id) : [];
  return { run, change: standingChange(same?.standing ?? null, seenOf(p).standing, titleUp), late };
}

let listener: ((s: StandingNews) => void) | null = null;
/** The result card listens; one at a time (one HUD a page). */
export function onStandingNews(fn: (s: StandingNews) => void): void {
  listener = fn;
}
/** False: nobody is listening (no HUD on this page). */
export function tellStanding(s: StandingNews): boolean {
  listener?.(s);
  return !!listener;
}
