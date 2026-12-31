// The phone's front screen: the game's main menu as it is on a computer (ui/home.ts: the wordmark, Play as the cream
// block, the other entries as big words over the menu's map), laid out for a thumb. The map behind is the menu scene
// itself (attract.ts, one still frame on a phone, with your own bunny on it when you have a best time there); until it
// is up, or with the background off, the same map's picture stands in. Play opens the map list (phone/maps.ts).

import { api, type ServerListing } from "../api";
import { listingUrl, playingNote, serversNow } from "../net/daily-room";
import { accountAvatar, me, myProfile, onAccountChange, openAccount } from "../ui/account-state";
import { localName } from "../ui/account";
import { wordmark } from "../ui/brand";
import { fullscreenSupported, toggleFullscreen } from "../play-lock";
import { h } from "../ui/dom";
import { backgroundPick } from "../ui/featured";
import { icon } from "../ui/icons";
import { mapArt } from "../ui/thumbs";
import { toast } from "../notify";
import type { PhoneHost } from "./host";
import { betaLinks } from "./beta";
import { homeScreenCard } from "./home-screen";
import { musicButton } from "./sound";
import { isDailyRoom, takeDailyNote } from "./no-daily";
import { EASY_ROOM, roomName, type PhonePlace } from "./logic";

const ROOMS_EVERY_MS = 20_000;

/** A menu entry, in the desktop menu's own markup (style.css .home-item). */
function item(label: string, fn: () => void, o: { primary?: boolean; lead?: boolean; slug?: string } = {}): { el: HTMLButtonElement; sub: HTMLElement; title: HTMLElement } {
  const sub = h("small");
  const title = h("span.mb-title", null, label);
  const el = h(
    `button.menu-btn.home-item${o.primary ? ".primary" : ""}`,
    { type: "button", onclick: fn, "data-autofocus": o.lead ? "" : undefined, "data-item": o.slug ?? label.toLowerCase() },
    h("span.mb-label", null, title, sub),
  ) as HTMLButtonElement;
  return { el, sub, title };
}

/**
 * You, as a quiet line: picture, name, level. A tap opens You. A guest (or nobody yet) has Sign in beside the picture:
 * the account panel's own ways in (ui/account-panel.ts), and the account is the one a computer uses.
 */
function meLine(open: () => void): HTMLElement {
  const you = h("button.ph-me", { type: "button", onclick: open });
  const signIn = h("button.ph-btn.ph-btn-main.ph-signin", { type: "button", hidden: true, onclick: () => openAccount("save") }, "Sign in");
  const root = h("div.ph-me-row", null, you, signIn);
  const paint = (name: string, id: string | null, avatarUrl: string | null, level: string, guest: boolean) => {
    you.replaceChildren(accountAvatar({ id, name, avatarUrl }, 30), h("span.ph-me-text", null, h("b", null, name), level ? h("small", null, level) : null));
    you.setAttribute("aria-label", `You: ${name}${level ? `, ${level}` : ""}`);
    signIn.hidden = !guest || !api.available();
    root.classList.toggle("guest", !signIn.hidden);
  };
  const load = () => {
    paint(localName(), null, null, "", true);
    void me().then(
      (u) => {
        if (!u || !root.isConnected) return;
        const guest = u.provider === "guest";
        paint(u.name, u.id, u.avatarUrl, guest ? "Guest" : "", guest);
        if (api.available()) void myProfile().then((p) => p && root.isConnected && paint(u.name, u.id, u.avatarUrl, `Level ${p.level.level}`, guest), () => {});
      },
      () => {},
    );
  };
  load();
  onAccountChange(root, load);
  return root;
}

/** Full screen, in and out (play-lock.ts). Null where the browser has none (an iPhone). */
function fullscreenButton(): HTMLElement | null {
  if (!fullscreenSupported()) return null;
  const el = h("button.ph-full", { type: "button", "data-fullscreen": "", onclick: toggleFullscreen });
  const paint = () => {
    const on = !!document.fullscreenElement;
    el.replaceChildren(icon(on ? "shrink" : "expand", { size: "1.25rem" }), ...(on ? [] : [h("span", null, "Full screen")]));
    el.setAttribute("aria-label", on ? "Leave full screen" : "Full screen");
  };
  const changed = () => (el.isConnected ? paint() : document.removeEventListener("fullscreenchange", changed));
  document.addEventListener("fullscreenchange", changed);
  paint();
  return el;
}

export function frontScreen(host: PhoneHost, go: (to: PhonePlace) => void): HTMLElement {
  const play = item("Play", () => go("maps"), { primary: true });
  // The easy room, when the server lists it: the second block, as "Play online" is on a computer. One tap joins.
  let room: ServerListing | null = null;
  const easy = item("", () => room && (location.href = listingUrl(room)), { primary: true, slug: "easy-room" });
  easy.el.hidden = true;
  const online = item("Multiplayer", () => go("online"));
  const menu = h(
    "nav.menu-list.home-menu.ph-menu",
    { "aria-label": "Main menu" },
    h("div.ph-menu-lead", null, play.el, easy.el),
    online.el,
    item("Ranks", () => go("ranks")).el,
    item("Loadout", () => host.loadout()).el,
    item("Settings", () => go("settings")).el,
  );
  const art = h("div.ph-front-art", { "aria-hidden": "true" });
  const root = h("div.ph-front", null, art, h("header.ph-front-top", null, wordmark("lg"), h("div.ph-front-side", null, musicButton(), fullscreenButton(), meLine(() => go("you")))), menu, homeScreenCard(), betaLinks(true));

  // A Daily link that landed here (phone/no-daily.ts): one line, once.
  const note = takeDailyNote();
  if (note) toast(note);

  // The picture that stands in for the scene: the map the scene is about to show.
  void backgroundPick().then((p) => p && art.replaceChildren(mapArt(p.map.name, p.map.thumbnail ?? null, { eager: true, priority: true, size: "hero", className: "ph-front-pic" })), () => {});

  // Who is playing: the easy room's map and count on its block, everyone in rooms beside Multiplayer.
  const rooms = async (): Promise<void> => {
    let rows: ServerListing[] = [];
    try {
      // (No Daily room on a phone: phone/no-daily.ts.)
      rows = (await serversNow(ROOMS_EVERY_MS / 2)).filter((s) => !isDailyRoom(s));
    } catch {
      /* offline: the block hides, Multiplayer says nothing */
    }
    if (!root.isConnected) return;
    room = rows.find((s) => s.id === EASY_ROOM && s.online && (s.changing ?? s.map)) ?? null;
    easy.el.hidden = !room;
    if (room) {
      easy.title.textContent = roomName(room.name);
      easy.sub.replaceChildren(h("span", null, room.changing ?? room.map ?? ""), h("b", null, room.players ? playingNote(room.players) : "Open"));
      easy.el.setAttribute("aria-label", `Join ${roomName(room.name)}: ${room.changing ?? room.map}, ${room.players} playing`);
    }
    online.sub.textContent = playingNote(rows.reduce((n, s) => n + s.players, 0));
  };
  if (api.available()) {
    const poll = window.setInterval(() => (root.isConnected ? void rooms() : clearInterval(poll)), ROOMS_EVERY_MS);
    // (After it is on the page: the first answer may come from the cache at once.)
    queueMicrotask(() => requestAnimationFrame(() => void rooms()));
  }
  return root;
}
