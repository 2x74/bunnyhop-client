// The player leaderboards on Stats → Game stats (apps/api src/stat-boards.ts): world records, level, medals, hardest clears,
// maps cleared, finishes, time played, most watched, top gifters, and the most liked players and runs. The section shows one board's top ten with the boards as tabs; "See all" opens the whole
// board in the leaderboard dialog (ui/leaderboard.ts), with the same tabs in its toolbar. The runs' rows open the replay and
// have the run's heart (ui/like.ts) for a number.

import "./stat-boards.css";
import { api, lastKnownMe, type StatBoardEntry, type StatBoardId, type StatBoardPage } from "../api";
import { styleLabel } from "../styles";
import { h } from "./dom";
import { clampTier, tierLabel } from "../tiers";
import { formatTime } from "../timer";
import { openReplayViewer } from "../viewer/request";
import { trackName } from "../zones";
import { pagedBoard, playerCell, type BoardPage } from "./board-pager";
import { openBoardDialog } from "./leaderboard";
import { isMedalBoard, MEDAL_BOARDS, medalFilter } from "./medal-board";
import { likeButton } from "./like";
import { tierWord } from "./map-tile";
import { medalMark } from "./medal";
import { navigate } from "./nav";

const n = (x: number) => x.toLocaleString();
const count = (one: string, many = `${one}s`) => (e: StatBoardEntry) => `${n(e.value)} ${e.value === 1 ? one : many}`;
const BOARDS: { id: StatBoardId; tab: string; column: string; value: (e: StatBoardEntry) => string | Node; unit: (e: StatBoardEntry) => string; heads?: () => Node }[] = [
  { id: "wrs", tab: "World records", column: "WRs", value: (e) => n(e.value), unit: count("world record") },
  // Plain like the ranking's Lv column (ui/ranks.ts): levels have no colour of their own. The XP beside it is what
  // orders players on the same level.
  {
    id: "level",
    tab: "Level",
    column: "Level",
    value: (e) => h("span.sb-level", null, h("span.sb-xp", null, `${n(e.xp ?? 0)} XP`), h("b", null, n(e.value))),
    unit: (e) => `level ${n(e.value)} · ${n(e.xp ?? 0)} XP`,
  },
  ...MEDAL_BOARDS,
  {
    id: "hardest",
    tab: "Hardest clears",
    column: "Hardest",
    // The tier in its colour, then how many maps of it.
    value: (e) => h("span.sb-hard", null, h("b", { style: `color:var(--tier-${clampTier(e.tier) ?? "x"})` }, tierLabel(e.tier)), ` × ${n(e.value)}`),
    unit: (e) => `${n(e.value)} ${tierLabel(e.tier)} ${e.value === 1 ? "map" : "maps"}`,
  },
  { id: "maps", tab: "Maps cleared", column: "Maps", value: (e) => n(e.value), unit: count("map") },
  { id: "finishes", tab: "Finishes", column: "Finishes", value: (e) => n(e.value), unit: count("finish", "finishes") },
  { id: "playtime", tab: "Time played", column: "Hours", value: (e) => (e.value / 3600).toLocaleString(undefined, { maximumFractionDigits: e.value < 36_000 ? 1 : 0 }), unit: (e) => `${(e.value / 3600).toLocaleString(undefined, { maximumFractionDigits: 1 })}h played` },
  { id: "views", tab: "Most watched", column: "Replay views", value: (e) => n(e.value), unit: count("view") },
  { id: "gifts", tab: "Top gifters", column: "Gifts", value: (e) => n(e.value), unit: count("gift") },
  { id: "likes", tab: "Most liked players", column: "Likes", value: (e) => n(e.value), unit: count("like") },
  { id: "likedruns", tab: "Most liked runs", column: "Likes", value: (e) => n(e.value), unit: count("like") },
];
const boardOf = (id: StatBoardId) => BOARDS.find((b) => b.id === id)!;

/** The tabs: every board, Most medals once (its kinds are the filter under them). */
const TABS = BOARDS.filter((b) => b.id === "medals" || !isMedalBoard(b.id));
const tabOf = (id: StatBoardId): StatBoardId => (isMedalBoard(id) ? "medals" : id);

/** A row of board tabs, with the medal filter under it on Most medals; `pick` is called with the new board. */
function boardTabs(cur: () => StatBoardId, pick: (id: StatBoardId) => void): HTMLElement {
  const bar = h("div.sb-tabs", { role: "tablist", "aria-label": "Leaderboard" });
  // The filter stays as it was left when another tab is looked at in between.
  let medals = ((id) => (isMedalBoard(id) ? id : "medals"))(cur());
  const filter = medalFilter(() => medals, (id) => pick((medals = id)));
  const draw = () => {
    const on = tabOf(cur());
    filter.hidden = on !== "medals";
    bar.replaceChildren(
      ...TABS.map((b) =>
        h(
          `button.sb-tab${b.id === on ? ".on" : ""}`,
          { type: "button", role: "tab", "aria-selected": String(b.id === on), tabindex: b.id === on ? "0" : "-1", onclick: () => b.id !== on && go(b.id) },
          b.tab,
        ),
      ),
    );
  };
  const go = (tab: StatBoardId) => (pick(tab === "medals" ? medals : tab), draw());
  bar.addEventListener("keydown", (e) => {
    const i = TABS.findIndex((b) => b.id === tabOf(cur()));
    const j = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : null;
    if (j === null) return;
    e.preventDefault();
    e.stopPropagation();
    go(TABS[(j + TABS.length) % TABS.length].id);
    bar.querySelector<HTMLElement>(".sb-tab.on")?.focus();
  });
  draw();
  return h("div.sb-nav", null, bar, filter);
}

const ofRuns = (b: StatBoardId) => b === "likedruns";
const idOf = (e: StatBoardEntry) => e.run?.id ?? e.player.id;

const head = (b: StatBoardId) => h("tr", null, h("th.rb-rank", { scope: "col" }, "#"), ofRuns(b) ? h("th", { scope: "col" }, "Run") : null, h("th", { scope: "col" }, "Player"), h("th.num", { scope: "col" }, boardOf(b).heads?.() ?? boardOf(b).column));

/** The run of a most liked row: the map and its tier, then the time and the style. A press plays it. */
function runCell(e: StatBoardEntry): HTMLElement {
  const r = e.run!;
  const style = r.track ? `${styleLabel(r.style)}, ${trackName(r.track)}` : styleLabel(r.style);
  return h(
    "td.sb-run",
    null,
    h(
      "button.sb-run-btn",
      { type: "button", title: `Watch ${e.player.name}'s run on ${r.map}`, onclick: () => openReplayViewer({ runId: r.id, name: e.player.name }) },
      h("b", null, r.map), tierWord(r.tier), h("span.sb-run-time", null, medalMark(r.medal, { crown: r.rank === 1 }), formatTime(r.time)), h("small", null, style),
    ),
  );
}

/** `at`: when the board was read (ms). */
function row(b: StatBoardId, e: StatBoardEntry, open: () => void, cls = "", at?: number): HTMLTableRowElement {
  return h(
    "tr.rb-row",
    { class: [e.rank <= 3 ? `top${e.rank}` : "", cls].filter(Boolean).join(" ") || null },
    h("td.rb-rank", null, String(e.rank)),
    e.run ? runCell(e) : null,
    playerCell(e.player, open),
    e.run ? h("td.num.sb-like", null, likeButton(e.run.id, { likes: e.value, asOf: at, own: e.player.id === lastKnownMe()?.id, name: e.player.name })) :
    // The value in words on hover: the Level board's XP is only here.
    h("td.num.rb-strong", { title: boardOf(b).unit(e) }, boardOf(b).value(e)),
  ) as HTMLTableRowElement;
}

/** The whole board in the leaderboard dialog, opened on `start`. */
export function openStatBoardDialog(start: StatBoardId): void {
  let cur = start;
  openBoardDialog({
    title: "Leaderboards",
    subtitle: "",
    label: "Player leaderboards",
    body: (close) => {
      const open = (e: StatBoardEntry) => () => (close(), navigate({ screen: "profile", id: e.player.id }));
      const board = pagedBoard<StatBoardEntry>({
        base: 0,
        get cols() {
          return ofRuns(cur) ? 4 : 3;
        },
        label: "Player leaderboard",
        keys: "global",
        head: () => head(cur) as HTMLTableRowElement,
        row: (e, ctx) => row(cur, e, open(e), [ctx.mine ? "me" : "", ctx.found ? "found" : ""].filter(Boolean).join(" "), ctx.at),
        you: (data, onPage) => (data?.me && !onPage ? h("span", null, ofRuns(cur) ? "Your best is " : "You're ", h("b", null, `#${data.me.rank}`), ` with ${boardOf(cur).unit(data.me)}`) : null),
        meta: (data) => h("span", null, h("b", null, n(data.total)), ` ${ofRuns(cur) ? "run" : "player"}${data.total === 1 ? "" : "s"}`),
        empty: () => h("div.rb-state.empty", null, h("strong", null, "Nobody here yet")),
        what: "the leaderboard",
        idOf,
        rankOf: (e) => e.rank,
        nameOf: (e) => (e.run ? `${e.player.name}, ${e.run.map}` : e.player.name),
        valueOf: (e) => boardOf(cur).unit(e),
      });
      const source = (id: StatBoardId) => ({
        key: `stat-board-${id}`,
        load: async (o: { offset: number; limit: number; around?: string }, signal?: AbortSignal): Promise<BoardPage<StatBoardEntry>> => ({
          ...(await api.statBoard(id, o, { signal })),
          pinned: [],
          above: null,
        }),
        search: async (q: string, signal: AbortSignal) => {
          const d = await api.statBoard(id, { q, limit: 8 }, { signal });
          return { entries: d.entries, matches: d.matches ?? d.entries.length };
        },
      });
      board.controls.append(boardTabs(() => cur, (id) => ((cur = id), board.show(source(id)))));
      board.show(source(cur));
      return h("div.leaderboard", null, board.root);
    },
  });
}

/** Game stats' section: the boards as tabs over one board's top ten. Loaded when shown, kept for five minutes. */
const top = new Map<StatBoardId, { at: number; data: Promise<StatBoardPage> }>();
let lastBoard: StatBoardId = "wrs";

export function statBoardsSection(): HTMLElement {
  const table = h("div.sb-top");
  const load = () => {
    const id = lastBoard;
    let hit = top.get(id);
    if (!hit || Date.now() - hit.at > 300_000) top.set(id, (hit = { at: Date.now(), data: api.statBoard(id, { limit: 10 }) }));
    table.setAttribute("aria-busy", "true");
    hit.data.then(
      (d) => {
        if (id !== lastBoard) return;
        table.replaceChildren(
          d.entries.length
            ? h(
                "table.rb-table",
                { "aria-label": `${boardOf(id).tab}, top ten` },
                h("thead", null, head(id)),
                h("tbody", null, ...d.entries.map((e) => row(id, e, () => navigate({ screen: "profile", id: e.player.id }), "", hit.at))),
              )
            : h("p.st-empty", null, "Nobody here yet."),
          d.me && !d.entries.some((e) => idOf(e) === idOf(d.me!)) ? h("p.sb-you", null, ofRuns(id) ? "Your best is " : "You're ", h("b", null, `#${d.me.rank}`), ` with ${boardOf(id).unit(d.me)}`) : "",
        );
      },
      () => {
        top.delete(id);
        if (id === lastBoard) table.replaceChildren(h("p.st-empty", null, "Couldn't load this leaderboard."));
      },
    ).finally(() => table.removeAttribute("aria-busy"));
  };
  load();
  return h(
    "section.st-block.sb",
    null,
    h("div.st-h-row", null, h("h3.st-h", null, "Leaderboards"), h("button.link-btn", { type: "button", onclick: () => openStatBoardDialog(lastBoard) }, "See all ›")),
    boardTabs(() => lastBoard, (id) => ((lastBoard = id), load())),
    table,
  );
}
