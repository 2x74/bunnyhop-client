// A player on a board, as a table row: place, player, time, the gap, Watch and Race. The compact lists (the map panel,
// the pause menu's Your place, the tutorial's board) draw playerRow; the full boards (ui/leaderboard.ts, with columns of
// their own) take the row's attributes and its buttons from here.

import type { LeaderboardEntry } from "../api";
import { withReplayViews } from "./replay-views";
import { formatTime } from "../timer";
import { openReplayViewer } from "../viewer/request";
import { gapTime, playerCell } from "./board-pager";
import { h } from "./dom";
import { medalMark } from "./medal";
import { navigate } from "./nav";
import { runPointsAttr } from "./run-stats";

export const rowTitle = (e: LeaderboardEntry) => `#${e.rank} · ${e.player.name}`;

/** A row's class and the attributes its stats card reads (ui/run-stats.ts bindRunStats). */
export const rowAttrs = (e: LeaderboardEntry, o: { mine?: boolean; found?: boolean } = {}) => ({
  class: [e.rank <= 3 ? `top${e.rank}` : "", o.mine ? "me" : "", o.found ? "found" : ""].filter(Boolean).join(" ") || null,
  "data-run": e.runId,
  "data-run-title": rowTitle(e),
  "data-run-points": runPointsAttr(e.points),
});

export const watchButton = (e: LeaderboardEntry): HTMLElement =>
  withReplayViews(h("button.link-btn", { type: "button", title: `Watch ${e.player.name}'s run in the replay viewer`, "aria-label": `Watch ${e.player.name}'s run`, onclick: () => openReplayViewer({ runId: e.runId, name: rowTitle(e) }) }, "Watch"), e.runId);

export const raceButton = (e: LeaderboardEntry, race: (e: LeaderboardEntry) => void): HTMLElement =>
  h("button.link-btn", { type: "button", title: `Race ${e.player.name}'s run as a ghost`, "aria-label": `Race ${e.player.name}'s run as a ghost`, onclick: () => race(e) }, "Race");

/** The gap from `e` to `to` (your row, or the record): "−0.189" when it's faster, "+0.494" when it's slower. */
export function gapTo(e: LeaderboardEntry, to: LeaderboardEntry): string {
  const d = e.time - to.time;
  return d < 0 ? gapTime(-d).replace("+", "−") : gapTime(d);
}

export interface PlayerRowOptions {
  mine?: boolean;
  /** Who the gap is to; none on that row itself. The first place says "record" instead. */
  to?: LeaderboardEntry | null;
  /** Watch on the row (default yes); Race when there's a run to race it in. */
  watch?: boolean;
  race?: ((e: LeaderboardEntry) => void) | null;
}

export function playerRow(e: LeaderboardEntry, o: PlayerRowOptions = {}): HTMLTableRowElement {
  const to = o.to && o.to.runId !== e.runId ? o.to : null;
  const gap = e.rank === 1 ? "record" : to ? gapTo(e, to) : "";
  const title = e.rank === 1 ? "The world record" : to ? `${gap.slice(1)} s ${e.time < to.time ? "faster" : "slower"} than ${to.rank === 1 ? "the record" : "you"}` : null;
  return h(
    "tr.rb-row",
    rowAttrs(e, o),
    h("td.rb-rank", null, e.rank.toLocaleString("en-US")),
    playerCell(e.player, () => navigate({ screen: "profile", id: e.player.id })),
    h("td.num.pr-time", null, medalMark(e.medal, { crown: e.rank === 1 }), formatTime(e.time)),
    h("td.num.pr-gap", { title }, gap),
    o.watch === false ? null : h("td.rb-acts", null, watchButton(e), o.race ? raceButton(e, o.race) : null),
  ) as HTMLTableRowElement;
}
