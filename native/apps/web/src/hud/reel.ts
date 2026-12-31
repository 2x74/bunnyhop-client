// The XP of a verified run, on the result beside its place and points: "+450 XP" counts up. A level reached is a popup
// (hud/pops.ts). The last run's is kept for the pause menu ("Last run", hud/earned.ts lastRunEarned), there with "90 XP to
// level 14" when that's close (next-steps.ts closeLevel).
// Transforms and opacity only, one-shot, never during a run. Reduced motion: everything lands at once, sounds still play.

import { h } from "../ui/dom";
import { countUp } from "../notify";

export interface ReelData {
  xp: number;
  /** The next level, when it's close (the pause menu says it). */
  next?: { level: number; left: number } | null;
}

let last: ReelData | null = null;

export const hasRewards = (d: ReelData) => d.xp > 0;

/** The pieces in their final state. */
function pieces(d: ReelData): { xp: HTMLElement; n: HTMLElement; next: HTMLElement | null } {
  const n = h("b.reel-xp", null, `+${d.xp}`);
  return { n, xp: h("span", null, n, " XP"), next: d.next ? h("span.reel-next", null, `${d.next.left} XP to level ${d.next.level}`) : null };
}

/** The last verified run's, whether or not its result was still up to play it. */
export function noteReel(d: ReelData): void {
  last = d;
}

/**
 * Plays it into `slot` (emptied first). Returns a cancel function (the result went away: stop the timers).
 */
export function playReel(slot: HTMLElement, d: ReelData, delay = 0): () => void {
  const { xp, n } = pieces(d);
  n.textContent = "+0";
  slot.replaceChildren(h("div.reel-row", null, xp));
  slot.hidden = false;
  const timer = window.setTimeout(() => {
    countUp(n, 0, d.xp, 700, undefined, (v) => `+${v}`);
  }, delay);
  return () => clearTimeout(timer);
}

/** The last run's, still, for the pause menu; null when the last verified run earned no XP. */
export function lastRunReel(): HTMLElement | null {
  if (!last || !hasRewards(last)) return null;
  const p = pieces(last);
  return h("div.endcard-reel.reel-still", null, h("div.reel-row", null, p.xp, p.next));
}
