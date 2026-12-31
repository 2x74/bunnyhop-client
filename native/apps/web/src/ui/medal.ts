// Map medals in the UI (medals.ts): the small carrot right before a run's time, and what is left to the next one.

import "./medal.css";
import { knownMedal, MEDAL_LOOK, medalSvg, type Medal } from "../medals";
import { h } from "./dom";

/** The carrots as pictures, made once: a list can hold a thousand, and each inline drawing would bring its own gradient. */
const pictures = new Map<string, string>();
function picture(m: Medal, crown: boolean): string {
  const key = `${m}${crown}`;
  let src = pictures.get(key);
  // (A little room round the drawing: the crown stands over the edge.)
  if (!src) pictures.set(key, (src = `data:image/svg+xml,${encodeURIComponent(medalSvg(m, { crown }).replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ').replace('"0 0 24 24"', '"-1 -1 26 26"'))}`));
  return src;
}

/** "Gold medal", "Diamond medal, world record". */
export const medalLabel = (m: Medal, crown = false): string => `${MEDAL_LOOK[m]?.label ?? "Map"} medal${crown ? ", world record" : ""}`;

/**
 * The carrot of a run, to go right before its time; null when it has none, so nothing is drawn. `crown`: the run is the
 * live record. `empty`: a dashed outline instead of nothing (the maps screen, on a map you have no medal on).
 */
export function medalMark(m: Medal | null | undefined, o: { crown?: boolean; empty?: boolean } = {}): HTMLElement | null {
  if (m && knownMedal(m)) return h("img.medal-mark", { src: picture(m, !!o.crown), alt: medalLabel(m, o.crown), title: medalLabel(m, o.crown), "data-medal": m, draggable: "false" });
  return o.empty ? h("span.medal-mark", { title: "No medal yet", "data-medal": "none", html: medalSvg(null) }) : null;
}

/** A medal's time: "37.04", "1:24.33". They are whole hundredths. */
export function medalTime(ms: number): string {
  const s = Math.round(ms / 10) / 100;
  const m = Math.floor(s / 60);
  return m ? `${m}:${(s - m * 60).toFixed(2).padStart(5, "0")}` : s.toFixed(2);
}
/** How much faster a run has to be, rounded up: "4.12", never "0.00". */
export const toGo = (ms: number, target: number): string => medalTime(Math.ceil((ms - target) / 10) * 10);
