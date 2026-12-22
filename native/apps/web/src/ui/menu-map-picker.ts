// Main menu maps (Settings → Graphics → Menus): which maps play behind the main menu. A panel at the side, so the menu's
// own background is the preview: choosing a map puts it there (attract.ts showMenuMap). Automatic, or your own maps in
// their order; the rules are menu-maps.ts.

import { menuMapShows, onAttractInfo, showMenuMap } from "../attract";
import { MAX_BACKGROUND_BYTES, MENU_MAPS_CAP, MENU_MAP_MINUTES, fitsMenu, isMenuMap, moveMenuMap, toggleMenuMap, type MenuMapsEvery } from "../menu-maps";
import { getPB, verifiedPBs } from "../pb";
import { STYLE_DEFS } from "../styles";
import { formatTime } from "../timer";
import { dialogHead } from "./dialog";
import { modal } from "./account-panel";
import { button, segmented, syncSwitches, toggle, whileShown } from "./controls";
import { h } from "./dom";
import { isFavorite, onFavoritesChange, syncFavorites } from "./favorites";
import { icon } from "./icons";
import { tierWord } from "./map-tile";
import { fetchMapIndex, type MapEntry } from "./maps";
import { prefs } from "./settings";
import { playedMaps } from "./stats";
import { mapArt, observeThumbs } from "./thumbs";
import "./menu-map-picker.css";

/** Tiles made at a time: the rest as the list is scrolled. */
const PAGE = 60;
const RECENT = 12;
const mb = (m: MapEntry) => `${Math.round((m.size ?? 0) / (1 << 20))} MB`;

let open: HTMLDialogElement | null = null;

export function openMenuMapPicker(): void {
  if (open) return;
  const opener = document.activeElement as HTMLElement | null;
  const mm = () => prefs.get().menuMaps;
  let index: MapEntry[] = [];
  let byName = new Map<string, MapEntry>();
  /** What the background shows, and what's on its way there. */
  let shown: string | null = null;
  let coming: string | null = null;

  const d = modal("acct-dialog mmp", "Main menu maps", () => {
    open = null;
    offInfo();
    more.disconnect();
    document.body.classList.remove("menu-maps-open");
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  });
  open = d;

  const update = (fn: (p: ReturnType<typeof mm>) => void) => prefs.update((p) => fn(p.menuMaps));
  const show = (name: string) => showMenuMap(name);
  function pick(name: string): void {
    const was = isMenuMap(mm(), name);
    update((p) => toggleMenuMap(p, name));
    if (!was && isMenuMap(mm(), name)) show(name);
  }

  // --- Automatic or your own
  const which = segmented<"auto" | "mine">("Background", () => (mm().on ? "mine" : "auto"), (v) => {
    if (v === "auto") update((p) => (p.on = false));
    else if (mm().maps.length) update((p) => (p.on = true));
    else search.focus();
  }, [["auto", "Automatic"], ["mine", "My maps"]]);
  const auto = h("p.mmp-note", null, "Your latest PB, or a map picked for the day. Choose a map below to use your own.");
  const off = h("p.mmp-note.mmp-off", null, h("span", null, "Menu background is off."), button("Turn on", () => prefs.update((p) => (p.graphics.menuBackground = "live"))));

  // --- the chosen maps, in order
  const list = h("ol.mmp-list", { "aria-label": "Your maps, in order" });
  const turns = h(
    "div.mmp-turns",
    null,
    segmented<MenuMapsEvery>("Change map", () => mm().every, (v) => update((p) => (p.every = v)), [["visit", "Every visit"], ["minutes", `Every ${MENU_MAP_MINUTES} min`], ["day", "Every day"]]),
    toggle("Shuffle", () => mm().shuffle, (v) => update((p) => (p.shuffle = v))),
  );

  function chosenRow(name: string, i: number, n: number): HTMLElement {
    const m = byName.get(name);
    const move = (by: number) => {
      update((p) => moveMenuMap(p, name, i + by));
      // The same button of the same map, where it is now (or the other one at an end of the list).
      const row = list.children[i + by];
      const [up, down] = row?.querySelectorAll<HTMLButtonElement>(".mmp-move") ?? [];
      const next = by < 0 ? up : down;
      (next?.disabled ? (by < 0 ? down : up) : next)?.focus();
    };
    const gone = index.length > 0 && !m;
    const big = !!m && !fitsMenu(m);
    const state = gone ? "Not on the site any more" : big ? `Too big, ${mb(m)}` : name === coming ? "Loading" : name === shown ? "Showing now" : "";
    return h(
      "li",
      { class: name === shown ? "on" : "", "data-name": name },
      h("span.mmp-no", { "aria-hidden": "true" }, n > 1 ? String(i + 1) : ""),
      h("button.mmp-show", { type: "button", title: menuMapShows() ? `Show ${name} now` : name, disabled: gone || big || !menuMapShows(), onclick: () => show(name) }, mapArt(name, m?.thumbnail, { className: "mmp-thumb", eager: true }), h("span", null, h("b", null, name), state ? h("small", null, state) : null)),
      n > 1 ? h("button.mmp-move", { type: "button", "aria-label": `Move ${name} up`, disabled: i === 0, onclick: () => move(-1) }, icon("chevronLeft")) : null,
      n > 1 ? h("button.mmp-move", { type: "button", "aria-label": `Move ${name} down`, disabled: i === n - 1, onclick: () => move(1) }, icon("chevronRight")) : null,
      h("button.mmp-move", { type: "button", "aria-label": `Remove ${name}`, onclick: () => (pick(name), (list.children[Math.min(i, list.children.length - 1)]?.querySelector<HTMLElement>(".mmp-move:last-child") ?? search).focus()) }, icon("close")),
    );
  }
  function paintChosen(): void {
    const p = mm();
    auto.hidden = p.on;
    list.hidden = !p.on;
    turns.hidden = !p.on || p.maps.length < 2;
    off.hidden = prefs.get().graphics.menuBackground !== "off";
    list.replaceChildren(...(p.on ? p.maps.map((m, i) => chosenRow(m, i, p.maps.length)) : []));
  }

  // --- all maps
  const search = h("input.mmp-search", { type: "search", placeholder: "Search maps", "aria-label": "Search maps", spellcheck: "false", autocomplete: "off" }) as HTMLInputElement;
  const found = h("div.mmp-found");
  const end = h("p.mmp-note");
  let rest: MapEntry[] = [];
  let grid: HTMLElement | null = null;
  const more = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && fill(), { root: d, rootMargin: "600px" });

  function tile(m: MapEntry): HTMLElement {
    const fits = fitsMenu(m);
    const pb = fits ? newestPB(m.name) : null;
    return h(
      "button.map-tile.mmp-tile",
      { type: "button", "data-name": m.name, title: m.name, disabled: !fits, onclick: () => pick(m.name) },
      mapArt(m.name, m.thumbnail, { className: "map-tile-art" }),
      h("b.map-tile-name", null, m.name),
      h("span.map-tile-sub", null, ...(fits ? [tierWord(m.tier ?? null), pb ? ` PB ${formatTime(pb)}` : ""] : [`Too big, ${mb(m)}`])),
    );
  }
  /** Which tiles are chosen, and their place in the order. */
  function paintTiles(): void {
    const p = mm();
    const full = p.on && p.maps.length >= MENU_MAPS_CAP;
    for (const t of found.querySelectorAll<HTMLButtonElement>(".mmp-tile")) {
      const at = p.on ? p.maps.indexOf(t.dataset.name!) : -1;
      t.classList.toggle("on", at >= 0);
      t.setAttribute("aria-pressed", String(at >= 0));
      const m = byName.get(t.dataset.name!);
      t.disabled = at < 0 && (full || !m || !fitsMenu(m));
      const has = t.querySelector(".mmp-mark");
      if (at < 0) has?.remove();
      else if (has) has.textContent = String(at + 1);
      else t.append(h("span.mmp-mark", null, String(at + 1))); // (not in the picture: it empties itself as it loads)
    }
  }
  function section(title: string, maps: MapEntry[]): HTMLElement | null {
    if (!maps.length) return null;
    const g = h("div.map-tiles", null, ...maps.map(tile));
    found.append(h("section", null, h("h3", null, title), g));
    return g;
  }
  function fill(): void {
    if (!grid || !rest.length) return;
    grid.append(...rest.splice(0, PAGE).map(tile));
    observeThumbs(grid);
    paintTiles();
    if (!rest.length) more.unobserve(end);
  }
  function paintFound(): void {
    const q = search.value.trim().toLowerCase();
    found.replaceChildren();
    more.unobserve(end);
    if (q) {
      const hits = index.filter((m) => m.name.toLowerCase().includes(q));
      rest = [...hits.filter(fitsMenu), ...hits.filter((m) => !fitsMenu(m))];
      grid = section("Maps", rest.splice(0, PAGE));
      end.textContent = hits.length ? "" : "No map by that name.";
    } else {
      const recent = recentMaps().map((n) => byName.get(n)).filter((m): m is MapEntry => !!m);
      const fav = index.filter((m) => isFavorite(m.name));
      const first = new Set(fav);
      const last = recent.filter((m) => fitsMenu(m) && !first.has(m)).slice(0, RECENT);
      for (const m of last) first.add(m);
      section("Favorites", fav);
      section("Played last", last);
      rest = index.filter((m) => fitsMenu(m) && !first.has(m));
      const big = index.filter((m) => !fitsMenu(m)).length;
      grid = section(first.size ? "All maps" : "Maps", rest.splice(0, PAGE));
      end.textContent = big ? `${big} maps over ${MAX_BACKGROUND_BYTES >> 20} MB are too big for the menu.` : "";
    }
    observeThumbs(found);
    paintTiles();
    if (rest.length) more.observe(end);
  }

  search.addEventListener("input", paintFound);
  const body = h("div.mmp-body", null, off, which, auto, list, turns, search, found, end);
  d.append(dialogHead("Main menu maps", () => d.close()), body);
  let last = "";
  whileShown(body, () => {
    const now = JSON.stringify([mm(), prefs.get().graphics.menuBackground]);
    if (now === last) return;
    last = now;
    syncSwitches(body);
    paintChosen();
    paintTiles();
  });
  const offInfo = onAttractInfo((i, loading) => {
    shown = i?.map ?? null;
    coming = loading;
    paintChosen();
  });
  // The menu steps aside for the map behind it.
  if (menuMapShows()) document.body.classList.add("menu-maps-open");
  d.showModal();
  onFavoritesChange(found, paintFound);
  syncFavorites();
  void fetchMapIndex().then((maps) => {
    index = maps;
    byName = new Map(maps.map((m) => [m.name, m]));
    paintChosen();
    paintFound();
  });
}

/** Your maps by when you last finished one, the map you were last on first, then those only opened. */
function recentMaps(): string[] {
  const played = [...playedMaps()].reverse();
  const at = new Map<string, number>();
  for (const pb of verifiedPBs()) at.set(pb.map, Math.max(at.get(pb.map) ?? 0, pb.date ?? 0));
  for (const m of played) for (const s of STYLE_DEFS) at.set(m, Math.max(at.get(m) ?? 0, getPB(m, s.id)?.date ?? 0));
  const last = localStorage.getItem("bunnyhop:last-map");
  return [...new Set([...(last ? [last] : []), ...[...at].sort((a, b) => b[1] - a[1]).map(([m]) => m)])];
}

/** The time of the PB whose ghost would run on the map (ui/featured.ts chosenPick). */
function newestPB(map: string): number | null {
  let best: { time: number; date: number } | null = null;
  for (const s of STYLE_DEFS) {
    const pb = getPB(map, s.id);
    if (pb && (!best || (pb.date ?? 0) > best.date)) best = { time: pb.time, date: pb.date ?? 0 };
  }
  return best?.time ?? null;
}
