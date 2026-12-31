// The native pause screen: a port of the web's in-game pause menu (apps/web/src/menu.ts pauseScreen), same markup and
// classes so style.css draws it unchanged. The rail on the left (Resume, Restart, places to go, the account), the
// panel on the right: This map (the web's own ui/pause-map.ts, with the tracks and styles beside it), Leaderboard,
// Replays, On screen and Help. The last row is the web's Main menu: the host lets go of
// the map and the home screen comes back (Backspace too, and the Main menu bind's key; neither asks, as on the web).
// Exit game goes under it, as in the website's desktop app (exit-game.ts).
// Practice (web menu.ts: "Practice" / "Leave practice") sits under Restart where practice works, and a Checkpoints row
// opens !cp's numbered menu on the HUD.

import { api } from "../../web/src/api";
import { getPB } from "../../web/src/pb";
import { legalLinks } from "../../web/src/ui/legal";
import { TUTORIAL_MAP, tutorialPrompt } from "./tutorial-entry";
import { formatTime } from "../../web/src/timer";
import { accountChip, me } from "../../web/src/ui/account";
import {
  playableStyles,
  STYLE_LINES,
  styleForTrack,
  styleLabel,
  trackStyleLocked,
  type StyleId,
} from "../../web/src/styles";
import { stylePointsLine } from "../../web/src/ranking";
import { trackName } from "../../web/src/zones";
import { wordmark } from "../../web/src/ui/brand";
import { pauseMap } from "../../web/src/ui/pause-map";
import { openStyleGuide } from "../../web/src/ui/style-guide";
import { itemSlug } from "../../web/src/ui/item-slug";
import { lostSlot } from "../../web/src/social/lost-records";
import { openSendRun } from "../../web/src/social/send-run";
import { lastVerifiedRun } from "../../web/src/ui/share";
import { lastRunEarned } from "../../web/src/hud/earned";
import { helpPanelGroups } from "../../web/src/chat-help";
import { chatCommands } from "../../web/src/chat-commands";
import { scrollCue } from "../../web/src/ui/scroll-cue";
import { TIMESCALE_STEPS, timescaleLabel } from "../../web/src/practice-mode/timescale";
import { icon, type IconName } from "../../web/src/ui/icons";
import { hopIndicator } from "../../web/src/ui/hop";
import { arrowNav, h } from "../../web/src/ui/dom";
import { fetchMapIndex, mapAuthor, mapHeartButton, mapTier, onlineMaps, tierBadge } from "../../web/src/ui/maps";
import { mapLookRows } from "../../web/src/ui/map-look-rows";
import { leaderboardPanel } from "../../web/src/ui/leaderboard";
import { versionButton } from "../../web/src/ui/changelog";
import { discordLink, supportLink } from "../../web/src/ui/community";
import { openFeedback } from "../../web/src/feedback/state";
import { openInbox, withInboxBadge } from "../../web/src/inbox/state";
import { keepRunBlock } from "../../web/src/ui/keep-run";
import { keyLabel } from "../../web/src/ui/settings";

/** The pause menu's own keys (web menu.ts PAUSE_KEYS): a Main menu bind on one of these doesn't leave from here. */
const PAUSE_KEYS = new Set([
  "Escape",
  "KeyQ",
  "KeyE",
  "Enter",
  "NumpadEnter",
  "Space",
  "Tab",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
]);
/** Backspace, plus the Main menu bind's keys that the pause menu doesn't use (web menu.ts mainMenuKeys). */
export const mainMenuKeys = (binds?: Record<string, string[]>): string[] => [
  "Backspace",
  ...(binds?.mainMenu ?? []).filter((c) => !c.startsWith("Mouse") && !c.startsWith("MWheel") && !PAUSE_KEYS.has(c)),
];

export interface PauseActions {
  map: string;
  style: StyleId;
  track: number;
  /** In a multiplayer room (its own screen replaces Play online). */
  room: boolean;
  /** Restart key (the native bind), shown as the row's hint. */
  restartKey?: string;
  resume: () => void;
  restart: () => void;
  servers: () => void;
  maps: () => void;
  learn: () => void;
  loadout: () => void;
  settings: () => void;
  profile: (id: string) => void;
  ranks: () => void;
  replays: () => void;
  /** Main menu: leave the map for the home screen. */
  leave: () => void;
  /** Exit game: quit the game (asks first during a timed run). */
  quit: () => void;
  /** Practice mode's row, where practice works (state.practice.available); null hides it. `timescale`: in practice mode. */
  practice?: {
    on: boolean;
    toggle: () => void;
    checkpoints: () => void;
    count: number;
    timescale?: { value: number; set: (scale: number) => void } | null;
  } | null;
  /** Native binds, for the rows' key hints (Practice mode, Main menu). */
  binds?: Record<string, string[]>;
  /** The map's bonus tracks, and restarting on a track (0: main); null where tracks can't be changed (a gauntlet). */
  bonuses?: readonly number[];
  playTrack?: ((track: number) => void) | null;
  /** Forgets your own start point (web "Clear start point"); null without one. */
  clearStart?: (() => void) | null;
  /** Another map, from This map's next maps. */
  pick: (map: string) => void;
  /** The Replays tab (web menu.ts replaysTab), over native playback and the local replay library. */
  replayTab?: {
    watchPB: (() => void) | null;
    watchLast: (() => void) | null;
    exportLast: (() => void) | null;
    load: (file: File) => void;
  };
  /** The On screen tab (web screenTab): the HUD switches players flip most, and the way to the rest. */
  screen?: {
    values: Record<OnScreenKey, boolean>;
    set: (key: OnScreenKey, on: boolean) => void;
    allHud: () => void;
    editLayout?: () => void;
  };
  /** The Help tab's "Every key" link: Settings → Keys. */
  keys?: () => void;
  setStyle: (id: StyleId) => void;
  web: (path: string) => void;
}

type PauseTab = "map" | "board" | "replays" | "screen" | "help";
export type OnScreenKey = "hud" | "crosshair" | "viewmodel" | "jumpStats" | "strafeTrainer";
let pauseTab: PauseTab = "map";

interface RailOpts {
  primary?: boolean;
  hint?: string;
  sub?: string;
  icon?: IconName;
}
function railItem(label: string, fn: (() => void) | null, o: RailOpts = {}): HTMLElement {
  return h(
    `button.rail-item${o.primary ? ".primary" : ""}`,
    // data-item: a hook custom CSS may rely on (/custom-css), as on the web.
    {
      type: "button",
      disabled: !fn,
      onclick: fn ?? undefined,
      "data-autofocus": o.primary ? "" : undefined,
      "data-item": itemSlug(label),
    },
    o.icon ? h("span.ri-icon", { "aria-hidden": "true" }, icon(o.icon, { size: "1.05rem" })) : null,
    h("span.ri-label", null, label, o.sub ? h("small", null, o.sub) : null),
    o.hint ? h("kbd", null, o.hint) : null,
  );
}

/** A trailing chevron for a text link ("All HUD settings ›"), on the text's centre line (web menu.ts chev). */
function chev(): SVGSVGElement {
  const c = icon("chevronRight", { size: "0.95em" });
  c.style.cssText = "display:inline-block;vertical-align:-0.14em;margin-left:0.15em";
  return c;
}

/** A row of a panel's list (web menu.ts listRow): one that can't be used yet says why under its label. */
function listRow(
  label: string,
  fn: (() => void) | null,
  o: { why?: string; sub?: string; detail?: string } = {},
): HTMLButtonElement {
  const small = fn ? o.sub : o.why;
  return h(
    "button.list-row",
    { type: "button", disabled: !fn, onclick: fn ?? undefined, "data-item": itemSlug(label) },
    h("span.lr-text", null, label, small ? h("small", null, small) : null),
    fn && o.detail ? h("span.lr-detail", null, o.detail) : null,
    fn ? icon("chevronRight", { size: "1rem" }) : null,
  ) as HTMLButtonElement;
}

/** ↑ / ↓ along a vertical list of buttons (← is left alone: it goes back to the panel's tabs). */
function upDown(list: HTMLElement): void {
  list.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    const items = [...list.querySelectorAll<HTMLElement>("button:not([disabled])")];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    e.preventDefault();
    items[Math.max(0, Math.min(items.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))].focus();
  });
}

/** Replays tab (web replaysTab): what the last run earned, your PB here, your last run (the local archive), a .bhr file. */
function replaysTab(a: PauseActions): HTMLElement | null {
  const r = a.replayTab;
  if (!r) return null;
  const pb = getPB(a.map, styleForTrack(a.style, a.track, a.map), a.track);
  const input = h("input", {
    type: "file",
    accept: ".bhr,application/octet-stream",
    hidden: true,
    tabindex: "-1",
  }) as HTMLInputElement;
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    if (file) r.load(file);
    input.value = "";
  });
  const load = listRow("Load replay file", () => input.click());
  load.append(input);
  const reel = lastRunEarned();
  const shared = lastVerifiedRun();
  const list = h(
    "div.list-rows",
    null,
    listRow("Watch PB replay", pb ? r.watchPB : null, {
      why: "No PB on this track yet.",
      detail: pb ? formatTime(pb.time) : undefined,
    }),
    listRow("Watch last run", r.watchLast, { why: "Finish a run first." }),
    listRow("Export last run", r.exportLast, { why: "Finish a run first.", sub: "As a .bhr file, to Downloads." }),
    load,
    shared
      ? listRow("Send or share last run", () => openSendRun({ run: { ...shared, mine: true } }), {
          detail: formatTime(shared.time),
        })
      : null,
    listRow("All replays", a.replays),
  );
  upDown(list);
  return h("div.pp-replays", null, reel ? h("section.pp-lastrun", null, h("h3", null, "Last run"), reel) : null, list);
}

const ON_SCREEN: readonly { key: OnScreenKey; label: string; desc: string }[] = [
  { key: "hud", label: "HUD", desc: "Speed, timer and keys." },
  { key: "crosshair", label: "Crosshair", desc: "The crosshair in the middle of the screen." },
  { key: "viewmodel", label: "Viewmodel", desc: "Your first-person hands and the carrot blade." },
  { key: "jumpStats", label: "Jump stats", desc: "Speed and gain per jump (!ssj)." },
  { key: "strafeTrainer", label: "Strafe trainer", desc: "Turn rate against the ideal for your speed, in the air." },
];

/** On screen tab (web screenTab): one click each for the HUD pieces players switch most; the game behind shows it. */
function screenTab(a: PauseActions): HTMLElement | null {
  const s = a.screen;
  if (!s) return null;
  const editKey = a.binds?.hudEditor?.[0];
  const rows = ON_SCREEN.map((q) => {
    const input = h("input.switch", {
      type: "checkbox",
      checked: s.values[q.key],
      "aria-label": q.label,
    }) as HTMLInputElement;
    input.addEventListener("change", () => s.set(q.key, input.checked));
    const row = h(
      "div.nset-row.nset-row-toggle",
      null,
      h("span.nset-name", null, q.label, h("small.nset-hint", null, q.desc)),
      input,
    );
    row.addEventListener("click", (e) => {
      if (e.target !== input) input.click();
    });
    return row;
  });
  return h(
    "div.pp-screen.quick-set",
    null,
    h("div.nset-group", null, h("div.nset-group-rows", null, ...rows)),
    h(
      "div.pp-screen-foot",
      null,
      s.editLayout
        ? h(
            "button.btn.btn-sm",
            { type: "button", onclick: s.editLayout },
            "Edit layout",
            editKey ? h("kbd", null, keyLabel(editKey)) : null,
          )
        : null,
      h("button.link-btn", { type: "button", onclick: s.allHud }, "All HUD settings", chev()),
    ),
    // This map's Brightness / Fullbright: the !bright menu's choices (web ui/map-look-rows.ts).
    a.map ? mapLookRows(a.map) : null,
  );
}

/** Commands the desktop client only answers with "on the website only" (chat-service.ts): not offered in Help. */
const WEBSITE_ONLY_COMMANDS: ReadonlySet<string> = new Set(["noslide", "keepreplay", "zones"]);

/** Help tab (web helpTab): the chat commands and your keys, in !help's groups. */
function helpTab(a: PauseActions): HTMLElement {
  const key = (id: string) => {
    const c = a.binds?.[id]?.[0];
    return c ? keyLabel(c) : null;
  };
  const commands = chatCommands().filter((c) => !WEBSITE_ONLY_COMMANDS.has(c.name));
  const groups = helpPanelGroups(commands, { where: a.room ? "room" : "solo", game: { key } });
  const table = (g: (typeof groups)[number]) =>
    h(
      "section.pp-help-group",
      null,
      h("h3", null, g.label),
      h(
        `table.keys-table${g.rows.some((r) => r.key) ? "" : ".no-keys"}`,
        null,
        h(
          "tbody",
          null,
          ...g.rows.map((r) =>
            h(
              "tr",
              null,
              h("th", null, r.what),
              h(
                "td.pp-help-cmd",
                null,
                ...(r.cmd ?? "").split(/(?<=\|)/).flatMap((part, i) => (i ? [h("wbr"), part] : [part])),
              ),
              h("td", null, r.key ? h("kbd", null, r.key) : ""),
            ),
          ),
        ),
      ),
    );
  return h(
    "div.pp-help",
    null,
    h("div.pp-help-cols", null, ...groups.map(table)),
    h(
      "div.pp-screen-foot",
      null,
      h(
        "span.dim",
        null,
        `Type these in chat (${key("chat") ?? "bind a chat key in Settings → Keys"}). !help <topic> explains one.`,
      ),
      a.keys ? h("button.link-btn", { type: "button", onclick: a.keys }, "Every key", chev()) : null,
    ),
  );
}

/**
 * This map tab, right (web menu.ts styleColumn): the map's tracks and practice mode's timescale, then every style with
 * your time, the picked one's rule under it and how to play it.
 */
function styleColumn(a: PauseActions): HTMLElement {
  const bonuses = a.bonuses ?? [];
  const bind = (id: string) => {
    const c = a.binds?.[id]?.[0];
    return c ? keyLabel(c) : null;
  };
  const head = (title: string, sub?: string) =>
    h("header.sec-head", null, h("h3", null, title), sub ? h("span.sec-sub", null, sub) : null);
  let styles: HTMLElement;
  if (trackStyleLocked(a.track, a.map)) {
    const locked = styleLabel(styleForTrack(a.style, a.track, a.map));
    styles = h("p.style-note", null, `The final course is always ${locked} style.`);
  } else {
    // One line under the list, as under Settings: what changing does, or the full rule of the row under the pointer.
    const cycle = bind("cycleStyle");
    const rest = `Changing style restarts the run.${cycle ? ` ${cycle} picks the next one in game.` : ""}`;
    const note = h("p.style-note", null, rest);
    // Mobile and TAS aren't played here: their boards and replays are under Records.
    const styleRows = playableStyles(false);
    const list = h(
      "div.style-list",
      { role: "radiogroup", "aria-label": "Style" },
      ...styleRows.flatMap((d) => {
        const pb = getPB(a.map, d.id, a.track);
        const on = d.id === a.style;
        const row = h(
          `button.style-row${on ? ".on" : ""}`,
          {
            type: "button",
            role: "radio",
            "aria-checked": String(on),
            tabindex: on ? "0" : "-1",
            "data-style": d.id,
            onclick: () => a.setStyle(d.id),
          },
          h("b.sr-name", null, d.name),
          pb
            ? h("span.sr-pb", { title: "Your best time" }, formatTime(pb.time))
            : h("span.sr-pb.none", { title: "No time yet" }, "–"),
        );
        if (!on) return [row];
        const guide = () => openStyleGuide({ map: a.map, track: a.track, style: a.style, onPlay: a.setStyle });
        const how = h(
          "button.link-btn.style-how",
          { type: "button", onclick: guide },
          "How to play it",
          icon("chevronRight"),
        );
        return [
          row,
          h("div.style-rule", null, h("p", null, `${STYLE_LINES[d.id]} ${stylePointsLine(d.id, a.track)}`), how),
        ];
      }),
    );
    const explain = (e: Event) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>(".style-row");
      const id = e.type === "pointerover" || e.type === "focusin" ? row?.dataset.style : undefined;
      const d = styleRows.find((style) => style.id === id);
      note.textContent = d ? `${d.rule} ${stylePointsLine(d.id, a.track)}` : rest;
    };
    for (const type of ["pointerover", "pointerleave", "focusin", "focusout"]) list.addEventListener(type, explain);
    upDown(list);
    styles = h("section", null, head("Style", "your time"), list, note);
  }
  const next = bind("restartBonus");
  const playTrack = a.playTrack;
  const tracks =
    playTrack && bonuses.length
      ? h(
          "section",
          null,
          head("Track"),
          h(
            "div.track-list",
            { role: "group", "aria-label": "Tracks" },
            ...[0, ...bonuses].map((t) =>
              h(
                `button.track-btn${t === a.track ? ".on" : ""}`,
                {
                  type: "button",
                  onclick: () => playTrack(t),
                  "aria-pressed": String(t === a.track),
                  title: t === a.track ? "Restart this track" : undefined,
                },
                t ? trackName(t) : "Main",
              ),
            ),
          ),
          h(
            "p.style-note",
            null,
            `${bonuses.length > 1 ? "Bonuses are" : "The bonus is"} played in the style you pick.${next ? ` ${next} goes to the next track in game.` : ""}`,
          ),
        )
      : null;
  // (The styles last: the line under them grows with the rule it shows, and nothing under it may move.)
  const timescale = a.practice?.on && a.practice.timescale ? timescaleGroup(a.practice.timescale) : null;
  return h("div.pp-style", null, tracks, timescale, styles);
}

/** Practice timescale (web menu.ts timescaleGroup), in practice mode only; the menu stays up. */
function timescaleGroup(t: { value: number; set: (scale: number) => void }): HTMLElement {
  return h(
    "section",
    null,
    h("header.sec-head", null, h("h3", null, "Timescale")),
    h(
      "div.track-list",
      { role: "group", "aria-label": "Timescale" },
      ...TIMESCALE_STEPS.map((v) =>
        h(
          `button.track-btn${v === t.value ? ".on" : ""}`,
          { type: "button", "aria-pressed": String(v === t.value), onclick: () => t.set(v) },
          timescaleLabel(v),
        ),
      ),
    ),
    h("p.style-note", null, "The game's speed while practice mode is on. !timescale picks any speed from 0.1."),
  );
}

export function pauseScreen(a: PauseActions): HTMLElement {
  const runStyle = styleForTrack(a.style, a.track, a.map);
  const pb = getPB(a.map, runStyle, a.track);
  const tabs: PauseTab[] = [
    "map",
    "board",
    ...(a.replayTab ? (["replays"] as const) : []),
    ...(a.screen ? (["screen"] as const) : []),
    "help",
  ];
  if (!tabs.includes(pauseTab)) pauseTab = "map";
  const labels: Record<PauseTab, string> = {
    map: "This map",
    board: "Leaderboard",
    replays: "Replays",
    screen: "On screen",
    help: "Help",
  };
  const tabIcons: Record<PauseTab, IconName> = {
    map: "diamond",
    board: "board",
    replays: "play",
    screen: "hud",
    help: "help",
  };
  const boardTracks = [...new Set([0, ...(a.bonuses ?? []), ...(a.track ? [a.track] : [])])];
  const tabBar = h(
    "div.pp-tabs",
    { role: "tablist", "aria-label": "Panel" },
    ...tabs.map((t) =>
      h(
        "button.pp-tab",
        {
          type: "button",
          role: "tab",
          id: `pp-tab-${t}`,
          "data-ptab": t,
          "aria-controls": "pause-panel",
          onclick: () => show(t),
        },
        h("span.ri-icon", { "aria-hidden": "true" }, icon(tabIcons[t], { size: "1rem" })),
        labels[t],
      ),
    ),
  );
  tabBar.classList.add("hop-host");
  hopIndicator(tabBar, ".pp-tab", { axis: "x", side: "end", inset: 4, selected: ".on" });
  const panelBody = h("div.pp-body", { id: "pause-panel", role: "tabpanel" });
  scrollCue(panelBody); // Help and On screen run past the panel on most windows, with nothing to say so
  const show = (t: PauseTab, animate = true) => {
    const changed = t !== pauseTab || !panelBody.firstElementChild;
    pauseTab = t;
    for (const b of tabBar.querySelectorAll<HTMLElement>(".pp-tab")) {
      const on = b.dataset.ptab === t;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
    }
    panelBody.setAttribute("aria-labelledby", `pp-tab-${t}`);
    if (!changed) return;
    const content =
      t === "board"
        ? leaderboardPanel(a.map, a.style, { tracks: boardTracks, track: a.track })
        : t === "map"
          ? pauseMap({
              map: a.map,
              style: runStyle,
              track: a.track,
              board: a.map !== TUTORIAL_MAP || a.track > 0,
              next: !a.room,
              onFull: () => show("board"),
              onAllMaps: a.maps,
              onPick: a.pick,
              side: styleColumn(a),
            })
          : t === "replays"
            ? replaysTab(a)
            : t === "screen"
              ? screenTab(a)
              : helpTab(a);
    panelBody.replaceChildren(...(content ? [content] : []));
    if (!animate || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    panelBody.classList.remove("swap");
    void panelBody.offsetWidth;
    panelBody.classList.add("swap");
  };
  const panel = h(
    "section.pause-panel",
    { "aria-label": "Pause menu panel" },
    keepRunBlock(),
    h("header.pp-head", null, tabBar),
    panelBody,
  );

  const homeKey = mainMenuKeys(a.binds);
  const home = railItem("Main menu", a.leave, { hint: keyLabel(homeKey[1] ?? homeKey[0]), icon: "leave" });
  home.classList.add("pause-home");
  const bindHint = (action: string) => {
    const c = a.binds?.[action]?.[0];
    return c ? keyLabel(c) : undefined;
  };
  const practice = a.practice;
  const sep = () => h("div.rail-sep", { role: "separator" });
  const feedback = api.available() ? railItem("Feedback", () => openFeedback(), { icon: "pen" }) : null;
  const inbox = api.available() ? withInboxBadge(railItem("Inbox", () => openInbox(), { icon: "mail" })) : null;
  const rail = h(
    "nav.rail-list",
    { "aria-label": "Pause menu" },
    railItem("Resume", a.resume, { primary: true, hint: "Esc", icon: "play" }),
    railItem("Restart", a.restart, {
      hint: a.restartKey ? keyLabel(a.restartKey) : undefined,
      icon: "restart",
      sub: a.track ? trackName(a.track) : undefined,
    }),
    a.track && a.playTrack
      ? railItem("Main track", () => a.playTrack!(0), { hint: bindHint("restartMain"), icon: "home" })
      : null,
    a.clearStart
      ? railItem("Clear start point", a.clearStart, { hint: bindHint("clearStart"), icon: "restart" })
      : null,
    practice
      ? railItem(practice.on ? "Leave practice" : "Practice", practice.toggle, {
          hint: bindHint("practice"),
          icon: "flag",
          sub: practice.on ? "Back to the start" : "Every run is practice",
        })
      : null,
    practice ? railItem("Checkpoints", practice.checkpoints, { icon: "undo", hint: "!cp" }) : null,
    sep(),
    railItem(a.room ? "Current room" : "Play online", a.servers, {
      icon: "globe",
      sub: api.available() ? undefined : "offline",
    }),
    railItem("Change map", a.maps, { icon: "grid", sub: a.room ? "leaves the server" : undefined }),
    // (Unless the player hid the tutorial: "Change map" still has it at the top, or a search away.)
    tutorialPrompt() && !a.room && a.map !== TUTORIAL_MAP
      ? railItem("Learn to bhop", a.learn, { icon: "spark" })
      : null,
    sep(),
    railItem("Loadout", a.loadout, { icon: "viewmodel" }),
    railItem("Settings", a.settings, { icon: "tune" }),
    railItem(
      "Profile & ranks",
      () =>
        void me().then(
          (u) => (u ? a.profile(u.id) : a.ranks()),
          () => a.ranks(),
        ),
      { icon: "account" },
    ),
    feedback || inbox ? sep() : null,
    feedback || inbox ? h("div.rail-pair", null, feedback, inbox) : null,
    h("div.rail-fill", { "aria-hidden": "true" }),
    lostSlot("pause"),
    h("div.rail-leave", null, home, railItem("Exit game", a.quit, { icon: "power" })),
  );
  arrowNav(rail, "button");
  rail.classList.add("hop-host");
  hopIndicator(rail, ".rail-item", { inset: 6, rest: () => rail.querySelector<HTMLElement>(".rail-item.primary") });

  // Who made it, under its name.
  const author = h("p.pause-by");
  void fetchMapIndex().then((maps) => {
    const by = mapAuthor(maps.find((m) => m.name === a.map));
    if (by) author.prepend(by);
  });
  // The map's heart, on the same line. (Not where there is no answer to press for: offline, the tutorial.)
  void onlineMaps().then((online) => {
    const heart = mapHeartButton(a.map, online);
    if (heart) author.append(heart);
  });
  const meta = h(
    "p.pause-meta",
    null,
    // The style under the map name opens This map: the name is the way in.
    h(
      "button.pause-style",
      { type: "button", title: "Change style", onclick: () => show("map") },
      `${a.track ? trackName(a.track) + " · " : ""}${styleLabel(runStyle)}`,
    ),
    pb ? h("span.pause-pb", null, "PB ", h("b", null, formatTime(pb.time))) : null,
  );
  void mapTier(a.map).then(
    (t) => meta.isConnected && meta.prepend(tierBadge(t)),
    () => {},
  );
  const support = supportLink("pause-support");
  support.onclick = (e) => (e.preventDefault(), a.web("/?support"));
  const left = h(
    "div.pause-rail",
    null,
    h(
      "header.pause-head",
      null,
      h("div.pause-top", null, wordmark("sm")),
      h("h2.pause-map", { title: a.map }, a.map),
      author,
      meta,
    ),
    rail,
    h(
      "footer.pause-foot",
      null,
      accountChip({ quiet: true }),
      versionButton(),
      h("div.pause-links", null, support, discordLink("pause-discord", "Discord", { icon: false })),
      legalLinks(),
    ),
  );
  const screen = h("section.pause", null, left, panel);

  // → from the rail lands on the panel's tabs, ← / → switch tabs (← from the first returns to the rail), ↓ enters it.
  let lastRail: HTMLElement | null = null;
  rail.addEventListener("focusin", (e) => (lastRail = e.target as HTMLElement));
  const focusTab = () => tabBar.querySelector<HTMLElement>(".pp-tab.on")?.focus({ preventScroll: true });
  const focusRail = () =>
    (lastRail?.isConnected ? lastRail : rail.querySelector<HTMLElement>("button:not([disabled])"))?.focus({
      preventScroll: true,
    });
  rail.addEventListener(
    "keydown",
    (e) => e.key === "ArrowRight" && (e.preventDefault(), e.stopPropagation(), focusTab()),
    { capture: true },
  );
  tabBar.addEventListener("keydown", (e) => {
    const i = tabs.indexOf(pauseTab);
    if (e.key === "ArrowDown") {
      const first = panelBody.querySelector<HTMLElement>("button:not([disabled]), [href], input, select");
      if (first) (e.preventDefault(), first.focus());
      return;
    }
    const j =
      e.key === "ArrowRight"
        ? i + 1
        : e.key === "ArrowLeft"
          ? i - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? tabs.length - 1
              : null;
    if (j === null) return;
    e.preventDefault();
    e.stopPropagation();
    if (j < 0) return focusRail();
    show(tabs[Math.min(j, tabs.length - 1)]);
    focusTab();
  });
  // ← from a tab's leftmost control goes back to its tab.
  panelBody.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" || e.defaultPrevented) return;
    const t = e.target as HTMLElement;
    if (t instanceof HTMLInputElement || (t.closest(".style-seg, .lb-tabrow, .track-list") && !isFirstInRow(t))) return;
    e.preventDefault();
    focusTab();
  });
  // Q / E: previous / next tab from anywhere; Backspace (or the Main menu bind) leaves for the main menu. Only while this
  // menu is what's showing: not under a dialog, not in a text box.
  const onKey = (e: KeyboardEvent) => {
    if (!screen.isConnected) return removeEventListener("keydown", onKey);
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.defaultPrevented) return;
    const t = e.target as HTMLElement | null;
    if (
      t instanceof HTMLInputElement ||
      t?.closest?.("textarea, select, [contenteditable]") ||
      document.querySelector("dialog[open]")
    )
      return;
    if (homeKey.includes(e.code)) {
      e.preventDefault();
      a.leave();
      return;
    }
    const k = e.key.toLowerCase();
    if (k !== "q" && k !== "e") return;
    const i = tabs.indexOf(pauseTab);
    show(tabs[(i + (k === "e" ? 1 : -1) + tabs.length) % tabs.length]);
    if ((document.activeElement as HTMLElement)?.closest(".pp-tabs")) focusTab();
  };
  addEventListener("keydown", onKey);
  show(pauseTab, false);
  return screen;
}

/** Leftmost focusable of a horizontal group (← from there leaves the panel). */
function isFirstInRow(t: HTMLElement): boolean {
  const g = t.closest<HTMLElement>(".style-seg, .lb-tabrow, .track-list");
  if (!g) return true;
  const items = [...g.querySelectorAll<HTMLElement>("button:not([disabled])")];
  const left = Math.min(...items.map((x) => x.getBoundingClientRect().left));
  return t.getBoundingClientRect().left <= left + 1;
}
