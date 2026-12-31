// The map list (Play): search, tiers, style and a die on top; over the list the filters as words (all maps, not
// finished, has bonuses, favorites, the collections and the player's groups in a menu) and the sort; a list of every
// map with your status on each, under a heading per tier while it's sorted by tier; and a panel for the selected map
// with its board (ui/map-board.ts, a switch for its bonuses) and Play. The
// tutorial sits at the top of the list (tutorial/learn.ts) unless the player hid it. A star by a map's name (and in its
// panel) makes it a favorite (ui/favorites.ts); "Favorites" shows just those. Each set says how many of its maps
// you've done, and the tier headings (and the tier buttons' tooltips) say it per tier. The player's own groups
// (ui/map-groups.ts) head the Collections menu; Groups by the panel's star adds the map to one, makes one, renames or
// deletes the group the list is showing, and plays the group (or Favorites) on show in order (map-queue.ts). The die
// picks one of the maps on the list (map-list.ts randomMap) and selects it.
//
// The style picked here is the style of everything on the page: the PBs and records in the list, the board in the
// panel (and the full leaderboard opened from it) and the run you start. Click or ↑ / ↓ selects; double-click or
// Enter plays. Rows are built once per page and reused (the list holds ~600 maps; the home screen builds them in idle
// time, prewarmMapRows): opening the list, filtering and sorting only re-order them, thumbnails load as rows near the
// view, and only the selected map's board is fetched.

import { mapsUrlFollows } from "./maps-url";
import { api, type MapSummary } from "../api";
import { getPB, onPBChange, placeOf } from "../pb";
import { anyMedals, medalTimes, myMedal, nextMedalGap } from "../map-medals";
import { openMyTimes } from "./run-history";
import { formatTime } from "../timer";
import { fmtBytes, h } from "./dom";
import { loadMapArt, mapArt, mapGallery, observeThumbs, registerMapImages } from "./thumbs";
import { clampTier, tierLabel, tierName, tierNum, TIERS, type Tier } from "../tiers";
import { CSGO_NOTE, isCsgo } from "../csgo";
import { zoneWarningNote } from "../zone-warning";
import { isStyleId, nextStyle, styleDeviceProblem, styleLabel, type StyleId } from "../styles";
import { TOUCH_PLAY } from "../touch/mode";
import { pickWord, selectedStyle, setSelectedStyle, stylePicker } from "./style-picker";
import { trackName } from "../zones";
import { keyLabel, prefs } from "./settings";
import { landRows } from "./land";
import { mapLikeButton } from "./like";
import { likeState, mapHeart } from "../social/likes";
import { mapUrl, shareButton } from "./share";
import { navigate } from "./nav";
import { openLeaderboardDialog } from "./leaderboard";
import { requestRace, requestRaceAfterReload } from "../player/race";
import { me } from "./account-state";
import { playedMaps } from "./stats";
import { mapTile, pickNextMaps, tileMap, type NextMaps } from "./map-tile";
import { placeText } from "./your-place";
import { mapBoard, preloadMapBoard, refitBoard } from "./map-board";
import { mapMedals } from "./map-medals";
import { medalMark } from "./medal";
import { openTutorial, tutorialEnabled, tutorialPrompt, tutorialSub, TUTORIAL_MAP } from "../tutorial/entry";
import { matchesTutorial, tutorialArt, tutorialPanel } from "../tutorial/learn";
import { tutorialProgress } from "../tutorial/flag";
import { toast, whisper } from "../notify";
import { isFavorite, onFavoritesChange, setFavorite, syncFavorites } from "./favorites";
import { createGroup, deleteGroup, groupNameProblem, mapGroup, mapGroups, onMapGroupsChange, renameGroup, restoreGroup, setInGroup, syncMapGroups, type MapGroupView } from "./map-groups";
import { GROUP_NAME_MAX } from "../map-groups";
import { withMenu, type MenuItem } from "../social/menu";
import { textDialog } from "./settings-transfer";
import { icon } from "./icons";
import { scrollCue } from "./scroll-cue";
import { firstMapOfTheDay } from "./first-map";
import { menuIdleAllowed } from "./menu-work";
import { doneByTier, easiestFirst, hardestFirst, listed, nobodyFinished, randomMap } from "../map-list";
import { readQueue, startQueue, stopQueue } from "../map-queue";
import { attemptsText, mapTime, playedText } from "../map-time";
import { MENU_MAPS_CAP, fitsMenu, isMenuMap, toggleMenuMap } from "../menu-maps";
import "./maps.css";


/** A map in the site's /index-list.json (tools/scripts/map-index-files.ts LIST_FIELDS; the dev server's whole index.json has more). */
export interface MapEntry {
  sha256?: string;
  name: string;
  author?: string | null;
  size?: number | null;
  /** Grid card image: 480×270 in-engine render (tools/thumbs/render.ts), else a GameBanana screenshot. */
  thumbnail?: string | null;
  /** 1280×720 in-engine hero render. */
  hero?: string | null;
  /** Community difficulty tier (raw upstream value, 1..10; null = unrated). */
  tier?: number | null;
  /** Track count: number of tracks, or { main, bonus } counts. */
  tracks?: number | { main?: number; bonus?: number } | null;
  /** Curated collections (maps/index.json): "prestige", "iconic", "short", "modern", "halloween", "csgo", … */
  collections?: string[];
  /** "csgo": a CS:GO build of the map (research/CSGO-MAPS.md); absent = CS:S. A label only: it still plays in CS:S movement. */
  game?: string;
  /** Short label when the zones are unconfirmed or incomplete (zone-warning.ts, tools/zones/zone-warning.ts); absent = fine. */
  zoneWarning?: string;
}

/** The small "CS:GO" label for a CS:GO map; null for a CS:S one. */
export function csgoTag(m: { game?: string } | null | undefined): HTMLElement | null {
  return isCsgo(m) ? h("span.mb-csgo", { title: CSGO_NOTE }, "CS:GO") : null;
}

function bonusCount(m: MapEntry): number {
  const t = m.tracks;
  if (t === null || t === undefined) return 0;
  if (typeof t === "number") return Math.max(0, t - 1);
  return t.bonus ?? 0;
}

/** A JSON file of the site's; null when it isn't there (a server may answer its page instead). */
async function readJson(url: string): Promise<{ maps?: unknown } | null> {
  const res = await fetch(url);
  return res.ok && (res.headers.get("content-type") ?? "").includes("json") ? await res.json() : null;
}

let indexCache: Promise<MapEntry[]> | null = null;
export function fetchMapIndex(): Promise<MapEntry[]> {
  if (!indexCache) {
    indexCache = (async () => {
      try {
        // The list the menus and map loads need, then the placeholders and gallery pictures. A server without the
        // split files (the dev server) has the whole index.
        const list = await readJson("/index-list.json");
        const j = list ?? (await readJson("/index.json"));
        const maps = Array.isArray(j?.maps) ? (j.maps as MapEntry[]) : [];
        registerMapImages(maps);
        if (list) loadMapArt();
        return maps;
      } catch {
        return [];
      }
    })();
  }
  return indexCache;
}

/** When a list came in, and how old it may have been by then (apps/api src/boards.ts MAP_LIST_TTL_MS, plus the browser's minute). */
const readAt = new WeakMap<Map<string, MapSummary>, number>();
const LIST_AGE_MS = 4 * 60_000;
/** A map's heart (ui/like.ts); null where there are none: offline, the tutorial. */
export function mapHeartButton(name: string, online: Map<string, MapSummary> | null | undefined): HTMLElement | null {
  const m = online?.get(name);
  return m ? mapLikeButton(name, m.likes ?? 0, (readAt.get(online!) ?? 0) - LIST_AGE_MS) : null;
}

const onlineCache = new Map<string, Promise<Map<string, MapSummary> | null>>();
/** api.maps(style) keyed by name (WR is per style); null when offline. Cached per style for the page lifetime. */
export function onlineMaps(style = "autohop"): Promise<Map<string, MapSummary> | null> {
  let p = onlineCache.get(style);
  if (!p) {
    p = api.available()
      ? api.maps(style).then((ms) => {
          const by = new Map(ms.map((m) => [m.name, m]));
          readAt.set(by, Date.now());
          return by;
        }, () => null)
      : Promise.resolve(null);
    onlineCache.set(style, p);
  }
  return p;
}

export function tierOf(m: MapEntry, online?: MapSummary | null): number | null {
  return clampTier(online?.tier ?? m.tier ?? null);
}

/** What the list's orders go by (map-list.ts easiestFirst). */
export const orderOf = (m: MapEntry, online: Map<string, MapSummary> | null) => ({ name: m.name, tier: tierOf(m, online?.get(m.name)), players: online?.get(m.name)?.runners ?? 0 });

/** What to play next (ui/map-tile.ts pickNextMaps), with players and records in `style`. */
export async function loadNextMaps(n: number, o: { style?: string; skip?: string | null; cleared?: Iterable<string> } = {}): Promise<NextMaps> {
  const [index, online] = await Promise.all([fetchMapIndex(), onlineMaps(o.style)]);
  return pickNextMaps(index, online, n, o);
}

/** Tier pill (T1–T10; "T?" = unrated, unranked for points). `long` adds the tier name ("T5 · Very hard"). */
export function tierBadge(tier: number | null, o: { long?: boolean } = {}): HTMLElement {
  const t = clampTier(tier);
  return h(
    `span.badge.tier${t ? `.t${t}` : ".tx"}`,
    { title: t ? `Tier ${tierNum(t)} · ${tierName(t)}` : "Unrated: no tier yet, so no rank points" },
    tierLabel(t),
    o.long ? h("span.tier-name", null, ` · ${tierName(t)}`) : null,
  );
}

/** Tier of a map from the index / API (null = unrated). Cached; used by the HUD and loading screen. */
export async function mapTier(name: string): Promise<number | null> {
  const [maps, online] = await Promise.all([fetchMapIndex(), onlineMaps()]);
  return clampTier(online?.get(name)?.tier ?? maps.find((m) => m.name === name)?.tier ?? null);
}

// ---------------------------------------------------------------------------------------------
// The list

type TierFilter = "all" | `${Tier}` | "x";
const TIER_FILTERS: TierFilter[] = ["all", ...TIERS.map((t) => String(t) as TierFilter), "x"];
type Sort = "popular" | "liked" | "tier" | "hardest" | "newest" | "name" | "unplayed" | "unfinished" | "medal";
const SORTS: [Sort, string][] = [
  ["popular", "Popular"],
  ["liked", "Most liked"],
  ["tier", "Easiest first"],
  ["hardest", "Hardest first"],
  ["newest", "Newest"],
  ["name", "Name"],
  ["unplayed", "Not played yet"],
  ["unfinished", "Unfinished"],
  ["medal", "Next medal closest"],
];
const LAST_FILTER = "bunnyhop:mapbrowser";
/** "1": the player folded the For you row away. */
const FOR_YOU_HIDDEN = "bunnyhop:mapbrowser:for-you-hidden";
/** Maps in the For you row. */
const FOR_YOU = 4;
/** Collections in the set menu (others in index.json, e.g. research candidates, stay hidden). */
const COLLECTIONS: [id: string, label: string][] = [
  ["prestige", "Prestige classics"],
  ["iconic", "Iconic"],
  ["short", "Short"],
  ["modern", "Modern"],
  ["halloween", "Halloween"],
  ["winter", "Winter"],
  ["csgo", "CS:GO maps"],
  ["new", "New maps"],
];
/** The player's starred maps. */
const FAVORITES = "favorites";
/** Maps without a finish of yours in the page's style. */
const TODO = "todo";
/** Maps with bonus tracks. */
const BONUS = "bonus";
/** The sets that are words over the list; the rest are in the Collections menu. */
const SET_WORDS: [id: string, label: string][] = [["all", "All maps"], [TODO, "Not finished"], [BONUS, "Has bonuses"], [FAVORITES, "Favorites"]];
/**
 * The Collections menu's "Nobody's finished yet": ranked maps with no finisher in the page's style (map-list.ts nobodyFinished,
 * from the maps index the list already loads). Picking it sorts hardest first; its first finish is the world record.
 */
const NOBODY = "nobody";
/** The Collections menu's "No medal yet": maps with medals in the page's style and none of yours (map-medals.ts). */
const NO_MEDAL = "no-medal";
/** The value for one of the player's groups: this + the group's id. */
const GROUP = "group:";
const groupOf = (collection: string): MapGroupView | null => (collection.startsWith(GROUP) ? mapGroup(collection.slice(GROUP.length)) : null);
/** Debounce for keyboard selection: the panel (hero image, board request) follows once you stop on a map. */
const SETTLE_MS = 140;

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.matches("input, textarea, select") || t.isContentEditable);

/**
 * The map's paged leaderboard in a dialog. Race loads the map (or resumes it) with that run as the ghost; from a game
 * on another map the request survives the page load (player/race.ts). Its style switch is the page's style.
 */
function boardDialog(m: MapEntry, style: string, track: number, playing: string | null, onPick: (n: string) => void, onStyle: (id: StyleId) => void): void {
  openLeaderboardDialog(m.name, style, {
    tracks: [0, ...Array.from({ length: bonusCount(m) }, (_, i) => i + 1)],
    track,
    onStyle,
    onRace: (e, track) => {
      const req = { kind: "run" as const, runId: e.runId, name: `#${e.rank} · ${e.player.name}`, track, time: e.time };
      document.querySelector<HTMLDialogElement>("dialog.rb-dialog[open]")?.close();
      if (playing && playing !== m.name) requestRaceAfterReload(req);
      else requestRace(req);
      onPick(m.name);
    },
  });
}

/**
 * On narrow screens the selected map's panel covers the list: the screen's Back (menu.ts) and Esc close it first,
 * back on the map's row. False when it wasn't open.
 */
export function closeMapPanel(browser: HTMLElement): boolean {
  if (!browser.classList.contains("show-detail")) return false;
  browser.classList.remove("show-detail");
  browser.querySelector<HTMLElement>('.mb-row[aria-selected="true"]')?.focus();
  return true;
}

// ---- rows (shared by every map list on the page: built once, re-painted per list and style)

const rowCache = new Map<string, HTMLElement>();
let browserSeq = 0;

function rowShell(name: string, art: HTMLElement, title: string, sub: string, star = false): HTMLElement {
  const r = h(
    "div.mb-row",
    { role: "option", "data-name": name, tabindex: "-1", "aria-selected": "false" },
    art,
    // (The row's star is for the mouse: rows are options, so the keyboard stars from the panel, one Tab past Play.)
    h("span.mb-name", null, h("span.mb-title", null, h("b", null, title), star ? h("button.mb-star", { type: "button", tabindex: "-1" }, icon("star")) : null), h("small", null, sub)),
    h("span.mb-c-tier"),
    h("span.mb-c-players"),
    h("span.mb-c-wr"),
    h("span.mb-c-pb"),
    h("span.mb-c-place"),
  );
  rowCache.set(name, r);
  return r;
}

function mapRow(m: MapEntry, fallbackThumb: string | null = null): HTMLElement {
  const hit = rowCache.get(m.name);
  if (hit) return hit;
  const bonus = bonusCount(m);
  const by = m.author?.trim() && !/^(unknown|none)$/i.test(m.author.trim()) ? `by ${m.author.trim()}` : "Unknown author";
  const r = rowShell(m.name, mapArt(m.name, m.thumbnail ?? fallbackThumb, { className: "mb-thumb" }), m.name, bonus ? `${by}, ${bonus} bonus${bonus > 1 ? "es" : ""}` : by, true);
  if (bonus) r.querySelector(".mb-name small")!.setAttribute("title", "Bonus tracks are timed and ranked separately, in every style");
  const tag = csgoTag(m);
  if (tag) r.querySelector(".mb-title b")!.after(tag);
  return r;
}

/** Linked mapper names (api.mappers), lowercased author -> player; null until read. Failing leaves the names as plain text. */
let mapperLinks: Record<string, { author: string; id: string; name: string }> | null = null;
let mapperRead: Promise<void> | null = null;

/** The author in a map's meta line: a link to the player's profile when staff linked the name (src/mappers.ts). */
function authorSpan(author: string): HTMLElement {
  const name = author.trim();
  const el = h("span.mbd-by", { "data-key": name.toLowerCase() }, `by ${name}`);
  linkAuthor(el);
  return el;
}

/** "by 31K4L" for a map's name anywhere; null when nobody is known. */
export function mapAuthor(m: Pick<MapEntry, "author"> | null | undefined): HTMLElement | null {
  const name = m?.author?.trim();
  return name && !/^(unknown|none)$/i.test(name) ? authorSpan(name) : null;
}

function linkAuthor(el: HTMLElement): void {
  const l = mapperLinks?.[el.dataset.key ?? ""];
  if (!l || el.querySelector("a")) return;
  const name = el.textContent!.replace(/^by /, "");
  el.replaceChildren("by ", h("a.mbd-by-link", { href: `/u/${encodeURIComponent(l.id)}`, title: `${l.name}'s profile`, onclick: (ev: Event) => {
    const e = ev as MouseEvent;
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button) return;
    e.preventDefault();
    navigate({ screen: "profile", id: l.id });
  } }, name));
}

/** Reads the links once, then turns every author already on screen into a link. */
function readMapperLinks(): void {
  if (!api.available() || mapperRead) return;
  mapperRead = api.mappers().then(
    (m) => {
      mapperLinks = m;
      for (const el of document.querySelectorAll<HTMLElement>(".mbd-by")) linkAuthor(el);
    },
    () => void (mapperRead = null),
  );
}

let prewarming = false;
/**
 * Builds the list's rows ahead, a few dozen per idle callback (the home screen, once the index is in), so opening the
 * list doesn't build ~600 rows inside the click.
 */
export function prewarmMapRows(maps: MapEntry[]): void {
  if (prewarming) return;
  prewarming = true;
  const queue = maps.filter((m) => !rowCache.has(m.name));
  const ric = (fn: (d?: IdleDeadline) => void) => ("requestIdleCallback" in window ? requestIdleCallback(fn, { timeout: 1000 }) : setTimeout(fn, 50));
  const step = (d?: IdleDeadline) => {
    if (!menuIdleAllowed()) {
      prewarming = false;
      return;
    }
    const t0 = performance.now();
    while (queue.length && (d && !d.didTimeout ? d.timeRemaining() > 2 : performance.now() - t0 < 6)) mapRow(queue.shift()!);
    if (queue.length) ric(step);
    else prewarming = false;
  };
  ric(step);
}

/** `focus`: map to select first (a /maps/<name> link, the home screen's Tutorial link); the filters open on "all". */
export function mapBrowser(o: { current: string | null; focus?: string | null; style: string; onPick: (name: string) => void }): HTMLElement {
  const seq = ++browserSeq;
  readMapperLinks();
  let saved: { sort?: string; tier?: string; collection?: string } = {};
  try {
    saved = JSON.parse(localStorage.getItem(LAST_FILTER) ?? "{}") ?? {};
  } catch {
    /* corrupt: defaults */
  }
  if (o.focus) Object.assign(saved, { tier: "all", collection: "all" });
  let sort: Sort = SORTS.some(([s]) => s === saved.sort) ? (saved.sort as Sort) : "tier";
  let tierFilter: TierFilter = TIER_FILTERS.includes(saved.tier as TierFilter) ? (saved.tier as TierFilter) : "all";
  let collection =
    SET_WORDS.some(([id]) => id === saved.collection) || saved.collection === NOBODY || saved.collection === NO_MEDAL || COLLECTIONS.some(([id]) => id === saved.collection) || (saved.collection && groupOf(saved.collection)) ? saved.collection! : "all";
  let query = "";
  let style: StyleId = isStyleId(o.style) ? o.style : selectedStyle();

  let maps: MapEntry[] = [];
  const byName = new Map<string, MapEntry>();
  let online: Map<string, MapSummary> | null = null;
  let played = playedMaps();
  let myId: string | null = null;
  let selected: string | null = null;
  /** Rows built once per map (and the tutorial's), reused by every filter / sort, and by the next list opened. */
  const rows = rowCache;
  let visible: string[] = [];

  // ---- toolbar
  const search = h("input.mb-q", { type: "search", placeholder: "Search maps or authors", "aria-label": "Search maps", spellcheck: "false", autocomplete: "off" });
  const qCount = h("span.mb-q-count", { "aria-live": "polite" });
  const searchWrap = h("label.mb-search", null, h("span.mb-q-icon", { "aria-hidden": "true" }, "⌕"), search, qCount, h("kbd.mb-q-kbd", { "aria-hidden": "true" }, "/"));
  const tiers = h("div.seg.mb-tiers", { role: "radiogroup", "aria-label": "Tier" });
  const setWords = h("div.pick-words.mb-set", { role: "radiogroup", "aria-label": "Map set" });
  const die = h("button.pick-word.mb-random", { type: "button", title: "A random map from the list", onclick: () => pickRandom() }, icon("die"), "Random");
  const sortWord = h("span.mb-sort");
  const cycleKey = () => prefs.get().binds.cycleStyle?.[0] ?? null;
  const styleWord = h("span.mb-stylesel");
  const renderStyle = () => {
    const had = styleWord.contains(document.activeElement);
    const b = stylePicker({ value: style, onPick: (id) => applyStyle(id), align: "right", title: cycleKey() ? `Style (${keyLabel(cycleKey()!)} switches)` : "Style" });
    styleWord.replaceChildren(b);
    if (had) b.focus({ preventScroll: true });
  };
  renderStyle();

  const forYou = h("section.mb-for-you", { "aria-label": "For you", hidden: true });
  const list = h("div.mb-list", { role: "listbox", "aria-label": "Maps", tabindex: "-1" });
  const empty = h("p.mb-empty", { hidden: true });
  // One line over the list while "Nobody's finished yet" is on show: what a first finish is.
  const note = h("p.mb-note", { hidden: true }, "The first finish on a map is its world record");
  const detail = h("aside.mb-detail", { "aria-live": "polite", "aria-label": "Selected map" });
  // (Likes, while the list is sorted by them.)
  const peopleHead = h("span.mb-c-players", null, "Players");
  const head = h(
    "div.mb-head",
    { "aria-hidden": "true" },
    h("span", null, "Map"),
    h("span.mb-c-tier", null, "Tier"),
    peopleHead,
    h("span.mb-c-wr", null, "Record"),
    h("span.mb-c-pb", null, "Your PB"),
    h("span.mb-c-place", null, "Place"),
  );
  // The words scroll sideways on a phone only: elsewhere the cue would just measure a page of a thousand rows once more.
  const phone = matchMedia("(max-width: 52rem)");
  if (phone.matches) scrollCue(setWords, "x");
  else phone.addEventListener("change", () => scrollCue(setWords, "x"), { once: true });
  const root = h(
    "div.map-browser",
    null,
    h(
      "div.mb-bar",
      null,
      searchWrap,
      tiers,
      h("div.mb-menus", null, styleWord, die),
    ),
    h("div.mb-body", null, h("div.mb-col", null, forYou, h("div.mb-filters", null, setWords, sortWord), note, head, list, empty), h("div.mb-detail-wrap", null, detail)),
  );

  const persist = () => {
    try {
      localStorage.setItem(LAST_FILTER, JSON.stringify({ sort, tier: tierFilter, collection }));
    } catch {
      /* private mode */
    }
  };
  const tierKey = (m: MapEntry): TierFilter => String(tierOf(m, online?.get(m.name)) ?? "x") as TierFilter;
  /** The page's style has medals, once its maps list says which maps have them. */
  const medals = () => anyMedals(style);
  const noMedal = (name: string) => !!medalTimes(name, style) && !myMedal(name, style);
  const ranked = (name: string): boolean | null => (online ? (online.get(name)?.ranked ?? false) : null);

  // ---- rows
  function tutorialRow(): HTMLElement {
    return rows.get(TUTORIAL_MAP) ?? rowShell(TUTORIAL_MAP, tutorialArt("mb-thumb"), "Tutorial", "Learn to bhop");
  }
  const painted = new WeakMap<HTMLElement, string>();
  // (One formatter for a thousand rows: toLocaleString looks its own up each time.)
  const COUNT = new Intl.NumberFormat("en-US");
  /** Status cells for the selected style. */
  function paint(name: string): void {
    if (seq !== browserSeq) return;
    const r = rows.get(name);
    if (!r) return;
    // (The picture, the name, then the cells in the header's order: rowShell.)
    const [, , tierCell, playersCell, wrCell, pbCell, placeCell] = r.children as unknown as HTMLElement[];
    if (name === TUTORIAL_MAP) {
      const p = tutorialProgress();
      r.querySelector(".mb-name small")!.textContent = p.finished ? "Learn to bhop" : tutorialSub();
      pbCell.replaceChildren(p.finished && p.best !== undefined ? h("b", { title: "Your best on the final course" }, `${p.best.toFixed(2)} s`) : "");
      return;
    }
    paintStar(r.querySelector(".mb-star"), name);
    const m = byName.get(name);
    const sum = online?.get(name);
    const t = m ? clampTier(tierOf(m, sum)) : null;
    const pb = getPB(name, style);
    const wrMine = !!(myId && sum?.wr?.id === myId);
    const place = (pb && placeOf(name, style)?.rank) ?? (wrMine ? 1 : null);
    // (A tier, set or sort change draws a thousand rows whose cells say the same as before: those are left alone.)
    const medal = medalTimes(name, style) ? (myMedal(name, style) ?? "none") : null;
    // Sorted by likes, the Players column is Likes.
    const likes = sort === "liked" ? likesOf(name) : null;
    const cells = [style, !!online, t, likes, sum?.runners, sum?.ranked, sum?.wr?.time, sum?.wr?.player, wrMine, pb?.time, place, played.has(name), medal].join("|");
    if (painted.get(r) === cells) return;
    painted.set(r, cells);
    tierCell.className = `mb-c-tier ${t ? `t${t}` : "tx"}`;
    tierCell.textContent = tierLabel(t);
    tierCell.title = t ? `Tier ${tierNum(t)}, ${tierName(t)}` : "Unrated: no rank points";
    const people = likes ?? sum?.runners;
    playersCell.textContent = people ? COUNT.format(people) : "";
    if (likes !== null) playersCell.dataset.likesOf = mapHeart(name);
    else delete playersCell.dataset.likesOf;
    // (Your record set on another device has no PB in this browser: the record is your time.)
    const time = pb?.time ?? (wrMine ? sum!.wr!.time : null);
    const mark = medal && medalMark(medal === "none" ? null : medal, { crown: wrMine, empty: true });
    pbCell.replaceChildren(
      mark ?? "",
      time !== null
        // (The crown on the carrot says it's the record.)
        ? h("b", { title: `Your ${styleLabel(style)} PB${wrMine ? ", the world record" : ""}` }, wrMine && (!medal || medal === "none") ? h("span.mb-wr-mark", null, "WR") : null, formatTime(time))
        : played.has(name)
          ? h("small", { title: `Played, no ${styleLabel(style)} finish yet` }, "Played")
          : mark ? h("small") : "",
    );
    placeCell.textContent = place && sum?.ranked !== false ? `#${place.toLocaleString("en-US")}` : "";
    if (!online) wrCell.replaceChildren();
    else if (!sum?.ranked) wrCell.replaceChildren(h("small", { title: "Runs on this map aren't submitted" }, "Unranked"));
    else wrCell.replaceChildren(sum.wr ? h("span", { title: `World record by ${sum.wr.player}` }, formatTime(sum.wr.time)) : h("small", { title: "No record yet" }, "—"));
  }

  /** A star (a row's or the panel's) showing whether `name` is a favorite. */
  function paintStar(b: HTMLElement | null, name: string): void {
    if (!b) return;
    const on = isFavorite(name);
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
    b.title = on ? "Remove from favorites" : "Add to favorites";
    b.setAttribute("aria-label", b.title);
  }
  function toggleFavorite(name: string): void {
    setFavorite(name, !isFavorite(name));
  }

  // ---- groups (the panel's Groups menu)
  function groupItems(name: string, btn: HTMLElement): MenuItem[] {
    const shown = groupOf(collection);
    const queue = readQueue();
    // In order: the group or Favorites on show, from this map; a queue started here stops here.
    const orderable = collection === FAVORITES ? "Favorites" : shown ? `“${shown.name}”` : null;
    return [
      ...mapGroups().map((g): MenuItem => {
        const on = g.maps.has(name);
        return { label: g.name, checked: on, run: () => void (setInGroup(g.id, name, !on) && whisper(on ? `Removed from ${g.name}` : `Added to ${g.name}`, { at: btn })) };
      }),
      { label: "New group…", run: () => newGroup(name, btn) },
      queue?.set === collection
        ? { label: `Stop playing ${orderable ?? `“${queue.name}”`} in order`, run: () => stopInOrder() }
        : orderable ? { label: `Play ${orderable} in order`, run: () => playInOrder(name) } : null,
      shown && { label: `Rename “${shown.name}”…`, run: () => renameShown(shown) },
      shown && { label: `Delete “${shown.name}”`, tone: "bad", run: () => deleteShown(shown) },
      menuMapItem(name, btn),
    ];
  }
  /** Behind the main menu, or not (all of them, and how they take turns: Settings → Graphics → Menus). */
  function menuMapItem(name: string, btn: HTMLElement): MenuItem {
    const on = isMenuMap(prefs.get().menuMaps, name);
    const fits = fitsMenu(maps.find((m) => m.name === name) ?? {});
    return {
      label: on || fits ? "Use on the main menu" : "Too big for the main menu",
      checked: on, disabled: !on && !fits,
      run: () => {
        prefs.update((p) => toggleMenuMap(p.menuMaps, name));
        const now = isMenuMap(prefs.get().menuMaps, name);
        whisper(now ? "On the main menu" : on ? "Off the main menu" : `${MENU_MAPS_CAP} maps at most`, { at: btn });
      },
    };
  }
  /** Plays the set on show in the list's order (not the search or tier: the whole set), from `from` to its last map. */
  function playInOrder(from: string): void {
    const name = collection === FAVORITES ? "Favorites" : (groupOf(collection)?.name ?? "");
    const q = startQueue(collection, name, sorted(maps.filter((m) => inSet(m.name))).map((m) => m.name), from);
    if (q) play(q.maps[q.at]);
  }
  function stopInOrder(): void {
    stopQueue();
    whisper("Stopped playing in order");
  }
  async function newGroup(name: string, btn: HTMLElement): Promise<void> {
    const raw = await textDialog({ title: "New group", label: "Group name", confirm: "Create", maxLength: GROUP_NAME_MAX, problem: (t) => groupNameProblem(t) });
    if (raw === null) return;
    const id = createGroup(raw, [name]);
    if (id) whisper(`Added to ${mapGroup(id)!.name}`, { at: btn.isConnected ? btn : null });
  }
  async function renameShown(g: MapGroupView): Promise<void> {
    const raw = await textDialog({ title: "Rename group", label: "Group name", confirm: "Rename", value: g.name, maxLength: GROUP_NAME_MAX, problem: (t) => groupNameProblem(t, g.id) });
    if (raw !== null) renameGroup(g.id, raw);
  }
  function deleteShown(g: MapGroupView): void {
    const was = deleteGroup(g.id);
    if (!was) return;
    toast(`Deleted ${was.name}.`, {
      action: {
        label: "Undo",
        run: () => {
          restoreGroup(was);
          collection = GROUP + was.id;
          render();
        },
      },
    });
  }

  // ---- filters
  function renderTiers(): void {
    const hadFocus = tiers.contains(document.activeElement);
    // Per tier: the maps, and how many of the set on show you've done.
    const counts = new Map<TierFilter, number>();
    for (const m of maps) counts.set(tierKey(m), (counts.get(tierKey(m)) ?? 0) + 1);
    const done = new Map(tiersDone(maps.filter((m) => inSet(m.name))).map((t) => [t.tier, t]));
    tiers.replaceChildren(
      ...TIER_FILTERS.filter((t) => t === "all" || counts.get(t)).map((t) => {
        const on = t === tierFilter;
        const d = done.get(t);
        return h(
          `button.mb-tier${t === "all" ? "" : `.t${t}`}${on ? ".on" : ""}`,
          {
            type: "button",
            role: "radio",
            "aria-checked": String(on),
            title: t === "all" ? "Every tier" : `${t === "x" ? "Unrated" : `Tier ${tierNum(Number(t))}, ${tierName(Number(t))}`} (${counts.get(t)} ${counts.get(t) === 1 ? "map" : "maps"})${d ? `\n${collection === "all" ? "" : `${setName(collection)}: `}${d.done} of ${d.total} done` : ""}`,
            onclick: () => ((tierFilter = t), refilter()),
          },
          t === "all" ? "All" : t === "x" ? "?" : tierNum(Number(t)),
        );
      }),
    );
    if (hadFocus) tiers.querySelector<HTMLElement>(".on")?.focus();
  }
  const isDone = (name: string) => !!getPB(name, style);
  const tiersDone = (list: MapEntry[]) => doneByTier(list.map((m) => m.name), (n) => tierKey(byName.get(n)!), isDone);
  const doneOf = (list: MapEntry[]) => `${list.filter((m) => isDone(m.name)).length} of ${list.length}`;
  const setName = (id: string) => (id === NOBODY ? "Nobody's finished yet" : id === NO_MEDAL ? "No medal yet" : (groupOf(id)?.name ?? [...SET_WORDS, ...COLLECTIONS].find(([c]) => c === id)?.[1] ?? "All maps"));
  function pickSet(id: string): void {
    collection = id;
    // "Nobody's finished yet" opens hardest first (the sort menu shows it, and still changes it).
    if (id === NOBODY) sort = "hardest";
    refilter();
  }
  /** The Collections menu: the player's groups, then the collections, each with how many of its maps you've done. */
  function collectionItems(): MenuItem[] {
    const nobody = online ? maps.filter((m) => nobodyFinished(online!.get(m.name))) : [];
    const bare = medals() ? maps.filter((m) => noMedal(m.name)).length : 0;
    const item = (id: string, label: string, list: MapEntry[], title?: string): MenuItem => ({ label, hint: list.length ? `${doneOf(list)} done` : undefined, title, checked: collection === id, run: () => pickSet(id) });
    return [
      ...mapGroups().map((g) => item(GROUP + g.id, g.name, maps.filter((m) => g.maps.has(m.name)), "Your group")),
      ...COLLECTIONS.filter(([id]) => maps.some((m) => m.collections?.includes(id))).map(([id, label]) => item(id, label, maps.filter((m) => m.collections?.includes(id)), id === "csgo" ? CSGO_NOTE : undefined)),
      // (No "done" count: nobody has finished these. Only while there are some, or it's the set on show.)
      (nobody.length > 0 || collection === NOBODY) && {
        label: "Nobody's finished yet", hint: `${nobody.length} ${nobody.length === 1 ? "map" : "maps"}`, title: `Ranked maps with no ${styleLabel(style)} finish yet`, checked: collection === NOBODY, run: () => pickSet(NOBODY),
      },
      (bare > 0 || collection === NO_MEDAL) && { label: "No medal yet", hint: `${bare} ${bare === 1 ? "map" : "maps"}`, checked: collection === NO_MEDAL, run: () => pickSet(NO_MEDAL) },
    ];
  }
  function renderSets(): void {
    const had = setWords.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.item : null;
    const inMenu = !SET_WORDS.some(([id]) => id === collection);
    const favs = maps.filter((m) => isFavorite(m.name));
    const more = pickWord(inMenu ? setName(collection) : "Collections", collectionItems, { label: "Collections and your groups", on: inMenu });
    more.dataset.item = "collections";
    setWords.replaceChildren(
      ...SET_WORDS.map(([id, label]) =>
        h(
          `button.pick-word${id === collection ? ".on" : ""}`,
          {
            type: "button",
            role: "radio",
            "aria-checked": String(id === collection),
            "data-item": id,
            title: id === FAVORITES ? (favs.length ? `${doneOf(favs)} done` : "Star a map to add it") : id === BONUS ? "Bonuses are timed and ranked on their own, in every style" : id === TODO ? `No ${styleLabel(style)} finish of yours yet` : null,
            onclick: () => pickSet(id),
          },
          label,
        ),
      ),
      more,
    );
    if (had) setWords.querySelector<HTMLElement>(`[data-item="${had}"]`)?.focus({ preventScroll: true });
    renderSort();
  }
  function renderSort(): void {
    const had = sortWord.contains(document.activeElement);
    const b = pickWord(
      SORTS.find(([id]) => id === sort)![1],
      // A new sort starts at the top (Newest is asked for to see the newest); the filters keep your map in view.
      () => SORTS.filter(([id]) => (id !== "medal" || medals()) && (id !== "liked" || sort === "liked" || maps.some((m) => likesOf(m.name)))).map(([id, label]) => ({ label, checked: id === sort, run: () => ((sort = id), render(), void (list.scrollTop = 0)) })),
      { label: "Sort", align: "right" },
    );
    sortWord.replaceChildren(b);
    if (had) b.focus({ preventScroll: true });
  }

  const popularity = (m: MapEntry) => online?.get(m.name)?.runners ?? 0;
  /** Hearts, with the one you just gave (the list is a saved one). */
  const likesOf = (name: string) => likeState(mapHeart(name))?.likes ?? online?.get(name)?.likes ?? 0;
  const order = (m: MapEntry) => orderOf(m, online);
  const byTier = (a: MapEntry, b: MapEntry) => easiestFirst(order(a), order(b));
  const unfinished = (m: MapEntry) => played.has(m.name) && !getPB(m.name, style);
  /** When the map came to the site (maps come in batches: within one, A to Z). */
  const addedAt = (m: MapEntry) => online?.get(m.name)?.added ?? 0;

  /** The map is in the set on show (all maps, Favorites, a group or a collection). */
  function inSet(name: string): boolean {
    const group = groupOf(collection);
    if (collection === NOBODY) return nobodyFinished(online?.get(name));
    if (collection === NO_MEDAL) return noMedal(name);
    if (collection === TODO) return !isDone(name);
    if (collection === BONUS) return bonusCount(byName.get(name)!) > 0;
    return collection === FAVORITES ? isFavorite(name) : group ? group.maps.has(name) : collection === "all" || !!byName.get(name)?.collections?.includes(collection);
  }
  /** Maps in the list's sort order (sorted in place). */
  function sorted(list: MapEntry[]): MapEntry[] {
    const gap = new Map(sort === "medal" ? list.map((m) => [m.name, nextMedalGap(m.name, style)]) : []);
    return list.sort((a, b) => {
      if (sort === "popular") return popularity(b) - popularity(a) || byTier(a, b);
      if (sort === "liked") return likesOf(b.name) - likesOf(a.name) || popularity(b) - popularity(a) || byTier(a, b);
      if (sort === "hardest") return hardestFirst(order(a), order(b));
      if (sort === "newest") return addedAt(b) - addedAt(a) || a.name.localeCompare(b.name);
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "unplayed") return Number(played.has(a.name)) - Number(played.has(b.name)) || byTier(a, b);
      if (sort === "unfinished") return Number(unfinished(b)) - Number(unfinished(a)) || byTier(a, b);
      if (sort === "medal" && gap.get(a.name) !== gap.get(b.name)) return gap.get(a.name)! < gap.get(b.name)! ? -1 : 1;
      return byTier(a, b);
    });
  }

  /** "Tier 1, Very easy  52 of 438 done" and a line filled that far. */
  function tierHead(key: string, d: { done: number; total: number }): HTMLElement {
    const t = key === "x" ? null : Number(key);
    const count = d.done ? `${d.done} of ${d.total} done` : `${d.total} ${d.total === 1 ? "map" : "maps"}`;
    return h(
      `div.mb-tier-head.${t ? `t${t}` : "tx"}`,
      { role: "presentation" },
      h("b", null, t ? `Tier ${tierNum(t)}, ${tierName(t)}` : "Unrated"),
      h("span", null, count),
      h("i", { "aria-hidden": "true", style: `--done:${(d.done / d.total).toFixed(4)}` }),
    );
  }

  // ---- For you: the map you played last, then the next ones to try (next-maps.ts)
  let forYouHidden = false;
  try {
    forYouHidden = localStorage.getItem(FOR_YOU_HIDDEN) === "1";
  } catch {
    /* storage blocked: shown */
  }
  // What the row was drawn from: a tier, set or sort picked leaves it as it is.
  let forYouFor: string | null = null;
  let forYouNews = 0;
  let forYouEmpty = false;
  const forYouKey = () => `${style}|${forYouNews}|${localStorage.getItem("bunnyhop:last-map")}`;
  function renderForYou(): void {
    forYouFor = forYouKey();
    const last = localStorage.getItem("bunnyhop:last-map");
    const lastMap = last && last !== TUTORIAL_MAP ? byName.get(last) : undefined;
    const next = pickNextMaps(maps, online, FOR_YOU - (lastMap ? 1 : 0), { skip: lastMap?.name ?? null });
    forYou.hidden = forYouEmpty = !lastMap && !next.maps.length;
    const fold = h(
      "button.link-btn.more-link",
      {
        type: "button",
        "aria-expanded": String(!forYouHidden),
        onclick: () => {
          forYouHidden = !forYouHidden;
          try {
            localStorage.setItem(FOR_YOU_HIDDEN, forYouHidden ? "1" : "0");
          } catch {
            /* for this page only */
          }
          renderForYou();
          forYou.querySelector<HTMLElement>(".more-link")?.focus({ preventScroll: true });
        },
      },
      forYouHidden ? "Show" : "Hide",
    );
    const place = lastMap ? placeOf(lastMap.name, style) : null;
    const tile = (m: ReturnType<typeof tileMap>, note: string | null) => {
      const t = mapTile(m, { note, players: false, style, outline: true, title: m.players ? `${m.name}, ${m.players.toLocaleString("en-US")} ${m.players === 1 ? "player" : "players"}` : m.name, onPick: () => pickTile(m.name) });
      t.addEventListener("dblclick", () => play(m.name));
      return t;
    };
    forYou.replaceChildren(
      h("header.sec-head", null, h("h3", null, "For you"), next.line ? h("span.sec-sub", null, next.line) : null, fold),
      ...(forYouHidden
        ? []
        : [
            h(
              "div.map-tiles",
              { style: `--tiles:${FOR_YOU}` },
              lastMap ? tile(tileMap(lastMap, online?.get(lastMap.name)), place ? `Played last, ${placeText(place.rank, place.players)}` : "Played last") : null,
              ...next.maps.map((m) => tile(m, null)),
            ),
          ]),
    );
    observeThumbs(forYou);
    markTile();
  }
  function markTile(): void {
    for (const t of forYou.querySelectorAll<HTMLElement>(".map-tile")) t.classList.toggle("on", t.dataset.name === selected);
  }
  /** A tile selects its map like a row does; one the filters leave out brings back every map. */
  function pickTile(name: string): void {
    if (!visible.includes(name)) {
      search.value = query = "";
      tierFilter = "all";
      collection = "all";
      selected = name;
      render();
    }
    select(name, { now: true, scroll: false });
    centerOn(rows.get(name) ?? null);
    if (matchMedia("(max-width: 52rem)").matches) root.classList.add("show-detail");
  }

  let landed = false;
  function render(): void {
    // A previous list's slower API/style request must not take the shared rows out of the current list.
    if (seq !== browserSeq) return;
    // The group on show was deleted (here, or on another device): back to every map.
    if (collection.startsWith(GROUP) && !groupOf(collection)) collection = "all";
    // Offline (no maps index from the server): nothing can say who has finished what.
    if (collection === NOBODY && maps.length && !online) collection = "all";
    // Another style, or no medals to be had: the default list.
    if (maps.length && !medals()) {
      if (collection === NO_MEDAL) collection = "all";
      if (sort === "medal") sort = "tier";
    }
    const group = groupOf(collection);
    note.hidden = collection !== NOBODY;
    persist();
    // (The search takes the row's room for its results.)
    if (query) forYou.hidden = true;
    else if (forYouFor === forYouKey()) forYou.hidden = forYouEmpty;
    else renderForYou();
    renderTiers();
    renderSets();
    peopleHead.textContent = sort === "liked" ? "Likes" : "Players";
    const q = query.toLowerCase().trim();
    const shown = sorted(maps.filter((m) => listed(m, { q, tier: tierFilter, inSet, tierKey: (n) => tierKey(byName.get(n)!) })));
    // The tutorial: pinned first while it's on the list; hidden, a search still finds it (and so does its own link).
    const tut = tutorialEnabled() && (q ? matchesTutorial(q) : tutorialPrompt() || selected === TUTORIAL_MAP);
    visible = [...(tut ? [TUTORIAL_MAP] : []), ...shown.map((m) => m.name)];
    const els = visible.map((n) => rows.get(n) ?? (n === TUTORIAL_MAP ? tutorialRow() : mapRow(byName.get(n)!, online?.get(n)?.thumbnailUrl ?? null)));
    for (const n of visible) paint(n);
    // Sorted by tier: a heading over each tier, with how many of the maps under it you've done.
    if (sort === "tier" || sort === "hardest") {
      const withHeads: HTMLElement[] = [];
      const heads = new Map(tiersDone(shown).map((t) => [t.tier, t]));
      let at: string | null = null;
      visible.forEach((n, i) => {
        const key = n === TUTORIAL_MAP ? null : tierKey(byName.get(n)!);
        if (key !== null && key !== at) withHeads.push(tierHead((at = key), heads.get(key)!));
        withHeads.push(els[i]);
      });
      list.replaceChildren(...withHeads);
    } else list.replaceChildren(...els);
    // The first real paint lands row by row (only rows near the top are seen: the rest are capped at the last delay).
    if (!landed) (landed = true), landRows(els.slice(0, 14));
    rows.get(TUTORIAL_MAP)?.classList.toggle("pinned", tut && !q);
    observeThumbs(list);
    qCount.textContent = q || tierFilter !== "all" || collection !== "all" ? `${shown.length} of ${maps.length}` : "";
    search.placeholder = maps.length ? `Search ${maps.length.toLocaleString("en-US")} maps or authors` : "Search maps or authors";
    // (No favorites yet is said even under the pinned tutorial: the list would look like the filter did nothing.)
    const noFavorites = maps.length > 0 && collection === FAVORITES && !maps.some((m) => isFavorite(m.name));
    const emptyGroup = maps.length > 0 && !!group && !maps.some((m) => group.maps.has(m.name));
    const allFinished = maps.length > 0 && collection === NOBODY && !maps.some((m) => inSet(m.name));
    empty.hidden = visible.length > 0 && !noFavorites && !emptyGroup;
    empty.textContent = !maps.length
      ? "No maps found. Run tools/scripts/gen-map-index.ts to build maps/index.json."
      : noFavorites
        ? "No favorites yet. Star a map to add it."
        : emptyGroup
          ? "No maps in this group yet. Add one with Groups, next to the star. "
          : collection === TODO && !q && tierFilter === "all"
            ? `You've finished every map in ${styleLabel(style)}.`
          : allFinished
            ? `Every ranked map has a ${styleLabel(style)} finish.`
            : collection === NO_MEDAL && !q && tierFilter === "all"
              ? "You have a medal on every map."
              : "No maps match. Try another search, tier or set.";
    // (An empty group has no map panel to reach its Groups menu from, so its delete is here.)
    if (emptyGroup) empty.append(h("button.link-btn", { type: "button", onclick: () => deleteShown(group) }, "Delete group"));
    if (!selected || !visible.includes(selected)) select(visible.find((n) => n !== TUTORIAL_MAP) ?? visible[0] ?? null, { scroll: false });
    else markSelected();
  }

  /** render() for news from the account or a run (stars, groups, times): the list stays where it's scrolled to. */
  function redraw(): void {
    forYouNews++;
    const at = list.scrollTop;
    render();
    list.scrollTop = at;
  }
  /**
   * render() for a new set, tier or style: the selected map (the one you're playing, unless you picked another)
   * stays in the middle of the list while it's still on it, else the list starts at the top.
   */
  function refilter(): void {
    render();
    centerOn(selected ? (rows.get(selected) ?? null) : null);
  }
  /**
   * Puts a row in the middle of the list (no row: the top). Rows off screen have an estimated height until they're
   * drawn (content-visibility), so the rows that come into view move it: it's put back for a few frames, unless the
   * list was scrolled or another map selected meanwhile.
   */
  function centerOn(r: HTMLElement | null, frames = 4): void {
    if (r?.parentElement !== list) return void (list.scrollTop = 0);
    list.scrollTop = Math.max(0, r.offsetTop - list.offsetTop - list.clientHeight / 2 + r.offsetHeight / 2);
    const at = list.scrollTop;
    if (frames) requestAnimationFrame(() => list.scrollTop === at && selected === r.dataset.name && centerOn(r, frames - 1));
  }

  // ---- selection + the panel
  let settle = 0;
  let shownDetail: string | null = null;
  /** The track the panel's board shows; back to the main one with every map. */
  let panelTrack = 0;
  function markSelected(): void {
    for (const r of list.querySelectorAll(":scope > .mb-row")) {
      const on = (r as HTMLElement).dataset.name === selected;
      r.setAttribute("aria-selected", String(on));
      (r as HTMLElement).tabIndex = on ? 0 : -1;
    }
    markTile();
  }
  function select(name: string | null, o2: { focus?: boolean; scroll?: boolean; now?: boolean } = {}): void {
    selected = name;
    markSelected();
    const r = name ? rows.get(name) : null;
    if (r && o2.focus) r.focus({ preventScroll: true });
    if (r && o2.scroll !== false) r.scrollIntoView({ block: "nearest" });
    clearTimeout(settle);
    if (o2.now) showDetail();
    else settle = window.setTimeout(showDetail, SETTLE_MS);
  }
  /** The die: a map from the list, selected like a click (in the middle of the list, its panel open). */
  function pickRandom(): void {
    const name = randomMap(visible.filter((n) => n !== TUTORIAL_MAP), selected);
    if (!name) return;
    select(name, { focus: true, now: true, scroll: false });
    centerOn(rows.get(name) ?? null);
    if (matchMedia("(max-width: 52rem)").matches) root.classList.add("show-detail");
  }
  function play(name: string | null): void {
    if (!name) return;
    if (name === TUTORIAL_MAP) openTutorial(o.onPick);
    else o.onPick(name);
  }
  function showDetail(force = false): void {
    if (!selected || (selected === shownDetail && !force)) return;
    if (selected !== shownDetail) {
      panelTrack = 0;
      mapsUrlFollows(shownDetail, selected);
    }
    shownDetail = selected;
    const focusIn = detail.contains(document.activeElement) ? (document.activeElement as HTMLElement).className : null;
    if (selected === TUTORIAL_MAP) {
      detail.replaceChildren(
        tutorialPanel({
          pick: o.onPick,
          onHidden: (hidden) => {
            if (!hidden) return (render(), showDetail(true), detail.querySelector<HTMLElement>(".tut-hide")?.focus({ preventScroll: true }));
            // Gone from the list: the first map takes its place, and the toast says where the tutorial went.
            toast("Tutorial hidden. It's under Tutorial on the home screen.");
            selected = null;
            render();
            showDetail();
            (selected ? rows.get(selected) : null)?.focus({ preventScroll: true });
          },
        }),
      );
    } else {
      const m = byName.get(selected);
      if (!m) return;
      const old = detail.querySelector<HTMLElement>(".mbd-inner:not(.skeleton) > .mbd-art");
      detail.replaceChildren(mapPanel(m));
      fadeOut(old);
    }
    if (focusIn) detail.querySelector<HTMLElement>(`.${focusIn.split(" ")[0]}`)?.focus({ preventScroll: true });
  }
  /** The previous map's picture stays on top for 140 ms and fades out over the new one (opacity only). */
  function fadeOut(old: HTMLElement | null): void {
    if (!old || matchMedia("(prefers-reduced-motion: reduce)").matches || document.body.classList.contains("potato")) return;
    const art = detail.querySelector<HTMLElement>(".mbd-inner > .mbd-art");
    if (!art) return;
    old.style.height = `${art.offsetHeight}px`; // (the new one may have given room to its board)
    old.classList.add("mbd-art-old");
    art.after(old);
    old.addEventListener("animationend", () => old.remove(), { once: true });
  }
  /** The panel's board: the main track's, or the bonus picked over it. */
  const board = (m: MapEntry): HTMLElement =>
    mapBoard({
      map: m.name,
      style,
      track: panelTrack,
      ranked: ranked(m.name),
      label: styleLabel(style),
      onTimes: () => openMyTimes(m.name, style, panelTrack),
      onFull: () => boardDialog(m, style, panelTrack, o.current, o.onPick, (id) => applyStyle(id)),
    });
  /** Main / Bonus 1 / Bonus 2 over the board (a menu when there are more than three): which track it shows. */
  function trackWords(m: MapEntry, bonus: number): HTMLElement {
    const host = h("div.pick-words.mbd-tracks", { role: "radiogroup", "aria-label": "Track", title: "Bonuses are timed and ranked on their own, in every style" });
    const pick = (t: number) => {
      if (t === panelTrack) return;
      panelTrack = t;
      draw();
      detail.querySelector(".mbd-board")?.replaceWith(board(m));
      detail.querySelector(".mbd-medals")?.toggleAttribute("hidden", t > 0);
    };
    const word = (t: number) => h(`button.pick-word${t === panelTrack ? ".on" : ""}`, { type: "button", role: "radio", "aria-checked": String(t === panelTrack), onclick: () => pick(t) }, t ? trackName(t) : "Main");
    const all = Array.from({ length: bonus }, (_, i) => i + 1);
    function draw(): void {
      const had = host.contains(document.activeElement);
      const menu = () => pickWord(panelTrack ? trackName(panelTrack) : "Bonuses", () => all.map((t) => ({ label: trackName(t), checked: t === panelTrack, run: () => pick(t) })), { label: "Bonus", on: panelTrack > 0 });
      host.replaceChildren(word(0), ...(bonus <= 3 ? all.map(word) : [menu()]));
      if (had) host.querySelector<HTMLElement>(".on")?.focus({ preventScroll: true });
    }
    draw();
    return host;
  }
  function mapPanel(m: MapEntry): HTMLElement {
    const sum = online?.get(m.name);
    const t = tierOf(m, sum);
    const bonus = bonusCount(m);
    const current = m.name === o.current;
    // Yours on this device (map-time.ts).
    const onMap = mapTime.get(m.name);
    const meta = h(
      "p.mbd-meta",
      null,
      h(`span.mbd-tier.${t ? `t${t}` : "tx"}`, { title: t ? tierName(t) : "Unrated: no rank points" }, t ? `Tier ${tierNum(t)}, ${tierName(t)}` : "Unrated"),
      csgoTag(m),
      m.zoneWarning ? h("span.mbd-zone-warn", { title: zoneWarningNote(m.zoneWarning) }, m.zoneWarning) : null,
      m.author?.trim() ? authorSpan(m.author) : h("span", null, "Unknown author"),
      sum?.runners ? h("span", null, `${sum.runners.toLocaleString("en-US")} ${sum.runners === 1 ? "player" : "players"}`) : null,
      bonus ? h("span", { title: "Bonus tracks are timed and ranked separately, in every style" }, `${bonus} bonus track${bonus > 1 ? "s" : ""}`) : null,
      m.size && m.size > 48 << 20 ? h("span", { title: "Download size" }, fmtBytes(m.size)) : null,
      sum?.added ? h("span", null, `Added ${new Date(sum.added).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`) : null,
      onMap.attempts ? h("span", null, attemptsText(onMap.attempts)) : null,
      onMap.seconds >= 60 ? h("span", null, `${playedText(onMap.seconds)} played`) : null,
    );
    // Mobile's boards on a computer: Play starts the computer's own style, and says so.
    const go = styleDeviceProblem(style, TOUCH_PLAY) ? `Play ${styleLabel(selectedStyle())}` : "Play";
    const playBtn = h("button.btn.primary.mbd-play", { type: "button", onclick: () => play(m.name) }, current ? "Resume" : go);
    const star = h("button.btn.mbd-star", { type: "button", onclick: () => toggleFavorite(m.name) }, icon("star"));
    paintStar(star, m.name);
    const groups: HTMLButtonElement = h("button.btn.mbd-groups", { type: "button" }, "Groups");
    withMenu(groups, () => groupItems(m.name, groups), { label: "Groups" });
    const share = shareButton("btn mbd-share", () => ({ url: mapUrl(m.name), title: `${m.name} · bunnyhop.lol`, text: `${m.name} on bunnyhop.lol` }), `Link to ${m.name} copied`);
    return h(
      "div.mbd-inner",
      { "data-name": m.name },
      mapGallery(m.name, m.hero ?? m.thumbnail ?? sum?.thumbnailUrl ?? null, { className: "mbd-art" }),
      h(
        "div.mbd-main",
        null,
        h("header.mbd-title", null, h("div.mbd-name", null, h("h3", { title: m.name }, m.name), mapHeartButton(m.name, online)), meta),
        bonus ? trackWords(m, bonus) : null,
        !panelTrack ? mapMedals(m.name, style, { record: !!myId && sum?.wr?.id === myId }) : null,
        board(m),
        h("div.mbd-actions", null, playBtn, star, groups, share),
      ),
    );
  }

  /** The page's style changed (the switch, the full leaderboard's switch, the tutorial's Auto-strafe line, F3). */
  function applyStyle(id: StyleId): void {
    if (id === style) return;
    style = id;
    renderStyle();
    setSelectedStyle(id); // in game, the session switches style and restarts (style-picker listeners)
    void onlineMaps(id).then((on) => {
      online = on;
      forYouNews++;
      refilter();
      showDetail(true);
    });
  }

  // ---- input
  list.addEventListener("click", (e) => {
    const r = (e.target as HTMLElement).closest<HTMLElement>(".mb-row");
    if (!r) return;
    if ((e.target as HTMLElement).closest(".mb-star")) return toggleFavorite(r.dataset.name!);
    select(r.dataset.name!, { focus: true, now: true });
    if (matchMedia("(max-width: 52rem)").matches) root.classList.add("show-detail");
  });
  list.addEventListener("dblclick", (e) => {
    const r = (e.target as HTMLElement).closest<HTMLElement>(".mb-row");
    if (r && !(e.target as HTMLElement).closest(".mb-star") && !matchMedia("(max-width: 52rem)").matches) play(r.dataset.name!);
  });
  list.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const i = selected ? visible.indexOf(selected) : -1;
    const go = (j: number) => (e.preventDefault(), select(visible[Math.max(0, Math.min(visible.length - 1, j))] ?? null, { focus: true }));
    if (e.key === "ArrowDown") go(i + 1);
    else if (e.key === "ArrowUp") {
      if (i <= 0) (e.preventDefault(), search.focus());
      else go(i - 1);
    } else if (e.key === "PageDown") go(i + 8);
    else if (e.key === "PageUp") go(i - 8);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(visible.length - 1);
    else if (e.key === "Enter") {
      e.preventDefault();
      if (matchMedia("(max-width: 52rem)").matches) root.classList.add("show-detail");
      else play(selected);
    } else if (e.key === "ArrowRight") {
      const t = detail.querySelector<HTMLElement>(".mbd-play");
      if (t) (e.preventDefault(), t.focus());
    } else if (e.key.length === 1 && e.key !== "/" && /\S/.test(e.key)) search.focus(); // type to search
  });
  detail.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft" && !typing(e.target) && !(e.target as HTMLElement).closest(".card-art, .sw-opts")) {
      e.preventDefault();
      (selected ? rows.get(selected) : null)?.focus();
    }
  });
  search.addEventListener("input", () => {
    query = search.value;
    render();
  });
  search.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      select(selected && visible.includes(selected) ? selected : (visible[0] ?? null), { focus: true });
    } else if (e.key === "Enter") {
      e.preventDefault();
      play(selected && visible.includes(selected) ? selected : (visible[0] ?? null));
    } else if (e.key === "Escape" && search.value) {
      e.stopPropagation();
      e.preventDefault();
      search.value = query = "";
      render();
    }
  });
  root.addEventListener("keydown", (e) => {
    if (e.key === "/" && !typing(e.target)) {
      e.preventDefault();
      search.focus();
      search.select();
    } else if (e.key === "Escape" && closeMapPanel(root)) {
      e.preventDefault();
      e.stopPropagation();
    } else if (!typing(e.target) && !e.repeat && cycleKey() && e.code === cycleKey()) {
      e.preventDefault();
      applyStyle(nextStyle(style, e.shiftKey ? -1 : 1));
    }
  });
  // Stars: one this page made repaints in place (a map unstarred under "Favorites" stays until the list is filtered
  // again, so the list doesn't jump under the pointer); the account's list arriving re-filters.
  onFavoritesChange(root, (server) => {
    if (server) return void (maps.length && redraw());
    for (const n of visible) paintStar(rows.get(n)?.querySelector(".mb-star") ?? null, n);
    paintStar(detail.querySelector(".mbd-star"), shownDetail ?? "");
    renderSets();
  });
  syncFavorites();
  // Groups: a change this page made re-labels the set menu (a map taken out of the group on show stays until the list is
  // filtered again, like an unstar); the account's groups arriving, or the group on show going, re-filters.
  onMapGroupsChange(root, (server) => {
    const gone = collection.startsWith(GROUP) && !groupOf(collection);
    if (gone) collection = "all";
    if ((server || gone) && maps.length) return redraw();
    renderSets();
  });
  syncMapGroups();
  onPBChange(root, () => {
    if (maps.length) redraw();
  });
  // The board's rows follow the panel's height.
  const ro = new ResizeObserver(() => (root.isConnected ? refitBoard(detail.querySelector(".mbd-board")) : ro.disconnect()));
  ro.observe(detail);

  // ---- first paint: skeleton rows, then the list
  list.append(...Array.from({ length: 8 }, () => h("div.mb-row.skeleton", { "aria-hidden": "true" }, h("span.mb-thumb"), h("span.mb-name"))));
  detail.append(h("div.mbd-inner.skeleton", { "aria-hidden": "true" }, h("div.card-art.mbd-art"), h("div.mbd-main")));
  void (async () => {
    const pending = onlineMaps(style);
    // The map it opens on is known from the (local) index alone: its board starts now, beside the much bigger /maps
    // (map-board.ts keeps it for the panel). Unless /maps then says the map is unranked, that's the panel's request.
    const index = await fetchMapIndex();
    const preselect = () => {
      const last = localStorage.getItem("bunnyhop:last-map");
      // First visit (nothing played): the tutorial when it's on the list, else today's first map (first-map.ts).
      const fresh = !played.size && !last;
      return (
        [o.focus, fresh && tutorialPrompt() ? TUTORIAL_MAP : null, o.current, last, firstMapOfTheDay()].find(
          (n) => n && (n === TUTORIAL_MAP ? tutorialEnabled() : index.some((m) => m.name === n)),
        ) ?? null
      );
    };
    const early = preselect();
    if (early && early !== TUTORIAL_MAP && seq === browserSeq) preloadMapBoard(early, style);
    [maps, online] = [index, await pending];
    if (seq !== browserSeq) return;
    for (const m of maps) byName.set(m.name, m);
    played = playedMaps();
    const pref = preselect();
    selected = pref;
    render();
    if (pref) select(pref, { now: true, scroll: false });
    // The screen may still be on its way in (menu.ts swaps it in a view transition): focus and scroll once it's there.
    const cur = selected ? rows.get(selected) : null;
    const reveal = (tries: number) => {
      if (seq !== browserSeq) return;
      if (!root.isConnected) return void (tries && requestAnimationFrame(() => reveal(tries - 1)));
      // Rows excluded by this list's filters may still be in a previous, closed view.
      for (const r of rows.values()) if (!r.isConnected) r.remove();
      (cur ?? search).focus({ preventScroll: true });
      if (cur) centerOn(cur);
    };
    reveal(60);
    // Your WRs: the account's id against each record holder (once it answers).
    void me().then((u) => {
      myId = u?.id ?? null;
      if (myId) for (const n of visible) paint(n);
    });
  })();
  return root;
}
