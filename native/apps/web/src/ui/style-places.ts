// Your live place on every style's board of one map: the leaderboard's style menu shows it beside your time
// (ui/style-picker.ts). One small read a map, asked for as the pointer reaches the menu, kept until a time of yours
// changes or a minute passes. (The places that come with your PBs, pb.ts placeOf, are as last scored: up to an hour old,
// and none on bonuses.)

import { api } from "../api";
import { getPB, pbAccount, pbMs } from "../pb";

const KEEP_MS = 60_000;

export type StylePlaces = Record<string, { rank: number; ms: number }>;

let kept: { key: string; at: number; places: Promise<StylePlaces | null> } | null = null;
if (typeof window !== "undefined") window.addEventListener("bunnyhop:pbs", () => (kept = null));

/** Asks for them (once per map and track while they're fresh). Null: not signed in, or no answer. */
export function stylePlaces(map: string, track: number): Promise<StylePlaces | null> {
  const who = pbAccount();
  if (!who || !api.available()) return Promise.resolve(null);
  const key = `${who}|${map}|${track}`;
  if (!kept || kept.key !== key || performance.now() - kept.at > KEEP_MS) {
    const mine = { key, at: performance.now(), places: api.myPlaces(map, track).then((r) => r.places, () => null) };
    kept = mine;
    void mine.places.then((p) => p === null && kept === mine && (kept = null)); // (no answer: the next look asks again)
  }
  return kept.places;
}

/** What the menu says for a style: your best time, and its place when that time is the one on the board. */
export function styleStanding(map: string, style: string, track: number, places: StylePlaces | null): { time: number; rank: number | null } | null {
  const pb = getPB(map, style, track);
  const on = places && Object.hasOwn(places, style) ? places[style] : null;
  if (on && (!pb || on.ms <= pbMs(pb))) return { time: on.ms / 1000, rank: on.rank };
  return pb ? { time: pb.time, rank: null } : null;
}
