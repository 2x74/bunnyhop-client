// A board row's stats card: rest the pointer on a leaderboard row (half a second after a real move: a menu that opens
// under a resting cursor shows nothing) or move keyboard focus into it, or press and hold it on a touch screen, and a
// small card shows what the row doesn't say about the run: when and where it was
// played, the client and its frame rate, the mouse, and the player's attempts on the map (GET /runs/:id/stats, apps/api
// src/run-stats.ts). Rows opt in with data-run (the run id) and data-run-title (the card's heading); bindRunStats on a
// board's root does the rest. Clicks on the row are untouched (a hold that opened the card eats its own click).
//
// One card at a time, in the top layer (a manual popover, so it shows above the board's modal dialog), opened at the
// pointer like a tooltip (under the row for keyboard focus and a touch hold), never off-screen. It never takes the
// pointer. Cards are fetched on first show and kept per run
// for the page's life; a run without one (old, not public, offline) shows nothing. Rows may carry data-run-points (the
// board read's points for the record), which replaces the card's slower number.

import { api, type RunStats } from "../api";
import { fmtPoints } from "../ranking";
import { styleDef, styleLabel } from "../styles";
import { toolStrafed } from "../tas/modes";
import { trackName } from "../zones";
import { h } from "./dom";
import { pointerMoved, watchPointer } from "./pointer-moved";
import "./run-stats.css";

/** How long the pointer rests on a row before the card shows. */
const SHOW_MS = 500;
/** Keyboard focus: at once, bar the rows Tab is only passing through. */
const FOCUS_MS = 100;
/** Press-and-hold time on a touch screen. */
const HOLD_MS = 500;
/** A hold that moves this far (px) is a scroll, not a hold. */
const HOLD_SLOP = 10;
/** Gap between the row and the card, and the card and the viewport's edge (px). */
const GAP = 6;
const EDGE = 8;

/** Cards by run id: the answer, or null for a run without one. Failed requests are forgotten (tried again later). */
const cache = new Map<string, Promise<RunStats | null>>();

function load(id: string): Promise<RunStats | null> {
  let p = cache.get(id);
  if (!p) {
    p = api.runStats(id).catch((e: unknown) => {
      if ((e as { status?: number })?.status !== 404) cache.delete(id);
      return null;
    });
    cache.set(id, p);
  }
  return p;
}

/** Common mouse polling rates: an estimate near one of them is shown as it. */
const POLL_RATES = [125, 250, 500, 1000, 2000, 4000, 8000];

/** "Browser", "Desktop app 0.2.2", "Native client 0.6.2" from the server's label (which browser stays private). */
export function clientText(c: NonNullable<RunStats["client"]>): string {
  if (c.kind === "native") return c.label.replace(/^Native\b/, "Native client");
  if (c.kind === "desktop") return c.label.replace(/^Desktop\b/, "Desktop app");
  return "Browser";
}

/** An estimated polling rate: the common rate within 15 %, else to the nearest 10 Hz. */
export function pollText(hz: number): string {
  const near = POLL_RATES.find((r) => Math.abs(hz - r) <= r * 0.15);
  return `${(near ?? Math.round(hz / 10) * 10).toLocaleString("en-US")} Hz`;
}

/** Shapes players name, by width / height. */
const SHAPES: [number, string][] = [[4 / 3, "4:3"], [5 / 4, "5:4"], [16 / 10, "16:10"], [16 / 9, "16:9"], [21 / 9, "21:9"], [32 / 9, "32:9"]];

/** The runner's view: "4:3 stretched · FOV 90", "4:3 black bars · FOV 90", "16:9 · FOV 100". */
export function viewText(v: NonNullable<RunStats["view"]>): string {
  const named = SHAPES.find(([aspect]) => Math.abs(v.aspect - aspect) < 0.02)?.[1];
  // 2560×1080 and 3440×1440 are sold as 21:9.
  const shape = named ?? (v.aspect > 2.3 && v.aspect < 2.45 ? "21:9" : `${plain(v.aspect)}:1`);
  const fill = v.fill === "stretched" ? " stretched" : v.fill === "bars" ? " black bars" : "";
  return `${shape}${fill} · FOV ${plain(v.fov)}`;
}

/** Time played, to the minute: "3h 12m", "12m", "under a minute". */
export function playedFor(seconds: number): string {
  const min = Math.floor(seconds / 60);
  if (min < 1) return "under a minute";
  const hr = Math.floor(min / 60);
  return hr ? `${hr.toLocaleString("en-US")}h ${min % 60}m` : `${min}m`;
}

const num = (n: number, digits = 0) => n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** Up to two decimals, without trailing zeros (sensitivity 1.2, 0.85). */
const plain = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
/** A sensitivity: up to four decimals (1.234), without trailing zeros. */
const sens = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 4 });

/** The card's rows, [label, value], only for what the run recorded. */
export function statsRows(s: RunStats): { run: [string, string][]; setup: [string, string][]; play: [string, string][] } {
  const run: [string, string][] = [];
  const t = Date.parse(s.date);
  if (Number.isFinite(t)) run.push(["Played", new Date(t).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })]);
  run.push(["Board", `${styleLabel(s.style)}${s.track ? ` · ${trackName(s.track)}` : ""}`]);
  if (s.points !== undefined) run.push(["Points", fmtPoints(s.points)]);
  if (s.jumps != null) run.push(["Jumps", num(s.jumps)]);
  const tool = toolStrafed(s.style, s.strafes ?? -1); // (TAS: the tool did them, there is no 0 and 0.0% to show)
  if (s.strafes != null && !tool) run.push(["Strafes", num(s.strafes)]);
  if (s.sync != null && !tool) run.push(["Sync", `${num(s.sync, 1)}%`]);
  // Speed and gain as the replay viewer shows them (stored at verification since v0.0.43; older runs have none).
  if (s.gain !== undefined) run.push(["Gain", `${num(s.gain, 1)}%`]);
  if (s.speed) {
    run.push(["Start speed", `${num(s.speed.start)} u/s`]);
    run.push(["Top speed", `${num(s.speed.top)} u/s`]);
    run.push(["Average speed", `${num(s.speed.avg)} u/s`]);
  }
  // (Not on autohop styles: holding jump makes every hop perfect.)
  if (s.perf != null && !styleDef(s.style)?.autohop) run.push(["Perfect hops", `${num(s.perf, 1)}%`]);
  run.push(["Replay views", num(s.views ?? 0)]);

  const setup: [string, string][] = [];
  if (s.client) setup.push(["Client", clientText(s.client)]);
  if (s.version) setup.push(["Game version", `v${s.version}`]);
  if (s.fps !== undefined) setup.push(["Average FPS", num(s.fps)]);
  const m = s.mouse ?? {};
  if (m.sensitivity !== undefined) setup.push(["Sensitivity", `${plain(m.sensitivity)}${m.dpi !== undefined ? ` · ${num(m.dpi)} DPI` : ""}`]);
  else if (m.dpi !== undefined) setup.push(["DPI", num(m.dpi)]);
  if (m.vertical !== undefined || m.invertY) setup.push(["Vertical sens", `${m.vertical !== undefined ? sens(m.vertical) : m.sensitivity !== undefined ? sens(m.sensitivity) : "Same"}${m.invertY ? ", inverted" : ""}`]);
  if (m.sensitivity !== undefined && m.dpi !== undefined) setup.push(["eDPI", plain(Math.round(m.sensitivity * m.dpi * 100) / 100)]);
  if (m.pollHz !== undefined) setup.push(["Polling rate", pollText(m.pollHz)]);
  if (m.raw !== undefined) setup.push(["Raw input", m.raw ? "On" : "Off"]);
  if (s.turn) setup.push(["Turn speed", `${plain(s.turn.yawSpeed)}°/s · fast ×${plain(s.turn.angleSpeedKey)}`]);
  if (s.view) setup.push(["View", viewText(s.view)]);

  const play: [string, string][] = [];
  const p = s.play ?? {};
  if (p.attempt !== undefined) play.push(["On this map", `Attempt #${num(p.attempt)}${p.seconds !== undefined ? ` · ${playedFor(p.seconds)} played` : ""}`]);
  if (p.session !== undefined) play.push(["This session", `Attempt ${num(p.session)}${p.sessionSeconds ? ` · ${playedFor(p.sessionSeconds)} in` : ""}`]);
  return { run, setup, play };
}

/**
 * The row's points from its board read (data-run-points, apps/api boards.ts withPoints): "" when the board says the
 * record scores nothing, undefined when the row doesn't say (the card's own number stands then).
 */
function livePoints(row: HTMLElement): number | null | undefined {
  const v = row.dataset.runPoints;
  if (v === undefined) return undefined;
  const n = Number(v);
  return v !== "" && Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * The card with the board's points in place of its own. The card's number (record_points) waits for the next re-score
 * and the card is cached for an hour, so right after a run it had none and a dethroned WR kept the WR's (Throw, 11-02).
 */
export function withLivePoints(s: RunStats, pts: number | null | undefined): RunStats {
  if (pts === undefined) return s;
  const { points: _old, ...rest } = s;
  return pts === null ? rest : { ...rest, points: pts };
}

/** data-run-points for a board row (see livePoints): "" when the board read has no points for it. */
export const runPointsAttr = (points: number | undefined): string => (points !== undefined && points > 0 ? String(points) : "");

const list = (rows: [string, string][]) => h("dl.rs-list", null, ...rows.flatMap(([k, v]) => [h("dt", null, k), h("dd", null, v)]));

function cardBody(title: string, s: RunStats): Node[] {
  const { run, setup, play } = statsRows(s);
  return [
    h("p.rs-head", null, title),
    list(run),
    setup.length ? list(setup) : null,
    play.length ? list(play) : null,
  ].filter((n): n is HTMLDListElement | HTMLParagraphElement => !!n);
}

const skeleton = (title: string): Node[] => [h("p.rs-head", null, title), h("div.rs-skel", { "aria-hidden": "true" }, ...Array.from({ length: 6 }, () => h("span.rb-sk")))];

/** The one card on the page. */
let card: HTMLElement | null = null;
const canPopover = typeof HTMLElement !== "undefined" && "showPopover" in HTMLElement.prototype;

function cardEl(): HTMLElement {
  if (!card) {
    card = h("div.rs-card", { role: "tooltip", id: "run-stats-card", ...(canPopover ? { popover: "manual" } : {}) });
    card.hidden = true;
  }
  if (!card.isConnected) document.body.append(card);
  return card;
}

/** How far from the pointer's tip the card's corner sits (clear of the cursor's arrow). */
const PTR_X = 14;
const PTR_Y = 18;

/**
 * Where the card goes for a pointer at (x, y): below and right of it, like a tooltip; left of it when there's no room
 * on the right, above it when there's none below; always inside the viewport.
 */
export function cardAtPointer(w: number, ht: number, vw: number, vh: number, x: number, y: number): { left: number; top: number } {
  const maxL = Math.max(EDGE, vw - EDGE - w);
  const maxT = Math.max(EDGE, vh - EDGE - ht);
  const left = x + PTR_X <= maxL ? x + PTR_X : x - PTR_X - w;
  const top = y + PTR_Y <= maxT ? y + PTR_Y : y - PTR_X - ht;
  return { left: Math.min(Math.max(EDGE, left), maxL), top: Math.min(Math.max(EDGE, top), maxT) };
}

/**
 * At the pointer (cardAtPointer). Without one (keyboard focus, a touch hold: `y` null): under the row, or above it
 * when there's no room below, centred on `x`; always inside the viewport.
 */
function place(el: HTMLElement, row: HTMLElement, x: number, y: number | null): void {
  const w = el.offsetWidth;
  const ht = el.offsetHeight;
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  let at: { left: number; top: number };
  if (y !== null) at = cardAtPointer(w, ht, vw, vh, x, y);
  else {
    const anchor = row.getBoundingClientRect();
    const below = anchor.bottom + GAP;
    const above = anchor.top - GAP - ht;
    at = { left: Math.min(Math.max(EDGE, x - w / 2), Math.max(EDGE, vw - EDGE - w)), top: below + ht <= vh - EDGE ? below : above >= EDGE ? above : Math.max(EDGE, vh - EDGE - ht) };
  }
  el.style.left = `${Math.round(at.left)}px`;
  el.style.top = `${Math.round(at.top)}px`;
}

/** What's shown or about to be: the row, where the pointer is (`y` null without one), when it last moved on the row, and a token so a stale load doesn't draw. */
let current: { row: HTMLElement; x: number; y: number | null; seq: number; at: number } | null = null;
let seq = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
/** The row whose card was closed with Escape: it stays closed until the pointer leaves the row. */
let muted: HTMLElement | null = null;

export function hideRunStats(): void {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  current?.row.removeAttribute("aria-describedby");
  current = null;
  if (card && !card.hidden) {
    card.hidden = true;
    if (canPopover && card.matches(":popover-open")) card.hidePopover();
  }
}

function show(row: HTMLElement, x: number, y: number | null): void {
  const id = row.dataset.run;
  // Not while a menu is open (a row's ⋯, ui/row-menu.ts): the card would cover it.
  if (!id || !row.isConnected || document.querySelector(".sm-menu")) return;
  const title = row.dataset.runTitle ?? "";
  const pts = livePoints(row);
  const my = ++seq;
  current = { row, x, y, seq: my, at: 0 };
  const el = cardEl();
  const draw = (nodes: Node[]) => {
    if (current?.seq !== my || !row.isConnected) return;
    el.replaceChildren(...nodes);
    el.hidden = false;
    if (canPopover && !el.matches(":popover-open")) el.showPopover();
    row.setAttribute("aria-describedby", el.id);
    place(el, row, current.x, current.y);
  };
  let settled = false;
  void load(id).then((s) => {
    settled = true;
    if (current?.seq !== my) return;
    if (s) draw(cardBody(title, withLivePoints(s, pts)));
    else hideRunStats();
  });
  // A card not cached yet: a skeleton until it arrives (a cached one draws in the next microtask, no flash).
  queueMicrotask(() => {
    if (!settled) draw(skeleton(title));
  });
}

/** Shows the row's card once `ms` have passed since the pointer last moved on it (`current.at`). */
function schedule(row: HTMLElement, x: number, y: number | null, ms: number): void {
  if (current?.row === row || muted === row) return;
  hideRunStats();
  current = { row, x, y, seq: ++seq, at: performance.now() };
  const wait = (left: number) => {
    timer = setTimeout(() => {
      timer = null;
      if (current?.row !== row) return;
      const rest = current.at + ms - performance.now();
      if (rest > 1) wait(rest);
      else show(row, current.x, current.y);
    }, left);
  };
  wait(ms);
}

let globalBound = false;
function bindGlobal(): void {
  if (globalBound) return;
  globalBound = true;
  watchPointer();
  // Escape closes the card first (not the dialog or menu under it).
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Escape" || !card || card.hidden) return;
      e.preventDefault();
      e.stopPropagation();
      muted = current?.row ?? null;
      hideRunStats();
    },
    true,
  );
  // Any other key (paging the board, typing in its search) or a press anywhere closes it too; Tab moves focus, which
  // moves the card itself (focusin / focusout).
  window.addEventListener("keydown", (e) => {
    if (card && !card.hidden && !["Escape", "Tab", "Shift", "Control", "Alt", "Meta"].includes(e.key)) hideRunStats();
  });
  window.addEventListener("pointerdown", () => card && !card.hidden && hideRunStats(), true);
  window.addEventListener("scroll", hideRunStats, { capture: true, passive: true });
  window.addEventListener("resize", hideRunStats, { passive: true });
  window.addEventListener("blur", hideRunStats);
}

const rowOf = (t: EventTarget | null): HTMLElement | null => (t instanceof Element ? t.closest<HTMLElement>("tr[data-run]") : null);

/** Stats cards for the rows under `root` that carry data-run (delegated: rows may be replaced freely). */
export function bindRunStats(root: HTMLElement): void {
  bindGlobal();
  const hover = (e: PointerEvent) => {
    if (e.pointerType === "touch") return;
    // A player's name or picture shows their hover card instead (ui/hover-card.ts).
    if (e.target instanceof Element && e.target.closest("[data-pcard]")) {
      if (current) hideRunStats();
      return;
    }
    const row = rowOf(e.target);
    if (!row) {
      if (current && e.type === "pointerover") hideRunStats(); // a header or a gap
    } else if (current?.row === row) {
      // Until it shows, the card follows the pointer along the row and waits for it to rest.
      if (timer !== null && pointerMoved(e)) Object.assign(current, { x: e.clientX, y: e.clientY, at: performance.now() });
    } else if (pointerMoved(e)) schedule(row, e.clientX, e.clientY, SHOW_MS);
    else if (current) hideRunStats(); // the rows scrolled or were replaced under a resting pointer
  };
  root.addEventListener("pointerover", hover);
  root.addEventListener("pointermove", hover);
  root.addEventListener("pointerout", (e) => {
    if (e.pointerType === "touch") return;
    const row = rowOf(e.target);
    if (!row || row.contains(e.relatedTarget as Node | null)) return;
    if (muted === row) muted = null;
    if (current?.row === row) hideRunStats();
  });
  root.addEventListener("focusin", (e) => {
    const row = rowOf(e.target);
    if (!row || !(e.target as Element).matches(":focus-visible")) return;
    const r = (e.target as Element).getBoundingClientRect();
    schedule(row, r.left + r.width / 2, null, FOCUS_MS);
  });
  root.addEventListener("focusout", (e) => {
    const row = rowOf(e.target);
    if (row && current?.row === row && !row.contains(e.relatedTarget as Node | null)) hideRunStats();
  });

  // Touch: press and hold a row. The click that ends a hold that opened the card is eaten; the next press anywhere
  // closes it (bindGlobal).
  let hold: { id: number; x: number; y: number; row: HTMLElement; timer: ReturnType<typeof setTimeout> } | null = null;
  let eat: HTMLElement | null = null;
  const cancelHold = () => {
    if (hold) clearTimeout(hold.timer);
    hold = null;
  };
  root.addEventListener("pointerdown", (e) => {
    cancelHold();
    eat = null; // a hold whose click never came (a long press often ends without one)
    if (e.pointerType !== "touch") return;
    const row = rowOf(e.target);
    if (!row) return;
    const { clientX: x, clientY: y } = e;
    hold = {
      id: e.pointerId, x, y, row,
      timer: setTimeout(() => {
        hold = null;
        eat = row;
        hideRunStats();
        show(row, x, null);
      }, HOLD_MS),
    };
  });
  root.addEventListener("pointermove", (e) => {
    if (hold && e.pointerId === hold.id && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > HOLD_SLOP) cancelHold();
  });
  root.addEventListener("pointerup", cancelHold);
  root.addEventListener("pointercancel", cancelHold);
  root.addEventListener(
    "click",
    (e) => {
      if (eat && rowOf(e.target) === eat) {
        e.preventDefault();
        e.stopPropagation();
      }
      eat = null;
    },
    true,
  );
  // The long press's own context menu (Android) and text selection callout would cover the card.
  root.addEventListener("contextmenu", (e) => {
    if (eat || (card && !card.hidden && current?.row === rowOf(e.target))) e.preventDefault();
  });
}
