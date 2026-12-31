// The map panel's board (ui/maps.ts, tutorial/learn.ts): your place with the two players ahead of you, then the fastest
// times, from the same GET /leaderboards read as the full board (ui/leaderboard.ts). One request per map the player
// settles on (callers debounce), aborted when they move on, cached for 30 s (shared-reads.ts: the pause menu, the WR
// ghost and the viewer's compare take it from there). Rows that don't fit the panel are left out rather than scrolled.

import { isTouchStyle } from "../styles";
import { TOUCH_PLAY } from "../touch/mode";
import { api, ApiUnavailable, type Leaderboard } from "../api";
import { getPB, placeOf } from "../pb";
import { TOP_ROWS, topBoard } from "../shared-reads";
import { formatTime } from "../timer";
import { h } from "./dom";
import { playerRow } from "./player-row";
import { bindRunStats } from "./run-stats";
import { fullLink, placeRows, placeText, skeletonRows } from "./your-place";

/** Your place gets its own rows when you're further down than this. */
const NEAR_TOP = 5;
/** The fastest times under it: as many of these as the panel has room for. */
const FASTEST = TOP_ROWS;

let inflight: AbortController | null = null;

function load(map: string, style: string, track: number): Promise<Leaderboard> {
  return topBoard(map, style, track, () => {
    inflight?.abort();
    return (inflight = new AbortController()).signal;
  });
}

/**
 * Starts a map's board before its panel is drawn (the map list knows the map it opens on before the /maps it waits
 * for); the panel then takes it from the cache.
 */
export function preloadMapBoard(map: string, style: string, track = 0): void {
  if (api.available()) void load(map, style, track).catch(() => {});
}

export interface MapBoardOptions {
  map: string;
  style: string;
  /** 0 = main (default), N = bonus N. */
  track?: number;
  /** false: an unranked map (no board at all); null: not known (offline API answer). */
  ranked: boolean | null;
  /** Heading over the fastest times (default "Fastest"). */
  title?: string;
  /** Next to it, e.g. the style's name. */
  label?: string;
  /** Next to it as well: how many players are on the board. */
  count?: boolean;
  /** "Full leaderboard": the paged board in a dialog. */
  onFull?: (() => void) | null;
  /** Every time you set here (ui/run-history.ts), offered once you have one on the board. */
  onTimes?: () => void;
}

type FitBoard = HTMLElement & { fit?: () => void };

/** Re-fits a board's rows to its panel (after the panel resized). */
export function refitBoard(el: Element | null): void {
  (el as FitBoard | null)?.fit?.();
}

const state = (title: string, text: string | null, cls = "") => h(`div.mbd-state${cls ? "." + cls : ""}`, null, h("b", null, title), text ? h("span", null, text) : null);

export function mapBoard(o: MapBoardOptions): HTMLElement {
  const track = o.track ?? 0;
  const online = o.ranked !== false && api.available();
  const local = getPB(o.map, o.style, track);
  const known = placeOf(o.map, o.style, track);
  const localLine = (prefix: string) => (local ? h("p.mbd-local", null, prefix, h("b", null, formatTime(local.time))) : "");
  const table = (label: string, rows: HTMLElement) => {
    const t = h("table.rb-table.pr-table.mbd-table", { "aria-label": label }, rows);
    bindRunStats(t); // hover / focus / hold a row: its stats card (ui/run-stats.ts)
    return t;
  };

  // Your place, over the fastest times: only when you're further down than those.
  const yourRows = h("tbody", null, ...skeletonRows(3));
  const yourSub = h("span.sec-sub", null, known ? placeText(known.rank, known.players) : "");
  const yours = h("div.mbd-yours", null, h("header.sec-head", null, h("h4", null, "Your place"), yourSub), table(`Your place on ${o.map}`, yourRows));
  yours.hidden = !online || !known || known.rank <= NEAR_TOP;

  // In your place's heading, or in the fastest times' when you're among them.
  const times = o.onTimes ? fullLink("Your times", o.onTimes) : null;
  const sub = h("span.sec-sub", null, o.label ?? "");
  const rows = h("tbody", null, ...skeletonRows(5));
  const body = h("div.mbd-body", null, table(`${o.map} leaderboard`, rows));
  const root = h("section.mbd-board", { "aria-label": o.title ?? "Leaderboard" }, yours, h("header.sec-head", null, h("h4", null, o.title ?? "Fastest"), sub, o.onFull && online ? fullLink("Full leaderboard", o.onFull) : null), body);
  const instead = (state: HTMLElement, prefix = "Your PB ") => {
    yours.hidden = true;
    body.replaceChildren(state, localLine(prefix));
  };

  if (o.ranked === false) {
    instead(state("Unranked", "Runs on this map aren't submitted, so it has no leaderboard. Your PBs are kept in this browser.", "unranked"));
    return root;
  }
  if (!api.available()) {
    instead(state("Leaderboards are offline", "Your runs are saved in this browser until the server is back.", "offline"));
    return root;
  }

  void load(o.map, o.style, track).then(
    (lb) => {
      sub.textContent = [o.label, o.count && lb.total ? `${lb.total.toLocaleString("en-US")} ${lb.total === 1 ? "player" : "players"}` : null].filter(Boolean).join(", ");
      if (!lb.entries.length) return instead(state("No records yet", isTouchStyle(o.style) && !TOUCH_PLAY ? "This board is for runs on a phone." : `Finish a run to set the first ${o.label ? o.label + " " : ""}record.`, "empty"));
      const me = lb.me;
      const inTop = !!me && me.rank <= NEAR_TOP;
      // (Not the rows that Your place already shows.)
      const top = lb.entries.filter((e) => !me || inTop || e.rank < me.rank - (lb.near?.ahead.length ?? 0)).slice(0, FASTEST);
      yours.hidden = !me || inTop;
      if (me && times) inTop ? sub.after(times) : yourSub.after(times);
      if (me && !inTop) {
        yourSub.textContent = placeText(me.rank, lb.total);
        yourRows.replaceChildren(...placeRows(lb));
      }
      // Gaps are to you once you have a time here, else to the record.
      const to = me ?? lb.wr ?? top[0];
      rows.replaceChildren(...top.map((e) => playerRow(e, { to, mine: e.runId === me?.runId })));
      const line = !me && local ? localLine("Your PB in this browser ") : null;
      if (line) body.append(line);
      requestAnimationFrame(fit);
    },
    (e: unknown) => {
      if (!root.isConnected) return; // replaced (and its request aborted) before it answered
      instead(e instanceof ApiUnavailable ? state("Leaderboards are offline", "Your runs are saved in this browser until the server is back.", "offline") : state("Couldn't load the leaderboard", null, "error"));
    },
  );

  // Rows past the panel's height are hidden (your place always stays, and the record's row: the picture and then the
  // map's facts make room for it, maps.css). Only when the panel bounds the board (desktop); on a phone the sheet scrolls
  // and every row shows. The map list calls it again when its panel resizes.
  function fit(): void {
    const list = [...rows.rows];
    for (const r of list) r.hidden = false;
    if (!body.isConnected || getComputedStyle(body).overflowY !== "hidden") return;
    const local = (body.querySelector(".mbd-local") as HTMLElement | null)?.offsetHeight ?? 0;
    const rh = list[0]?.getBoundingClientRect().height ?? 0;
    if (!rh) return;
    body.style.minHeight = `${Math.ceil(rh + local)}px`;
    const panel = root.closest(".mbd-inner");
    panel?.classList.remove("tight");
    panel?.classList.toggle("tight", panel.scrollHeight > panel.clientHeight);
    const n = Math.max(1, Math.floor((body.clientHeight - local) / rh));
    list.forEach((r, i) => (r.hidden = i >= n));
  }
  (root as FitBoard).fit = fit;
  return root;
}
