// A map's times on a phone: the Mobile board first, the computer boards one tap away, your own place under the list.
// The list scrolls inside its own box; the switch and your place stay put. The rows are the site's (ui/player-row.ts),
// the first read is the one every menu shares (shared-reads.ts topBoard).

import { api, ApiError, ApiUnavailable, type Leaderboard, type LeaderboardEntry } from "../api";
import { getPB } from "../pb";
import { topBoard } from "../shared-reads";
import { DEFAULT_STYLE, playableStyles, styleLabel } from "../styles";
import { formatTime } from "../timer";
import { PHONE_STYLE } from "../touch/mode";
import { h } from "../ui/dom";
import { likeButton } from "../ui/like";
import { playerRow } from "../ui/player-row";
import { placeText, skeletonRows } from "../ui/your-place";
import { boardStyle, type BoardKind } from "./logic";
import { watchButton } from "./watch";

/** Rows asked for at a time once the first ten are in. */
const MORE_ROWS = 20;

export interface BoardPick {
  kind: BoardKind;
  /** The computer board on show under PC: a style id, or a scope such as "all" on the rank board. */
  pc: string;
}

/**
 * Mobile | PC, and under PC a small list of the computer boards. `pcBoards`: [id, name] pairs, the first one the
 * default. Returns the element and what is picked.
 */
export function boardSwitch(o: { pick: BoardPick; pcBoards: readonly (readonly [string, string])[]; label: string; onPick: (p: BoardPick) => void }): HTMLElement {
  const pick = { ...o.pick };
  const button = (kind: BoardKind, text: string) =>
    h("button", { type: "button", role: "radio", "data-kind": kind, onclick: () => set({ kind }) }, text);
  const seg = h("div.seg.ph-seg", { role: "radiogroup", "aria-label": o.label }, button("mobile", styleLabel(PHONE_STYLE)), button("pc", "PC"));
  const select = h(
    "select.ph-select",
    { "aria-label": "PC board", onchange: () => set({ pc: select.value }) },
    ...o.pcBoards.map(([id, name]) => h("option", { value: id }, name)),
  ) as HTMLSelectElement;
  const paint = () => {
    for (const b of seg.querySelectorAll<HTMLElement>("button")) {
      const on = b.dataset.kind === pick.kind;
      b.classList.toggle("on", on);
      b.setAttribute("aria-checked", String(on));
    }
    select.value = pick.pc;
    select.hidden = pick.kind !== "pc" || o.pcBoards.length < 2;
  };
  const set = (p: Partial<BoardPick>) => {
    Object.assign(pick, p);
    paint();
    o.onPick({ ...pick });
  };
  paint();
  return h("div.ph-switch", null, seg, select);
}

/** The computer styles, Normal first: what PC can show on a map's board. */
export const pcStyles = (): [string, string][] => playableStyles(false).map((d) => [d.id, d.name] as [string, string]).sort((a, b) => Number(b[0] === DEFAULT_STYLE) - Number(a[0] === DEFAULT_STYLE));

const state = (title: string, text?: string | null, action?: HTMLElement | null) => h("div.ph-state", null, h("b", null, title), text ? h("span", null, text) : null, action ?? null);

export interface PhoneBoardOptions {
  map: string;
  /** 0 = main (default), N = bonus N. */
  track?: number;
  /** Where a tapped player goes (default: their profile, through ui/nav.ts). */
  kind?: BoardKind;
}

export function phoneBoard(o: PhoneBoardOptions): HTMLElement {
  const track = o.track ?? 0;
  let pick: BoardPick = { kind: o.kind ?? "mobile", pc: DEFAULT_STYLE };
  let seq = 0;
  const count = h("span.ph-board-count", { "aria-live": "polite" });
  const list = h("div.ph-board-list", { tabindex: "-1" });
  const you = h("div.ph-board-you");
  const root = h(
    "section.ph-board",
    { "aria-label": `${o.map} times` },
    h("header.ph-board-head", null, boardSwitch({ pick, pcBoards: pcStyles(), label: "Board", onPick: (p) => ((pick = p), show()) }), count),
    list,
    you,
  );
  const style = () => boardStyle(pick.kind, PHONE_STYLE, pick.pc, DEFAULT_STYLE);
  const table = (rows: HTMLElement[]) => h("table.rb-table.pr-table.ph-rows", { "aria-label": `${o.map}, ${styleLabel(style())}` }, h("tbody", null, ...rows));

  /** Under the list: your place on this board, or the time this phone has kept. */
  function yours(lb: Leaderboard | null): void {
    const local = getPB(o.map, style(), track);
    if (lb?.me) you.replaceChildren(h("span", null, "Your place"), h("b", null, placeText(lb.me.rank, lb.total)), h("span.ph-time", null, formatTime(lb.me.time)));
    else if (local) you.replaceChildren(h("span", null, "Your best"), h("span.ph-time", null, formatTime(local.time)));
    else you.replaceChildren();
    you.hidden = !you.firstChild;
  }

  function draw(lb: Leaderboard): void {
    const s = style();
    count.textContent = lb.total ? `${lb.total.toLocaleString("en-US")} ${lb.total === 1 ? "player" : "players"}` : "";
    yours(lb);
    if (!lb.entries.length) {
      list.replaceChildren(state("No times yet."));
      return;
    }
    const to = lb.me ?? lb.wr ?? lb.entries[0];
    // A row: the player (a tap opens their profile), the time, and Watch. A run somebody likes has its heart at the end of
    // the name's place, so no column moves for it; the others are liked from the replay (a double tap).
    const row = (e: LeaderboardEntry) => {
      const mine = e.runId === lb.me?.runId;
      const tr = playerRow(e, { to, mine, watch: false });
      if (e.likes) tr.querySelector(".rb-player")!.append(likeButton(e.runId, { likes: e.likes, own: mine, name: e.player.name }));
      tr.append(h("td.ph-watch-cell", null, watchButton(mine ? "your" : `${e.player.name}'s`, { runId: e.runId, name: `#${e.rank} ${e.player.name}` }, o.map)));
      return tr;
    };
    const body = table(lb.entries.map(row));
    list.replaceChildren(body);
    let shown = lb.entries.length;
    const more = h("button.ph-more", { type: "button", onclick: () => void load() }, "More times");
    const sync = () => (shown < lb.total ? list.append(more) : more.remove());
    const mine = seq;
    async function load(): Promise<void> {
      more.disabled = true;
      more.textContent = "Loading…";
      try {
        const next = await api.leaderboard(o.map, s, { offset: shown, limit: MORE_ROWS, track });
        if (mine !== seq) return;
        body.tBodies[0].append(...next.entries.map(row));
        shown += next.entries.length;
        if (!next.entries.length) shown = lb.total;
        more.textContent = "More times";
      } catch {
        more.textContent = "Couldn't load. Try again";
      }
      more.disabled = false;
      sync();
    }
    sync();
  }

  function show(): void {
    const mine = ++seq;
    const s = style();
    root.dataset.kind = pick.kind;
    count.textContent = "";
    list.scrollTop = 0;
    if (!api.available()) {
      yours(null);
      list.replaceChildren(state("Boards are offline."));
      return;
    }
    you.hidden = true;
    list.replaceChildren(table(skeletonRows(5)));
    topBoard(o.map, s, track).then(
      (lb) => mine === seq && draw(lb),
      (e: unknown) => {
        if (mine !== seq) return;
        yours(null);
        // A board the server doesn't have yet reads as an empty one.
        if (e instanceof ApiError && e.status >= 400 && e.status < 500 && pick.kind === "mobile") return void list.replaceChildren(state("No times yet."));
        list.replaceChildren(
          e instanceof ApiUnavailable
            ? state("Boards are offline.")
            : state("Couldn't load the board.", null, h("button.ph-btn", { type: "button", onclick: show }, "Try again")),
        );
      },
    );
  }
  show();
  return root;
}
