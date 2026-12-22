// The landing dot: the logo's white dot marks "you are here" in a list and hops between items on a parabola (AIRTIME).
// Two nested elements make the arc: the outer one travels along the list at a steady speed, the inner one lifts off it
// and falls back (the two halves of a parabola), and the dot flattens against the item as it lands. A new target in
// mid-air takes over from where the dot is. Transforms only, out of game.
// Reduced motion / body.potato: a plain cross-fade to the new spot.

export interface HopOptions {
  /** "y": a vertical list, the dot sits left of the items and arcs out to the left. "x": a row of tabs, the dot sits
   * above the items and arcs upward. */
  axis?: "x" | "y";
  /** Gap between the dot and the item edge (px). */
  inset?: number;
  /** Where the dot starts (default: the first item). */
  rest?: () => HTMLElement | null;
  /** Which side of the items the dot sits on: "start" (left of a column, above a row) or "end" (under a row of tabs,
   * riding the selected tab's bar). */
  side?: "start" | "end";
  /** Follow the selected item (matching this selector, e.g. ".on") instead of hover and focus: tabs. */
  selected?: string;
}

/** A hop's length in ms: a short one is quicker, as a low jump is. Never past --t-hop (220). */
export const hopTime = (dist: number): number => Math.round(Math.min(220, 150 + Math.abs(dist) * 0.5));
/** How far a hop lifts off the list (px): longer hops go higher, like the logo's arcs, and a jump across the whole menu stays small. */
export const hopHeight = (dist: number): number => Math.min(22, 6 + Math.abs(dist) * 0.12);
// The two halves of a parabola, exactly (a quadratic as a cubic bezier).
const RISE = "cubic-bezier(.333,.667,.667,1)", FALL = "cubic-bezier(.333,0,.667,.333)";
const LAND = 120; // the squash after touch-down
const quiet = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.body.classList.contains("potato");

/** Puts a hopping dot on `list` that follows hover and focus over the items matching `selector`. */
export function hopIndicator(list: HTMLElement, selector: string, o: HopOptions = {}): HTMLElement {
  const axis = o.axis ?? "y";
  const inset = o.inset ?? 10;
  const outer = document.createElement("div");
  outer.className = `hop-ind hop-${axis}`;
  outer.setAttribute("aria-hidden", "true");
  outer.innerHTML = `<div class="hop-lift"><div class="hop-dot"></div></div>`;
  const lift = outer.firstElementChild as HTMLElement;
  const dot = lift.firstElementChild as HTMLElement;
  list.append(outer);
  let cur: HTMLElement | null = null;
  let at = 0;
  let flying: Animation[] = [];

  const items = () => [...list.querySelectorAll<HTMLElement>(selector)].filter((el) => !el.hidden && el.offsetParent);
  // Position along the list axis: the item's centre, relative to the list (offset* are relative to the list, which is the
  // offsetParent: .hop-host sets position: relative).
  const posOf = (el: HTMLElement) => (axis === "y" ? el.offsetTop + el.offsetHeight / 2 : el.offsetLeft + el.offsetWidth / 2);
  // Across the list: just outside the items' start edge (left of a column, above a row).
  let edge = 0;
  const edgeOf = (el: HTMLElement) =>
    o.side === "end" ? (axis === "y" ? el.offsetLeft + el.offsetWidth : el.offsetTop + el.offsetHeight) - inset : (axis === "y" ? el.offsetLeft : el.offsetTop) - inset;
  const place = (p: number) => (axis === "y" ? `translate(${edge}px, ${p}px)` : `translate(${p}px, ${edge}px)`);

  function go(el: HTMLElement | null, instant = false): void {
    if (!el || el === cur || !list.isConnected) return;
    const to = posOf(el);
    const from = at;
    if (cur === null) edge = edgeOf(el);
    const first = cur === null;
    cur = el;
    at = to;
    outer.classList.add("on");
    if (first || instant) {
      outer.style.transform = place(to);
      return;
    }
    if (quiet()) {
      outer.style.transform = place(to);
      outer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120 });
      return;
    }
    const v = axis === "y" ? "X" : "Y";
    // Mid-air already: carry on from the spot the dot is at.
    let start = from, lifted = 0;
    if (flying.some((a) => a.playState === "running")) {
      const m = new DOMMatrix(getComputedStyle(outer).transform), l = new DOMMatrix(getComputedStyle(lift).transform);
      start = axis === "y" ? m.m42 : m.m41;
      lifted = axis === "y" ? l.m41 : l.m42;
    }
    for (const a of flying) a.cancel();
    const d = hopTime(to - start);
    const height = Math.max(hopHeight(to - start), Math.abs(lifted));
    outer.style.transform = place(to);
    // Stretched along the hop as it leaves, flat against the item as it lands (.hop-dot's origin is the item's side).
    const long = axis === "y" ? "scale(0.86, 1.18)" : "scale(1.18, 0.86)";
    const flat = axis === "y" ? "scale(0.62, 1.32)" : "scale(1.32, 0.62)";
    const total = d + LAND, land = d / total;
    flying = [
      outer.animate([{ transform: place(start) }, { transform: place(to) }], { duration: d, easing: "linear" }),
      lift.animate(
        [
          { transform: `translate${v}(${lifted}px)`, easing: RISE },
          { transform: `translate${v}(${-height}px)`, offset: 0.5, easing: FALL },
          { transform: `translate${v}(0)` },
        ],
        { duration: d },
      ),
      dot.animate(
        [
          { transform: "none" },
          { transform: long, offset: land * 0.3 },
          { transform: "none", offset: land * 0.55 },
          { transform: long, offset: land * 0.94 },
          { transform: flat, offset: land + (1 - land) * 0.25, easing: "ease-out" },
          { transform: "none" },
        ],
        { duration: total },
      ),
    ];
  }

  if (o.selected) {
    const sel = `${selector}${o.selected}`;
    new MutationObserver(() => go(list.querySelector<HTMLElement>(sel))).observe(list, { subtree: true, attributes: true, attributeFilter: ["class"] });
    requestAnimationFrame(() => go(list.querySelector<HTMLElement>(sel) ?? items()[0] ?? null, true));
    return finish();
  }
  const target = (e: Event) => (e.target as HTMLElement | null)?.closest<HTMLElement>(selector) ?? null;
  list.addEventListener("pointerover", (e) => {
    const el = target(e);
    if (el && list.contains(el)) go(el);
  });
  list.addEventListener("focusin", (e) => go(target(e)));
  list.addEventListener("pointerleave", () => {
    // Back to the focused item for keyboard users; otherwise the dot stays where it landed.
    const f = document.activeElement as HTMLElement | null;
    if (f && f !== document.body && list.contains(f)) go(f.closest<HTMLElement>(selector));
  });
  // First placement once laid out.
  requestAnimationFrame(() => go(o.rest?.() ?? items()[0] ?? null, true));
  return finish();

  /** Re-place (no hop) when the list resizes. */
  function finish(): HTMLElement {
    new ResizeObserver(() => {
    if (cur?.isConnected) {
      at = posOf(cur);
      edge = edgeOf(cur);
      outer.style.transform = place(at);
    }
    }).observe(list);
    return outer;
  }
}
