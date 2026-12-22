// Selected run style (Normal / Legit Scroll / W-Only / Sideways / Half-Sideways, and the assisted Auto-strafe; see
// styles.ts), and the control that picks one: the same word with a menu on every board and on the map list.
// The style is not a setting: it decides the physics + key rules of a run and keys PBs, ghosts and leaderboards.
// It is remembered across maps (localStorage) and applies to the main track and every bonus (styles.ts styleForTrack).

import { getPB } from "../pb";
import { withMenu, type MenuItem } from "../social/menu";
import { DEFAULT_STYLE, isStyleId, STYLE_DEFS, styleDef, type StyleId } from "../styles";
import { formatTime } from "../timer";
import { h } from "./dom";
import "./style-picker.css";

const KEY = "bunnyhop:style";
const listeners = new Set<(id: StyleId) => void>();

/** The player's chosen style. */
export function selectedStyle(): StyleId {
  try {
    const v = localStorage.getItem(KEY);
    return isStyleId(v) ? v : DEFAULT_STYLE;
  } catch {
    return DEFAULT_STYLE;
  }
}

export function setSelectedStyle(id: StyleId): void {
  if (id === selectedStyle()) return;
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* private mode: still applied for this page */
  }
  for (const l of listeners) l(id);
}

/** Called on every change of the selected style. Returns an unsubscribe function. */
export function onStyleChange(fn: (id: StyleId) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** A word that opens a menu of choices ("Normal ▾", "Most played ▾"): the picked one is the word. */
export function pickWord(text: string, items: () => MenuItem[], o: { label: string; cls?: string; align?: "left" | "right"; on?: boolean }): HTMLButtonElement {
  const b = h(`button.pick-word${o.cls ?? ""}${o.on ? ".on" : ""}`, { type: "button", title: o.label }, text) as HTMLButtonElement;
  b.setAttribute("aria-label", `${o.label}: ${text}`);
  return withMenu(b, items, { label: o.label, align: o.align });
}

export interface StylePickerOptions {
  value: StyleId;
  onPick: (id: StyleId) => void;
  /** Your time beside each style, on this map (and bonus). */
  map?: string;
  track?: number;
  align?: "left" | "right";
  /** The button's tooltip (default "Style"). */
  title?: string;
}

const styleItems = (ids: StyleId[], value: string, o: Pick<StylePickerOptions, "onPick" | "map" | "track">): MenuItem[] =>
  ids.map((id) => {
    const pb = o.map ? getPB(o.map, id, o.track ?? 0) : null;
    return { label: styleDef(id)?.name ?? id, hint: pb ? formatTime(pb.time) : undefined, title: styleDef(id)?.rule, checked: id === value, run: () => void (id !== value && o.onPick(id)) };
  });

/** The style as a word with its menu of all of them. */
export const stylePicker = (o: StylePickerOptions): HTMLButtonElement => {
  const b = pickWord(styleDef(o.value)?.name ?? o.value, () => styleItems(STYLE_DEFS.map((d) => d.id), o.value, o), { label: "Style", cls: ".style-pick", align: o.align });
  if (o.title) b.title = o.title;
  b.dataset.key = "style"; // the board keeps focus on it across a redraw (ui/leaderboard.ts)
  return b;
};

/** The styles most played besides Normal: the ones a rank board names without opening the menu. */
const SHOWN: StyleId[] = ["autohop", "autostrafe", "infinite", "lowgrav"];

/** The same choice as a row of words: `lead` ("Overall"), the most played styles, and the rest behind "More styles". */
export function styleWords(o: { value: string; styles: StyleId[]; lead?: [string, string][]; onPick: (id: string) => void; label: string; cls?: string }): HTMLElement {
  const word = (id: string, text: string) => h(`button.pick-word${id === o.value ? ".on" : ""}`, { type: "button", role: "radio", "aria-checked": String(id === o.value), "data-item": id, onclick: () => id !== o.value && o.onPick(id) }, text);
  const shown = SHOWN.filter((id) => o.styles.includes(id));
  const rest = o.styles.filter((id) => !shown.includes(id));
  const picked = rest.find((id) => id === o.value);
  return h(
    `div.pick-words${o.cls ?? ""}`,
    { role: "radiogroup", "aria-label": o.label },
    ...(o.lead ?? []).map(([id, text]) => word(id, text)),
    ...shown.map((id) => word(id, styleDef(id)?.name ?? id)),
    rest.length ? pickWord(picked ? (styleDef(picked)?.name ?? picked) : "More styles", () => styleItems(rest, o.value, { onPick: o.onPick }), { label: "More styles", on: !!picked }) : null,
  );
}

/** Small inline style tag, e.g. on the HUD map line or leaderboard headers. */
export function styleTag(id: string): HTMLElement {
  const d = styleDef(id);
  return h(`span.style-tag.st-${id}`, { title: d ? `${d.name}: ${d.rule}` : id }, d?.name ?? id);
}

/** True if the player has a PB (any map, style, track) saved in this browser. */
export function hasAnyClear(): boolean {
  try {
    for (let i = 0; i < localStorage.length; i++) if (localStorage.key(i)?.startsWith("bunnyhop:pb:")) return true;
  } catch {
    /* storage blocked: say nothing */
    return true;
  }
  return false;
}
