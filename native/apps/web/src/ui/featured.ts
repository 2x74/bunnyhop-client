// Featured map and the menu background pick (attract.ts; the home screen's map plate names it).
//
//  - Featured: daily rotation over a short list of good-looking, quick-to-load maps, skipping the
//    map you last played (that one already has "Continue").
//  - Background: your most recent PB that has a replay (the PB ghost runs it), else the featured map
//    as a cinematic tour. Huge maps are never downloaded just for the background.
//  - First visit (nothing played yet): today's first map (first-map.ts), so the featured Play, the menu
//    background and onboarding all point new players at the same short, friendly tier 1 map.
//  - Winter (December 1 to January 7, Snow Day's window) with Snow and rain on: the background comes from the
//    Winter maps that snow (WINTER_BACKGROUNDS): your latest PB on one of them, else a tour of one, a new one each day.
//    Not on a first visit.
//  - Your own maps for the main menu (menu-maps.ts) take the background's place only: Play and the maps to try follow the
//    pick above. attract.ts asks chosenPick for them.
//
// `?attract=<map>` forces both (testing), over your own maps too.

import { appLocation } from "../platform/navigation";
import { MAX_BACKGROUND_BYTES } from "../menu-maps";
import { dailyPick, winterBackgrounds } from "../winter-background";
import { getPB, loadPBReplay } from "../pb";
import { fetchMapIndex, type MapEntry } from "./maps";
import { firstMapOfTheDay } from "./first-map";
import { STYLE_DEFS } from "../styles";
import { prefs } from "./settings";

/** Hand-picked: they look good from the menu camera and download fast. */
const CURATED = ["bhop_lol_aria", "bhop_lol_canyon", "bhop_lol_updraft", "bhop_choice", "bhop_danmark", "bhop_metal_v2", "bhop_eazy", "bhop_bless"];

export const forced = () => appLocation().searchParams.get("attract");

let featuredCache: Promise<MapEntry | null> | null = null;

export function featuredMap(): Promise<MapEntry | null> {
  featuredCache ??= (async () => {
    const maps = await fetchMapIndex();
    if (!maps.length) return null;
    const f = forced();
    if (f) return maps.find((m) => m.name === f) ?? null;
    let pool = CURATED.map((n) => maps.find((m) => m.name === n)).filter((m): m is MapEntry => !!m);
    if (!pool.length) pool = maps.filter((m) => (m.size ?? 0) <= MAX_BACKGROUND_BYTES).sort((a, b) => (a.size ?? 0) - (b.size ?? 0)).slice(0, 3);
    if (!pool.length) return null;
    const last = localStorage.getItem("bunnyhop:last-map");
    const first = firstMapOfTheDay();
    const start = maps.find((m) => m.name === first);
    if (!last && start) return start;
    return dailyPick(pool, last, Date.now());
  })();
  return featuredCache;
}

// The menu background (attract.ts) waits for the home screen's first paint (or a short timeout) before its multi-megabyte
// map download competes for the network and the main thread. (The name says "art": the home used to show a picture.)
let artReady: () => void = () => {};
const artReadyP = new Promise<void>((r) => (artReady = r));
export const markFeaturedArtReady = () => artReady();
export const featuredArtReady = (timeoutMs: number) => Promise.race([artReadyP, new Promise<void>((r) => setTimeout(r, timeoutMs))]);

export interface BackgroundPick {
  map: MapEntry;
  /** PB replay bytes to run as a ghost, or null for a map tour. */
  pbReplay: Uint8Array | null;
}

const picks = new Map<string, Promise<BackgroundPick | null>>();

/** One answer per page load (the home's map plate and attract.ts ask the same question). */
export function backgroundPick(style = "autohop"): Promise<BackgroundPick | null> {
  let p = picks.get(style);
  if (!p) picks.set(style, (p = pickBackground(style)));
  return p;
}

async function pickBackground(style: string): Promise<BackgroundPick | null> {
  const maps = await fetchMapIndex();
  const f = forced();
  // (Not on a first visit: the background, Play and onboarding stay on today's first map, firstMapOfTheDay.)
  const last = localStorage.getItem("bunnyhop:last-map");
  const winter = f || !last ? null : winterBackgrounds(maps, Date.now(), prefs.get().graphics.precipitation !== "off");
  if (!f) {
    const withPB = (winter ?? maps)
      .filter((m) => (m.size ?? Infinity) <= MAX_BACKGROUND_BYTES)
      .map((m) => ({ m, pb: getPB(m.name, style) }))
      .filter((x) => x.pb)
      .sort((a, b) => (b.pb!.date ?? 0) - (a.pb!.date ?? 0))
      .slice(0, 3);
    for (const { m } of withPB) {
      const bytes = await loadPBReplay(m.name, style);
      if (bytes) return { map: m, pbReplay: bytes };
    }
  }
  if (winter) {
    const m = dailyPick(winter, last, Date.now());
    if (m) return { map: m, pbReplay: null };
  }
  const m = await featuredMap();
  return m ? { map: m, pbReplay: f ? await loadPBReplay(m.name, style) : null } : null;
}

/** One of your own menu maps: with your latest PB on it that has a replay (main track, any style), else a tour. */
export async function chosenPick(name: string): Promise<BackgroundPick | null> {
  const map = (await fetchMapIndex()).find((m) => m.name === name);
  if (!map) return null;
  const pbs = STYLE_DEFS.map((s) => ({ style: s.id, pb: getPB(name, s.id) })).filter((x) => x.pb).sort((a, b) => (b.pb!.date ?? 0) - (a.pb!.date ?? 0));
  for (const { style } of pbs.slice(0, 2)) {
    const pbReplay = await loadPBReplay(name, style);
    if (pbReplay) return { map, pbReplay };
  }
  return { map, pbReplay: null };
}
