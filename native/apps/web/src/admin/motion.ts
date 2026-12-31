// The panel's movement (research/ADMIN-DESIGN.md). Every piece answers something that happened, moves only transform and
// opacity, ends within 200 ms, can be cut short by the next one, and never holds up a key press: the work is done first
// and the picture catches up. Reduced motion shows the end state at once.

const quiet = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
export const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
export const MOVE_MS = 180;

/** Rows worth moving: the ones on screen, at most `max` (a long list doesn't measure itself end to end). */
function near(els: Iterable<Element>, max = 40): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (const el of els) {
    if (out.length >= max) break;
    if (el instanceof HTMLElement && el.offsetParent) out.push(el);
  }
  return out;
}

/** Runs `change`, then slides what moved from where it was to where it is. */
export function slide(els: Iterable<Element>, change: () => void): void {
  if (quiet()) return change();
  const list = near(els);
  const was = new Map(list.map((el) => [el, el.getBoundingClientRect().top]));
  change();
  const moves = list.filter((el) => el.isConnected).map((el) => [el, was.get(el)! - el.getBoundingClientRect().top] as const);
  for (const [el, dy] of moves) if (Math.abs(dy) > 1 && Math.abs(dy) < 900) el.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: MOVE_MS, easing: EASE });
}

export type Tone = "ink" | "bad" | "warn" | "ok";

/**
 * A row leaves its list: it is out of the list at once, what is under it slides up into its place, and a copy of it with
 * the verdict on it slips away to the right on top. Returns the way back (Undo, or the request failed).
 */
export function dropRow(row: HTMLElement, o: { word?: string; tone?: Tone } = {}): () => void {
  const parent = row.parentElement;
  if (!parent) return () => undefined;
  const next = row.nextSibling;
  const back = () => {
    if (row.isConnected) return;
    slide(parent.children, () => parent.insertBefore(row, next?.parentNode === parent ? next : null));
    arrive(row);
  };
  if (quiet() || !row.offsetParent) return row.remove(), back;
  const r = row.getBoundingClientRect();
  const after: HTMLElement[] = [];
  for (let n = row.nextElementSibling; n && after.length < 30; n = n.nextElementSibling) after.push(n as HTMLElement);
  // A table row can't be drawn outside its table, so it only fades by leaving; the rest still slide.
  if (row.tagName !== "TR") {
    const ghost = row.cloneNode(true) as HTMLElement;
    ghost.classList.add("ghost-row");
    ghost.setAttribute("aria-hidden", "true");
    ghost.inert = true;
    ghost.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;margin:0;z-index:25;pointer-events:none`;
    if (o.word) {
      const w = document.createElement("span");
      w.className = `verdict-word ${o.tone ?? "ink"}`;
      w.textContent = o.word;
      ghost.append(w);
    }
    document.body.append(ghost);
    const gone = () => ghost.remove();
    ghost.animate([{ opacity: 1, transform: "none" }, { opacity: 1, transform: "none", offset: 0.35 }, { opacity: 0, transform: "translateX(28px)" }], { duration: 200, easing: "ease-in" }).onfinish = gone;
    setTimeout(gone, 400);
  }
  slide(after, () => row.remove());
  return back;
}

/** Something new or back in the list. */
export function arrive(el: HTMLElement): void {
  if (!quiet()) el.animate([{ opacity: 0, transform: "translateY(-6px)" }, { opacity: 1, transform: "none" }], { duration: 160, easing: EASE });
}

/** The pane's content after moving through the list: a few pixels from the side the next one came from. */
export function turn(el: HTMLElement, dir: 1 | -1 | 0): void {
  if (!quiet()) el.animate([{ opacity: 0.35, transform: `translateY(${dir * 8}px)` }, { opacity: 1, transform: "none" }], { duration: 140, easing: EASE });
}
