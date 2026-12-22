// The Shine name effect and the gold glint (marks.css) sweep for about a second and then rest for two. Written as one
// endless CSS animation, the rest still has the browser restyle the page 60 times a second for as long as one such name
// is on it (home screen with the background off, five names: 18% of a core, 15% without that). So each sweep is an
// animation of its own that ends, and is set going again here with the rest as its delay. The sweep itself redraws the
// letters every frame and is what costs the most; it is left as it looks. All of them start on
// one beat, so everything on a page rests together. On the home page a name only shines when pointed at, once (marks.css).

const SWEEPS = new Set(["nm-sweep", "gift-glint"]);
/** How often they sweep (ms). */
export const BEAT_MS = 3400;
/** A name's first sweep may have ended just before the beat: it rests at least this long (ms). */
const MIN_REST = 1200;

/** How long to rest from `now` (the document's timeline, ms) until the next sweep. */
export function shineRest(now: number): number {
  const left = BEAT_MS - (now % BEAT_MS);
  return left < MIN_REST ? left + BEAT_MS : left;
}

/** marks.ts, once: keeps the sweeps going in this document. */
export function keepShining(doc: Document): void {
  doc.addEventListener("animationend", (e) => {
    const el = e.target;
    if (!SWEEPS.has(e.animationName) || !(el instanceof Element) || el.closest(".home")) return;
    for (const a of el.getAnimations({ subtree: !!e.pseudoElement })) {
      const fx = a.effect as KeyframeEffect | null;
      if ((a as CSSAnimation).animationName !== e.animationName || fx?.target !== el || a.playState !== "finished") continue;
      fx.updateTiming({ delay: shineRest(Number(doc.timeline.currentTime) || 0) });
      a.currentTime = 0; // (not play(): the page's own animation-play-state still pauses it)
    }
  });
}
