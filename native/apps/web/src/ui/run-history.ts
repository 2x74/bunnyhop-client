// "Times on this map": every finish a player has on one board, in a dialog over whatever is there (Profile > Runs, the
// map's panel in Maps, the pause menu's This map tab). The bests are a line stepping down and the other finishes quiet
// dots (run-history.ts works out where they sit); point at one, or go through them with the arrows, for its time and date,
// and a click watches it. One button puts the first run beside the best in the head-to-head viewer.
//
// The chart is the Stats screen's (ui/stats-screen.css .st-plot, .st-cursor, .st-axis), drawn at the box's own size so the
// dots stay round. Five hundred of them are one path.

import { api, lastKnownMe, type RunHistory } from "../api";
import { medalTimes } from "../map-medals";
import { hasMedals, MEDAL_LOOK, medalSvg } from "../medals";
import { bestLine, chartOf, dayMarks, firstAndBest, nearestDot, type Chart } from "../run-history";
import { styleLabel } from "../styles";
import { formatTime } from "../timer";
import { openHeadToHead, openReplayViewer } from "../viewer/request";
import { trackName } from "../zones";
import { h } from "./dom";
import { openBoardDialog } from "./leaderboard";
import "./stats-screen.css";
import "./run-history.css";

export interface HistoryOf {
  player: { id: string; name: string };
  mine: boolean;
  map: string;
  style: string;
  track?: number;
}

/** Room above and below the line, px: half a dot and its ring. */
const PAD = 8;
const time = (ms: number) => formatTime(ms / 1000);
const off = (ms: number) => (ms < 60_000 ? `${(ms / 1000).toFixed(3)} s` : time(ms));
const thisYear = (at: number) => new Date(at).getFullYear() === new Date().getFullYear();
const day = (at: number) => new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short", ...(thisYear(at) ? {} : { year: "numeric" }) });
const clock = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const figure = (label: string, value: string) => h("div", null, h("dt", null, label), h("dd", null, value));

export function openRunHistory(o: HistoryOf): void {
  const track = o.track ?? 0;
  const board = [o.map, track ? trackName(track) : null, styleLabel(o.style)].filter(Boolean).join(", ");
  openBoardDialog({
    title: o.mine ? "Your times" : `${o.player.name}'s times`,
    subtitle: board,
    label: `${o.mine ? "Your" : `${o.player.name}'s`} times on ${board}`,
    cls: ".rhs-dialog",
    body: (close) => {
      const body = h("div.rhs", { "aria-busy": "true", "data-part": "run-history" }, h("div.rhs-wait"));
      const load = () => {
        const medals = hasMedals(o.style, track) ? medalsOf(o.map, o.style) : Promise.resolve();
        api.runHistory(o.player.id, o.map, o.style, track).then(
          async (res) => {
            await medals;
            body.replaceChildren(...historyView(res, o, close));
          },
          () => body.replaceChildren(h("p.rhs-note", null, "Couldn't load these times. ", h("button.link-btn", { type: "button", onclick: load }, "Try again"))),
        ).finally(() => body.removeAttribute("aria-busy"));
      };
      load();
      return body;
    },
  });
}

/** Your own, from a map (Maps, the pause menu). */
export function openMyTimes(map: string, style: string, track = 0): void {
  const me = lastKnownMe();
  if (me) openRunHistory({ player: me, mine: true, map, style, track });
}

/** The map's medal times in a style, when no page has read them yet: the map's own page has them. */
async function medalsOf(map: string, style: string): Promise<void> {
  if (!medalTimes(map, style)) await api.mapDetail(map, style).catch(() => null);
}

/** What the dialog shows for an answer. (Exported for the tests.) */
export function historyView(res: RunHistory, o: HistoryOf, close: () => void): HTMLElement[] {
  const { runs } = res;
  const watch = (id: string) => (close(), openReplayViewer({ runId: id }));
  const left = res.older ? h("p.rhs-note", null, "Finishes from before the map changed are left out.") : null;
  const first = runs[0];
  if (!first) return [h("p.rhs-note", null, res.older ? "No finishes since the map changed." : "No finishes here yet.")];
  if (runs.length === 1)
    return [
      h("dl.st-figs.sm", null, figure(`The only finish, ${day(first.at)}`, time(first.ms))),
      h("div.rhs-acts", null, h("button.btn", { type: "button", onclick: () => watch(first.id) }, "Watch")),
      ...(left ? [left] : []),
    ];
  const best = runs.reduce((a, b) => (b.ms < a.ms ? b : a));
  const pair = firstAndBest(res);
  const chart = chartOf(res, hasMedals(res.style, res.track) ? medalTimes(res.map, res.style) : null);
  return [
    h(
      "dl.st-figs.sm",
      null,
      figure(`First, ${day(first.at)}`, time(first.ms)),
      figure(`Best, ${day(best.at)}`, time(best.ms)),
      best.id !== first.id ? figure("Taken off", off(first.ms - best.ms)) : null,
      figure("Finishes", res.apart ? `Over ${(runs.length - res.apart).toLocaleString("en-US")}` : runs.length.toLocaleString("en-US")),
    ),
    plotOf(chart, watch),
    ...(res.apart ? [h("p.rhs-note", null, `The chart has the first finish, the best one and the newest ${(runs.length - res.apart).toLocaleString("en-US")}.`)] : []),
    ...(left ? [left] : []),
    ...(pair ? [h("div.rhs-acts", null, h("button.btn", { type: "button", "data-act": "first-best", onclick: () => (close(), openHeadToHead(pair.first.id, pair.best.id)) }, `First run against ${o.mine ? "your" : "their"} best`))] : []),
  ];
}

function plotOf(c: Chart, watch: (id: string) => void): HTMLElement {
  const n = c.dots.length;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("aria-hidden", "true");
  const tipTime = h("b");
  const tipDay = h("span");
  const tipWatch = h("button.link-btn", { type: "button", tabindex: "-1", onclick: () => at >= 0 && watch(c.dots[at]!.run.id) }, "Watch");
  const tip = h("div.rhs-tip", null, tipTime, tipDay, tipWatch);
  const cursor = h("div.st-cursor", { hidden: true }, h("span.st-cursor-dot"), tip);
  const marks = h("div.rhs-days", { "aria-hidden": "true" });
  const best = c.dots.reduce((a, b) => (b.run.ms < a.run.ms ? b : a));
  const label = (cls: string, y: number, text: string) => h(`span.rhs-y${cls}`, { style: `--v:${y.toFixed(4)}`, "aria-hidden": "true" }, text);
  const plot = h(
    "div.st-plot.rhs-plot",
    { tabindex: "0", role: "slider", "aria-label": `Finishes, oldest first. The first ${time(c.dots[0]!.run.ms)}, the best ${time(best.run.ms)}`, "aria-valuemin": "1", "aria-valuemax": String(n), "aria-valuenow": String(n), "aria-valuetext": "" },
    svg,
    ...c.medals.map((m) => h("span.rhs-medal", { style: `--v:${m.y.toFixed(4)}`, title: `${MEDAL_LOOK[m.medal].label} ${time(m.ms)}`, html: medalSvg(m.medal) })),
    c.top > best.run.ms ? label(".top", 1, `${time(c.top)}${c.over ? "+" : ""}`) : null,
    label("", best.y, time(best.run.ms)),
    cursor,
  );

  let at = -1;
  let touch = false;
  const size = () => ({ w: Math.max(1, svg.clientWidth || plot.clientWidth), ht: Math.max(1, svg.clientHeight || plot.clientHeight) });
  function show(i: number): void {
    at = i;
    cursor.hidden = i < 0;
    if (i < 0) return;
    const d = c.dots[i]!;
    const { w, ht } = size();
    const top = ht - PAD - d.y * (ht - 2 * PAD);
    cursor.style.setProperty("--x", `${(d.x * 100).toFixed(2)}%`);
    cursor.style.setProperty("--y", `${top.toFixed(1)}px`);
    tipTime.textContent = time(d.run.ms);
    tipTime.classList.toggle("is-best", d.best);
    tipDay.textContent = `${day(d.run.at)}, ${clock(d.run.at)}`;
    // Beside the dot, on the side and at the height with room, so it covers neither the dot nor its neighbours' line.
    cursor.classList.toggle("left", d.x * w > w - tip.offsetWidth - 20);
    cursor.classList.toggle("low", top < tip.offsetHeight + 8);
    cursor.classList.toggle("touch", touch);
    plot.setAttribute("aria-valuenow", String(i + 1));
    plot.setAttribute("aria-valuetext", `${time(d.run.ms)}, ${day(d.run.at)}, finish ${i + 1} of ${n}`);
  }
  const under = (e: PointerEvent | MouseEvent) => {
    const r = svg.getBoundingClientRect();
    return nearestDot(c, (e.clientX - r.left) / r.width, 1 - (e.clientY - r.top - PAD) / Math.max(1, r.height - 2 * PAD), r.width, r.height);
  };
  plot.addEventListener("pointermove", (e) => e.pointerType !== "touch" && ((touch = false), show(under(e))));
  plot.addEventListener("pointerdown", (e) => (touch = e.pointerType === "touch"));
  plot.addEventListener("pointerleave", (e) => e.pointerType !== "touch" && show(plot.matches(":focus-visible") ? at : -1));
  // A click watches the finish under the pointer. A finger can't point first, so its tap picks one, and Watch is a button.
  plot.addEventListener("click", (e) => {
    if (tip.contains(e.target as Node)) return;
    const i = under(e);
    if (touch) show(i);
    else if (i >= 0) watch(c.dots[i]!.run.id);
  });
  plot.addEventListener("focus", () => plot.matches(":focus-visible") && show(at < 0 ? n - 1 : at));
  plot.addEventListener("blur", () => !touch && show(-1));
  plot.addEventListener("keydown", (e) => {
    const go: Record<string, number> = { ArrowLeft: at - 1, ArrowRight: at + 1, ArrowDown: at - 1, ArrowUp: at + 1, PageDown: at - 10, PageUp: at + 10, Home: 0, End: n - 1 };
    if ((e.key === "Enter" || e.key === " ") && at >= 0) watch(c.dots[at]!.run.id);
    else if (e.key in go) show(Math.max(0, Math.min(n - 1, go[e.key]!)));
    else return;
    e.preventDefault();
  });

  let drawn = false;
  const draw = () => {
    const { w, ht } = size();
    // (Drawn again when the window changes: the line has come in already.)
    if (drawn) figureEl.classList.add("is-drawn");
    drawn = true;
    const y = (v: number) => (ht - PAD - v * (ht - 2 * PAD)).toFixed(1);
    const path = (dots: Chart["dots"]) => dots.map((d) => `M${(d.x * w).toFixed(1)},${y(d.y)}h0`).join("");
    svg.setAttribute("viewBox", `0 0 ${w} ${ht}`);
    const days = dayMarks(c.dots, 84 / w);
    svg.innerHTML =
      days.slice(1).map((m) => `<path class="rhs-day" d="M${(m.x * w).toFixed(1)},0V${ht}"/>`).join("") +
      c.medals.map((m) => `<path class="rhs-medal-line" d="M0,${y(m.y)}H${w}" style="stroke:${MEDAL_LOOK[m.medal].mid}"/>`).join("") +
      `<g class="rhs-ink"><path class="rhs-dots" d="${path(c.dots.filter((d) => !d.best))}"/><path class="rhs-line" d="${bestLine(c, w, ht, PAD)}"/><path class="rhs-bests" d="${path(c.dots.filter((d) => d.best))}"/></g>` +
      (c.gap ? `<rect class="rhs-gap" x="${(c.gap[0] * w + 6).toFixed(1)}" y="0" width="${Math.max(0, (c.gap[1] - c.gap[0]) * w - 12).toFixed(1)}" height="${ht}"/>` : "");
    // One evening: the days say nothing, so its first and last times of day.
    const oneDay = days.length === 1 && day(c.dots[0]!.run.at) === day(c.dots[n - 1]!.run.at);
    marks.replaceChildren(
      ...days.map((m) => h("span", { style: `left:${(m.x * 100).toFixed(2)}%` }, oneDay ? `${day(m.at)}, ${clock(m.at)}` : day(m.at))),
      ...(oneDay ? [h("span.end", null, clock(c.dots[n - 1]!.run.at))] : []),
    );
    if (at >= 0) show(at);
  };
  const figureEl = h(`figure.st-online-chart.rhs-chart${c.medals.length ? ".has-medals" : ""}`, null, plot, marks);
  new ResizeObserver(draw).observe(plot);
  return figureEl;
}
