// Multiplayer on a phone: the rooms (GET /servers, as ui/servers.ts lists them on a computer), each a row to tap: the
// picture of the map it is on, its name, the map and tier, who is in it. The easy room is first (logic.ts EASY_ROOM),
// then the order the desktop list uses (ui/servers-who.ts roomOrder). One tap joins: the room's map loads with
// ?server=<id> and net/mp.ts takes over. A private lobby is made from the bar.

import { api, ApiError, ApiUnavailable, type ServerListing } from "../api";
import { listingUrl, serversNow } from "../net/daily-room";
import { roomUrl } from "../net/presence";
import { openAccount } from "../ui/account-state";
import { h } from "../ui/dom";
import { askEndRun } from "../ui/end-run-ask";
import { tierWord } from "../ui/map-tile";
import { nearRegion, roomOrder, roomSub } from "../ui/servers-who";
import { nearRemembered } from "../ui/servers";
import { mapArt } from "../ui/thumbs";
import type { PhoneHost } from "./host";
import { easyFirst, roomName, whoLine } from "./logic";
import { isDailyRoom } from "./no-daily";

const REFRESH_MS = 10_000;

const state = (title: string, text?: string | null, action?: HTMLElement | null) => h("div.ph-state", null, h("b", null, title), text ? h("span", null, text) : null, action ?? null);

export function onlinePane(host: PhoneHost, tools: HTMLElement): HTMLElement {
  const here = host.room?.summary().id ?? null;
  const list = h("div.ph-rooms-list", { role: "list" });
  const note = h("p.ph-rooms-note", { role: "status", hidden: true });
  const root = h("div.ph-rooms", null, note, list);
  const say = (text: string) => ((note.textContent = text), (note.hidden = !text));
  let rows: ServerListing[] = [];
  let order: string[] = [];

  const join = (s: ServerListing) =>
    // (Joining ends the run you're on: a long one asks first.)
    void askEndRun("menuLeave").then((ok) => ok && (location.href = listingUrl(s)));

  // A private lobby of your own (not as a guest): it opens on the map you are on, else a random one.
  const create = h("button.ph-btn", { type: "button" }, "New lobby") as HTMLButtonElement;
  create.onclick = async () => {
    if (!(await askEndRun("menuLeave"))) return;
    create.disabled = true;
    say("Opening your lobby…");
    try {
      const map = host.actions?.map ?? null;
      const l = await api.createLobby(map);
      location.href = roomUrl(l.id, l.changing ?? l.map ?? map ?? "");
    } catch (e) {
      create.disabled = false;
      if (e instanceof ApiError && e.code === "signin_required") {
        say("Sign in to make a lobby.");
        openAccount("save");
      } else say(e instanceof ApiError ? e.message : "Couldn't reach the rooms. Try again in a moment.");
    }
  };
  if (api.available()) tools.append(create);

  /** One row per room, kept while it is listed and updated in place: a refresh doesn't reload a picture or move a row. */
  const views = new Map<string, { el: HTMLElement; set: (s: ServerListing) => void }>();
  function view(id: string): { el: HTMLElement; set: (s: ServerListing) => void } {
    const art = h("span.ph-room-art");
    const title = h("b");
    const sub = h("span.ph-room-map");
    const who = h("span.ph-room-who");
    const count = h("span.ph-room-count");
    const go = h("span.ph-room-go", { "aria-hidden": "true" });
    const el = h("button.ph-room", { type: "button", role: "listitem", "data-room": id }, art, h("span.ph-room-text", null, title, sub, who), count, go) as HTMLButtonElement;
    let cur: ServerListing | null = null;
    let pic = "";
    el.onclick = () => cur && join(cur);
    const set = (s: ServerListing) => {
      cur = s;
      const map = s.changing ?? s.map;
      const full = s.players >= s.maxPlayers;
      const can = s.online && !!map && (!full || here === s.id);
      if ((map ?? "") !== pic) {
        pic = map ?? "";
        art.replaceChildren(map ? mapArt(map, null, { eager: true, className: "ph-room-pic" }) : h("span.card-art.ph-room-pic"));
      }
      title.textContent = roomName(s.name);
      sub.replaceChildren(...(map ? [h("span", null, map), tierWord(s.tier)] : [s.online ? "No map" : "Offline"]));
      const names = (s.who ?? []).map((p) => p.name);
      who.textContent = whoLine(names, s.players) || roomSub(s);
      count.replaceChildren(h("b", null, String(s.players)), ` / ${s.maxPlayers}`);
      el.disabled = !can;
      el.classList.toggle("here", here === s.id);
      go.textContent = here === s.id ? "You are here" : can ? "Join" : s.online && full ? "Full" : "";
      el.setAttribute("aria-label", `${can ? "Join " : ""}${roomName(s.name)}${map ? `, ${map}` : ""}, ${s.players} of ${s.maxPlayers} playing`);
    };
    return { el, set };
  }

  function draw(): void {
    if (!order.length && rows.length) order = roomOrder(rows, nearRegion(rows.map((s) => s.region), { utcHours: -new Date().getTimezoneOffset() / 60, measured: nearRemembered() }));
    for (const s of rows) if (!order.includes(s.id)) order.push(s.id);
    const sorted = easyFirst([...rows].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)));
    for (const id of views.keys()) if (!rows.some((s) => s.id === id)) views.delete(id);
    const els = sorted.map((s) => {
      let v = views.get(s.id);
      if (!v) views.set(s.id, (v = view(s.id)));
      v.set(s);
      return v.el;
    });
    if (els.length !== list.children.length || els.some((e, i) => list.children[i] !== e)) list.replaceChildren(...els);
  }

  async function load(): Promise<void> {
    try {
      // (No Daily room on a phone: phone/no-daily.ts.)
      rows = (await serversNow(REFRESH_MS / 2)).filter((s) => !isDailyRoom(s));
      if (!root.isConnected) return;
      if (!rows.length) return void list.replaceChildren(state("No rooms right now."));
      if (note.textContent?.startsWith("Couldn't reach")) say("");
      draw();
    } catch (e) {
      if (!root.isConnected) return;
      // A list already on screen stays, with a line saying it is stale.
      if (rows.length) say("Couldn't reach the rooms. Trying again.");
      else list.replaceChildren(e instanceof ApiUnavailable ? state("Multiplayer is offline.") : state("Couldn't load the rooms.", null, h("button.ph-btn", { type: "button", onclick: () => void load() }, "Try again")));
    }
  }

  if (!api.available()) list.replaceChildren(state("Multiplayer is offline."));
  else {
    list.replaceChildren(...Array.from({ length: 4 }, () => h("div.ph-room.ph-skel", { "aria-hidden": "true" })));
    // (Once it is on the page: load() stops when the screen has gone.)
    requestAnimationFrame(() => void load());
    const poll = window.setInterval(() => (root.isConnected ? void load() : clearInterval(poll)), REFRESH_MS);
  }
  return root;
}
