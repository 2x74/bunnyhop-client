// Long tables (every map, a thousand rows): only the rows on screen and a few around them are in the page; two empty
// rows hold the height of the rest, so the scrollbar is right. Rows are all `height` px, so the table's columns must have
// fixed widths (admin.css table-layout: fixed). On a phone rows are cards of any height, so there they are added in
// batches as the end comes near.

import { h, phone } from "./core";

export interface RowWindow<T> {
  set: (list: T[]) => void;
  /** j / k: the mark moves by `d` and stays in view. */
  step: (d: number) => void;
}

/** First and one past the last row to have in the page, for a table whose top is `top` px above or below the screen's. */
export function span(top: number, screen: number, height: number, count: number, extra = 10): [number, number] {
  const from = Math.max(0, Math.min(count, Math.floor(-top / height) - extra));
  return [from, Math.max(from, Math.min(count, Math.ceil((screen - top) / height) + extra))];
}

export function windowed<T>(o: { body: HTMLElement; key: (x: T) => string; row: (x: T) => HTMLElement; height: number; cols: number; empty: string }): RowWindow<T> {
  const { body } = o;
  const pad = () => h("tr", { class: "row-pad", "aria-hidden": "true" }, h("td")); // no colspan: columns hidden on a narrow screen would come back as empty ones
  const above = pad();
  const below = pad();
  let list: T[] = [];
  let have = new Map<string, HTMLElement>();
  let from = 0;
  let to = 0;
  let cur: string | null = null;
  const cards = phone();
  const draw = (force = false) => {
    if (!body.isConnected && !force) return;
    let [a, z] = cards ? [0, Math.max(to, 40)] : body.isConnected ? span(body.getBoundingClientRect().top, innerHeight, o.height, list.length) : [0, Math.min(list.length, 40)];
    if (cards) {
      if (body.isConnected && body.getBoundingClientRect().bottom < innerHeight * 2) z = Math.max(z, to + 40);
      z = Math.min(z, list.length);
    }
    if (!force && a === from && z === to) return;
    [from, to] = [a, z];
    const next = new Map<string, HTMLElement>();
    for (const x of list.slice(a, z)) {
      const k = o.key(x);
      const r = have.get(k) ?? o.row(x);
      r.classList.toggle("cur", k === cur);
      next.set(k, r);
    }
    have = next;
    (above.firstElementChild as HTMLElement).style.height = `${cards ? 0 : a * o.height}px`;
    (below.firstElementChild as HTMLElement).style.height = `${cards ? 0 : (list.length - z) * o.height}px`;
    above.hidden = cards || !a;
    below.hidden = cards || z >= list.length;
    const want = list.length ? [above, ...next.values(), below] : [h("tr", null, h("td", { colspan: String(o.cols), class: "empty" }, o.empty))];
    const keep = new Set<Element>(want);
    for (const c of [...body.children]) if (!keep.has(c)) c.remove();
    want.forEach((w, i) => body.children[i] !== w && body.insertBefore(w, body.children[i] ?? null));
  };
  let going = 0;
  const onScroll = () => {
    if (going) return;
    going = requestAnimationFrame(() => {
      going = 0;
      if (body.isConnected) draw();
      else if (shown) (removeEventListener("scroll", onScroll), removeEventListener("resize", onScroll));
    });
  };
  // Gone from the page (the view closed): it stops listening by itself.
  let shown = false;
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", onScroll, { passive: true });
  requestAnimationFrame(() => ((shown = true), draw()));
  return {
    set: (l) => {
      list = l;
      have = new Map();
      if (cards) to = 0;
      draw(true);
    },
    step: (d) => {
      if (!list.length) return;
      const i = cur === null ? -1 : list.findIndex((x) => o.key(x) === cur);
      const at = Math.max(0, Math.min(list.length - 1, i < 0 ? 0 : i + d));
      cur = o.key(list[at]);
      if (!cards) {
        const y = body.getBoundingClientRect().top + at * o.height;
        const head = 112;
        if (y < head) scrollBy(0, y - head);
        else if (y + o.height > innerHeight - 24) scrollBy(0, y + o.height - innerHeight + 24);
      }
      draw(true);
      if (cards) have.get(cur)?.scrollIntoView({ block: "nearest" });
    },
  };
}
