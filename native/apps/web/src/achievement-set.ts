// The v0.1.0 achievements: the steps the older ladders were missing (research/RANKS.md "Meta progression"). After a
// first finish there was nothing until ten maps, and nothing for beating your own time, speed, distance, coming back
// another day, or helping. They are ordinary achievements (progression.ts pushes them into ACHIEVEMENTS); this file also
// says what the server has to know for them (SetStats) and which ids are new, for the catch-up of older accounts
// (apps/api/src/achievement-catchup.ts).
//
// Every one is decided by the server from verified runs, the verifier's own summary of a run (run_summary) or totals
// the server keeps. Auto-strafe, Low Gravity, Segmented and Infinite don't count (styles.ts earnsProgression), Mobile only for the phone ones, and the
// tutorial isn't a map, as for every other achievement. An achievement stays once earned, also when the run behind it is
// invalidated later; its progress is counted from the runs that are still verified.

import type { AchievementDef, ProgressStats } from "./progression";
import { MEDAL_SET } from "./medal-goals";
import { TIME_SET } from "./time-goals";

/** What the new achievements read, per player (apps/api/src/progress.ts boardStats). Absent = nothing yet. */
export interface SetStats {
  /** Different UTC days with a verified finish. */
  days: number;
  /** Most different maps finished (main track) on one UTC day. */
  mapsInDay: number;
  /** Boards (map, style, track) where the best time is under the first one, and the largest cut (0..1). */
  improved: number;
  bestCut: number;
  /** Most finishes of one board. */
  mostRepeats: number;
  /** A board of 10 s or longer with the same time (to the millisecond) twice. */
  sameTime: boolean;
  /** A board whose latest finish, the fifth or later, is the slowest. */
  worstLatest: boolean;
  /** Longest and shortest finished run (seconds); 0 / null without one. */
  longest: number;
  shortest: number | null;
  /** From the verifier's summaries (runs since v0.0.43): top speed (u/s), distance (m), longest clean chain (v0.1.0 on). */
  topSpeed: number;
  metres: number;
  chain: number;
  /** Most styles one map is finished in, and map and style pairs outside Normal. */
  stylesOnMap: number;
  offStyle: number;
  /** A finish on a multiplayer server. */
  inRoom: boolean;
  /** Times other people watched their replays, bugs they reported that staff resolved, stage fixes staff accepted. */
  views: number;
  bugsFixed: number;
  zonesAccepted: number;
  /** Mobile (styles.ts): maps finished on a phone, times beaten there, days, a finish on a server, and maps finished on a computer too. */
  phone: { maps: number; improved: number; days: number; inRoom: boolean; both: number };
}

export const NO_SET_STATS: Readonly<SetStats> = {
  days: 0, mapsInDay: 0, improved: 0, bestCut: 0, mostRepeats: 0, sameTime: false, worstLatest: false, longest: 0, shortest: null,
  topSpeed: 0, metres: 0, chain: 0, stylesOnMap: 0, offStyle: 0, inRoom: false, views: 0, bugsFixed: 0, zonesAccepted: 0,
  phone: { maps: 0, improved: 0, days: 0, inRoom: false, both: 0 },
};

/** Hammer units to metres (1 unit = 1 inch). */
export const METRES_PER_UNIT = 0.0254;
/** The shortest time that counts for "the same time twice": tiny maps repeat a time by chance. */
export const SAME_TIME_MIN_S = 10;
/** Finishes of a board before its slowest one is worth a badge. */
export const WORST_AFTER = 5;

const x = (s: ProgressStats): SetStats => s.set ?? NO_SET_STATS;
const at = (n: number, goal: number): [number, number] => [Math.min(Math.floor(n), goal), goal];
const once = (yes: boolean): [number, number] => [yes ? 1 : 0, 1];
const num = (n: number) => n.toLocaleString("en-US");

const DAYS: [number, string, 0 | 1 | 2 | 3][] = [[3, "Back Again", 0], [10, "Habit", 1], [30, "Resident", 2], [100, "Part of the Furniture", 3]];
const CHAINS: [number, string, 0 | 1 | 2 | 3][] = [[10, "Clean Ten", 0], [25, "Clean Twenty-Five", 1], [50, "Clean Fifty", 2]];
const SPEEDS: [number, string, 0 | 1 | 2 | 3][] = [[700, "Getting Going", 0], [1000, "Four Figures", 1], [1500, "Low Flying", 2]];

export const SET_ACHIEVEMENTS: AchievementDef[] = [
  // The first evening: what comes after the first finish.
  { id: "improve_1", name: "Second Try", desc: "Beat your own time on a map", goal: "Beat your own time on a map", group: "start", icon: "again", ring: 0, progress: (s) => at(x(s).improved, 1) },
  { id: "maps_2", name: "Somewhere Else", desc: "Finish a second map", goal: "Finish a second map", group: "maps", icon: "map", ring: 0, progress: (s) => at(s.maps, 2) },
  { id: "maps_5", name: "Five Down", desc: "Finish 5 different maps", group: "maps", icon: "map", ring: 0, progress: (s) => at(s.maps, 5) },
  // Clean hops, speed, distance.
  ...CHAINS.map(([n, name, ring]): AchievementDef => ({
    id: `chain_${n}`, name, desc: `Take ${n} jumps in a row without losing speed, in a finished run`, goal: `${n} jumps in a row without losing speed`, group: "time", icon: "jump", ring, progress: (s) => at(x(s).chain, n),
  })),
  ...SPEEDS.map(([n, name, ring]): AchievementDef => ({
    id: `speed_${n}`, name, desc: `Reach ${num(n)} u/s in a finished run`, goal: `Reach ${num(n)} u/s in a run`, group: "time", icon: "speed", ring, progress: (s) => at(x(s).topSpeed, n),
  })),
  { id: "dist_5k", name: "Fun Run", desc: "Cover 5 km in finished runs", goal: "5 km in finished runs", group: "lifetime", icon: "road", ring: 0, progress: (s) => at(x(s).metres, 5_000) },
  { id: "dist_42k", name: "Marathon", desc: "Cover 42.195 km in finished runs", goal: "42.195 km in finished runs", group: "lifetime", icon: "road", ring: 1, title: "Marathon Hopper", progress: (s) => at(x(s).metres, 42_195) },
  { id: "dist_250k", name: "Long Haul", desc: "Cover 250 km in finished runs", goal: "250 km in finished runs", group: "lifetime", icon: "road", ring: 3, progress: (s) => at(x(s).metres, 250_000) },
  // Beating yourself.
  { id: "cut_25", name: "A Quarter Off", desc: "Take 25% off your first time on a map", goal: "Take 25% off your first time on a map", group: "records", icon: "pb", ring: 0, progress: (s) => once(x(s).bestCut >= 0.25) },
  { id: "improve_25", name: "Marginal Gains", desc: "Beat your own time on 25 maps", goal: "Beat your own time on 25 maps", group: "records", icon: "pb", ring: 2, progress: (s) => at(x(s).improved, 25) },
  // Tiers and maps: the steps between one and many.
  { id: "t1_clears_10", name: "Warmed Up", desc: "Finish 10 different tier 1 maps", goal: "Clear 10 T1 maps", group: "tier", icon: "t1", ring: 0, progress: (s) => at(s.clearsByTier[1] ?? 0, 10) },
  { id: "t2_clears_10", name: "Finding a Rhythm", desc: "Finish 10 different tier 2 maps", goal: "Clear 10 T2 maps", group: "tier", icon: "t2", ring: 1, progress: (s) => at(s.clearsByTier[2] ?? 0, 10) },
  { id: "day_trip", name: "Day Trip", desc: "Finish 5 different maps in one day", goal: "5 different maps in one day", group: "maps", icon: "d_sun", ring: 1, progress: (s) => at(x(s).mapsInDay, 5) },
  { id: "maps_500", name: "Been Everywhere", desc: "Finish 500 different maps", group: "maps", icon: "map", ring: 3, title: "Been Everywhere", progress: (s) => at(s.maps, 500) },
  // Styles.
  { id: "styles_5", name: "Every Which Way", desc: "Finish one map in 5 different styles", goal: "One map in 5 different styles", group: "style", icon: "styles", ring: 2, progress: (s) => at(x(s).stylesOnMap, 5) },
  { id: "offstyle_25", name: "Anything but Normal", desc: "Finish maps 25 times over in styles other than Normal (each map and style once)", goal: "25 map and style pairs outside Normal", group: "style", icon: "styles", ring: 2, title: "Anything but Normal", progress: (s) => at(x(s).offStyle, 25) },
  // The long run. Days are counted, never in a row: a missed day takes nothing away.
  ...DAYS.map(([n, name, ring]): AchievementDef => ({
    id: `days_${n}`, name, desc: `Finish a run on ${n} different days`, goal: `Finish a run on ${n} different days`, group: "lifetime", icon: "calendar", ring, ...(n === 100 ? { title: name } : {}), progress: (s) => at(x(s).days, n),
  })),
  { id: "clock_100h", name: "Hundred Hours", desc: "Play for 100 hours", group: "lifetime", icon: "clock", ring: 3, progress: (s) => at(s.playtime, 360_000) },
  // Other people.
  { id: "room_1", name: "Company", desc: "Finish a run on a multiplayer server", goal: "Finish a run on a server", group: "social", icon: "together", ring: 0, progress: (s) => once(x(s).inRoom) },
  { id: "views_100", name: "Study Material", desc: "Your replays were watched 100 times", goal: "Your replays watched 100 times", group: "social", icon: "eye", ring: 1, progress: (s) => at(x(s).views, 100) },
  { id: "bug_fixed", name: "Good Eye", desc: "Report a bug that gets fixed", goal: "Report a bug that gets fixed", group: "social", icon: "eye", ring: 1, progress: (s) => at(x(s).bugsFixed, 1) },
  { id: "zones_1", name: "Surveyor", desc: "Send stage zones for a map that are accepted", goal: "Send stage zones that are accepted", group: "social", icon: "architect", ring: 1, progress: (s) => at(x(s).zonesAccepted, 1) },
  // On a phone. The game helps with the strafing there, so these count Mobile runs alone, and no other goal counts them.
  { id: "phone_1", name: "Pocket Hop", desc: "Finish a map on a phone", goal: "Finish a map on a phone", group: "phone", icon: "phone", ring: 0, progress: (s) => at(x(s).phone.maps, 1) },
  { id: "phone_5", name: "Bus Ride", desc: "Finish 5 different maps on a phone", goal: "5 different maps on a phone", group: "phone", icon: "phone", ring: 0, progress: (s) => at(x(s).phone.maps, 5) },
  { id: "phone_25", name: "Thumb War", desc: "Finish 25 different maps on a phone", goal: "25 different maps on a phone", group: "phone", icon: "phone", ring: 1, progress: (s) => at(x(s).phone.maps, 25) },
  { id: "phone_100", name: "All Thumbs", desc: "Finish 100 different maps on a phone", goal: "100 different maps on a phone", group: "phone", icon: "phone", ring: 3, title: "All Thumbs", progress: (s) => at(x(s).phone.maps, 100) },
  { id: "phone_pb", name: "Better Grip", desc: "Beat your own time on a phone", goal: "Beat your own time on a phone", group: "phone", icon: "again", ring: 0, progress: (s) => at(x(s).phone.improved, 1) },
  { id: "phone_room", name: "Group Call", desc: "Finish a run on a multiplayer server from a phone", goal: "Finish a run on a server from a phone", group: "phone", icon: "together", ring: 0, progress: (s) => once(x(s).phone.inRoom) },
  { id: "phone_both", name: "Second Screen", desc: "Finish the same map on a phone and on a computer", goal: "The same map on a phone and on a computer", group: "phone", icon: "twice", ring: 0, progress: (s) => at(x(s).phone.both, 1) },
  { id: "phone_days_10", name: "Low Battery", desc: "Finish a run on a phone on 10 different days", goal: "Finish a run on a phone on 10 different days", group: "phone", icon: "calendar", ring: 1, progress: (s) => at(x(s).phone.days, 10) },
  // Hidden: "???" until earned. None of them is worth chasing, and none needs a bad run on purpose for long.
  { id: "deja_vu", name: "Same Again", desc: "Finish a map twice in exactly the same time", goal: "Finish a map twice in exactly the same time", group: "time", icon: "twice", ring: 0, hidden: true, secretHint: "To the millisecond.", progress: (s) => once(x(s).sameTime) },
  { id: "one_more_50", name: "Just One More", desc: "Finish the same map 50 times", goal: "Finish the same map 50 times", group: "lifetime", icon: "again", ring: 1, hidden: true, secretHint: "You said that last time.", progress: (s) => once(x(s).mostRepeats >= 50) },
  { id: "worst_5", name: "Personal Worst", desc: "Set your slowest time on a map you've finished at least 4 times before", goal: "Set your slowest time on a map you've finished at least 4 times before", group: "records", icon: "pb", ring: 0, hidden: true, secretHint: "Also a kind of record.", progress: (s) => once(x(s).worstLatest) },
  { id: "long_60", name: "Bring a Snack", desc: "Finish a run that took an hour or more", goal: "Finish a run that took an hour or more", group: "time", icon: "clock", ring: 2, hidden: true, secretHint: "Clear your afternoon.", progress: (s) => once(x(s).longest >= 3600) },
  { id: "blink", name: "Blink", desc: "Finish a run in under a second", goal: "Finish a run in under a second", group: "time", icon: "clock", ring: 0, hidden: true, secretHint: "You missed it.", progress: (s) => once(x(s).shortest !== null && x(s).shortest! < 1) },
];

/**
 * The sets of achievements that came when players had runs already, oldest first: v0.1.0's above, v0.1.2's time goals
 * (time-goals.ts) and medal goals (medal-goals.ts). A player's older runs are looked at once for each (the catch-up):
 * player_progress.ach_set counts the sets that has happened for. A new set goes at the end.
 */
export const SETS: readonly (readonly AchievementDef[])[] = [SET_ACHIEVEMENTS, TIME_SET, MEDAL_SET];
export const SET_VERSION = SETS.length;
const SET_OF = new Map(SETS.flatMap((set, i) => set.map((a) => [a.id, i + 1] as const)));
/** Which set an achievement came with; 0: it has always been there. */
export const setOf = (id: string): number => SET_OF.get(id) ?? 0;
