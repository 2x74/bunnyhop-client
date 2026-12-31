// The pause menu on a phone: one screen held sideways, nothing to scroll. Left, under the map's name, what a thumb
// does next: Resume, Restart, the next map, the map list, Leave, and Feedback and Discord. Right, words over one box: this map's times
// (phone/board.ts), the touch controls (touch/panel.ts touchPanel) at full size, what the run shows (phone/view.ts), and the sound (phone/sound.ts). Upright the two stack.
// In a room (net/presence.ts roomActions) the left side is the room's: its name over the map, Spectate, the room list
// and Leave room; the box opens on Players, who is here (the room's own listing, as the room list shows it).

import { api, type ListingPerson, type ServerListing } from "../api";
import { serversNow } from "../net/daily-room";
import { getPB } from "../pb";
import { styleForTrack, type StyleId } from "../styles";
import { formatTime } from "../timer";
import { PHONE_MAPS, PHONE_STYLE } from "../touch/mode";
import { touchPanel } from "../touch/panel";
import { accountAvatar } from "../ui/account-state";
import { h } from "../ui/dom";
import { lastVerifiedRun, runUrl, shareWithToast } from "../ui/share";
import { icon, type IconName } from "../ui/icons";
import { tierWord } from "../ui/map-tile";
import { trackName } from "../zones";
import { betaLinks } from "./beta";
import { phoneBoard } from "./board";
import type { PausePanel, PhoneHost } from "./host";
import { nextPick, roomName } from "./logic";
import { musicButton, soundPanel } from "./sound";
import { viewPanel } from "./view";

type Panel = PausePanel;

const PLAYERS_EVERY_MS = 10_000;

/** Who is in the room: its line of the room list, asked again while the panel shows. A tap opens the player's profile. */
function playersPanel(host: PhoneHost): HTMLElement {
  const room = host.room!;
  const s = room.summary();
  const count = h("span.ph-board-count", { "aria-live": "polite" }, `${s.players} of ${s.max}`);
  const left = h("span.ph-board-count", null, s.timeLeft);
  const list = h("div.ph-board-list.ph-players-list");
  const row = (p: ListingPerson) =>
    h("button.ph-row.ph-player", { type: "button", onclick: () => host.profile(p.id) }, accountAvatar({ id: p.id, name: p.name, avatarUrl: p.avatarUrl ?? null }, 28), h("b", null, p.name));
  const draw = (listing: ServerListing | null) => {
    const now = room.summary();
    count.textContent = `${listing?.players ?? now.players} of ${now.max}`;
    left.textContent = now.timeLeft;
    const who = listing?.who ?? [];
    list.replaceChildren(...(who.length ? who.map(row) : [h("div.ph-state", null, h("b", null, now.players > 1 ? `${now.players} playing` : "Only you so far."))]));
  };
  const load = () =>
    void serversNow(PLAYERS_EVERY_MS / 2).then(
      (rows) => list.isConnected && draw(rows.find((r) => r.id === s.id) ?? null),
      () => list.isConnected && draw(null),
    );
  draw(null);
  if (api.available()) {
    requestAnimationFrame(load);
    const poll = window.setInterval(() => (list.isConnected ? load() : clearInterval(poll)), PLAYERS_EVERY_MS);
  }
  // Voting for the next map and the invite link are the room's own (not in the Daily room, which keeps its map).
  const foot = h(
    "div.ph-players-foot",
    null,
    s.daily ? null : h("button.ph-btn", { type: "button", onclick: () => (host.resume(), room.rtv()) }, "Vote to change map", h("small", null, `${s.rtv.count} of ${s.rtv.needed}`)),
    s.lobby ? h("button.ph-btn", { type: "button", onclick: () => room.invite() }, "Copy invite link") : null,
  );
  return h("section.ph-board.ph-players", { "aria-label": "Players" }, h("header.ph-board-head", null, h("b.ph-players-room", null, roomName(s.name)), left, count), list, foot);
}

export function pauseScreen(host: PhoneHost): HTMLElement {
  const a = host.actions;
  const map = a?.map ?? "";
  const track = a?.currentTrack?.() ?? 0;
  const style = styleForTrack((a?.style ?? PHONE_STYLE) as StyleId, track, map);
  const pb = map ? getPB(map, style, track) : null;
  const room = host.room;
  const rs = room?.summary() ?? null;
  const next = room ? null : nextPick(PHONE_MAPS, map, (n) => !!getPB(n, PHONE_STYLE));
  const tracks = a?.onTrack && a.bonuses?.length ? [0, ...a.bonuses] : [];

  /** This visit's last run the server verified. */
  const ran = lastVerifiedRun();

  const act = (label: string, ic: IconName, fn: () => void, o: { sub?: string | null; cls?: string } = {}) =>
    h(`button.ph-act${o.cls ?? ""}`, { type: "button", onclick: fn }, icon(ic, { size: "1.15rem" }), h("span", null, h("b", null, label), o.sub ? h("small", null, o.sub) : null));

  const left = h(
    "div.ph-pause-left",
    null,
    h(
      "header.ph-pause-head",
      null,
      musicButton(),
      h("h2", { title: map }, map),
      h("p", null, rs ? h("span", null, roomName(rs.name)) : null, host.tier !== undefined ? tierWord(host.tier) : null, track ? h("span", null, trackName(track)) : null, pb ? h("span", null, "Your best ", h("b", null, formatTime(pb.time))) : null),
    ),
    h("button.ph-go", { type: "button", "data-autofocus": "", onclick: () => host.resume() }, icon("play", { size: "1.2rem" }), host.started ? "Resume" : "Play"),
    tracks.length
      ? h(
          "div.seg.ph-seg.ph-tracks",
          { role: "group", "aria-label": "Track" },
          ...tracks.map((t) => h(`button${t === track ? ".on" : ""}`, { type: "button", "aria-pressed": String(t === track), onclick: () => host.restart(t) }, t ? trackName(t) : "Main")),
        )
      : null,
    h(
      "div.ph-acts",
      null,
      act("Restart", "restart", () => host.restart()),
      ran?.map === map ? act("Share run", "share", () => void shareWithToast({ url: runUrl(ran.runId), title: `${formatTime(ran.time)} on ${map} · bunnyhop.lol` })) : null,
      next ? act("Next map", "chevronRight", () => host.pick(next), { sub: next }) : null,
      // In a room the map is the room's: watching someone, another room, or out of it (you keep the map, alone).
      room ? act(rs?.spectating ? "Stop watching" : "Spectate", "eye", () => (host.resume(), setTimeout(() => room.spectate(), 120))) : null,
      room ? act("Rooms", "server", () => host.rooms()) : act("Maps", "grid", () => host.maps()),
      room ? act("Leave room", "leave", () => host.leaveRoom(), { cls: ".ph-leave" }) : act("Leave", "leave", () => host.leave(), { cls: ".ph-leave" }),
    ),
    betaLinks(),
  );

  const body = h("div.ph-pause-body", { id: "ph-pause-body", role: "tabpanel" });
  const tab = (p: Panel, text: string) => h("button", { type: "button", role: "tab", id: `ph-pause-${p}`, "data-panel": p, "aria-controls": "ph-pause-body", onclick: () => show(p) }, text);
  const words = h("div.ph-words", { role: "tablist", "aria-label": "This map" }, room ? tab("players", "Players") : null, tab("board", "Times"), tab("controls", "Controls"), tab("view", "View"), tab("sound", "Sound"));
  function show(p: Panel, remember = true): void {
    if (remember) host.setPauseTab(p);
    for (const b of words.querySelectorAll<HTMLElement>("button")) {
      const on = b.dataset.panel === p;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", String(on));
    }
    body.setAttribute("aria-labelledby", `ph-pause-${p}`);
    body.dataset.panel = p;
    body.replaceChildren(
      p === "players" && room
        ? playersPanel(host)
        : p === "board"
        ? map
          ? phoneBoard({ map, track })
          : h("div")
        : p === "sound"
        ? soundPanel()
        : p === "view"
        ? viewPanel()
        : h(
            "div.ph-pause-controls",
            null,
            touchPanel(),
            h("button.ph-row.ph-link", { type: "button", onclick: () => host.open("settings") }, h("b", null, "All settings"), icon("chevronRight", { size: "1rem" })),
          ),
    );
  }
  // (A room opens on its players the first time; outside one there is no such panel.)
  show(host.pauseTab === "players" && !room ? "board" : host.pauseTab, false);
  return h(`div.ph.ph-pause${room ? ".in-room" : ""}`, null, left, h("section.ph-pause-right", { "aria-label": "This map" }, h("header.ph-pause-tabs", null, words), body));
}
