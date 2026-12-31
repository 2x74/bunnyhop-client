// "Most medals" on the Stats screen's player boards (ui/stat-boards.ts): each kind's count in a column under its carrot, then
// all of them together. The filter over the table picks the column the players are ranked by: all, or one kind.

import type { MedalBoardId, StatBoardEntry } from "../api";
import { MEDAL_IDS, MEDAL_LOOK, type Medal } from "../medals";
import { segmented } from "./controls";
import { h } from "./dom";
import { medalMark } from "./medal";

/** Best first, as StatBoardEntry.medals counts them. */
const BEST_FIRST = [...MEDAL_IDS].reverse();
const boardFor = (m: Medal): MedalBoardId => `medals-${m}`;
const IDS: MedalBoardId[] = ["medals", ...BEST_FIRST.map(boardFor)];
export const isMedalBoard = (id: string): id is MedalBoardId => (IDS as string[]).includes(id);

/** The five columns, the ranked one marked. `cell` draws one: a kind, or null for all. */
const columns = (id: MedalBoardId, cell: (m: Medal | null, i: number) => Node | string | null, cls = (_i: number) => ""): Node =>
  h("span.sb-medals", null, ...[...BEST_FIRST, null].map((m, i) => h("span", { class: [(m ? boardFor(m) : "medals") === id ? "on" : "", cls(i)].filter(Boolean).join(" ") || null }, cell(m, i))));

export const MEDAL_BOARDS = IDS.map((id, at) => ({
  id,
  tab: "Most medals",
  column: "Medals",
  heads: (): Node => columns(id, (m) => (m ? medalMark(m) : "All")),
  value: (e: StatBoardEntry): Node => {
    // (An entry's `value` is the ranked number, so the total is the four together.)
    const four = e.medals ?? [0, 0, 0, 0];
    const all = [...four, four.reduce((a, b) => a + b, 0)];
    return columns(id, (_m, i) => all[i]!.toLocaleString(), (i) => (all[i] ? "" : "none"));
  },
  /** "692 medals", "120 Diamond medals" */
  unit: (e: StatBoardEntry): string => `${e.value.toLocaleString()} ${at ? `${MEDAL_LOOK[BEST_FIRST[at - 1]!].label} ` : ""}medal${e.value === 1 ? "" : "s"}`,
}));

/** All, Diamond, Gold, Silver, Bronze. */
export function medalFilter(cur: () => MedalBoardId, pick: (id: MedalBoardId) => void): HTMLElement {
  // (Only the control: a settings row would print the label.)
  const seg = segmented<MedalBoardId>("Medals to rank by", cur, (id) => id !== cur() && pick(id), IDS.map((id, i) => [id, i ? MEDAL_LOOK[BEST_FIRST[i - 1]!].label : "All"])).querySelector<HTMLElement>(".seg")!;
  seg.classList.add("sb-medal-filter");
  // (The word says which kind it is: the carrot is only a picture here.)
  seg.querySelectorAll("button").forEach((b, i) => {
    const mark = i ? medalMark(BEST_FIRST[i - 1]) : null;
    if (!mark) return;
    mark.setAttribute("alt", "");
    mark.removeAttribute("title");
    b.prepend(mark);
  });
  return seg;
}
