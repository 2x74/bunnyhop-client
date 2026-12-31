// /admin: the moderation panel (admin.html). Plain DOM, no game code. Every request goes to /api/admin/* (apps/api
// src/admin-panel.ts, admin-tools.ts, admin-integrity.ts, admin.ts, feedback.ts), which authorises it: the player's
// session cookie if they are staff (owner, admin or moderator; what each may do: src/moderation/staff.ts, which also
// hides what the API would refuse here), else an ADMIN_TOKEN pasted here (kept in sessionStorage for this tab only,
// sent as a Bearer token). The API answers 404 to everyone else, which is what shows the token form.
//
// A player with the Contributor badge and no staff role gets the same shell with Analytics alone (/admin/me perms).
//
// This file is the shell: the rail of nine sections (Queue, Live, Anticheat, Players, Inbox, Boards, Pulse, Analytics,
// Staff) and Back to game (the desktop client has no address bar), one bar on top with the section's title, its tabs and
// the page's own tools, the router, loading and error states, and the boot (the rail paints at once from the last
// /admin/me in this tab). The views live in their own modules, loaded when first opened (the daily ones just after the
// first page is up). A page opened before paints from its last answers and is checked behind you (core.ts recalling).

import { glyph } from "./glyphs";
import { installPress, hopArc } from "./ui";
import { $, api, avatar, cachedMe, clearKeys, forgetAnswers, h, leftScroll, may, me, moved, NotAdmin, onPlace, recalling, ROLE_WORD, setMe, setRouter, setToken, signedOut, staffShield, toast, token, append, type Me, type View } from "./core";
import { GOTO_KEYS, installPalette } from "./palette";
import type { Permission } from "../moderation/staff";
import { loadMapIndex } from "./art";
import { refreshQueueBadge, setFeedbackBadge, setZonesBadge } from "./badges";
import { closeMenu } from "./menu";
import { showShortcuts } from "./shortcuts";
import { dropKeylessEvents } from "../browser-keys";
import { onLive, startLive } from "./watch";

// ---------------------------------------------------------------------------------------------
// Sections and their tabs

interface Tab {
  /** Route id: #/<id>. */
  id: string;
  label: string;
  /** Needed to open it. */
  perm: Permission;
  /** Also needed for it to show (the route itself stays open on `perm`): the role that works it. */
  rail?: Permission;
}

interface Section {
  id: string;
  label: string;
  key: string;
  glyph: string;
  tabs: Tab[];
}

// Moderators see Queue, Live (rooms, chat), Anticheat (cases), Players (search, names), Inbox (feedback) and Staff
// (the log): what src/moderation/staff.ts lets them act on.
dropKeylessEvents(window); // (autofill in the sign-in field: before anything here listens for keys)

const SECTIONS: Section[] = [
  { id: "queue", label: "Queue", key: "q", glyph: "queue", tabs: [{ id: "queue", label: "Queue", perm: "overview" }] },
  {
    id: "live",
    label: "Live",
    key: "l",
    glyph: "rooms",
    tabs: [
      { id: "rooms", label: "Rooms", perm: "rooms.read" },
      { id: "lobbies", label: "Lobbies", perm: "lobbies.read" },
      { id: "chat", label: "Chat log", perm: "chat.read" },
    ],
  },
  {
    id: "anticheat",
    label: "Anticheat",
    key: "a",
    glyph: "suspicious",
    tabs: [
      { id: "acboard", label: "Board", perm: "integrity.read" },
      { id: "suspicious", label: "Cases", perm: "integrity.read" },
      { id: "runs", label: "Runs", perm: "runs.read", rail: "runs.manage" },
      { id: "signals", label: "Signals", perm: "integrity.read", rail: "integrity.ban" },
    ],
  },
  {
    id: "players",
    label: "Players",
    key: "p",
    glyph: "players",
    tabs: [
      { id: "players", label: "Search", perm: "players.read" },
      { id: "names", label: "Names", perm: "names.read" },
      { id: "network", label: "Networks", perm: "players.network" },
    ],
  },
  {
    id: "inbox",
    label: "Inbox",
    key: "i",
    glyph: "feedback",
    tabs: [
      { id: "fbboard", label: "Board", perm: "feedback.read" },
      { id: "feedback", label: "Feedback", perm: "feedback.read" },
      { id: "announce", label: "Announcements", perm: "announce" },
    ],
  },
  {
    id: "boards",
    label: "Boards",
    key: "b",
    glyph: "records",
    tabs: [
      { id: "records", label: "Records", perm: "discord" },
      { id: "maps", label: "Maps and tiers", perm: "maps.read" },
      // (The API's /admin/gauntlets is admins and the owner, like maps.read.)
      { id: "gauntlets", label: "Gauntlets", perm: "maps.read" },
      // The Daily Challenge's schedule and pool (the API's /admin/daily is admins and the owner too).
      { id: "daily", label: "Daily", perm: "maps.read" },
      { id: "mappers", label: "Mappers", perm: "player.marks" },
      // Stage zones Contributors sent with !zones (apps/api src/zone-proposals.ts).
      { id: "zones", label: "Stage zones", perm: "zones.review" },
      { id: "supporters", label: "Supporters and badges", perm: "player.supporter" },
    ],
  },
  { id: "pulse", label: "Pulse", key: "u", glyph: "activity", tabs: [{ id: "overview", label: "Pulse", perm: "overview", rail: "runs.manage" }] },
  {
    id: "analytics",
    label: "Analytics",
    key: "n",
    glyph: "analytics",
    tabs: [
      { id: "analytics", label: "Retention", perm: "analytics.read" },
      { id: "anclients", label: "Clients and hardware", perm: "analytics.read" },
      { id: "anquery", label: "Query", perm: "analytics.read" },
    ],
  },
  {
    id: "staff",
    label: "Staff",
    key: "s",
    glyph: "staff",
    tabs: [
      { id: "admins", label: "Team", perm: "staff.read" },
      { id: "log", label: "Moderation log", perm: "log.read" },
    ],
  },
];

const queue = () => import("./queue");
const live = () => import("./live");
const cases = () => import("./cases");
const board = () => import("./board");
const runs = () => import("./runs");
const players = () => import("./players");
const inbox = () => import("./inbox");
const boards = () => import("./boards");
const analytics = () => import("./analytics");
const staffPages = () => import("./staff");
const page =
  <M,>(load: () => Promise<M>, pick: (m: M) => View): View =>
  async (...a) =>
    pick(await load())(...a);

const VIEWS: Record<string, View> = {
  queue: page(queue, (m) => m.queueView),
  rooms: page(live, (m) => m.roomsView),
  lobbies: page(live, (m) => m.lobbiesView),
  chat: page(live, (m) => m.chatView),
  acboard: page(board, (m) => m.acBoardView),
  suspicious: page(cases, (m) => m.casesView),
  runs: page(runs, (m) => m.runsView),
  signals: page(runs, (m) => m.signalsView),
  players: page(players, (m) => m.playersView),
  player: page(players, (m) => m.playerView),
  names: page(players, (m) => m.namesView),
  network: page(players, (m) => m.networkView),
  fbboard: page(board, (m) => m.reportBoardView),
  feedback: page(inbox, (m) => m.feedbackView),
  announce: page(inbox, (m) => m.announceView),
  records: page(boards, (m) => m.recordsView2),
  maps: page(boards, (m) => m.mapsView),
  gauntlets: page(() => import("./gauntlets"), (m) => m.gauntletsView),
  daily: page(() => import("./daily"), (m) => m.dailyView),
  mappers: page(() => import("./mappers"), (m) => m.mappersView),
  zones: page(() => import("./zones"), (m) => m.zonesView),
  supporters: page(boards, (m) => m.supportersView),
  overview: page(() => import("./pulse"), (m) => m.pulseView),
  analytics: page(analytics, (m) => m.retentionView),
  anclients: page(analytics, (m) => m.clientsView),
  anquery: page(analytics, (m) => m.queryView),
  admins: page(staffPages, (m) => m.teamView),
  log: page(staffPages, (m) => m.logView),
};
/** Pages that keep themselves fresh (they show what is kept, then patch): the shell leaves their answers alone. */
const FRESH_THEMSELVES = new Set(["queue", "suspicious", "feedback", "rooms", "lobbies", "acboard", "fbboard"]);
/** The code behind a section, asked for when the pointer or the focus is on its link. */
const CODE: Record<string, () => Promise<unknown>> = { queue, live, anticheat: cases, players, inbox, boards, pulse: () => import("./pulse"), analytics, staff: staffPages };

// The player drawer and the thread pane come in right behind the first page.
let drawer: typeof import("./drawer") | null = null;
let peek: typeof import("./peek") | null = null;

/** The tab a route belongs to (a player page is the Players section's; a ticket is the Feedback tab's). */
const tabOf = (view: string) => (view === "player" ? "players" : view);
const sectionOf = (view: string) => SECTIONS.find((s) => s.tabs.some((t) => t.id === tabOf(view))) ?? SECTIONS[0];
const canOpen = (view: string) => {
  const t = SECTIONS.flatMap((s) => s.tabs).find((x) => x.id === tabOf(view));
  return !t || may(t.perm);
};
const inRail = (t: Tab) => may(t.perm) && (!t.rail || may(t.rail));
const railTabs = (s: Section) => s.tabs.filter(inRail);
const homeOf = (s: Section) => {
  const t = railTabs(s)[0];
  return t ? `#/${t.id}` : null;
};
/** Where the panel opens: the Queue, or for a Contributor without a staff role the one section they have. */
const firstHome = () => SECTIONS.map(homeOf).find((h) => h) ?? "#/queue";

// ---------------------------------------------------------------------------------------------
// The rail

let cleanup: (() => void) | void;
let palette: ReturnType<typeof installPalette> | null = null;
/** The page's own title; the tab shows "(n) " before it while n things wait on staff (watch.ts). */
let baseTitle = document.title;
let waitingCount = 0;
/** start() runs again after a pasted token: the live listener is wired once. */
let liveWired = false;
const paintTitle = () => (document.title = `${waitingCount ? `(${waitingCount > 99 ? "99+" : waitingCount}) ` : ""}${baseTitle}`);

/** Slides the rail's raised marker to the active section (on a phone: under it, in the strip). */
function moveIndicator(animate: boolean): void {
  const tabs = $("tabs");
  const ind = tabs.querySelector<HTMLElement>(".nav-ind");
  const on = tabs.querySelector<HTMLElement>("a.on");
  if (!ind) return;
  if (!on) return void (ind.style.opacity = "0");
  if (!animate || !ind.style.opacity || ind.style.opacity === "0") ind.classList.add("snap");
  const r = on.getBoundingClientRect();
  const p = tabs.getBoundingClientRect();
  ind.style.opacity = "1";
  ind.style.transform = `translate(${r.left - p.left + tabs.scrollLeft}px, ${r.top - p.top + tabs.scrollTop}px)`;
  ind.style.width = `${r.width}px`;
  ind.style.height = `${r.height}px`;
  if (ind.classList.contains("snap")) requestAnimationFrame(() => requestAnimationFrame(() => ind.classList.remove("snap")));
  if (matchMedia("(max-width: 56rem)").matches) on.scrollIntoView({ block: "nearest", inline: "nearest", behavior: animate ? "smooth" : "auto" });
}

function paintRail(m: Me): void {
  const who = $("who");
  const name = m.token ? "Admin token" : m.name;
  const word = m.role ? ROLE_WORD[m.role] : m.contributor ? "Contributor" : "Signed in";
  document.body.dataset.role = m.token ? "" : (m.role ?? "");
  document.querySelector(".rail .rail-role")?.remove();
  if (!m.token && m.role) document.querySelector(".rail .wordmark")?.after(h("div", { class: "rail-role" }, staffShield(m.role), word));
  who.replaceChildren();
  append(who, [
    avatar({ name, avatar: m.token ? null : m.avatar }),
    h("span", { class: "who-name" }, h("b", null, name), h("span", { class: "who-sub" }, m.token ? "this tab only" : word)),
    m.token ? h("button", { class: "small ghost", onclick: () => (setToken(null), setMe(null), location.reload()) }, "Forget") : null,
  ]);
  // Back to the game: the desktop client has no address bar, and the wordmark doesn't read as a way out.
  if (!document.querySelector(".rail .back-game")) who.before(h("a", { class: "back-game", href: "/" }, glyph("back"), "Back to game"));
  // The staff handbook (/docs, apps/api/src/docs.ts): opens in its own tab, beside the panel.
  document.querySelector(".rail .handbook-link")?.remove();
  if (!m.token && may("docs.read")) $("who").parentElement!.querySelector(".back-game")?.before(h("a", { class: "back-game handbook-link", href: "/docs/", target: "_blank", rel: "noopener" }, glyph("handbook"), "Handbook"));
  const tabs = $("tabs");
  tabs.hidden = false;
  const links = SECTIONS.filter((s) => railTabs(s).length).map((s) =>
    h(
      "a",
      { href: homeOf(s)!, "data-section": s.id, class: "nav-link" },
      glyph(s.glyph),
      h("span", { class: "nav-text" }, s.label),
      s.id === "queue" ? h("span", { class: "tab-badge", id: "queue-badge", hidden: true }) : null,
      s.id === "inbox" ? h("span", { class: "tab-badge", id: "fb-badge", hidden: true }) : null,
      s.id === "boards" ? h("span", { class: "tab-badge", id: "zones-badge", hidden: true }) : null,
      h("kbd", { class: "nav-key", "aria-hidden": "true" }, s.key),
    ),
  );
  // One raised marker for the rail that slides to the active section.
  tabs.replaceChildren(h("span", { class: "nav-ind", "aria-hidden": "true" }), ...links);
  const sb = $("search-btn");
  sb.replaceChildren(glyph("search"), h("span", null, "Search"), h("kbd", null, "/"));
  sb.hidden = !may("overview");
  sb.onclick = () => palette?.open();
}

// ---------------------------------------------------------------------------------------------
// Loading: a page shaped like the one that is coming (title, tabs, rows), still (no shimmer), with the hop arc drawing
// in it until the view arrives.

function skeleton(view: string, detail: boolean): HTMLElement {
  const i = (cls: string) => h("i", { class: cls });
  const rows = (k: number) => Array.from({ length: k }, () => h("div", { class: "sk-row" }, i("w1"), i("w2"), i("w3"), i("w4")));
  const kind = detail ? "detail" : view === "overview" || view === "analytics" || view === "anclients" ? "overview" : view === "suspicious" || view === "queue" || view === "feedback" ? "split" : view === "acboard" || view === "fbboard" ? "board" : "table";
  return h(
    "div",
    { class: `skel-page sk-${kind}`, "aria-label": "Loading", role: "status" },
    h("div", { class: "sk-load" }, hopArc({ loop: true, size: 96 })),
    kind === "overview"
      ? [h("div", { class: "sk-figs" }, i("sk-fig"), i("sk-fig"), i("sk-fig"), i("sk-fig")), i("sk-chart")]
      : kind === "detail"
        ? [h("div", { class: "sk-figs" }, i("sk-fig"), i("sk-fig"), i("sk-fig")), h("div", { class: "sk-split" }, h("div", null, i("sk-block"), ...rows(4)), h("div", null, i("sk-block sm"), ...rows(3)))]
        : kind === "board"
          ? [h("div", { class: "sk-board" }, ...Array.from({ length: 4 }, (_, c) => h("div", null, i("sk-col"), ...Array.from({ length: 3 - (c % 2) }, () => i("sk-card")))))]
        : kind === "split"
          ? [h("div", { class: "sk-split rev" }, h("div", null, ...rows(8)), h("div", null, i("sk-block"), i("sk-block sm")))]
          : [i("sk-filters"), ...rows(9)],
  );
}

// ---------------------------------------------------------------------------------------------
// Auth

/** A request answered "not staff": the sign-in page only once /admin/me agrees (core.ts signedOut). */
async function lostAuth(): Promise<void> {
  if (await signedOut()) showAuthPage();
  else toast("That didn't load. You're still signed in: try it again.", true);
}

function showAuthPage(error?: string, retry?: () => void): void {
  // A view still loading from before (the optimistic first route) must not paint over this.
  routeSeq++;
  cleanup?.();
  cleanup = undefined;
  setMe(null);
  forgetAnswers();
  $("tabs").hidden = true;
  $("search-btn").hidden = true;
  $("who").replaceChildren();
  document.querySelector(".rail .rail-role")?.remove();
  const input = h("input", { type: "password", placeholder: "ADMIN_TOKEN", autocomplete: "off", required: true });
  const mark = document.querySelector(".rail .wordmark")?.cloneNode(true) ?? null;
  $("app").replaceChildren(
    h(
      "section",
      { class: "auth" },
      mark,
      h("h1", null, "Staff only"),
      h("p", null, "Sign in on ", h("a", { href: "/" }, "bunnyhop.lol"), " with a staff account and reload, or paste the admin token."),
      error ? h("p", { class: "err" }, error) : null,
      retry ? h("button", { type: "button", class: "primary", onclick: retry }, "Try again") : null,
      h(
        "form",
        {
          onsubmit: (e: Event) => {
            e.preventDefault();
            setToken(input.value.trim());
            void start();
          },
        },
        input,
        h("button", { type: "submit", class: "primary" }, "Use token"),
      ),
      h("p", { class: "faint small" }, "The token stays in this tab and goes to /api/admin as a Bearer token."),
    ),
  );
  input.focus();
}

// ---------------------------------------------------------------------------------------------
// Boot

function install(): void {
  if (palette) return;
  palette = installPalette({
    tabs: () =>
      SECTIONS.flatMap((s) => {
        const tabs = railTabs(s);
        if (!tabs.length) return [];
        return [
          { id: s.id, label: s.label, icon: s.glyph, href: homeOf(s)!, key: s.key },
          ...(tabs.length > 1 ? tabs.map((t) => ({ id: t.id, label: `${s.label}: ${t.label}`, icon: s.glyph, href: `#/${t.id}` })) : []),
        ];
      }),
    api,
    base: (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, "") || "/api",
    canOpen,
    goto: (key) => {
      const s = SECTIONS.find((x) => x.key === key);
      return s && GOTO_KEYS.includes(key) ? homeOf(s) : null;
    },
    help: showShortcuts,
    openPlayer: (id) => (drawer ? void drawer.openDrawer(id, document.querySelector<HTMLElement>(`a.pl[data-player="${CSS.escape(id)}"]`)) : void (location.hash = `#/player/${encodeURIComponent(id)}`)),
  });
  installPress();
  void import("./drawer").then((m) => ((drawer = m), m.installDrawer()));
  $("tabs").addEventListener("pointerover", ahead);
  $("tabs").addEventListener("focusin", ahead);
  void loadMapIndex();
  // Rows that open something (tr.go[data-href]): a click anywhere on the row that isn't on a control or a link.
  document.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const row = t.closest("tr.go, .row-go") as HTMLElement | null;
    if (!row || t.closest("a, button, input, select, textarea, summary, label, .id") || getSelection()?.toString()) return;
    const href = row.dataset.href;
    if (href) location.hash = href;
  });
  // The rail's layout can shift under the marker (fonts, a badge, a resize): it follows without sliding.
  new ResizeObserver(() => moveIndicator(false)).observe($("tabs"));
  window.addEventListener("hashchange", () => void route());
}

const ahead = (e: Event) => {
  const id = (e.target as Element).closest<HTMLElement>("a.nav-link")?.dataset.section;
  if (id) void CODE[id]?.().catch(() => undefined);
};

/** The daily pages' code, one at a time, once nothing else is going on. */
function warm(): void {
  const list = [queue, cases, inbox, board, players, live].filter((_, i) => may(i === 1 || i === 3 ? "integrity.read" : i === 2 ? "feedback.read" : "overview"));
  const idle = (fn: () => void) => ("requestIdleCallback" in window ? requestIdleCallback(fn, { timeout: 4000 }) : setTimeout(fn, 800));
  const next = () => {
    const load = list.shift();
    if (load) void load().then(() => idle(next), () => undefined);
  };
  idle(next);
  void import("./peek").then((m) => (peek = m), () => undefined);
}

async function start(): Promise<void> {
  install();
  // Paint the rail and the route's skeleton at once from the last answer in this tab, and start loading the view with it
  // (one wave, not two: the view's requests go out beside /admin/me, which confirms who this is).
  const cached = token() || cachedMe() ? cachedMe() : null;
  let first: Promise<void> | null = null;
  if (cached) {
    setMe(cached);
    paintRail(cached);
    if (!location.hash) history.replaceState(null, "", firstHome());
    first = route();
  }
  let fresh: Me;
  try {
    fresh = await api<Me>("/admin/me");
  } catch (e) {
    if (e instanceof NotAdmin) {
      const hadToken = !!token();
      if (hadToken) setToken(null);
      return showAuthPage(hadToken ? "That token wasn't accepted." : undefined);
    }
    // The API failed (a D1 stall, offline): that says nothing about who this is. Keep the session and the token; with
    // the last answer in this tab the panel stays up and its views show their own errors.
    if (!cached) return showAuthPage(`Couldn't reach the API: ${(e as Error).message}`, () => void start());
    toast(`Couldn't reach the API: ${(e as Error).message}`, true);
    fresh = cached;
  }
  const same = cached && cached.id === fresh.id && cached.role === fresh.role && (cached.perms ?? []).join() === (fresh.perms ?? []).join();
  setMe(fresh);
  if (!same) paintRail(fresh);
  // Badges and the tab title follow the live stamp (watch.ts: every 15 s while the tab is visible). The Queue's own
  // number is its list's (the Queue view sets it); elsewhere it is read once the view is up, then on live changes.
  if (!liveWired) onLive((s, changed, initial) => {
    const fb = s.waiting.feedback;
    if (fb) setFeedbackBadge(fb.waiting);
    setZonesBadge(s.waiting.zones ?? 0);
    waitingCount = (fb?.waiting ?? 0) + (s.waiting.flags ?? 0) + (s.waiting.zones ?? 0);
    paintTitle();
    if (!initial && changed.has("waiting") && !location.hash.startsWith("#/queue")) void refreshQueueBadge();
  });
  liveWired = true;
  if (!location.hash) history.replaceState(null, "", firstHome());
  // The view's requests go out first; the live beat right behind them. (A Contributor has no queue or live beat.)
  const shown = !same || !first ? route() : first;
  const staff = may("overview");
  if (staff) startLive();
  await shown;
  warm();
  if (staff && !location.hash.startsWith("#/queue")) setTimeout(() => void refreshQueueBadge(true), 1500);
}

/** The rail and the tab strip for the current hash (before the view loads). */
function markRoute(): { view: string; rest: string[]; qs: string } {
  const [path, qs] = location.hash.replace(/^#\/?/, "").split("?");
  const [name, ...rest] = path.split("/").map(decodeURIComponent);
  const view = VIEWS[name] ? name : firstHome().slice(2);
  const sec = sectionOf(view);
  for (const a of $("tabs").querySelectorAll<HTMLAnchorElement>("a.nav-link")) {
    const on = a.dataset.section === sec.id;
    a.classList.toggle("on", on);
    if (on) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  moveIndicator(true);
  return { view, rest, qs: qs ?? "" };
}

/**
 * The bar on top: the section's title, its tabs, and the page's own line (its count and its tools: the .view-bar the view
 * made, moved up here so the list starts right under it). Detail pages bring their own heading.
 */
function pageHead(view: string, detail: boolean, body?: HTMLElement): HTMLElement | null {
  if (detail) return null;
  const sec = sectionOf(view);
  const tabs = railTabs(sec);
  const strip =
    tabs.length > 1 || (tabs.length === 1 && tabs[0].id !== view && !tabs.some((t) => t.id === tabOf(view)))
      ? h(
          "nav",
          { class: "subtabs", "aria-label": `${sec.label} tabs` },
          tabs.map((t) => h("a", { href: `#/${t.id}`, class: `subtab${t.id === tabOf(view) ? " on" : ""}`, "aria-current": t.id === tabOf(view) ? "page" : undefined }, t.label)),
        )
      : null;
  return h("header", { class: "page-head" }, h("h1", null, sec.label), strip, body?.querySelector<HTMLElement>(":scope > .view-bar") ?? null);
}

let routeSeq = 0;
/** Where a list was when one of its items was opened, so Back lands on the same rows. */
let leftAt: { hash: string; y: number } | null = null;
let shownHash = "";

/** Back to where the list was. A list that is still drawing is too short for it: again as it grows, until you scroll. */
function scrollBack(y: number): void {
  scrollTo(0, y);
  if (scrollY >= y - 2) return;
  const grow = new ResizeObserver(() => (scrollTo(0, y), scrollY >= y - 2 && stop()));
  const stop = () => {
    grow.disconnect();
    clearTimeout(end);
    for (const t of ["wheel", "touchstart", "keydown"]) removeEventListener(t, stop);
  };
  const end = window.setTimeout(stop, 3000);
  for (const t of ["wheel", "touchstart", "keydown"]) addEventListener(t, stop, { passive: true });
  grow.observe($("app"));
}

async function route(): Promise<void> {
  if (!me) return;
  const my = ++routeSeq;
  const root = $("app");
  cleanup?.();
  cleanup = undefined;
  clearKeys();
  drawer?.closeDrawer();
  peek?.closePeek();
  closeMenu();
  const { view, rest, qs } = markRoute();
  const detail = view === "player" || (view === "feedback" && rest.length > 0);
  if (detail && root.dataset.detail !== "1" && shownHash) leftAt = { hash: shownHash, y: scrollY };
  const back = !detail && root.dataset.detail === "1" && leftAt?.hash === location.hash ? leftAt.y : leftScroll(location.hash);
  const again = shownHash === location.hash;
  shownHash = location.hash;
  if (!canOpen(view)) {
    root.replaceChildren(pageHead(view, false) ?? h("span"), h("section", { class: "state" }, h("h2", null, "Not for your role"), h("p", null, "Your role can't open this section.")));
    return;
  }
  // Loading: what was there stays, dimmed, for a moment (most pages answer from memory within it); then, coming from
  // another section, a page shaped like the one that is coming.
  const sameSection = root.dataset.section === sectionOf(view).id && !detail && root.dataset.detail !== "1";
  const body = h("div", { class: "view", id: "view" });
  const wait = () => root.replaceChildren(...[pageHead(view, detail), skeleton(view, detail)].filter((x): x is HTMLElement => !!x));
  let late = 0;
  if (root.querySelector(":scope > .view")) {
    root.classList.add("busy");
    root.querySelector(":scope > .page-head")?.replaceWith(pageHead(view, detail) ?? h("span"));
    if (!sameSection) late = window.setTimeout(() => my === routeSeq && (root.classList.remove("busy"), wait()), 120);
  } else wait();
  root.dataset.section = sectionOf(view).id;
  root.dataset.detail = detail ? "1" : "";
  baseTitle = `${detail ? (view === "player" ? "Player" : "Ticket") : sectionOf(view).label} · bunnyhop.lol admin`;
  paintTitle();
  root.classList.remove("enter", "quiet");
  try {
    const open = () => VIEWS[view](body, new URLSearchParams(qs), rest);
    const { result, used } = FRESH_THEMSELVES.has(view) ? { result: await open(), used: null } : await recalling(open);
    clearTimeout(late);
    if (my !== routeSeq) return void (typeof result === "function" && result());
    cleanup = result;
    root.replaceChildren(...[pageHead(view, detail, body), body].filter((x): x is HTMLElement => !!x));
    if (!again) root.classList.add("enter");
    if (back !== null) scrollBack(back);
    else if (!again) scrollTo(0, 0);
    if (used?.size) void freshen(my, view, detail, body, used);
  } catch (e) {
    clearTimeout(late);
    if (my !== routeSeq) return;
    if (e instanceof NotAdmin && (await signedOut())) return my === routeSeq ? showAuthPage() : undefined;
    if (my !== routeSeq) return;
    const label = detail ? "this page" : (SECTIONS.flatMap((s) => s.tabs).find((t) => t.id === tabOf(view))?.label ?? "this");
    root.replaceChildren(
      ...[
        pageHead(view, detail),
        h(
          "section",
          { class: "state error" },
          h("h2", null, `${label.replace(/^./, (c) => c.toUpperCase())} didn't load`),
          h("p", null, "The server said:"),
          h("pre", { class: "err-raw" }, (e as Error).message),
          h("button", { class: "primary", onclick: () => void route() }, glyph("refresh"), "Try again"),
        ),
      ].filter((x): x is HTMLElement => !!x),
    );
  } finally {
    if (my === routeSeq) root.classList.remove("busy");
  }
}

/**
 * The page was put together from kept answers: ask the server, and when something moved put a new page in its place,
 * where it was scrolled. Someone already typing, choosing or acting on it is left alone and offered the new one.
 */
async function freshen(my: number, view: string, detail: boolean, body: HTMLElement, used: Map<string, string>): Promise<void> {
  let touched = false;
  const touch = () => (touched = true);
  for (const t of ["pointerdown", "keydown", "input"]) body.addEventListener(t, touch, { capture: true, once: true });
  try {
    if (!(await moved(used)) || my !== routeSeq) return;
    const root = $("app");
    if (touched || document.querySelector("dialog[open], .menu")) {
      const btn = h("button", { type: "button", class: "small newer", onclick: () => void route() }, glyph("refresh"), "Newer data");
      return void (root.querySelector(":scope > .page-head, :scope > .view > :is(.page-head, .head), .wb-head") ?? body).append(btn);
    }
    const next = h("div", { class: "view", id: "view" });
    const old = cleanup;
    const [, qs] = location.hash.split("?");
    const rest = location.hash.replace(/^#\/?/, "").split("?")[0].split("/").slice(1).map(decodeURIComponent);
    const { result } = await recalling(() => VIEWS[view](next, new URLSearchParams(qs ?? ""), rest));
    if (my !== routeSeq) return void (typeof result === "function" && result());
    old?.();
    cleanup = result;
    const y = scrollY;
    root.classList.remove("enter");
    root.classList.add("quiet");
    root.replaceChildren(...[pageHead(view, detail, next), next].filter((x): x is HTMLElement => !!x));
    scrollTo(0, y);
  } catch (e) {
    if (e instanceof NotAdmin && my === routeSeq) return void lostAuth();
    /* what is on screen stays; the page's own polling or the next visit asks again */
  }
}

setRouter(() => void route(), () => void lostAuth());
onPlace(() => (shownHash = location.hash));
void start();
