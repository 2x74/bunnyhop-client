// No Daily Challenge on a phone for now (it is too hard by touch). A link that enters one (?daily=<day>, or the Daily
// room's ?server=daily-...) opens the map alone, as any map link does, and one line says why. The Daily's page and its
// boards stay readable where they already are; nothing in the phone menus leads to playing it.

import { appLocation } from "../platform/navigation";

export const NO_DAILY = "The Daily Challenge isn't on phones yet.";

let dropped = false;

/** A room that plays the Daily (net/daily-room.ts): its id, or the day its link carries. */
export const dailyRoomLink = (server: string | null, daily: string | null): boolean => !!server && (/^daily(-|$)/.test(server) || daily !== null);

/** A room of the list that plays the Daily: left out of a phone's room list and counts. */
export const isDailyRoom = (s: { id: string; daily?: unknown }): boolean => !!s.daily || /^daily(-|$)/.test(s.id);

/**
 * Takes the Daily out of the address (and out of `params`, a copy the page read earlier): true when there was one.
 * The map in the link stays, so the page goes on to it.
 */
export function dropDaily(params?: URLSearchParams): boolean {
  const here = appLocation();
  const p = here.searchParams;
  const room = dailyRoomLink(p.get("server"), p.get("daily"));
  if (!p.has("daily") && !room) return false;
  for (const sp of params ? [p, params] : [p]) {
    sp.delete("daily");
    if (room) (sp.delete("server"), sp.delete("spectate"));
  }
  history.replaceState(history.state, "", here.pathname + here.search + here.hash);
  dropped = true;
  return true;
}

/** The line to say once, when a Daily link was opened as a plain one. */
export function takeDailyNote(): string | null {
  const said = dropped;
  dropped = false;
  return said ? NO_DAILY : null;
}
