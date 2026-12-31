// The phone menus' rules, without DOM (test/phone-logic.test.ts): the menu's places and their addresses, which maps
// lead the picker, the map after this one, the map list's order and its tier words, the maps a player has a time on, and
// which board a switch shows.

import { easiestFirst, type OrderedMap } from "../map-list";

/** Where a phone's main menu is: the front screen, or one of the sections it opens. */
export type PhonePlace = "front" | "online" | "maps" | "ranks" | "you" | "settings";
export const PHONE_PLACES: readonly PhonePlace[] = ["front", "online", "maps", "ranks", "you", "settings"];

/**
 * The address a place keeps while it shows (the same paths the desktop screens answer to, ui/nav.ts). The map list and a
 * map's sheet stay at "/": a phone that loads /maps gets the plain page for searches (apps/api src/seo/routes.ts), so a
 * reload there, or Back out of a map, would leave the game.
 */
export function placePath(place: PhonePlace): string {
  return place === "ranks" ? "/ranks" : place === "online" ? "/servers" : "/";
}

/**
 * The place a reloaded page goes back to. Maps, You and Settings have no address of their own, and Back from a profile
 * or a replay reloads the page at "/": `marked` is the place its history entry was left on (history.state), honoured
 * there and only for those three. Everything else lands where its address says.
 */
export function returnPlace(marked: unknown, path: string, hasMap: boolean): PhonePlace | null {
  return path === "/" && !hasMap && (marked === "maps" || marked === "you" || marked === "settings") ? marked : null;
}

/**
 * Leaving the front screen for a section adds a history entry, so the phone's Back returns to the main menu; going
 * from one section to another takes the entry over, so Back still does.
 */
export const entersHistory = (from: PhonePlace, to: PhonePlace): boolean => from === "front" && to !== "front";

/** The official room of easy maps (apps/api ROOMS): first on the room list and on the front screen. Its name comes from the API. */
export const EASY_ROOM = "super-easy";

/** A room's name as the menus say it: the API's, without the site's name in front ("bunnyhop.lol · EU Easy"). */
export const roomName = (name: string): string => name.replace(/^bunnyhop\.lol\s*[·:|-]\s*/i, "") || name;

/** The room list with the easy room first; the rest keep their order. */
export function easyFirst<T extends { id: string }>(rows: readonly T[]): T[] {
  return [...rows.filter((r) => r.id === EASY_ROOM), ...rows.filter((r) => r.id !== EASY_ROOM)];
}

/** Who is in a room, in a line: "sora, mint and 3 more"; empty when nobody is. */
export function whoLine(names: readonly string[], total: number, show = 2): string {
  const shown = names.slice(0, show);
  const more = Math.max(0, total - shown.length);
  if (!shown.length) return more ? `${more} playing` : "";
  if (!more) return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}` : shown[0];
  return `${shown.join(", ")} and ${more} more`;
}

/**
 * The map after `current`: the next phone pick you have no time on, going round from where you are; when you have them
 * all, simply the next one. Null when there is nothing else to offer.
 */
export function nextPick(picks: readonly string[], current: string | null, done: (name: string) => boolean): string | null {
  const others = picks.filter((p) => p !== current);
  if (!others.length) return null;
  const at = current ? picks.indexOf(current) : -1;
  const round = at < 0 ? others : [...picks.slice(at + 1), ...picks.slice(0, at)];
  return round.find((p) => !done(p)) ?? round[0];
}

/**
 * The map list's order: tier by tier, easiest first; in a tier the maps most players have finished on a phone, and where
 * that is level (most maps have no Mobile time yet) the ones most players have finished at all.
 */
export function phoneOrder(a: OrderedMap & { onPhones: number }, b: OrderedMap & { onPhones: number }): number {
  return (a.tier ?? 99) - (b.tier ?? 99) || b.onPhones - a.onPhones || easiestFirst(a, b);
}

/** The tier words over the map list: "all", then each tier that has maps; everything from `fold` up is one word. */
export function tierWords(tiers: Iterable<number | null>, fold = 6): { key: string; label: string }[] {
  const have = new Set<number>();
  let unrated = false;
  for (const t of tiers) {
    if (t === null) unrated = true;
    else have.add(Math.min(t, fold));
  }
  const out = [{ key: "all", label: "All" }];
  for (const t of [...have].sort((a, b) => a - b)) out.push({ key: String(t), label: t === fold ? `T${fold}+` : `T${t}` });
  if (unrated) out.push({ key: "x", label: "No tier" });
  return out;
}

/** The tier word a map falls under (tierWords' keys). */
export const tierKeyOf = (tier: number | null, fold = 6): string => (tier === null ? "x" : String(Math.min(tier, fold)));

/** The maps that have a best time in `style` on this device, from its storage keys ("bunnyhop:pb:<map>:<style>[:b<n>][:owner:<id>]"); main track only. */
export function timedMaps(keys: Iterable<string>, style: string): string[] {
  const out = new Set<string>();
  for (const k of keys) {
    const m = /^bunnyhop:pb:([^:]+):([^:]+)(?::(b\d+))?(?::owner:.*)?$/.exec(k);
    if (m && m[2] === style && !m[3]) out.add(m[1]);
  }
  return [...out];
}

/** A board is the phone's own or one of the computer styles'. */
export type BoardKind = "mobile" | "pc";

/** The style a board switch shows: the phone's on Mobile, else the computer style picked (never the phone's). */
export function boardStyle(kind: BoardKind, phone: string, pc: string, fallback: string): string {
  if (kind === "mobile") return phone;
  return pc && pc !== phone ? pc : fallback;
}

// ---- Add to Home Screen (home-screen.ts)

export interface HomeScreenDevice {
  ua: string;
  /** The browser can take a page full screen. */
  fullscreen: boolean;
  /** Opened from the Home Screen. */
  installed: boolean;
  dismissed: boolean;
}

/** The iPhone browsers with Add to Home Screen in their Share menu; in-app browsers name none of them. */
const BROWSER = /\bVersion\/[\d.]+ .*\bSafari\/|\b(CriOS|FxiOS|EdgiOS)\//;
const IN_APP = /BytedanceWebview|musical_ly|\btrill_|TikTok|FBAN|FBAV|Instagram|Snapchat|Twitter|Discord|GSA\//i;

/** Whether this device is told to add the game to its Home Screen. */
export function homeScreenTip(d: HomeScreenDevice): boolean {
  return /\biPhone\b/.test(d.ua) && BROWSER.test(d.ua) && !IN_APP.test(d.ua) && !d.fullscreen && !d.installed && !d.dismissed;
}
