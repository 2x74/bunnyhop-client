// What the home screen shows and where its buttons go, without any of its look, so a home of another shape is put
// together from the same parts (ui/home.ts is today's). Everything is asked once and shared with the screens that use
// the same thing. The Daily Challenge is daily/state.ts dailyNow, who is live streams.ts onLive, and the recent world
// records and the players in rooms are passed on below.

import { PHONE_MAPS, TOUCH_PLAY } from "./touch/mode";
import { api, type MapSummary } from "./api";
import { dailyNow, timeLeft } from "./daily/state";
import { formatCountdown } from "./gauntlet/state";
import { clearedMaps, getPB } from "./pb";
import { gauntletHub } from "./shared-reads";
import { clampTier } from "./tiers";
import { myProfile } from "./ui/account";
import { backgroundPick } from "./ui/featured";
import { pickNextMaps } from "./ui/map-tile";
import { fetchMapIndex, onlineMaps, tierOf, type MapEntry } from "./ui/maps";

export { playersInRooms } from "./net/daily-room";
export { recentWrs } from "./ui/home-records";

/** The map played last, for Continue; null on a first visit. Its time is asked again when the account's times come. */
export function continueMap(style: string): { map: string; time: () => number | null } | null {
  const map = localStorage.getItem("bunnyhop:last-map");
  return map ? { map, time: () => getPB(map, style)?.time ?? null } : null;
}

export interface SuggestedMap {
  entry: MapEntry;
  online: MapSummary | null;
}

/**
 * `n` maps to try: the one behind the menu first (your latest best time's, or the featured one), then what to play next
 * from your clears (next-maps.ts), then popular maps of about that tier. The clears are this browser's at first; `later`
 * has the list again once the account's are in (the same first map).
 */
export async function suggestedMaps(n: number, style: string): Promise<{ maps: SuggestedMap[]; later: Promise<SuggestedMap[]> } | null> {
  let serverClears: string[] = [];
  const profile = myProfile().then((p) => void (serverClears = p?.stats.clearedMaps ?? []));
  const [pick, maps] = await Promise.all([backgroundPick(), fetchMapIndex()]);
  if (!maps.length) return null;
  const online = await Promise.race([onlineMaps(style), new Promise<null>((r) => setTimeout(() => r(null), 1500))]);
  const byName = new Map(maps.map((m) => [m.name, m]));
  if (TOUCH_PLAY) {
    const phone = PHONE_MAPS.filter((x) => byName.has(x)).slice(0, n).map((x) => ({ entry: byName.get(x)!, online: online?.get(x) ?? null }));
    if (phone.length) return { maps: phone, later: Promise.resolve(phone) };
  }
  // Online, only ranked maps are suggested (they give points); offline, any tiered map.
  const pool = maps.filter((m) => !online || online.get(m.name)?.ranked);
  const choose = (first: string | null | undefined): SuggestedMap[] => {
    const names: string[] = [];
    const add = (x: string | null | undefined) => x && byName.has(x) && !names.includes(x) && names.length < n && names.push(x);
    add(first);
    // This device's clears (any style, main track) work offline; online, the server's list also knows your other devices.
    const cleared = new Set([...clearedMaps(), ...serverClears]);
    const next = pickNextMaps(maps, online, n, { cleared: serverClears }).maps;
    for (const x of next) add(x.name);
    // Fill with popular maps of a similar tier (around the first suggestion's), the ones you haven't cleared first.
    const around = clampTier(next[0]?.tier ?? tierOf(byName.get(names[0] ?? "") ?? { name: "" }, online?.get(names[0] ?? "")) ?? 1) ?? 1;
    const popular = [...pool]
      .filter((m) => Math.abs((tierOf(m, online?.get(m.name)) ?? 9) - around) <= 1)
      .sort((x, y) => Number(cleared.has(x.name)) - Number(cleared.has(y.name)) || (online?.get(y.name)?.runners ?? 0) - (online?.get(x.name)?.runners ?? 0));
    for (const m of popular) add(m.name);
    return names.map((x) => ({ entry: byName.get(x)!, online: online?.get(x) ?? null }));
  };
  const first = choose(pick?.map.name);
  return first.length ? { maps: first, later: profile.then(() => choose(first[0].entry.name)) } : null;
}

/** Today's Daily Challenge: its map and the time left ("5h 12m"); null while there is none. */
export async function dailyToday(): Promise<{ map: string; left: string | null } | null> {
  const v = await dailyNow();
  return v.enabled ? { map: v.today.map.name, left: timeLeft(v.today.endsAt, v.now) } : null;
}

/** The weekly gauntlet and the time left on it; null without one. The list is asked once per 5 minutes. */
export async function weeklyGauntlet(): Promise<{ title: string; left: string } | null> {
  if (!api.available()) return null;
  const w = (await gauntletHub(5 * 60_000)).weekly;
  const left = w?.endsAt != null ? formatCountdown(w.endsAt) : null;
  return w && left ? { title: w.title, left } : null;
}

/** Your overall rank, from your profile; null without an account or a rank. */
export async function myRank() {
  const r = (await myProfile())?.rank;
  return r?.rank ? r : null;
}
