// "maeson took your world record": one quiet notice in the menu when somebody takes a main course record of yours
// (apps/api src/record-losses.ts), also for the ones you lost while you were away (two weeks at most).
//
// Where: bottom right of the home screen, over the Friends dock and in the column's own flow, and in the pause menu's
// rail over Main menu, if the rail has the room (it covers nothing and nothing scrolls because of it). Never while
// playing: nothing is asked for and nothing is drawn then. (Not on the result card: the mouse still steers the view
// there, so its buttons couldn't be pressed.)
//
// Cost: the inbox's count (inbox/state.ts, once a minute at most while a menu shows) says how many there are, in the
// same answer. Only then are they asked for, and the server is told they were shown once they were on screen for a few
// seconds. The notice stays while that menu is up; the next one doesn't have it.

import { api, type LostRecords } from "../api";
import { prefs } from "../ui/settings";

/** On screen for `shown` ms, in an open menu: told. (An object, so the tests can hurry it.) */
export const LOST_TIMING = { shown: 4000, tick: 500 };
/** px the Friends dock and the fade above it take at the bottom (a phone scrolls the notice clear of them). */
const DOCK = 60;

type Where = "home" | "pause";
interface Slot {
  el: HTMLElement;
  where: Where;
}

const slots = new Set<Slot>();
let current: LostRecords | null = null;
/** `current` was told: it stays where it is, and a menu opened later doesn't show it again. */
let seen = false;
let count = 0;
let asking = false;
let timer = 0;
let shownFor = 0;

/** What the notice shows now, or null (the bell's Records tab marks them read when it lists them). */
export const lostNow = (): LostRecords | null => (seen ? null : current);

/** The inbox's count came in (inbox/state.ts): how many records you lost and weren't told about. */
export function lostCount(n: number): void {
  const was = count;
  count = n;
  if (!n || !prefs.get().lostRecords) {
    // Taken back or told elsewhere (another tab) before it was seen here.
    if (!seen && current) drop();
    return;
  }
  if (asking || (n === was && current && !seen)) return;
  asking = true;
  void api
    .losses(true)
    .then((v) => {
      if (!v.total) return void (seen || drop());
      current = v;
      seen = false;
      paint();
    })
    .catch(() => {}) // (the next count asks again)
    .finally(() => (asking = false));
}

function drop(): void {
  current = null;
  seen = false;
  paint();
}

/** Told: the server forgets them. `hide`: closed, or one of its buttons was used. */
export function lostSeen(hide = false): void {
  const v = current;
  if (v && !seen) {
    seen = true;
    count = 0;
    void api.lossesSeen(v.at).catch(() => {}); // (told again another time)
  }
  if (hide) drop();
}

/** The notice's place on a menu screen: empty until there is something to say. */
export function lostSlot(where: Where): HTMLElement {
  const slot: Slot = { el: document.createElement("div"), where };
  slot.el.className = `lost-slot lost-${where}`;
  slot.el.hidden = true;
  // Read out when it lands, without taking the focus.
  slot.el.setAttribute("aria-live", "polite");
  if (!api.available()) return slot.el;
  for (const s of slots) if (!s.el.isConnected) slots.delete(s);
  slots.add(slot);
  // It was told on an earlier screen: that was it.
  if (seen) current = null;
  seen = false;
  // After the screen is attached.
  requestAnimationFrame(() => current && paint());
  return slot.el;
}

const playing = () => !!document.pointerLockElement || !!document.getElementById("overlay")?.classList.contains("hidden");

/** The slot can be seen: its menu is up, in the window, with nothing open over it. */
function visible(s: Slot): boolean {
  if (s.el.hidden || !s.el.firstChild || document.visibilityState !== "visible" || playing() || document.querySelector("dialog[open]") || document.body.classList.contains("viewer-open")) return false;
  const r = s.el.getBoundingClientRect();
  return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight - (s.where === "home" ? DOCK : 0);
}

function paint(): void {
  const v = current;
  for (const s of slots) {
    if (!s.el.isConnected) {
      slots.delete(s);
      continue;
    }
    if (!v) {
      s.el.hidden = true;
      s.el.replaceChildren();
    } else
      void import("./lost-view").then((m) => {
        if (current !== v || !s.el.isConnected) return;
        s.el.replaceChildren(m.lostNotice(v, () => lostSeen(true)));
        s.el.hidden = false;
        fit(s);
        watchFit(s);
      });
  }
  shownFor = 0;
  if (v && !seen && !timer) timer = window.setInterval(tick, LOST_TIMING.tick);
}

/** The pause menu's rail has the room, or the notice waits for a menu that has. */
function fit(s: Slot): void {
  const rail = s.where === "pause" ? s.el.parentElement : null;
  if (!rail || !s.el.firstChild) return;
  s.el.hidden = false;
  if (rail.scrollHeight > rail.clientHeight + 1) s.el.hidden = true;
}
const watched = new WeakSet<HTMLElement>();
function watchFit(s: Slot): void {
  const rail = s.el.parentElement;
  if (s.where !== "pause" || !rail || watched.has(rail)) return;
  watched.add(rail);
  let h = rail.clientHeight;
  new ResizeObserver(() => {
    if (rail.clientHeight === h) return;
    h = rail.clientHeight;
    fit(s);
  }).observe(rail);
}

function tick(): void {
  if (!current || seen) {
    clearInterval(timer);
    timer = 0;
    return;
  }
  if ([...slots].some(visible) && (shownFor += LOST_TIMING.tick) >= LOST_TIMING.shown) lostSeen();
}

// Switched off in Settings while one is up.
prefs.watch((p) => void (!p.lostRecords && current && drop()));
