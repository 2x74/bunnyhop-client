// The workbench: a list on the left that never goes away and the opened item on the right. The Queue, the anticheat cases
// and the tickets all work this way, so going through a pile is one motion: read, act, and the next one is already open.
// - j / k move and open. Holding one runs down the list and opens where it stops.
// - A settled row leaves with its verdict (motion.ts), the rows under it slide up, the one that took its place opens.
// - Fresh data patches the list row by row (what didn't change isn't touched), so the place and the focus stay.
// - The address keeps the open item (?at=), so a reload or Back lands on it.
// Under 64rem one side shows at a time: the list, then the item with a way back.

import { age, fill, glyph, h, place, setKeys, type Child } from "./core";
import { dropRow, slide, arrive, turn, type Tone } from "./motion";

export interface Item {
  /** Unique in the list. */
  key: string;
  /** What the row shows, as text: the row is made again only when it changes. */
  sig: string;
  row: () => HTMLElement;
  /** Its group's id (no groups: leave out). */
  group?: string;
}
export interface Group {
  id: string;
  title: string;
  count: number;
  /** Where the whole kind lives. */
  href?: string;
}
/** What an opened item brings: its keys (with words for the ? sheet) and how to put it away. */
export interface Opened {
  keys?: Record<string, (e: KeyboardEvent) => void>;
  /** Of those, the ones that only go to a box to write in: they work at once, also right after an action. */
  toBox?: string[];
  help?: [string, string][];
  /** The page of its own (the o key). */
  href?: string;
  close?: () => void;
}
/**
 * Puts a settled row back. `open` (an Undo): opens it too. Without it (the request failed) the page stays where the person
 * is now: they may be typing a note on the next item, and the rest of that sentence would land on this one's keys.
 */
export type WayBack = (open?: boolean) => void;
/** After an action opened the next item: this long its own keys and buttons do nothing (the second press of a double). */
export const PAUSE_MS = 450;
export interface BenchOptions {
  label: string;
  /** Fills `pane` with the item. `chosen`: the person picked it (not opened by itself because it was first). */
  open: (key: string, pane: HTMLElement, chosen: boolean) => Opened | Promise<Opened>;
  /** Asked for ahead: the item after the open one. */
  ahead?: (key: string) => void;
  /** Above the rows (filters). */
  top?: Child;
  /** Nothing in the list. */
  empty: () => HTMLElement;
  /** The page's keys beside j / k / Enter / o. */
  keys?: Record<string, (e: KeyboardEvent) => void>;
  help?: [string, string][];
  /** The word on the way back (narrow screens). */
  back: string;
  /** The hash without ?at=. */
  hash: () => string;
}
export interface Bench {
  el: HTMLElement;
  list: HTMLElement;
  pane: HTMLElement;
  /** The items in order (patched in, not repainted). */
  set: (items: Item[], groups?: Group[]) => void;
  open: (key: string, chosen?: boolean) => void;
  /** Opens `key` when it is in the list, else the first (wide screens). */
  start: (key: string | null) => void;
  /** Settled: the row leaves with its word and the next one opens (its keys and buttons wait PAUSE_MS). */
  settle: (key: string, word: string, tone: Tone) => WayBack;
  /** On to `key` after an action on the open item (the row stayed): with the same short pause as settle. */
  onward: (key: string) => void;
  /** The open item again (its data changed). */
  again: () => void;
  current: () => string | null;
  keys: () => string[];
  row: (key: string) => HTMLElement | null;
  dispose: () => void;
}

export const wide = () => matchMedia("(min-width: 64rem)").matches;

/** An age that stays right: the bench rewrites these once a minute. */
export const ageEl = (at: number | null | undefined, title = "Open for") => h("span", { class: "q-age", title, "data-at": at ? String(at) : undefined }, age(at));

export function bench(o: BenchOptions): Bench {
  const rowsEl = h("div", { class: "wb-rows" });
  const list = h("div", { class: "wb-list", role: "listbox", "aria-label": o.label, tabindex: "-1" }, o.top ? h("div", { class: "wb-top" }, o.top) : null, rowsEl);
  const pane = h("div", { class: "wb-pane", tabindex: "-1" });
  const paneWrap = h("div", { class: "wb-side" }, h("button", { type: "button", class: "ghost small wb-back", onclick: () => history.back() }, glyph("back"), o.back), pane);
  const el = h("div", { class: "wb" }, list, paneWrap);
  const have = new Map<string, { sig: string; el: HTMLElement }>();
  const heads = new Map<string, HTMLElement>();
  let order: string[] = [];
  let groupOf = new Map<string, string | undefined>();
  let groups: Group[] = [];
  let cur: string | null = null;
  let opened: Opened | null = null;
  /** Where the open item was, when it left the list by itself (someone else dealt with it): j goes on from there. */
  let lost = 0;
  let seq = 0;
  let timer = 0;
  /** Until when a press was meant for the item before. */
  let quietUntil = 0;
  let quietTimer = 0;
  /** Off the page: an Undo or a failed request that comes later must not move the page that is there now. */
  let dead = false;
  const endPause = () => {
    quietUntil = 0;
    pane.inert = false;
    clearTimeout(quietTimer);
  };
  const pause = () => {
    quietUntil = performance.now() + PAUSE_MS;
    pane.inert = true;
    clearTimeout(quietTimer);
    quietTimer = window.setTimeout(endPause, PAUSE_MS);
  };
  /** One of the item's own keys. In the pause it does nothing, and the pause starts over: a run of letters stays out. */
  const press = (fn: (e: KeyboardEvent) => void, box: boolean) => (e: KeyboardEvent) => {
    if (box) endPause();
    else if (performance.now() < quietUntil) return pause();
    fn(e);
  };

  const mark = (r: HTMLElement, on: boolean) => {
    r.classList.toggle("on", on);
    r.setAttribute("aria-selected", String(on));
  };
  const headOf = (g: Group) => {
    let x = heads.get(g.id);
    if (!x) heads.set(g.id, (x = h("h2", { class: "wb-group", "data-group": g.id }, h("span", null, g.title), h("small"), g.href ? h("a", { href: g.href, "aria-label": `All: ${g.title}` }, "All") : null)));
    const c = x.querySelector("small")!;
    const text = g.count.toLocaleString();
    if (c.textContent !== text) c.textContent = text;
    return x;
  };
  /** Puts the rows (and their groups' heads) in order, moving only what is out of place. */
  const lay = () => {
    const want: HTMLElement[] = [];
    if (groups.length)
      for (const g of groups) {
        const mine = order.filter((k) => groupOf.get(k) === g.id);
        if (mine.length) want.push(headOf(g), ...mine.map((k) => have.get(k)!.el));
      }
    else want.push(...order.map((k) => have.get(k)!.el));
    const keepers = new Set<Element>(want);
    for (const c of [...rowsEl.children]) if (!keepers.has(c)) c.remove();
    want.forEach((w, i) => rowsEl.children[i] !== w && rowsEl.insertBefore(w, rowsEl.children[i] ?? null));
    el.classList.toggle("none", !want.length);
    if (!want.length) rowsEl.append(o.empty());
  };
  const dress = (key: string, r: HTMLElement) => {
    r.classList.add("wb-row");
    r.setAttribute("role", "option");
    r.dataset.key = key;
    mark(r, key === cur);
    r.addEventListener("click", (e) => {
      if (!(e.target as Element).closest("button, input, a")) show(key, true);
    });
    return r;
  };
  const set = (items: Item[], gs: Group[] = groups) => {
    const first = !have.size;
    const born: HTMLElement[] = [];
    const change = () => {
      const seen = new Set(items.map((i) => i.key));
      for (const k of [...have.keys()]) if (!seen.has(k)) have.delete(k);
      for (const it of items) {
        const was = have.get(it.key);
        if (was?.sig === it.sig) continue;
        const r = dress(it.key, it.row());
        if (was) was.el.replaceWith(r);
        else born.push(r);
        have.set(it.key, { sig: it.sig, el: r });
      }
      const at = cur ? order.indexOf(cur) : -1;
      order = items.map((i) => i.key);
      if (at >= 0 && !order.includes(cur!)) lost = at;
      groupOf = new Map(items.map((i) => [i.key, i.group]));
      groups = gs;
      lay();
    };
    if (first) change();
    else (slide(rowsEl.children, change), born.slice(0, 8).forEach(arrive));
    // The list was empty and something came in: open it, as at the start.
    if (!first && !cur && order[0] && wide()) show(order[0], false);
  };

  const inView = (key: string) => {
    const r = have.get(key)?.el;
    if (!r || !r.offsetParent) return;
    // Under the sticky group head, and with the next row peeking in.
    const box = list.getBoundingClientRect();
    const b = r.getBoundingClientRect();
    if (list.scrollHeight <= list.clientHeight) return void r.scrollIntoView({ block: "nearest" });
    if (b.top < box.top + 76) list.scrollTop -= box.top + 76 - b.top;
    else if (b.bottom > box.bottom - 40) list.scrollTop += b.bottom - box.bottom + 40;
  };
  const bindKeys = () => {
    if (dead) return;
    const ok = opened;
    const own = Object.fromEntries(Object.entries(ok?.keys ?? {}).map(([k, fn]) => [k, press(fn, !!ok?.toBox?.includes(k))]));
    setKeys({ j: () => step(1), k: () => step(-1), ArrowDown: () => step(1), ArrowUp: () => step(-1), Enter: () => cur && (wide() ? focusPane() : show(cur, true)), o: press(() => ok?.href && (location.hash = ok.href), false), ...o.keys, ...own }, [["j / k", "Next and previous"], ...(ok?.href ? [["o", "Open it on its own page"] as [string, string]] : []), ...(ok?.help ?? []), ...(o.help ?? [])]);
  };
  // A box to write in, else the item itself: never a button, which the next Enter would press.
  const focusPane = () => performance.now() >= quietUntil && (pane.querySelector<HTMLElement>("textarea, .dock input") ?? pane).focus();
  const load = async (key: string, chosen: boolean, dir: 1 | -1 | 0) => {
    const my = ++seq;
    opened?.close?.();
    opened = null;
    bindKeys();
    const host = h("div", { class: "wb-item" });
    const res = o.open(key, host, chosen);
    // What is there stays until the next one has something to show (it usually has it already).
    let swapped = false;
    const swap = () => {
      if (swapped || my !== seq) return;
      swapped = true;
      // Still on its way: the shape of it, still, until it draws.
      if (!host.childElementCount) host.append(h("div", { class: "wb-scroll wb-wait", role: "status", "aria-label": "Loading" }, h("i"), h("i"), h("i")));
      pane.replaceChildren(host);
      pane.scrollTop = 0;
      turn(host, dir);
    };
    const slow = setTimeout(swap, 90);
    let got: Opened;
    try {
      got = await res;
    } catch (e) {
      clearTimeout(slow);
      if (my !== seq) return;
      fill(host, h("div", { class: "wb-scroll" }, h("p", { class: "err" }, `This didn't load: ${(e as Error).message}`), h("button", { type: "button", class: "small", onclick: () => void load(key, chosen, 0) }, glyph("refresh"), "Try again")));
      return swap();
    }
    clearTimeout(slow);
    if (my !== seq) return got.close?.();
    opened = got;
    swap();
    bindKeys();
    const next = order[order.indexOf(key) + 1];
    if (next) o.ahead?.(next);
  };
  const show = (key: string, chosen: boolean, wait = 0) => {
    if (dead) return;
    const dir = cur === null ? 0 : order.indexOf(key) >= order.indexOf(cur) ? 1 : -1;
    if (cur && have.get(cur)) mark(have.get(cur)!.el, false);
    const same = cur === key;
    cur = key;
    const r = have.get(key)?.el;
    if (r) (mark(r, true), r.classList.remove("unread"), inView(key));
    const narrow = !wide();
    const at = `${o.hash()}${o.hash().includes("?") ? "&" : "?"}at=${encodeURIComponent(key)}`;
    if (narrow && el.dataset.show !== "item") {
      place(at, true); // before the list goes: it remembers where the page was
      el.dataset.show = "item";
      scrollTo(0, 0);
    } else place(at);
    clearTimeout(timer);
    if (same && opened && !narrow) return;
    if (wait) timer = window.setTimeout(() => void load(key, chosen, dir), wait);
    else void load(key, chosen, dir);
  };
  let lastStep = 0;
  function step(d: 1 | -1): void {
    if (!order.length) return;
    const i = cur ? order.indexOf(cur) : -1;
    const to = i >= 0 ? i + d : cur ? (d > 0 ? lost : lost - 1) : 0;
    const next = order[Math.max(0, Math.min(order.length - 1, to))];
    if (!next || next === cur) return;
    // The mark moves on the key; a held key opens only where it stops.
    const now = performance.now();
    const held = now - lastStep < 130;
    lastStep = now;
    if (!wide() && el.dataset.show !== "item") {
      if (cur && have.get(cur)) mark(have.get(cur)!.el, false);
      cur = next;
      return void (mark(have.get(next)!.el, true), inView(next));
    }
    show(next, true, held ? 110 : 0);
  }

  const settle = (key: string, word: string, tone: Tone): WayBack => {
    if (dead) return () => undefined;
    const i = order.indexOf(key);
    const r = have.get(key);
    if (i < 0 || !r) return () => undefined;
    const g = groups.find((x) => x.id === groupOf.get(key));
    const was = { order: [...order], group: groupOf.get(key) };
    const nextKey = order[i + 1] ?? order[i - 1] ?? null;
    order = order.filter((k) => k !== key);
    if (g) (g.count = Math.max(0, g.count - 1), headOf(g));
    dropRow(r.el, { word, tone });
    have.delete(key);
    if (g && !order.some((k) => groupOf.get(k) === g.id)) heads.get(g.id)?.remove();
    if (!order.length) lay();
    if (cur === key) {
      cur = null;
      pause();
      if (nextKey && (wide() || el.dataset.show === "item")) show(nextKey, true);
      else {
        seq++;
        opened?.close?.();
        opened = null;
        pane.replaceChildren();
        if (!nextKey && !wide()) delete el.dataset.show;
        bindKeys();
      }
    }
    return (open = false) => {
      if (dead) return;
      if (have.has(key)) return void (open && show(key, true));
      have.set(key, r);
      const at = was.order.indexOf(key);
      const before = was.order.slice(at + 1).find((k) => order.includes(k));
      order.splice(before ? order.indexOf(before) : order.length, 0, key);
      if (g) g.count++;
      slide(rowsEl.children, lay);
      arrive(r.el);
      // Nothing open (it was the last one): there is no place to lose.
      if (open || (!cur && wide())) show(key, true);
    };
  };

  const ages = window.setInterval(() => {
    if (document.hidden) return;
    for (const a of el.querySelectorAll<HTMLElement>("[data-at]")) {
      const t = age(Number(a.dataset.at));
      if (a.textContent !== t) a.textContent = t;
    }
  }, 60_000);
  // Esc in a box leaves the box, so j / k work again.
  pane.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement;
    if (e.key === "Escape" && !e.defaultPrevented && t.matches("textarea, input")) (e.stopPropagation(), t.blur());
  });
  bindKeys();
  return {
    el,
    list,
    pane,
    set,
    open: (key, chosen = true) => show(key, chosen),
    start: (key) => {
      const hit = key && order.includes(key) ? key : null;
      if (hit && !wide()) {
        el.dataset.show = "item";
        cur = null;
        show(hit, true);
      } else if (wide()) {
        if (hit ?? order[0]) show(hit ?? order[0], !!hit);
      }
    },
    settle,
    onward: (key) => (pause(), show(key, true)),
    again: () => !dead && cur && void load(cur, true, 0),
    current: () => cur,
    keys: () => order,
    row: (key) => have.get(key)?.el ?? null,
    dispose: () => {
      dead = true;
      seq++;
      clearTimeout(quietTimer);
      clearInterval(ages);
      clearTimeout(timer);
      opened?.close?.();
      opened = null;
    },
  };
}

/** The bar that stays at the bottom of an opened item: what you can do to it. */
export const dock = (...c: Child[]) => {
  const d = h("div", { class: "dock" });
  fill(d, ...c);
  return d;
};
