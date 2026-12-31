// Your place on a map's board: the two players just ahead of you, you, and who is right behind, each with the time
// between. The map panel (ui/map-board.ts) shows the first part over the fastest times; the pause menu's This map tab
// adds the record above it. The rows come with the board's top 10 in one request (shared-reads.ts topBoard, apps/api
// ?near=), so asking for your place costs no read of its own.

import { api, type Leaderboard, type LeaderboardEntry } from "../api";
import { getPB, placeOf } from "../pb";
import { topBoard } from "../shared-reads";
import { formatTime } from "../timer";
import { h } from "./dom";
import { icon } from "./icons";
import { playerRow } from "./player-row";
import { bindRunStats } from "./run-stats";
import "./your-place.css";

export interface PlaceRowsOptions {
  /** Rows after yours (default 0). */
  behind?: number;
  /** The record on top, with how many players stand between it and the rest. */
  record?: boolean;
  race?: ((e: LeaderboardEntry) => void) | null;
}

/** The rows around you on `lb`, nearest last; empty when you aren't on it. An older API knows only your own row. */
export function placeRows(lb: Leaderboard, o: PlaceRowsOptions = {}): HTMLTableRowElement[] {
  const me = lb.me;
  if (!me) return [];
  const near = [...(lb.near?.ahead ?? []), me, ...(lb.near?.behind ?? []).slice(0, o.behind ?? 0)];
  const row = (e: LeaderboardEntry) => playerRow(e, { to: me, mine: e.runId === me.runId, race: o.race });
  const rows = near.map(row);
  const first = lb.wr ?? lb.entries[0];
  if (o.record && first && !near.some((e) => e.runId === first.runId)) {
    const between = near[0].rank - first.rank - 1;
    if (between > 0) rows.unshift(h("tr.pr-between", null, h("td", { colspan: 5 }, `${between.toLocaleString("en-US")} between`)) as HTMLTableRowElement);
    rows.unshift(row(first));
  }
  return rows;
}

/** "#107 of 603" */
export const placeText = (rank: number, of: number | null | undefined) => `#${rank.toLocaleString("en-US")}${of ? ` of ${of.toLocaleString("en-US")}` : ""}`;

export const skeletonRows = (n: number): HTMLElement[] =>
  Array.from({ length: n }, () => h("tr.rb-skel", { "aria-hidden": "true" }, h("td.rb-rank", null, h("span.rb-sk")), h("td", null, h("span.rb-sk")), h("td", null, h("span.rb-sk"))));

/** "Full leaderboard ›" at a heading's right end. */
export const fullLink = (label: string, onclick: () => void): HTMLElement => h("button.link-btn.more-link", { type: "button", onclick }, label, icon("chevronRight"));

export interface YourPlaceOptions {
  map: string;
  style: string;
  track?: number;
  /** false: the map isn't ranked; null: not known. */
  ranked?: boolean | null;
  race?: ((e: LeaderboardEntry) => void) | null;
  onFull: () => void;
  /** Every time you set here (ui/run-history.ts), offered once you have one on the board. */
  onTimes?: () => void;
}

/** The pause menu's section: heading, your place, the record and the rows around you. Without a time: the fastest three. */
export function yourPlace(o: YourPlaceOptions): HTMLElement {
  const track = o.track ?? 0;
  const known = placeOf(o.map, o.style, track);
  const title = h("h3", null, "Your place");
  const sub = h("span.sec-sub", null, known ? placeText(known.rank, known.players) : "");
  const rows = h("tbody", null, ...skeletonRows(known ? 5 : 3));
  const table = h("table.rb-table.pr-table", { "aria-label": `Your place on ${o.map}` }, rows);
  bindRunStats(table);
  const body = h("div.yp-body", null, table);
  const times = o.onTimes ? fullLink("Your times", o.onTimes) : null;
  if (times) times.hidden = true;
  const online = o.ranked !== false && api.available();
  const root = h("section.your-place", null, h("header.sec-head", null, title, sub, times, online ? fullLink("Full leaderboard", o.onFull) : null), body);
  const local = getPB(o.map, o.style, track);
  const say = (text: string) => body.replaceChildren(h("p.sec-note", null, text, local ? [" Your best on this device is ", formatTime(local.time), "."].join("") : null));
  if (o.ranked === false) say("This map isn't ranked, so it has no leaderboard.");
  else if (!api.available()) say("Leaderboards are offline. Your runs are kept in this browser until the server is back.");
  else
    void topBoard(o.map, o.style, track).then(
      (lb) => {
        if (lb.me) {
          sub.textContent = placeText(lb.me.rank, lb.total);
          if (times) times.hidden = false;
          rows.replaceChildren(...placeRows(lb, { record: true, behind: 1, race: o.race }));
        } else if (lb.entries.length) {
          title.textContent = "Fastest";
          sub.textContent = `${lb.total.toLocaleString("en-US")} ${lb.total === 1 ? "player" : "players"}`;
          const first = lb.wr ?? lb.entries[0];
          rows.replaceChildren(...lb.entries.slice(0, 3).map((e) => playerRow(e, { to: first, race: o.race })));
          body.append(h("p.sec-note", null, local ? `Your ${formatTime(local.time)} isn't on the board.` : "Finish the map to get a place here."));
        } else {
          sub.textContent = "";
          say("Nobody has finished this one yet. The first finish is the record.");
        }
      },
      () => say("Couldn't load the leaderboard."),
    );
  return root;
}
