// Which map plays behind the main menu (web attract.ts, for the native menu): your own from Settings → Graphics →
// Main menu maps, taking turns when there are several, else the automatic pick. The rules are the website's
// (menu-maps.ts, featured.ts); the host draws the map (menu-backdrop.ts). A visit is a start of the client or a return
// from a game.
import {
  MENU_MAP_MINUTES,
  dayMenuMap,
  nextMenuMap,
  parseTurn,
  usableMenuMaps,
  type MenuMapsPrefs,
} from "../../web/src/menu-maps";
import { getPB } from "../../web/src/pb";
import { STYLE_DEFS } from "../../web/src/styles";
import { backgroundPick, chosenPick, forced, type BackgroundPick } from "../../web/src/ui/featured";
import { fetchMapIndex } from "../../web/src/ui/maps";
import { prefs } from "../../web/src/ui/settings";
import { state } from "./bridge";
import { backdropStatus, onBackdropChange, requestBackdrop } from "./menu-backdrop";

const TURN_KEY = "bunnyhop:menu-map";
const SETTLE_MS = 350;
const TICK_MS = 1000;
const DAY_MS = 86_400_000;

type Listener = (info: { map: string } | null, loading: string | null) => void;

/** The map of yours whose turn it is; null: the automatic pick. */
let current: string | null = null;
let day = 0;
let secondsShown = 0;
let ticker: ReturnType<typeof setInterval> | null = null;
let settling: ReturnType<typeof setTimeout> | undefined;
let wish: string | null = null;
/** A newer request makes an older one's answer stale. */
let generation = 0;

const chosen = (): MenuMapsPrefs => prefs.get().menuMaps;
const today = () => Math.floor(Date.now() / DAY_MS);
const atHome = () => !state.map && !state.loading;
const isOff = () => prefs.get().graphics.menuBackground === "off";

async function usable(): Promise<string[]> {
  const p = chosen();
  return p.on && !forced() ? usableMenuMaps(p, await fetchMapIndex()) : [];
}

function storeTurn(turn: { last: string | null; left: string[] }): void {
  try {
    localStorage.setItem(TURN_KEY, JSON.stringify(turn));
  } catch {
    // Storage is blocked: every visit starts with the first map.
  }
}

function nextUp(names: readonly string[]): string | null {
  const { every, shuffle } = chosen();
  day = today();
  secondsShown = 0;
  if (every === "day") return dayMenuMap(names, shuffle, Date.now());
  const next = nextMenuMap(names, shuffle, parseTurn(localStorage.getItem(TURN_KEY)));
  if (next) storeTurn(next.turn);
  return next?.name ?? null;
}

/** A map picked by hand has had its turn: the round goes on without it. */
function pickedByHand(name: string): void {
  const before = parseTurn(localStorage.getItem(TURN_KEY));
  storeTurn({ last: name, left: before.left.filter((map) => map !== name) });
  secondsShown = 0;
  current = name;
}

/** Names the replay for the host, which keeps the scene it has when neither map nor replay changed. */
function replayId(pick: BackgroundPick): string {
  const best = STYLE_DEFS.map((style) => getPB(pick.map.name, style.id))
    .filter((pb) => pb !== null)
    .sort((a, b) => (b.date ?? 0) - (a.date ?? 0))[0];
  return best && "runId" in best && typeof best.runId === "string" ? best.runId : "local-pb";
}

/** Asks the host for the map whose turn it is. The same map again asks for nothing. */
export async function showMenuBackground(): Promise<void> {
  const mine = ++generation;
  let pick: BackgroundPick | null = null;
  try {
    const names = await usable();
    if (mine !== generation) return;
    if (!current || !names.includes(current)) current = nextUp(names);
    pick = (current ? await chosenPick(current) : null) ?? (await backgroundPick());
  } catch {
    // No map list: the menu stands on its plain background.
  }
  if (mine !== generation || !atHome()) return;
  const replay = pick?.pbReplay ? { runId: replayId(pick), bytes: pick.pbReplay } : null;
  requestBackdrop(pick?.map.name ?? null, replay);
  syncTicker();
}

/** Every second at home: the next map's turn may have come. */
function tick(): void {
  if (!atHome() || document.hidden || document.body.dataset.screen !== "home") return;
  if (isOff() || document.querySelector("dialog[open]") || !backdropStatus().shown) return;
  if (chosen().every === "day") {
    if (today() === day) return;
  } else if (++secondsShown < MENU_MAP_MINUTES * 60) return;
  current = null;
  void showMenuBackground();
}

/** The clock runs only where maps can take turns: never during a game. */
function syncTicker(): void {
  const p = chosen();
  const wanted = p.on && p.maps.length > 1 && p.every !== "visit" && atHome();
  if (wanted) ticker ??= setInterval(tick, TICK_MS);
  else if (ticker !== null) {
    clearInterval(ticker);
    ticker = null;
  }
}

function settle(): void {
  clearTimeout(settling);
  settling = setTimeout(() => {
    const name = wish;
    wish = null;
    if (!atHome()) return;
    if (name && chosen().maps.includes(name)) pickedByHand(name);
    void showMenuBackground();
  }, SETTLE_MS);
}

/** The host's map changed. A game ends the visit, so the next map has its turn on the way back. */
export function syncMenuMaps(): void {
  if (state.map && current) {
    current = null;
    // Otherwise the last map would load once more before the next one.
    requestBackdrop(null);
  }
  syncTicker();
}

export function installMenuMaps(): void {
  let last = JSON.stringify(chosen());
  prefs.watch((p) => {
    const now = JSON.stringify(p.menuMaps);
    if (now === last) return;
    last = now;
    settle();
  });
}

// The website's picker (ui/menu-map-picker.ts) reads these from attract.ts.

/** Hears which map is on screen and which is on its way, now and at every change. */
export function onAttractInfo(fn: Listener): () => void {
  const report = () => {
    const { shown, loading } = backdropStatus();
    fn(shown ? { map: shown } : null, loading);
  };
  const stop = onBackdropChange(report);
  report();
  return stop;
}

export function showMenuMap(name: string): void {
  wish = name;
  settle();
}

/** The background can show a map now: the main menu, not a paused run. */
export const menuMapShows = (): boolean => atHome() && !isOff();
