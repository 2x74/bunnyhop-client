// The maps you chose for the main menu's background (Settings → Graphics → Menus → Main menu maps; the picker is
// ui/menu-map-picker.ts, attract.ts draws them). Off ("Automatic", the default) is the pick of ui/featured.ts, as always.
// One map stays; several take turns: the next one at each visit, every MENU_MAP_MINUTES while the menu is open, or one a
// day. The list is a setting (Prefs.menuMaps: saved with the account, exported); whose turn it is stays on this device.
// DOM-free (test/menu-maps.test.ts).

import { validMapName } from "./map-look";

export type MenuMapsEvery = "visit" | "minutes" | "day";
export const MENU_MAPS_EVERY: readonly MenuMapsEvery[] = ["visit", "minutes", "day"];

export interface MenuMapsPrefs {
  /** Off: Automatic (the list is kept for next time). */
  on: boolean;
  /** Map names in the order they take turns. */
  maps: string[];
  every: MenuMapsEvery;
  shuffle: boolean;
}

export const DEFAULT_MENU_MAPS: MenuMapsPrefs = { on: false, maps: [], every: "visit", shuffle: false };
export const MENU_MAPS_CAP = 20;
export const MENU_MAP_MINUTES = 5;
/** Larger maps are never a menu background: they take too long to download for a picture behind a menu. */
export const MAX_BACKGROUND_BYTES = 32 << 20;

/** Saved or imported: anything broken falls back on its own, the rest stays. */
export function sanitizeMenuMaps(raw: unknown): MenuMapsPrefs {
  const r = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const maps = Array.isArray(r.maps) ? [...new Set(r.maps.filter(validMapName))].slice(0, MENU_MAPS_CAP) : [];
  return {
    on: r.on === true && maps.length > 0,
    maps,
    every: MENU_MAPS_EVERY.includes(r.every as MenuMapsEvery) ? (r.every as MenuMapsEvery) : DEFAULT_MENU_MAPS.every,
    shuffle: r.shuffle === true,
  };
}

/** Adds the map at the end, or takes it out. From Automatic it starts a list afresh; without any map it's Automatic again. */
export function toggleMenuMap(p: MenuMapsPrefs, name: string): void {
  if (!p.on) p.maps = [name];
  else if (p.maps.includes(name)) p.maps = p.maps.filter((m) => m !== name);
  else if (p.maps.length < MENU_MAPS_CAP) p.maps = [...p.maps, name];
  else return;
  p.on = p.maps.length > 0;
}

/** The map is behind the main menu, alone or taking turns. */
export const isMenuMap = (p: MenuMapsPrefs, name: string): boolean => p.on && p.maps.includes(name);

/** Moves a chosen map to another place in the order. */
export function moveMenuMap(p: MenuMapsPrefs, name: string, to: number): void {
  const rest = p.maps.filter((m) => m !== name);
  if (rest.length === p.maps.length) return;
  rest.splice(Math.max(0, Math.min(rest.length, to)), 0, name);
  p.maps = rest;
}

export const fitsMenu = (m: { size?: number | null }): boolean => (m.size ?? Infinity) <= MAX_BACKGROUND_BYTES;

/** In a few words, for the settings row. */
export const menuMapsText = (p: MenuMapsPrefs): string => (!p.on ? "Automatic" : p.maps.length === 1 ? p.maps[0] : `${p.maps.length} maps`);

/** The chosen maps that can be shown now: still on the site and not too big. Empty: Automatic. */
export function usableMenuMaps(p: MenuMapsPrefs, index: readonly { name: string; size?: number | null }[]): string[] {
  if (!p.on) return [];
  const ok = new Set(index.filter(fitsMenu).map((m) => m.name));
  return p.maps.filter((m) => ok.has(m));
}

/** Whose turn it was, and with shuffle the maps still to come this round. */
export interface MenuMapTurn {
  last: string | null;
  left: string[];
}

export function parseTurn(raw: string | null): MenuMapTurn {
  try {
    const t = JSON.parse(raw ?? "") as Partial<MenuMapTurn>;
    return { last: typeof t.last === "string" ? t.last : null, left: Array.isArray(t.left) ? t.left.filter(validMapName) : [] };
  } catch {
    return { last: null, left: [] };
  }
}

function shuffled(names: readonly string[], rand: () => number): string[] {
  const out = [...names];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** The next map: the one after the last in order, or with shuffle every map once before any comes again. */
export function nextMenuMap(names: readonly string[], shuffle: boolean, turn: MenuMapTurn, rand: () => number = Math.random): { name: string; turn: MenuMapTurn } | null {
  if (!names.length) return null;
  if (!shuffle) {
    const name = names[(names.indexOf(turn.last ?? "") + 1) % names.length];
    return { name, turn: { last: name, left: [] } };
  }
  let left = turn.left.filter((m) => names.includes(m) && m !== turn.last);
  if (!left.length) {
    left = shuffled(names, rand);
    // A new round never starts with the map that ended the last one.
    if (left.length > 1 && left[0] === turn.last) left.push(left.shift()!);
  }
  return { name: left[0], turn: { last: left[0], left: left.slice(1) } };
}

/** A small seeded generator (mulberry32), so a day's shuffle is the same on every visit. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The map of the day (UTC, as the Daily): in order, or each once per round of days. */
export function dayMenuMap(names: readonly string[], shuffle: boolean, now: number): string | null {
  const n = names.length;
  if (!n) return null;
  const day = Math.floor(now / 86_400_000);
  if (!shuffle || n < 3) return names[day % n];
  const round = (r: number) => shuffled(names, seeded(r));
  const r = Math.floor(day / n);
  const order = round(r);
  // (Only the first two trade places, so with three or more maps the last of every round is as drawn.)
  if (order[0] === round(r - 1)[n - 1]) [order[0], order[1]] = [order[1], order[0]];
  return order[day % n];
}
