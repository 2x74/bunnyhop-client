// Ranks on a phone: the players' ranking and each map's times, the Mobile boards first with the computer ones a tap
// away (phone/board.ts boardSwitch). Players and Maps are two words over one list that scrolls in its own box; your own
// rank stays under it. The rows are the site's (ui/board-pager.ts playerCell), the reads are api.ranks and the map
// boards' shared one.

import { api, ApiError, ApiUnavailable, type RankBoard, type RankEntry } from "../api";
import { fmtPoints, isRankedStyle } from "../ranking";
import { playableStyles } from "../styles";
import { PHONE_MAPS, PHONE_STYLE } from "../touch/mode";
import { playerCell } from "../ui/board-pager";
import { h } from "../ui/dom";
import { icon } from "../ui/icons";
import { fetchMapIndex } from "../ui/maps";
import { navigate } from "../ui/nav";
import { mapArt, observeThumbs } from "../ui/thumbs";
import { placeText, skeletonRows } from "../ui/your-place";
import { boardSwitch, phoneBoard, type BoardPick } from "./board";
import type { PhoneHost } from "./host";

const PAGE = 50;
type View = "players" | "maps";

const state = (title: string, text?: string | null, action?: HTMLElement | null) => h("div.ph-state", null, h("b", null, title), text ? h("span", null, text) : null, action ?? null);

/** The computer rankings PC can show: Overall, then each ranked style. */
const pcScopes = (): [string, string][] => [["all", "Overall"], ...playableStyles(false).filter((d) => isRankedStyle(d.id)).map((d) => [d.id, d.name] as [string, string])];

function players(): HTMLElement {
  let pick: BoardPick = { kind: "mobile", pc: "all" };
  let seq = 0;
  const count = h("span.ph-board-count", { "aria-live": "polite" });
  const list = h("div.ph-board-list", { tabindex: "-1" });
  const you = h("div.ph-board-you", { hidden: true });
  const root = h(
    "section.ph-board.ph-rank-board",
    { "aria-label": "Player ranking" },
    h("header.ph-board-head", null, boardSwitch({ pick, pcBoards: pcScopes(), label: "Ranking", onPick: (p) => ((pick = p), show()) }), count),
    list,
    you,
  );
  const scope = () => (pick.kind === "mobile" ? PHONE_STYLE : pick.pc);
  const row = (e: RankEntry, mine: boolean) =>
    h(
      "tr.rb-row",
      { class: [e.rank && e.rank <= 3 ? `top${e.rank}` : "", mine ? "me" : ""].filter(Boolean).join(" ") || null },
      h("td.rb-rank", null, e.rank ? e.rank.toLocaleString("en-US") : "–"),
      playerCell(e.player, () => navigate({ screen: "profile", id: e.player.id })),
      h("td.num.pr-time", null, fmtPoints(e.points), h("small", null, " pts")),
    );
  const empty = () => state("No times yet.");

  function draw(b: RankBoard, s: string): void {
    const mine = seq;
    count.textContent = b.total ? `${b.total.toLocaleString("en-US")} ${b.total === 1 ? "player" : "players"}` : "";
    you.hidden = !b.me?.rank;
    if (b.me?.rank) you.replaceChildren(h("span", null, "Your rank"), h("b", null, placeText(b.me.rank, b.total)), h("span.ph-time", null, `${fmtPoints(b.me.points)} pts`));
    if (!b.entries.length) return void list.replaceChildren(pick.kind === "mobile" ? empty() : state("Nobody ranked yet."));
    const body = h("tbody", null, ...b.entries.map((e) => row(e, e.player.id === b.me?.player.id)));
    list.replaceChildren(h("table.rb-table.pr-table.ph-rows", { "aria-label": "Player ranking" }, body));
    let shown = b.entries.length;
    const more = h("button.ph-more", { type: "button", onclick: () => void load() }, "More players");
    const sync = () => (shown < b.total ? list.append(more) : more.remove());
    async function load(): Promise<void> {
      more.disabled = true;
      more.textContent = "Loading…";
      try {
        const next = await api.ranks(s, { offset: shown, limit: PAGE });
        if (mine !== seq) return;
        body.append(...next.entries.map((e) => row(e, e.player.id === b.me?.player.id)));
        shown += next.entries.length;
        if (!next.entries.length) shown = b.total;
        more.textContent = "More players";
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
    const s = scope();
    root.dataset.kind = pick.kind;
    count.textContent = "";
    you.hidden = true;
    list.scrollTop = 0;
    if (!api.available()) return void list.replaceChildren(state("Ranks are offline."));
    list.replaceChildren(h("table.rb-table.pr-table.ph-rows", null, h("tbody", null, ...skeletonRows(6))));
    api.ranks(s, { limit: PAGE }).then(
      (b) => mine === seq && draw(b, s),
      (e: unknown) => {
        if (mine !== seq) return;
        // A ranking the server doesn't have yet reads as an empty one.
        if (e instanceof ApiError && e.status >= 400 && e.status < 500 && pick.kind === "mobile") return void list.replaceChildren(empty());
        list.replaceChildren(e instanceof ApiUnavailable ? state("Ranks are offline.") : state("Couldn't load the ranking.", null, h("button.ph-btn", { type: "button", onclick: show }, "Try again")));
      },
    );
  }
  show();
  return root;
}

/** The phone picks down the side (across the top, upright), the picked one's times beside them. */
function mapTimes(host: PhoneHost): HTMLElement {
  let map: string = PHONE_MAPS[0];
  const side = h("nav.ph-rk-maps", { "aria-label": "Maps" });
  const board = h("div.ph-rk-board");
  const paint = () => {
    for (const b of side.querySelectorAll<HTMLElement>("button[data-name]")) {
      const on = b.dataset.name === map;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    }
    board.replaceChildren(phoneBoard({ map }));
  };
  const all = h("button.ph-rk-map.ph-rk-all", { type: "button", onclick: () => host.setTab("maps") }, h("b", null, "All maps"), icon("chevronRight", { size: "1rem" }));
  void fetchMapIndex().then((index) => {
    const names = PHONE_MAPS.filter((n) => index.some((m) => m.name === n));
    side.replaceChildren(
      ...names.map((n) => h("button.ph-rk-map", { type: "button", "data-name": n, onclick: () => ((map = n), paint()) }, mapArt(n, null, { className: "ph-rk-art" }), h("b", null, n))),
      all,
    );
    if (names.length && !names.includes(map as (typeof names)[number])) map = names[0];
    observeThumbs(side);
    paint();
  });
  return h("div.ph-rk-split", null, side, board);
}

/** `tools`: the section bar's own controls (phone/shell.ts): Players and Maps sit there. */
export function ranksPane(host: PhoneHost, tools: HTMLElement): HTMLElement {
  let view: View = "players";
  const body = h("div.ph-ranks-body", { id: "ph-ranks-body", role: "tabpanel" });
  const tab = (v: View, text: string) => h("button", { type: "button", role: "tab", id: `ph-rk-${v}`, "data-view": v, "aria-controls": "ph-ranks-body", onclick: () => show(v) }, text);
  const words = h("div.ph-words", { role: "tablist", "aria-label": "Ranks" }, tab("players", "Players"), tab("maps", "Maps"));
  function show(v: View): void {
    view = v;
    for (const b of words.querySelectorAll<HTMLElement>("button")) {
      const on = b.dataset.view === view;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", String(on));
    }
    body.setAttribute("aria-labelledby", `ph-rk-${view}`);
    body.replaceChildren(view === "players" ? players() : mapTimes(host));
  }
  show(view);
  tools.append(words);
  return h("div.ph-ranks", null, body);
}
