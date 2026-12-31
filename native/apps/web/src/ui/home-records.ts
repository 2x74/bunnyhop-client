// Recent world records on the home screen (ui/home.ts, right side above the maps to try): the newest WRs that still
// stand, every style (GET /records/wrs, apps/api/src/recent-wrs.ts). A row: the map's picture, name and tier, the style
// and the time, then the holder (avatar and name, with the hover card the boards use) and how long ago. The picture and
// map open the run in the replay viewer; the holder opens their profile.
//
// Its second view is the runs most liked this week (apps/api/src/most-liked.ts, in the same answer): two words at the right of
// the heading switch between them, and the choice is kept. Same rows, with the run's heart (ui/like.ts) at their end. The words
// are only there while the week has as many runs as the list has rows, so the list is the same height in both.
//
// Custom CSS (the /custom-css guide promises these): #home-records, its rows' [data-part="run"], [data-part="player"] and
// [data-part="like"], data-view ("newest" or "liked") on it, the two words' [data-part="view"],
// and --home-records: none on :root, which hides the list (the maps to try get their six tiles back, and the list isn't
// asked for while it's hidden).
//
// The list is one saved answer on the server, so the client asks once a minute at most, however often the home screen
// is rebuilt. While it loads, rows of empty pictures hold its place; with nothing to show it says so. Offline (no API)
// or when the request fails, there is no list at all.

import { api, lastKnownMe, type WeekRun, type RecentWr } from "../api";
import { onCssStatus } from "../custom-css";
import { styleLabel } from "../styles";
import { clampTier, tierLabel, tierName, tierNum } from "../tiers";
import { formatTime } from "../timer";
import { openReplayViewer } from "../viewer/request";
import { pictureOf, avatarImg } from "./avatar";
import { decorated } from "./avatar-deco";
import { hueOf, relDate, fullDate } from "./board-pager";
import { h } from "./dom";
import { hoverCardFor } from "./hover-card";
import { likeButton } from "./like";
import { nameAttrs, nameMarks } from "./marks";
import { medalMark } from "./medal";
import { mapArt, observeThumbs } from "./thumbs";
import { trackName } from "../zones";
import "./style-picker.css"; // the words

/** Rows asked for; the CSS shows fewer on short windows (style.css .home-recs). */
export const RECORD_ROWS = 6;
const TTL_MS = 60_000;
/** Both views. `at`: when the server counted them; `liked`: absent from an older API. */
export interface HomeLists { at: number; records: RecentWr[]; liked?: WeekRun[] }
let cached: { at: number; list: Promise<HomeLists> } | null = null;

/** The lists, shared for TTL_MS (a failed answer isn't kept). */
export function recentWrs(): Promise<HomeLists> {
  const now = Date.now();
  if (cached && now - cached.at < TTL_MS) return cached.list;
  const list = api.recentWrs(RECORD_ROWS, true);
  const entry = { at: now, list };
  cached = entry;
  list.catch(() => cached === entry && (cached = null));
  return list;
}
/** Tests: forget the shared answer. */
export const forgetRecentWrs = () => void (cached = null);

export type RecordsView = "newest" | "liked";
const VIEWS: { id: RecordsView; word: string; head: string }[] = [
  { id: "newest", word: "Newest", head: "Recent world records" },
  { id: "liked", word: "Most liked", head: "Most liked this week" },
];
const VIEW_KEY = "bunnyhop:home-records";
const savedView = (): RecordsView => {
  try {
    return localStorage.getItem(VIEW_KEY) === "liked" ? "liked" : "newest";
  } catch {
    return "newest";
  }
};

export interface RecordsActions {
  /** Open a player's profile (menu.ts openProfile). */
  profile: (id: string) => void;
  /** Watch a run (default: the replay viewer). */
  watch?: (r: RecentWr) => void;
}

const watchRun = (r: RecentWr) => openReplayViewer({ runId: r.runId, name: "week" in r ? r.player.name : `WR · ${r.player.name}` });

/** One record: the run (picture, map, style, time) and the holder (avatar, name, when). `liked`: a run of the week's, with its heart. */
export function recordRow(r: RecentWr, a: RecordsActions, now = Date.now(), liked?: { run: WeekRun; at: number }): HTMLElement {
  const t = clampTier(r.tier);
  const bonus = liked?.run.track ? trackName(liked.run.track) : null;
  const style = bonus ? `${styleLabel(r.style)}, ${bonus}` : styleLabel(r.style);
  const watch = () => (a.watch ?? watchRun)(r);
  const run = h(
    "button.home-rec-run",
    { type: "button", "data-part": "run", title: liked ? `Watch ${r.player.name}'s run on ${r.map}` : `Watch the ${style} world record on ${r.map}`, onclick: watch },
    mapArt(r.map, r.thumbnailUrl, { className: "home-rec-art" }),
    h(
      "span.home-rec-text",
      null,
      h("span.home-rec-map", null, h("b", null, r.map), h(`span.home-tile-tier.${t ? `t${t}` : "tx"}`, { title: t ? `Tier ${tierNum(t)}, ${tierName(t)}` : "Unrated" }, tierLabel(t))),
      h("span.home-rec-time", null, h("small", null, style), h("b.wr", { title: `${r.ticks.toLocaleString("en-US")} ticks` }, medalMark(r.medal, { crown: !liked || liked.run.rank === 1 }), formatTime(r.time))),
    ),
  );
  const p = r.player;
  const letter = () => h("span.home-rec-av.rb-av", { "aria-hidden": "true", style: `--hue:${hueOf(p.id)}` }, (p.name.trim()[0] ?? "?").toUpperCase());
  const pic = pictureOf(p);
  const href = `/u/${encodeURIComponent(p.id)}`;
  const who = h(
    "a.home-rec-who",
    {
      href,
      "data-part": "player",
      title: `${p.name}'s profile`,
      onclick: (ev: Event) => {
        const e = ev as MouseEvent;
        // A real link: middle-click / Ctrl-click open it in a new tab; a plain click opens it in place.
        if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        a.profile(p.id);
      },
    },
    hoverCardFor(decorated(pic ? avatarImg(pic, { cls: "home-rec-av", px: 28, letter }) : letter(), p), p),
    h(
      "span.home-rec-whotext",
      null,
      h("span.home-rec-name", null, h("b", nameAttrs(p), p.name), nameMarks(p)),
      h("small", { title: fullDate(r.date) }, relDate(r.date, now)),
    ),
  );
  if (!liked) return h("li.home-rec", { "data-run": r.runId }, run, who);
  const { likes } = liked.run;
  return h("li.home-rec", { "data-run": r.runId }, run, who, likeButton(r.runId, { likes, asOf: liked.at, own: p.id === lastKnownMe()?.id, name: p.name }));
}

/** Rows of empty pictures while the list loads (the list's own height, so nothing moves when it lands). */
function placeholder(): HTMLElement[] {
  return Array.from({ length: RECORD_ROWS }, () =>
    h(
      "li.home-rec.home-rec-wait",
      { "aria-hidden": "true" },
      h("span.home-rec-run", null, h("span.card-art.home-rec-art"), h("span.home-rec-text", null, h("span.home-rec-bar"), h("span.home-rec-bar.short"))),
      h("span.home-rec-who", null, h("span.home-rec-av"), h("span.home-rec-whotext", null, h("span.home-rec-bar"))),
    ),
  );
}

/** Custom CSS turned the list off (:root { --home-records: none }). */
const hiddenByCss = () => {
  try {
    return getComputedStyle(document.documentElement).getPropertyValue("--home-records").trim() === "none";
  } catch {
    return false;
  }
};

/** The section: heading, then the rows (or the wait, or "nothing lately"). Hidden offline and on errors. */
export function recentRecords(a: RecordsActions, load: () => Promise<HomeLists> = recentWrs): HTMLElement {
  let view = savedView();
  const list = h("ol.home-recs", { "aria-busy": "true" }, ...placeholder());
  const head = h("h2.home-recs-head");
  const box = h("section#home-records.home-records", null, head, list);
  const name = () => {
    head.textContent = VIEWS.find((v) => v.id === view)!.head;
    box.setAttribute("aria-label", head.textContent);
    box.dataset.view = view;
  };
  name();
  if (!api.available()) {
    box.hidden = true;
    return box;
  }
  let asked = false;
  let failed = false;
  const draw = (l: HomeLists) => {
    const now = Date.now();
    const rows = view === "liked" ? l.liked!.slice(0, RECORD_ROWS).map((run) => recordRow(run, a, now, { run, at: l.at })) : l.records.map((r) => recordRow(r, a, now));
    list.replaceChildren(...(rows.length ? rows : [h("li.home-rec-none", null, "No new world records lately")]));
    observeThumbs(list);
    name();
  };
  /** The two words. Placed over the heading's own line (style.css), so they take no room. */
  const words = (l: HomeLists): HTMLElement => {
    const bar = h(
      "div.pick-words.home-recs-pick",
      { role: "radiogroup", "aria-label": "Runs to show" },
      ...VIEWS.map((v) => h("button.pick-word", { type: "button", role: "radio", "data-part": "view", "data-view": v.id, onclick: () => pick(v.id) }, v.word)),
    );
    const mark = () => {
      for (const b of bar.querySelectorAll<HTMLElement>("button")) {
        const on = b.dataset.view === view;
        b.classList.toggle("on", on);
        b.setAttribute("aria-checked", String(on));
        b.tabIndex = on ? 0 : -1;
      }
    };
    const pick = (v: RecordsView) => {
      if (v === view) return;
      view = v;
      try {
        localStorage.setItem(VIEW_KEY, v);
      } catch {
        /* for this page only */
      }
      mark();
      draw(l);
      list.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: "ease-out" });
    };
    bar.addEventListener("keydown", (e) => {
      if (!/^Arrow/.test(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      pick(view === "newest" ? "liked" : "newest");
      bar.querySelector<HTMLElement>(".on")!.focus();
    });
    mark();
    return bar;
  };
  const ask = () => {
    if (asked) return;
    asked = true;
    void load().then(
      (l) => {
        list.removeAttribute("aria-busy");
        // (A quiet week, or an older API: the records alone, whatever was picked before.)
        if ((l.liked?.length ?? 0) >= RECORD_ROWS) head.after(words(l));
        else view = "newest";
        draw(l);
      },
      () => ((failed = true), (box.hidden = true)),
    );
  };
  // Hidden by custom CSS (also when a hosted theme or an edit sets it after the menu is drawn): hidden, so the maps
  // to try have their six tiles; shown again (and asked for) when it's taken out.
  const sync = () => {
    const off = hiddenByCss();
    box.hidden = off || failed;
    if (!off) ask();
  };
  sync();
  let shown = false;
  const stop = onCssStatus(() => {
    if (!box.isConnected) return shown && stop();
    shown = true;
    sync();
  });
  return box;
}
