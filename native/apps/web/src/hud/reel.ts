// The XP of a verified run, on the result beside its place and points: "+450 XP" counts up, then "90 XP to level 14",
// only when that's close (next-steps.ts closeLevel). A level reached has a row of its own (hud/earned.ts), as
// achievements and items do. The last run's is kept for the pause menu ("Last run", hud/earned.ts lastRunEarned).
// Transforms and opacity only, one-shot, never during a run. Reduced motion: everything lands at once, sounds still play.

import { h } from "../ui/dom";
import { countUp } from "../notify";

export interface ReelData {
  xp: number;
  /** The next level, when it's close: said after the XP. */
  next?: { level: number; left: number } | null;
}

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

let last: ReelData | null = null;

export const hasRewards = (d: ReelData) => d.xp > 0;

/** The pieces in their final state (the pause menu's copy; the live one animates the same pieces in). */
function pieces(d: ReelData): { xp: HTMLElement; next: HTMLElement | null } {
  return { xp: h("b.reel-xp", null, `+${d.xp} XP`), next: d.next ? h("span.reel-next", null, `${d.next.left} XP to level ${d.next.level}`) : null };
}

/** The last verified run's, whether or not its result was still up to play it. */
export function noteReel(d: ReelData): void {
  last = d;
}

/**
 * Plays it into `slot` (emptied first). Returns a cancel function (the result went away: stop the timers).
 */
export function playReel(slot: HTMLElement, d: ReelData, delay = 0): () => void {
  const { xp, next } = pieces(d);
  xp.textContent = "+0 XP";
  slot.replaceChildren(h("div.reel-row", null, xp, next));
  slot.hidden = false;
  const calm = reduced();
  if (next && !calm) next.animate({ opacity: [0, 0, 1] }, { duration: delay + 760, fill: "backwards" });
  const timer = window.setTimeout(() => {
    if (!calm) xp.animate({ opacity: [0, 1], transform: ["translateY(4px)", "none"] }, { duration: 160, easing: "ease-out", fill: "backwards" });
    countUp(xp, 0, d.xp, 600, undefined, (v) => `+${v} XP`);
  }, delay);
  return () => clearTimeout(timer);
}

/** The last run's, still, for the pause menu; null when the last verified run earned no XP. */
export function lastRunReel(): HTMLElement | null {
  if (!last || !hasRewards(last)) return null;
  const p = pieces(last);
  return h("div.endcard-reel.reel-still", null, h("div.reel-row", null, p.xp, p.next));
}
