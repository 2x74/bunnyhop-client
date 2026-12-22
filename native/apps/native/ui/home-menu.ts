// The native title screen: a port of the web's home screen (apps/web/src/ui/home.ts), same markup, order and classes so
// the web's style.css and custom CSS (its data-item hooks) draw it unchanged. The menu column over the map background,
// led by Play online and Play solo; on the right the Daily or six maps to try, who is streaming, the recent world
// records and, when somebody took one of yours, the lost records line. What it shows comes from the web's home-data.ts.
// Differences from the web are only where the native client has its own screen or no web page: Support and the pages
// only the website has open in the browser, the quiet links under the footer carry Replays and Credits, the menu ends
// with Exit game (exit-game.ts), and "Desktop app" is gone (this is it).

import { api, type MapSummary } from "../../web/src/api";
import { getPB, onPBChange } from "../../web/src/pb";
import { clampTier, tierLabel, tierName, tierNum } from "../../web/src/tiers";
import { formatTime } from "../../web/src/timer";
import { accountChip, me, myProfile } from "../../web/src/ui/account";
import { continueMap, dailyToday, suggestedMaps, weeklyGauntlet } from "../../web/src/home-data";
import { RECAP_MIN_RUNS, recapOfferedYear } from "../../web/src/recap";
import { profileNotices } from "../../web/src/ui/unlocks";
import type { StyleId } from "../../web/src/styles";
import { wordmark } from "../../web/src/ui/brand";
import { icon } from "../../web/src/ui/icons";
import { hopIndicator } from "../../web/src/ui/hop";
import { arrowNav, h } from "../../web/src/ui/dom";
import { backgroundPick, featuredArtReady, markFeaturedArtReady } from "../../web/src/ui/featured";
import { fetchMapIndex, onlineMaps, orderOf, prewarmMapRows, tierOf, type MapEntry } from "../../web/src/ui/maps";
import { mapArt, observeThumbs, prefetchThumbs } from "../../web/src/ui/thumbs";
import { recentRecords, recentWrs } from "../../web/src/ui/home-records";
import { liveNow } from "../../web/src/ui/home-live";
import { lostSlot } from "../../web/src/social/lost-records";
import { itemSlug } from "../../web/src/ui/item-slug";
import { easiestFirst } from "../../web/src/map-list";
import { landRows } from "../../web/src/ui/land";
import { onlineSummary } from "../../web/src/ui/servers";
import { openFeedback } from "../../web/src/feedback/state";
import { openInbox, withInboxBadge } from "../../web/src/inbox/state";
import { versionLink } from "../../web/src/ui/changelog";
import { updatePrompt } from "./update-prompt";
import { discordLink } from "../../web/src/ui/community";
import { tutorialOnHome, tutorialSub } from "./tutorial-entry";
import { onAccountChange, ONBOARDED_KEY, openAccount } from "../../web/src/ui/account-state";
import { dailyNow, forgetDaily } from "../../web/src/daily/state";
import { dailyHiddenByCss, dailySeen, homeDaily, homeDailyWait, noteDaily } from "../../web/src/ui/home-daily";
import { onCssStatus } from "../../web/src/custom-css";
import { SUPPORT_ICON } from "../../web/src/ui/support";
import type { DailyView } from "../../web/src/api";

export interface HomeActions {
  /** PBs and WRs on the home screen follow the selected style. */
  style: StyleId;
  play: () => void;
  pick: (map: string) => void;
  settings: () => void;
  loadout: () => void;
  profile: (id: string) => void;
  ranks: () => void;
  stats: () => void;
  /** Server browser, or the current room while in one. */
  servers: () => void;
  learn: () => void;
  replays: () => void;
  credits: () => void;
  /** Exit game: the menu's last entry. */
  quit: () => void;
  /** Play the Daily Challenge's map from its entry, in the day's style (daily-native.ts). */
  playDaily?: (day: string, map: string, style?: string, endsAt?: number) => void;
  /** The gauntlets (ui/gauntlets.ts), on the native menu's own screen. */
  gauntlets?: () => void;
  /** Your year recap (bunnyhop.lol's page: main.ts openRecap). */
  recap?: () => void;
  /** A bunnyhop.lol page the native client has no screen for (opened in the browser). */
  web: (path: string) => void;
  /** The map the background shows (backgroundPick), once known, with your PB's replay there when it has one. */
  background?: (map: string | null, pb?: { runId: string; bytes: Uint8Array } | null) => void;
}

export const LAST_MAP = "bunnyhop:last-map";

/** `primary`: one of the two amber buttons. `lead`: the one the menu opens on (Enter). `slug`: its data-item, when the label isn't it. */
function item(
  label: string,
  sub: string | HTMLElement | null,
  fn: () => void,
  o: { primary?: boolean; lead?: boolean; hint?: string; slug?: string } = {},
): HTMLElement {
  return h(
    `button.menu-btn.home-item${o.primary ? ".primary" : ""}`,
    {
      type: "button",
      onclick: fn,
      "data-autofocus": o.lead ? "" : undefined,
      "data-item": o.slug ?? itemSlug(label),
    },
    h("span.mb-label", null, h("span.mb-title", null, label), sub ? h("small", null, sub) : null),
    o.hint ? h("span.mb-hint", { "aria-hidden": "true" }, o.hint) : null,
  );
}

/** The map the host draws behind the menu, with your PB's replay there when it has one. */
function askBackground(a: HomeActions): void {
  if (!a.background) return;
  void backgroundPick().then(
    (pick) => {
      const pb = pick?.pbReplay ? getPB(pick.map.name, "autohop") : null;
      a.background?.(
        pick?.map.name ?? null,
        pick?.pbReplay
          ? { runId: pb && "runId" in pb && typeof pb.runId === "string" ? pb.runId : "local-pb", bytes: pick.pbReplay }
          : null,
      );
    },
    () => a.background?.(null),
  );
}

/** Maps to try (web home.ts mapsToTry): two columns by three rows, the background's map first (home-data.ts). */
const TILES = 6;
function mapsToTry(a: HomeActions, onFirst: (name: string) => void): HTMLElement {
  const grid = h("div.home-grid", { role: "group", "aria-label": "Maps to try" });
  void (async () => {
    const found = await suggestedMaps(TILES, a.style);
    if (!found) return markFeaturedArtReady();
    onFirst(found.maps[0].entry.name);
    let tiles = found.maps.map((m, i) => mapTile(a, m.entry, m.online, i === 0));
    grid.replaceChildren(...landRows(tiles));
    grid.addEventListener("keydown", (e) => {
      const i = tiles.indexOf(document.activeElement as HTMLElement);
      if (i < 0) return;
      const left = i % 2 === 0;
      const j =
        e.key === "ArrowRight"
          ? left
            ? i + 1
            : null
          : e.key === "ArrowLeft"
            ? left
              ? "menu"
              : i - 1
            : e.key === "ArrowDown"
              ? i + 2
              : e.key === "ArrowUp"
                ? i - 2
                : null;
      if (j === null) return;
      e.preventDefault();
      e.stopPropagation();
      if (j === "menu") document.querySelector<HTMLElement>(".home-menu .home-item.primary")?.focus();
      else tiles[j]?.focus();
    });
    const observe = () =>
      void featuredArtReady(2500).then(() => {
        const go = (n: number) =>
          grid.isConnected ? observeThumbs(grid) : n && requestAnimationFrame(() => go(n - 1));
        go(120);
      });
    observe();
    const later = await found.later;
    if (!grid.isConnected) return;
    const drawn = tiles;
    tiles = later.map((m, i) =>
      drawn[i]?.dataset.name === m.entry.name ? drawn[i] : mapTile(a, m.entry, m.online, false),
    );
    if (tiles.every((t, i) => t === drawn[i]) && tiles.length === drawn.length) return;
    tiles.forEach((t, i) => t !== drawn[i] && (drawn[i] ? drawn[i].replaceWith(t) : grid.append(t)));
    for (const t of drawn.slice(tiles.length)) t.remove();
    observe();
  })().catch(() => markFeaturedArtReady());
  return grid;
}

function mapTile(a: HomeActions, m: MapEntry, o: MapSummary | null, first: boolean): HTMLElement {
  const art = mapArt(m.name, o?.thumbnailUrl ?? m.thumbnail ?? null, {
    className: "home-tile-art",
    eager: first,
    priority: first,
  });
  if (first) {
    art.addEventListener("load", markFeaturedArtReady, { capture: true, once: true });
    art.addEventListener("error", markFeaturedArtReady, { capture: true, once: true });
    if (!art.querySelector("img.full")) markFeaturedArtReady();
  }
  const t = clampTier(tierOf(m, o));
  const personal = h("span");
  const paintPB = () => {
    const pb = getPB(m.name, a.style);
    personal.replaceChildren(...(pb ? [h("small", null, "PB"), h("b", null, formatTime(pb.time))] : []));
    personal.hidden = !pb;
    personal.title = "Your personal best";
  };
  paintPB();
  const tile = h(
    "button.home-tile",
    { type: "button", "data-name": m.name, title: `Play ${m.name}`, onclick: () => a.pick(m.name) },
    art,
    h(
      "span.home-tile-text",
      null,
      h(
        "span.home-tile-name",
        null,
        h("b", null, m.name),
        h(
          `span.home-tile-tier.${t ? `t${t}` : "tx"}`,
          { title: t ? `Tier ${tierNum(t)}, ${tierName(t)}` : "Unrated" },
          tierLabel(t),
        ),
      ),
      h(
        "span.home-tile-times",
        null,
        o?.wr
          ? h(
              "span",
              { title: `World record by ${o.wr.player}` },
              h("small", null, "WR"),
              h("b.wr", null, formatTime(o.wr.time)),
            )
          : null,
        personal,
      ),
    ),
  );
  onPBChange(tile, paintPB);
  return tile;
}

/** The map under Continue and your best time on it, which may come with the account's times after the menu is up. */
function continueSub(c: NonNullable<ReturnType<typeof continueMap>>): HTMLElement {
  const time = h("span");
  const paint = () => {
    const t = c.time();
    time.textContent = t === null ? "" : formatTime(t);
    time.hidden = t === null;
  };
  paint();
  const el = h("span.cont-sub", null, h("b", null, c.map), time);
  onPBChange(el, paint);
  return el;
}

/** The weekly gauntlet (its time left) under Gauntlets; nothing without one. */
function weeklySub(): HTMLElement {
  const el = h("span.cont-sub");
  void weeklyGauntlet().then(
    (w) => w && el.replaceChildren(h("b", null, "Weekly"), h("span", { title: w.title }, `${w.left} left`)),
    () => {},
  );
  return el;
}

type DailyOn = Extract<DailyView, { enabled: true }>;
const playToday = (a: HomeActions, v: DailyOn) =>
  a.playDaily?.(v.today.day, v.today.map.name, v.today.style, v.today.endsAt);

/**
 * "Daily" on the menu, above Gauntlets (web home.ts dailyItem). The native client has no daily screen of its own, so the
 * row plays today's map; the home block beside it shows the board's top three and opens the full board on the website.
 */
function dailyItem(a: HomeActions): HTMLElement {
  const sub = h("span.cont-sub");
  void dailyToday().then(
    (d) => d?.left && sub.replaceChildren(h("b", null, d.map), h("span", null, `${d.left} left`)),
    () => {},
  );
  const el = item("Daily", sub, () => void dailyNow().then((v) => v.enabled && playToday(a, v)));
  el.hidden = !dailySeen();
  void dailyNow().then(
    (v) => (el.hidden = !v.enabled),
    () => (el.hidden = true),
  );
  return el;
}

/**
 * The top of the right side (web home.ts homeTop): the Daily Challenge block while there is one, else the maps to try.
 * Its board link opens the day's page on bunnyhop.lol.
 */
function homeTop(a: HomeActions, onFirst: (name: string) => void): HTMLElement {
  const box = h("div.home-top");
  const grid = () => box.replaceChildren(mapsToTry(a, onFirst));
  if (!api.available() || !a.playDaily || dailyHiddenByCss()) return (grid(), box);
  const actions = {
    play: (day: string, map: string, style?: string) => a.playDaily?.(day, map, style),
    open: (day?: string) => a.web(day ? `/daily/${day}` : "/daily"),
    profile: (id: string) => a.profile(id),
    save: () => openAccount("save"),
  };
  // Play falls back to the map behind the menu, which the maps to try name; with the daily up nothing else does.
  const first = () => void backgroundPick().then((p) => p && onFirst(p.map.name));
  const daily = (v: DailyOn) => box.replaceChildren(homeDaily(v, actions, markFeaturedArtReady));
  if (dailySeen()) {
    box.replaceChildren(homeDailyWait());
    first();
  } else grid();
  void dailyNow().then(
    (v) => {
      noteDaily(v.enabled);
      if (!v.enabled || dailyHiddenByCss()) {
        if (!box.querySelector(".home-grid")) grid();
        return;
      }
      first();
      daily(v);
    },
    () => {
      markFeaturedArtReady();
      if (!box.querySelector(".home-grid")) grid();
    },
  );
  const again = () =>
    void dailyNow().then(
      (v) => v.enabled && box.isConnected && !dailyHiddenByCss() && daily(v),
      () => {},
    );
  // A guest who gets an account from this screen ("Save progress"): their time is on the board now, so ask again.
  onAccountChange(box, () => {
    if (!box.querySelector("#home-daily")) return;
    forgetDaily();
    again();
  });
  // Custom CSS that turns the block off (or back on) after the screen is up.
  onCssStatus(() => {
    if (!box.isConnected) return;
    const off = dailyHiddenByCss();
    if (off && !box.querySelector(".home-grid")) grid();
    else if (!off && box.querySelector(".home-grid")) again();
  });
  return box;
}

/** Profile (card, loadout, runs); a guest without an account yet gets the Loadout. */
function profileItem(a: HomeActions): HTMLElement {
  void myProfile().then(
    (p) => p && profileNotices(p),
    () => {},
  );
  return item(
    "Profile",
    null,
    () =>
      void me().then(
        (u) => (u ? a.profile(u.id) : a.loadout()),
        () => a.loadout(),
      ),
  );
}

/** "2026 recap" under Profile (web home.ts recapItem): only while one is offered and you have the runs for it. */
function recapItem(a: HomeActions): HTMLElement | null {
  const year = recapOfferedYear(Date.now());
  if (year === null || !a.recap) return null;
  const el = item(`${year} recap`, null, a.recap, { slug: "recap" });
  el.hidden = true;
  void myProfile().then(
    (p) => (el.hidden = !p || p.stats.runs < RECAP_MIN_RUNS),
    () => {},
  );
  return el;
}

// The website's tagline says "in your browser"; this is the native game.
const TAGLINE = "Counter-Strike: Source bunnyhop.";

/** The footer's three things people come back for: Support, the Discord and the Inbox, as real buttons. */
function homeActs(a: HomeActions): HTMLElement {
  const inbox = api.available()
    ? withInboxBadge(
        h(
          "button.home-act.act-inbox",
          { type: "button", onclick: () => openInbox() },
          icon("mail", { size: "1.15rem" }),
          h("span.mb-title", null, "Inbox"),
        ),
        "Inbox",
      )
    : null;
  return h(
    "div.home-acts",
    null,
    h("button.home-act.act-support", {
      type: "button",
      onclick: () => a.web("/?support"),
      html: `${SUPPORT_ICON}<span>Support</span>`,
    }),
    discordLink("home-act.act-discord", "Discord"),
    inbox,
  );
}

/** Everything else, as quiet text under them (the web's row; Replays and Credits are the native client's own). */
function homeLinks(a: HomeActions, learnOnMenu: boolean): HTMLElement {
  const link = (label: string, fn: () => void, cls = "") =>
    h(`button.home-link${cls}`, { type: "button", onclick: fn }, label);
  return h(
    "div.home-links",
    null,
    !learnOnMenu ? link("Tutorial", a.learn, ".home-tutorial") : null,
    api.available() ? link("Feedback", () => openFeedback()) : null,
    link("Replays", a.replays),
    // The website's pages open in the browser.
    link("About", () => a.web("/about")),
    link("Privacy", () => a.web("/privacy")),
    link("Terms", () => a.web("/terms")),
    link("Credits", a.credits),
    versionLink(),
  );
}

export function homeScreen(a: HomeActions): HTMLElement {
  const cont = continueMap(a.style);
  const last = cont?.map ?? null;
  const learn = tutorialOnHome(!!localStorage.getItem(ONBOARDED_KEY));
  askBackground(a);
  // Play: with nothing to continue, straight into the first map to try (the one behind the menu); else the map list.
  let plateMap: string | null = null;
  const play = () => (!last && plateMap ? a.pick(plateMap) : a.play());
  const learnSub = tutorialSub();
  // The two ways in, online first: the menu opens on it, so Enter goes there. Without servers there is one, Play.
  const online = api.available();
  const menu = h(
    "nav.menu-list.home-menu",
    { "aria-label": "Main menu" },
    online ? item("Play online", onlineSummary(), a.servers, { primary: true, lead: true, hint: "Enter" }) : null,
    // (data-item stays "play": themes style it.)
    item(online ? "Play solo" : "Play", null, play, {
      primary: true,
      lead: !online,
      hint: online ? undefined : "Enter",
      slug: "play",
    }),
    learn ? item("Learn to bhop", /lessons done|Finished/.test(learnSub) ? learnSub : null, a.learn) : null,
    online && a.playDaily ? dailyItem(a) : null,
    online ? item("Gauntlets", weeklySub(), a.gauntlets ?? (() => a.web("/gauntlets"))) : null,
    cont ? item("Continue", continueSub(cont), () => a.pick(cont.map)) : null,
    online ? profileItem(a) : item("Loadout", null, a.loadout),
    online ? recapItem(a) : null,
    online ? item("Ranks", null, a.ranks) : null,
    item("Stats", null, a.stats),
    item("Settings", null, a.settings),
    item("Exit game", null, a.quit),
  );
  arrowNav(menu, "button");
  menu.classList.add("hop-host");
  hopIndicator(menu, ".home-item", { inset: 4, rest: () => menu.querySelector<HTMLElement>(".home-item.primary") });
  const right = h(
    "aside.home-right",
    null,
    homeTop(a, (n) => (plateMap = n)),
    liveNow({ profile: a.profile }),
    recentRecords({ profile: a.profile }, async () => {
      // Populate the same map-name thumbnail registry the native tiles use before drawing missing pictures.
      const [records] = await Promise.all([recentWrs(), fetchMapIndex()]);
      return records;
    }),
    lostSlot("home"),
  );
  menu.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "ArrowRight" || !(document.activeElement as HTMLElement)?.closest(".home-menu")) return;
      const t = right.querySelector<HTMLElement>(
        ".home-grid button:not([disabled]):not([hidden]), .home-daily button:not([disabled]):not([hidden])",
      );
      if (t) (e.preventDefault(), e.stopPropagation(), t.focus());
    },
    { capture: true },
  );
  void fetchMapIndex().then((maps) =>
    setTimeout(
      () =>
        void onlineMaps().then((online) => {
          const first = [
            ...maps.filter((m) => m.name === last),
            ...[...maps].sort((x, y) => easiestFirst(orderOf(x, online), orderOf(y, online))),
          ];
          prefetchThumbs(first.map((m) => ({ name: m.name, url: online?.get(m.name)?.thumbnailUrl ?? m.thumbnail })));
          prewarmMapRows(maps);
        }),
      1500,
    ),
  );
  return h(
    "section.home",
    null,
    h(
      "div.home-left",
      null,
      h("header.home-brand", null, h("div.brand-row", null, wordmark("xl")), h("p.tagline", null, TAGLINE)),
      menu,
      h(
        "footer.home-foot",
        null,
        updatePrompt(),
        h("div.home-foot-row", null, accountChip({ quiet: true }), homeActs(a)),
        homeLinks(a, learn),
      ),
    ),
    right,
  );
}

/** This small presentation message is separate from persisted gameplay settings. */
export function watchMenuMotion(): void {
  const preference = matchMedia("(prefers-reduced-motion: reduce)");
  const notify = () => {
    const message = { type: "menuAppearance", reducedMotion: preference.matches };
    window.webkit?.messageHandlers?.bunnyhop?.postMessage(JSON.stringify(message));
    window.dispatchEvent(new CustomEvent("bunnyhop:native-message", { detail: message }));
  };
  preference.addEventListener("change", notify);
  notify();
}
