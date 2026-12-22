// The map list's address when a link opened it: /maps, or /maps/<name>, which follows the map you pick in the list, so
// the address bar stays a link to what you see (and to what the server's page for that address says). Opened from the
// home screen the list has no address of its own, as before.

import { appLocation } from "../platform/navigation";

let ownsUrl = false;
const pathOf = (name: string) => `/maps/${encodeURIComponent(name)}`;

/** The page was opened on /maps or /maps/<name>: the address stays while the list is open. */
export function keepMapsUrl(): void {
  ownsUrl = true;
}

/** The list's panel went from map `from` to `to`. An address that isn't about `from` (/maps, an unknown map) stays. */
export function mapsUrlFollows(from: string | null, to: string | null): void {
  if (!ownsUrl || !from || !to || appLocation().pathname !== pathOf(from)) return;
  history.replaceState(history.state, "", pathOf(to) + appLocation().search);
}

/** Leaving the list for another screen: the address goes back to the home screen's (menu.ts render). */
export function leaveMapsUrl(): void {
  if (!ownsUrl) return;
  ownsUrl = false;
  if (/^\/maps(\/|$)/.test(appLocation().pathname)) history.replaceState(history.state, "", "/");
}
