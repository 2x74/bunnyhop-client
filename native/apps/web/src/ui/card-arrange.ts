// Edit card → Runs and Page (v0.1.0): which runs the card shows, and the player page's status, favourite map and section
// order (profile-page.ts). Each pick saves itself like the card's other parts; ui/card-editor.ts owns the lists, the save
// line and Undo.

import { api, type Profile, type RunCard } from "../api";
import { verifiedPBs } from "../pb";
import { DEFAULT_PAGE, fullOrder, PAGE_SECTIONS, PAGE_STATUSES, type PageSection, type ProfilePage } from "../profile-page";
import { styleLabel } from "../styles";
import { formatTime } from "../timer";
import { trackName } from "../zones";
import { MAX_PINS, moved } from "./card-history";
import { h } from "./dom";
import { fetchMapIndex, type MapEntry } from "./maps";
import { dailyMarkIds } from "./profile-daily";
import { pointsRun } from "./points-run";
import { runArt } from "./run-art";

export interface ArrangeTools {
  /** A row in the drawn part: its look, name, what it is, and what a click does. */
  item: (look: HTMLElement | null, name: string, o: { id: string; state: () => { on: boolean; tag?: string | null; sub?: string | null }; pick: () => void }) => HTMLElement;
  list: (cls: string, els: HTMLElement[]) => HTMLElement;
  /** Draws the part again (a search, a list that arrived). */
  redraw: () => void;
}

/** A search field over a list: typing is not game input, and the caret survives the redraw. */
function search(cls: string, value: string, label: string, onInput: (v: string) => void): HTMLElement {
  const input = h(`input.nf-input.ce-map-q.${cls}`, { type: "search", value, placeholder: label, "aria-label": label, spellcheck: "false", autocomplete: "off" }) as HTMLInputElement;
  input.addEventListener("keydown", (e) => e.stopPropagation());
  input.addEventListener("input", () => {
    onInput(input.value);
    const again = document.querySelector<HTMLInputElement>(`.ce-body .${cls}`);
    again?.focus();
    again?.setSelectionRange(again.value.length, again.value.length);
  });
  return input;
}

const FOUND = 24;

/** The runs to choose from: your best by points, and any personal best by its map's name. */
export function runsPart(p: Profile, pins: { ids: () => string[]; toggle: (r: RunCard) => void; auto: () => void; known: (id: string) => RunCard | undefined }): (t: ArrangeTools) => HTMLElement[] {
  let best: RunCard[] | null = null;
  let asked = false;
  let q = "";
  return (t) => {
    if (!asked) {
      asked = true;
      api.playerPoints(p.player.id, "all", { limit: 20 }).then(
        (r) => ((best = r.records.map(pointsRun)), t.redraw()),
        () => ((best = []), t.redraw()),
      );
    }
    const all = (): RunCard[] => verifiedPBs().map((pb) => ({ runId: pb.runId, map: pb.map, tier: null, style: pb.style, track: pb.track ?? 0, ticks: pb.ticks, time: pb.time, jumps: 0, strafes: 0, sync: 0, date: "", rank: pb.rank ?? null, players: pb.players ?? null, points: null, pb: true, views: 0 }));
    const needle = q.trim().toLowerCase();
    const picked = pins.ids().map(pins.known).filter((r): r is RunCard => !!r);
    const pool = needle ? all().filter((r) => r.map.toLowerCase().includes(needle)).map((r) => pins.known(r.runId) ?? best?.find((b) => b.runId === r.runId) ?? r) : [...picked, ...(best ?? p.featured)];
    const rows = [...new Map(pool.map((r) => [r.runId, r])).values()].slice(0, needle ? FOUND : undefined);
    const out: HTMLElement[] = [h("p.ce-label", null, `Up to ${MAX_PINS} runs, in the order you pick them.`)];
    if (verifiedPBs().length > rows.length || needle) out.push(search("ce-run-q", q, "Find a map you've finished", (v) => ((q = v), t.redraw())));
    out.push(
      t.list("ce-grid-runs", [
        ...(needle ? [] : [t.item(h("span.pf-sw.pf-sw-auto", { "aria-hidden": "true" }, "Auto"), "Automatic", { id: "", state: () => ({ on: !pins.ids().length, sub: "Your best three" }), pick: pins.auto })]),
        ...rows.map((r) =>
          t.item(runArt(r.map), r.map, {
            id: r.runId,
            state: () => {
              const at = pins.ids().indexOf(r.runId);
              return { on: at >= 0, tag: at >= 0 ? String(at + 1) : null, sub: [formatTime(r.time), r.rank ? (r.rank === 1 ? "WR" : `#${r.rank}`) : null, r.track ? trackName(r.track) : null, r.style !== "autohop" ? styleLabel(r.style) : null].filter(Boolean).join(", ") };
            },
            pick: () => pins.toggle(r),
          }),
        ),
      ]),
    );
    if (needle && !rows.length) out.push(h("p.ce-label", null, "No finished map matches."));
    return out;
  };
}

/** The page's own settings. */
export function pagePart(p: Profile, save: (patch: Partial<ProfilePage>) => void): (t: ArrangeTools) => HTMLElement[] {
  const now = () => p.page ?? DEFAULT_PAGE;
  let maps: MapEntry[] | null = null;
  let q = "";
  return (t) => {
    if (!maps) void fetchMapIndex().then((m) => ((maps = m), t.redraw()));
    const needle = q.trim().toLowerCase();
    // Nothing typed: the one picked, then maps you have finished lately.
    const lately = [...new Set(verifiedPBs().map((pb) => pb.map))].slice(0, 5);
    const names = needle ? (maps ?? []).filter((m) => m.name.toLowerCase().includes(needle)).slice(0, 12).map((m) => m.name) : [...new Set([...(now().map ? [now().map!] : []), ...lately])];
    const shown = (s: PageSection) => (s === "mapper" ? !!p.mapper?.maps.length : s === "daily" ? dailyMarkIds(p.player.special).length > 0 : true);
    const order = fullOrder(now().order);
    const listed = order.filter(shown);
    const move = (id: PageSection, dir: 1 | -1) => {
      // Past the sections this player doesn't have, which keep their places.
      const next = moved(listed, id, dir);
      const it = next[Symbol.iterator]();
      save({ order: order.map((s) => (shown(s) ? (it.next().value as PageSection) : s)) });
      requestAnimationFrame(() => {
        const row = document.querySelector<HTMLElement>(`.ce-order [data-section="${id}"]`);
        (row?.querySelector<HTMLButtonElement>(`[data-dir="${dir}"]:not([disabled])`) ?? row?.querySelector<HTMLButtonElement>("button:not([disabled])"))?.focus({ preventScroll: true });
      });
    };
    const arrow = (id: PageSection, name: string, dir: 1 | -1, off: boolean) => h(`button.link-btn.ce-move`, { type: "button", disabled: off, "data-dir": String(dir), "aria-label": `Move ${name} ${dir < 0 ? "up" : "down"}`, title: dir < 0 ? "Move up" : "Move down", onclick: () => move(id, dir) }, dir < 0 ? "↑" : "↓");
    return [
      h("p.ce-label", null, "Status"),
      t.list("ce-grid-name.ce-grid-status", [
        t.item(null, "None", { id: "", state: () => ({ on: !now().status }), pick: () => save({ status: null }) }),
        ...PAGE_STATUSES.map((s) => t.item(null, s.name, { id: s.id, state: () => ({ on: now().status === s.id }), pick: () => save({ status: s.id }) })),
      ]),
      h("p.ce-label", null, "Favourite map"),
      search("ce-fav-q", q, "Find a map", (v) => ((q = v), t.redraw())),
      t.list("ce-grid-runs", [
        ...(needle ? [] : [t.item(h("span.pf-sw.pf-sw-auto", { "aria-hidden": "true" }), "None", { id: "", state: () => ({ on: !now().map }), pick: () => save({ map: null }) })]),
        ...names.map((m) => t.item(runArt(m), m, { id: `fav:${m}`, state: () => ({ on: now().map === m }), pick: () => save({ map: m }) })),
      ]),
      needle && maps && !names.length ? h("p.ce-label", null, "No map matches.") : h("span", { hidden: true }),
      h("p.ce-label.ce-order-h", null, "Order on your page", now().order ? h("button.link-btn", { type: "button", onclick: () => save({ order: null }) }, "Standard order") : null),
      h("ol.ce-order", null, ...listed.map((s, i) => { const name = PAGE_SECTIONS.find((x) => x.id === s)!.name; return h("li", { "data-section": s }, h("span", null, name), arrow(s, name, -1, i === 0), arrow(s, name, 1, i === listed.length - 1)); })),
    ];
  };
}
