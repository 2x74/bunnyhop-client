// The phone's main menu: the front screen (phone/front.ts), and the sections it opens, one screen each under a bar
// with Back and the section's name. A section keeps the address the desktop screen answers to (/ranks,
// /servers; the rest stay at "/", logic.ts placePath) and a history entry of its own, so the phone's Back returns to the main menu and links and reloads land
// where they point.

import { appLocation } from "../platform/navigation";
import { h } from "../ui/dom";
import { icon } from "../ui/icons";
import { claimNextPop } from "../ui/nav";
import { frontScreen } from "./front";
import type { PhoneHost } from "./host";
import { entersHistory, placePath, returnPlace, type PhonePlace } from "./logic";
import { mapsPane } from "./maps";
import { SHEET_MARK } from "./sheet";
import { onlinePane } from "./online";
import { ranksPane } from "./ranks";
import { settingsPane } from "./settings";
import { youPane } from "./you";

const TITLES: Record<Exclude<PhonePlace, "front">, string> = { online: "Multiplayer", maps: "Maps", ranks: "Ranks", you: "You", settings: "Settings" };

/** The history entry's note of the place it shows (logic.ts returnPlace). */
const MARK = "phonePlace";

export const backButton = (back: () => void, cls = ""): HTMLElement =>
  h(`button.ph-back${cls}`, { type: "button", "aria-label": "Back", onclick: back }, icon("chevronLeft", { size: "1.5rem" }));

/**
 * A section: the bar (Back, its name, and the section's own controls in `tools`) over one pane. `fill` builds the pane
 * and may put controls in the bar.
 */
export function sectionFrame(title: string, back: () => void, fill: (tools: HTMLElement, root: HTMLElement) => HTMLElement): HTMLElement {
  const tools = h("div.ph-tools");
  const root = h("div.ph-sec", { "data-title": title });
  root.append(h("header.ph-bar", null, backButton(back), h("h1.ph-title", null, title), tools), h("main.ph-pane", null, fill(tools, root)));
  return root;
}

/** The address of the place on show, when the page is on one of the menu's own (not over a map, a profile or another screen's). */
function address(place: PhonePlace, push: boolean): boolean {
  const here = appLocation();
  if (here.searchParams.has("map") || !/^\/($|maps(\/|$)|ranks$|servers$)/.test(here.pathname)) return false;
  const path = placePath(place);
  const state = { ...history.state, [MARK]: place === "front" ? undefined : place, ...(place === "maps" && !push ? {} : { [SHEET_MARK]: undefined }) };
  if (push) history.pushState(state, "", path);
  else if (here.pathname !== path || history.state?.[MARK] !== state[MARK]) history.replaceState(state, "", path);
  return push;
}

let returned = false;
/** Once a page: back in Maps (with the sheet that was open), You or Settings when that is where the reload (or a Back from a profile) came from. */
function comeBack(host: PhoneHost): void {
  if (returned) return;
  returned = true;
  const here = appLocation();
  const place = host.tab === "front" ? returnPlace(history.state?.[MARK], here.pathname, here.searchParams.has("map")) : null;
  if (place) host.tab = place;
  const sheet: unknown = history.state?.[SHEET_MARK];
  if (place === "maps" && !host.focus && typeof sheet === "string") host.focus = sheet;
}

export function shellScreen(host: PhoneHost): HTMLElement {
  comeBack(host);
  const root = h("div.ph.ph-shell");
  /** This page added the entry the section is on: Back in the bar is the phone's Back. */
  let pushed = false;

  function build(p: PhonePlace): HTMLElement {
    if (p === "front") return frontScreen(host, (to) => show(to));
    return sectionFrame(TITLES[p], back, (tools, sec) =>
      p === "maps" ? mapsPane(host, { over: sec, tools, onSheetClosed: hold }) : p === "ranks" ? ranksPane(host, tools) : p === "you" ? youPane(host) : p === "settings" ? settingsPane(host, tools) : onlinePane(host, tools),
    );
  }

  /** The phone's Back while a section shows: the main menu, without a page load (ui/nav.ts claimNextPop). */
  function hold(): void {
    claimNextPop(() => {
      if (!root.isConnected) return location.reload();
      const to = (history.state?.[MARK] as PhonePlace | undefined) ?? "front";
      pushed = false;
      draw(appLocation().pathname === "/" ? to : host.tab === "front" ? "front" : host.tab, true);
      if (host.tab !== "front") hold();
    });
  }

  function back(): void {
    if (pushed && history.state?.[MARK] === host.tab) return history.back(); // (the claim draws the main menu)
    show("front");
  }

  function draw(p: PhonePlace, animate: boolean): void {
    host.tab = p;
    if (p !== "maps") host.focus = null;
    root.dataset.place = p;
    root.replaceChildren(build(p));
    if (animate) {
      root.classList.remove("swap");
      void root.offsetWidth;
      root.classList.add("swap");
    }
    (root.querySelector<HTMLElement>("[data-autofocus]") ?? root.querySelector<HTMLElement>(".ph-back"))?.focus({ preventScroll: true });
  }

  function show(p: PhonePlace, animate = true): void {
    const from = (root.dataset.place as PhonePlace | undefined) ?? "front";
    const first = !root.firstChild;
    if (first) address(p, false);
    else if (address(p, entersHistory(from, p))) pushed = true;
    else if (p === "front") pushed = false;
    draw(p, animate && !first);
    if (p !== "front") hold();
  }
  show(host.tab, false);
  return root;
}
