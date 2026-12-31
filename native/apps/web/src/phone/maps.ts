// Maps on a phone: a search, the tiers as words, and the maps as the site's tiles (ui/map-tile.ts) in a grid that
// scrolls inside its own box under them. A tap opens the map's sheet (phone/sheet.ts). Easiest tier first,
// and in a tier the maps most players have finished on a phone (logic.ts phoneOrder).

import type { MapSummary } from "../api";
import { listed } from "../map-list";
import { savedMaps } from "../offline/files";
import { PHONE_STYLE } from "../touch/mode";
import { h } from "../ui/dom";
import { icon } from "../ui/icons";
import { mapTile, tileMap } from "../ui/map-tile";
import { fetchMapIndex, onlineMaps, orderOf, tierOf, type MapEntry } from "../ui/maps";
import { observeThumbs } from "../ui/thumbs";
import type { PhoneHost } from "./host";
import { phoneOrder, tierKeyOf, tierWords } from "./logic";
import { onSavedChange } from "./saved";
import { openSheet } from "./sheet";

/** Tiles drawn at a time; the next lot joins when the list is scrolled near its end. */
const BATCH = 36;
/** The word for the maps on this phone, among the tiers. */
const SAVED = "saved";

/** `tools`: the section bar's own controls (phone/shell.ts): the search field and the tier words sit there. */
export function mapsPane(host: PhoneHost, o: { over: HTMLElement; tools: HTMLElement; onSheetClosed?: () => void }): HTMLElement {
  let maps: MapEntry[] = [];
  let online: Map<string, MapSummary> | null = null;
  /** Players with a Mobile time on a map. */
  let finished = (_: string) => 0;
  /** Kept on this phone (offline/files.ts). */
  let saved = new Set<string>();
  let q = "";
  let tier = "all";
  let shown: MapEntry[] = [];
  let drawn = 0;
  let sheet: { close: () => void } | null = null;

  const input = h("input", { type: "search", placeholder: "Find a map", "aria-label": "Find a map", autocomplete: "off", autocapitalize: "off", spellcheck: "false", enterkeyhint: "search", maxlength: 48 }) as HTMLInputElement;
  input.addEventListener("input", () => ((q = input.value.trim().toLowerCase()), draw()));
  // (Enter closes the keyboard: the list has already followed the typing.)
  input.addEventListener("keydown", (e) => e.key === "Enter" && input.blur());
  const tiers = h("div.ph-words.ph-tiers", { role: "radiogroup", "aria-label": "Tier" });
  const grid = h("div.ph-grid");
  const none = h("p.ph-none", { hidden: true }, "No maps match.");
  const more = h("div.ph-sentinel", { "aria-hidden": "true" });
  const list = h("div.ph-maps-list", null, grid, none, more);
  o.tools.append(h("label.ph-search", null, icon("search", { size: "1.1rem" }), input), tiers);
  const root = h("div.ph-maps", null, list);

  const keyOf = (name: string) => tierKeyOf(tierOf(byName.get(name) ?? { name }, online?.get(name)));
  let byName = new Map<string, MapEntry>();

  function open(name: string): void {
    const entry = byName.get(name);
    if (!entry || sheet) return;
    host.focus = name;
    sheet = openSheet({ entry, online: online?.get(name) ?? null, over: o.over, address: !host.inGame, onPlay: (n) => host.pick(n), onClose: () => ((sheet = null), (host.focus = null), o.onSheetClosed?.()) });
  }

  function paintTiers(): void {
    const words = tierWords(maps.map((m) => tierOf(m, online?.get(m.name))));
    if (saved.size) words.splice(1, 0, { key: SAVED, label: "Saved" });
    else if (tier === SAVED) tier = "all";
    tiers.replaceChildren(
      ...words.map((w) =>
        h(`button${w.key === tier ? ".on" : ""}${/^\d+$/.test(w.key) ? `.t${w.key}` : ""}`, { type: "button", role: "radio", "aria-checked": String(w.key === tier), onclick: () => ((tier = w.key), paintTiers(), draw()) }, w.label),
      ),
    );
  }

  function append(): void {
    const next = shown.slice(drawn, drawn + BATCH);
    drawn += next.length;
    grid.append(...next.map((m) => mapTile({ ...tileMap(m, online?.get(m.name)), players: finished(m.name) || null }, { onPick: () => open(m.name), title: m.name, record: false, style: PHONE_STYLE })));
    observeThumbs(grid);
  }

  function draw(): void {
    shown = maps.filter((m) => listed(m, { q, tier: tier === SAVED ? "all" : tier, inSet: (n) => tier !== SAVED || saved.has(n), tierKey: keyOf }));
    drawn = 0;
    grid.replaceChildren();
    list.scrollTop = 0;
    none.hidden = shown.length > 0;
    append();
  }

  if (typeof IntersectionObserver === "function") new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && drawn < shown.length && append(), { root: list, rootMargin: "400px" }).observe(more);

  grid.append(...Array.from({ length: 8 }, () => h("div.map-tile.ph-skel", { "aria-hidden": "true" })));
  const readSaved = () => savedMaps().then((all) => void (saved = new Set(all.map((m) => m.name))));
  const off = onSavedChange(() => (root.isConnected ? void readSaved().then(() => (paintTiers(), tier === SAVED || tier === "all" ? draw() : undefined)) : off()));
  void Promise.all([fetchMapIndex(), onlineMaps(PHONE_STYLE), onlineMaps(), readSaved()]).then(([index, on, normal]) => {
    if (saved.size && navigator.onLine === false) tier = SAVED;
    online = on ?? normal;
    finished = (name) => on?.get(name)?.runners ?? 0;
    byName = new Map(index.map((m) => [m.name, m]));
    const order = (m: MapEntry) => ({ ...orderOf(m, normal ?? online), tier: tierOf(m, online?.get(m.name)), onPhones: finished(m.name) });
    maps = [...index].sort((a, b) => phoneOrder(order(a), order(b)));
    if (!maps.length) {
      grid.replaceChildren();
      none.textContent = "Couldn't load the maps.";
      none.hidden = false;
      return;
    }
    paintTiers();
    draw();
    if (host.focus) open(host.focus);
  });
  return root;
}
