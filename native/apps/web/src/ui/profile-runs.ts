// Profile → Runs: a player's records, or every verified replay of theirs, found by map name, in one style or all, and
// in the order picked. The server searches and sorts (GET /players/:id/runs); the list reads it a page at a time.
// A change keeps the old rows, dimmed, until the first page of the new ones is here.

import { api, type Profile, type PlayerRuns, type RunCard, type RunsQuery, type RunSort } from "../api";
import { STYLE_DEFS, styleLabel } from "../styles";
import { h } from "./dom";
import { icon } from "./icons";
import { pickWord } from "./style-picker";
import "./boards.css"; // the search field
import "./profile-runs.css";

/** Rows read at a time. */
export const RUNS_PAGE = 40;
/** Typing rests this long before the search is sent. */
const TYPING_MS = 220;

/** The orders, as the menu lists them. The server's: apps/api/src/profile.ts RUN_SORTS. */
export const RUN_SORTS: [RunSort, string][] = [
  ["newest", "Newest"],
  ["place", "Best place"],
  ["points", "Most points"],
  ["time", "Shortest time"],
  ["tier", "Hardest first"],
  ["likes", "Most liked"],
];

type Asked = Required<Pick<RunsQuery, "pbOnly" | "style" | "map" | "sort">>;

export interface RunsTab {
  el: HTMLElement;
  /** Draws the rows again (a pin changed). */
  refresh: () => void;
}

/** What an empty list says. */
export function noRunsText(o: Pick<Asked, "pbOnly" | "style" | "map">): string {
  const what = o.pbOnly ? "personal bests" : "verified runs";
  const where = o.style ? ` in ${styleLabel(o.style)}` : "";
  return o.map ? `No ${what} on maps called “${o.map}”${where}.` : `No ${what}${where} yet.`;
}

/** `early`: the first page of records, newest first, when the profile already asked for it. */
export function profileRuns(p: Profile, row: (r: RunCard) => HTMLElement, early?: Promise<PlayerRuns>): RunsTab {
  let asked: Asked = { pbOnly: true, style: null, map: "", sort: "newest" };
  const read = (o: Asked, offset: number) => api.playerRuns(p.player.id, { offset, limit: RUNS_PAGE, ...o });

  // ---- which runs
  const seg = h("div.pf-seg", { role: "group", "aria-label": "Which runs" });
  const which = (on: boolean, label: string) => h(`button${on === asked.pbOnly ? ".on" : ""}`, { type: "button", "aria-pressed": String(on === asked.pbOnly), onclick: () => ask({ pbOnly: on }) }, label);

  // ---- search
  const q = h("input.rb-q", { type: "search", placeholder: "Find a map", "aria-label": "Find a map in these runs", spellcheck: "false", autocomplete: "off", maxlength: 64 }) as HTMLInputElement;
  let typing = 0;
  const search = () => {
    clearTimeout(typing);
    ask({ map: q.value.trim() });
  };
  q.addEventListener("input", () => {
    clearTimeout(typing);
    // Emptied: back to everything at once.
    if (!q.value.trim()) return search();
    typing = window.setTimeout(search, TYPING_MS);
  });
  q.addEventListener("keydown", (e) => {
    if (e.key === "Enter") search();
    else if (e.key === "Escape" && q.value) {
      // Clears the search; the next one leaves the page.
      e.preventDefault();
      e.stopPropagation();
      q.value = "";
      search();
    } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && q.value) e.stopPropagation(); // the caret's, not the page's
  });

  // ---- style and order. The styles the player has records in, in the menu's order (Best runs' menu lists the same ones).
  const styles = STYLE_DEFS.filter((d) => p.styles.some((s) => s.scope === d.id && s.records > 0)).map((d) => d.id);
  const words = h("div.pick-words");
  const count = h("span.pf-runs-note", { "aria-live": "polite" });
  const drawBar = () => {
    const held = [...words.children].indexOf(document.activeElement!);
    seg.replaceChildren(which(true, "Personal bests"), which(false, "All replays"));
    const style = (id: string | null) => ({ label: id ? styleLabel(id) : "All styles", checked: id === asked.style, run: () => ask({ style: id }) });
    words.replaceChildren(
      ...(styles.length > 1 ? [pickWord(style(asked.style).label, () => [null, ...styles].map(style), { label: "Style", cls: ".style-pick" })] : []),
      pickWord(RUN_SORTS.find(([id]) => id === asked.sort)![1], () => RUN_SORTS.map(([id, label]) => ({ label, checked: id === asked.sort, run: () => ask({ sort: id }) })), { label: "Sort", cls: ".style-pick" }),
    );
    (words.children[held] as HTMLElement | undefined)?.focus({ preventScroll: true });
  };
  // The list's own count: the profile's leave out the assisted styles, which are listed here too.
  const say = (total: number | null) => {
    const pin = p.mine && !asked.map && !asked.style ? ". Pin up to 3 to your card." : "";
    count.textContent = total ? `${total.toLocaleString("en-US")} ${total === 1 ? "run" : "runs"}${pin}` : "";
  };

  // ---- the list
  const host = h("div.pf-runs-list");
  const opening = early ?? read(asked, 0);
  let list = virtualRuns(asked, read, row, opening);
  let seq = 0;
  function ask(change: Partial<Asked>): void {
    const next = { ...asked, ...change };
    if ((Object.keys(next) as (keyof Asked)[]).every((k) => next[k] === asked[k])) return;
    asked = next;
    drawBar();
    const mine = ++seq;
    const first = read(next, 0);
    host.setAttribute("aria-busy", "true");
    const show = (total: number | null) => {
      if (mine !== seq) return; // asked for something else since
      host.removeAttribute("aria-busy");
      host.dataset.sort = next.sort;
      list = virtualRuns(next, read, row, first);
      host.replaceChildren(list.el);
      say(total);
    };
    first.then((r) => show(r.total), () => show(null));
  }

  drawBar();
  opening.then((r) => seq || say(r.total), () => {});
  host.append(list.el);
  const el = h(
    "section.pf-runs",
    null,
    h("div.pf-runs-bar", null, seg, h("div.rb-search.pf-runs-q", null, h("span.rb-q-icon", { "aria-hidden": "true" }, icon("search")), q)),
    h("div.pf-runs-bar", null, words, count),
    host,
  );
  return { el, refresh: () => list.refresh() };
}

// ---------------------------------------------------------------------------------------------
// Virtual run list: fixed-height rows, pages fetched as they scroll into view, skeleton rows meanwhile.

const runHead = () =>
  h("div.pf-run.pf-run-head", { "aria-hidden": "true" }, h("span", null, "Map"), h("span.pf-run-time", null, "Time"), h("span.pf-run-place", null, "Place"), h("span.pf-run-pts", null, "Points"), h("span.pf-run-when", null, "When"), h("span"));

/** `first`: page 0, already asked. */
function virtualRuns(asked: Asked, read: (o: Asked, offset: number) => Promise<PlayerRuns>, row: (r: RunCard) => HTMLElement, first?: Promise<PlayerRuns>): RunsTab {
  const pages = new Map<number, RunCard[] | null>();
  const cache = new Map<number, HTMLElement>();
  let total = -1;
  let failed = false;
  const space = h("div.pf-vspace");
  // The column head sits inside the scroller (sticky) so its columns line up with the rows despite the scrollbar.
  const scroller = h("div.pf-vlist", { tabindex: "-1" }, runHead(), space);
  const rowH = () => parseFloat(getComputedStyle(scroller).getPropertyValue("--row-n")) * parseFloat(getComputedStyle(document.documentElement).fontSize) || 36;

  function load(pg: number): void {
    if (pages.has(pg)) return;
    pages.set(pg, null);
    const page = pg === 0 && first ? first : read(asked, pg * RUNS_PAGE);
    first = undefined;
    page.then(
      (res) => {
        pages.set(pg, res.runs);
        total = res.total;
        paint();
      },
      () => {
        pages.delete(pg);
        // A later page keeps its skeleton rows and is asked again on the next scroll.
        if (total >= 0) return;
        failed = true;
        paint();
      },
    );
  }

  let queued = false;
  function paint(): void {
    queued = false;
    if (total === 0 || (failed && total < 0)) {
      scroller.replaceChildren(h("p.pf-empty", null, failed ? "Couldn't load runs." : noRunsText(asked)));
      return;
    }
    const H = rowH();
    const n = total < 0 ? 8 : total;
    space.style.height = `${n * H}px`;
    const top = scroller.scrollTop;
    const from = Math.max(0, Math.floor(top / H) - 4);
    const to = Math.min(n, Math.ceil((top + (scroller.clientHeight || 400)) / H) + 4);
    if (total < 0) load(0);
    else for (let pg = Math.floor(from / RUNS_PAGE); pg <= Math.floor((to - 1) / RUNS_PAGE); pg++) load(pg);
    const rows: HTMLElement[] = [];
    for (let i = from; i < to; i++) {
      let el = cache.get(i);
      if (!el) {
        const run = pages.get(Math.floor(i / RUNS_PAGE))?.[i % RUNS_PAGE];
        el = run ? row(run) : h("div.pf-run.pf-sk-run", { "aria-hidden": "true" }, h("span.sk"), h("span.sk"), h("span.sk"));
        if (run) cache.set(i, el);
      }
      el.style.top = `${i * H}px`;
      rows.push(el);
    }
    // Keep a focused row in the DOM even when it scrolls out of the window (keyboard users don't lose their place).
    const focused = document.activeElement?.closest(".pf-run") as HTMLElement | null;
    if (focused && space.contains(focused) && !rows.includes(focused)) rows.push(focused);
    space.replaceChildren(...rows);
  }
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(paint);
  };
  scroller.addEventListener("scroll", schedule, { passive: true });
  new ResizeObserver(() => {
    cache.forEach((el, i) => (el.style.top = `${i * rowH()}px`));
    schedule();
  }).observe(scroller);
  paint();
  return {
    el: scroller,
    refresh: () => {
      cache.clear();
      paint();
    },
  };
}
