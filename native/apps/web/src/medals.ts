// Map medals (v0.1.2): four fixed times per map and style. Diamond sits close to the record, Gold near the top 5% of
// finishers, Silver the top 20%, Bronze the top half (medal-rule.ts works them out). Main course only.
//
// Shared: the API decides which medal a run has, the web UI and the OG cards draw it (medalSvg), the result screen
// plays it (hud/result.ts). A medal, once earned, stays, even when its time is set again later.
// The crown is not a medal: it sits on whichever carrot you have while you hold the record. That is a Gold one at least:
// a map's Gold is never closer than 2% to its own record.

export const MEDAL_IDS = ["bronze", "silver", "gold", "diamond"] as const;
export type Medal = (typeof MEDAL_IDS)[number];

/** The styles without medals: they count for nothing, or a run is pieced together. Every other style has them. */
export const NO_MEDAL_STYLES: readonly string[] = ["segmented", "slowmo", "tas"];
/** Whether a board can have medals: a map's main course, in any style but those. */
export const hasMedals = (style: string, track = 0): boolean => track === 0 && !NO_MEDAL_STYLES.includes(style);

/** A map's medal times in ms: a run at or under one has it. Null: this map has no such medal yet. */
export interface MedalTimes {
  diamond: number | null;
  gold: number;
  silver: number;
  bronze: number;
}

/** What a finish did (the verdict of a run, or the client's own reading of it before the verdict is in). */
export interface MedalResult {
  times: MedalTimes;
  /** Your medal here before this run, and now. */
  before: Medal | null;
  now: Medal | null;
}

/** 0 for none, 1 Bronze .. 4 Diamond. */
export const medalRank = (m: Medal | null | undefined): number => (m ? MEDAL_IDS.indexOf(m) + 1 : 0);

/** The best medal a time is good for. */
export function medalFor(ms: number, t: MedalTimes): Medal | null {
  for (let i = MEDAL_IDS.length - 1; i >= 0; i--) {
    const at = t[MEDAL_IDS[i]];
    if (at !== null && ms <= at) return MEDAL_IDS[i];
  }
  return null;
}

/** The next medal up and its time; null when there is none left. */
export function nextMedal(m: Medal | null, t: MedalTimes): { medal: Medal; ms: number } | null {
  const medal = MEDAL_IDS[medalRank(m)];
  const ms = medal ? t[medal] : null;
  return medal && ms !== null ? { medal, ms } : null;
}

export const MEDAL_LOOK: Record<Medal, { label: string; light: string; mid: string; dark: string }> = {
  diamond: { label: "Diamond", light: "#d6fbff", mid: "#5cc8ff", dark: "#7a4dff" },
  gold: { label: "Gold", light: "#ffe9a3", mid: "#f2b628", dark: "#c98a1c" },
  silver: { label: "Silver", light: "#f4f6fa", mid: "#c5ccd8", dark: "#8d96a6" },
  bronze: { label: "Bronze", light: "#f6c896", mid: "#c9824a", dark: "#8f5328" },
};

const ROOT = "M17.2 7c2 2 1.7 4.7-.5 6.8-3.5 3.2-7.8 5.9-12.9 7.9-.9.4-1.5-.3-1.2-1.1C4.5 15.5 7.2 11 10.3 7.5c2.1-2.3 4.9-2.5 6.9-.5z";
const LEAVES = "M16.5 7.5c-.4-2.4 1-4.9 2.5-5.9.9 1.5.8 3-.1 4.3 1.3-1 2.8-1.1 4.2-.3-1 1.6-3.2 3-5.7 2.8z";
const CROWN = "M5.6 7.2L4.3 1.9l3.3 2L9.8.4l2.3 3.5 3.3-2-1.3 5.3z";

const MARKS = `<path d="M10.8 9.3l2.3 2M8.2 12.9l1.9 1.7M13.6 14.8l-1.3-1.2M6 16.5l1.2 1" stroke="#140f0a" stroke-opacity=".47" stroke-width="1" stroke-linecap="round"/>`;
const SHINE = `<path d="M11.3 8.7c1.2-1.3 2.6-1.9 3.8-1.7" stroke="#fff" stroke-opacity=".7" stroke-width=".8" stroke-linecap="round" fill="none"/>`;

/** The carrot inside a badge (badge-glyphs.ts): the same drawing in flat colours, so it needs no id and works in any svg. */
export function medalGlyph(m: Medal): string {
  const c = MEDAL_LOOK[m];
  return `<g class="carrot"><g fill="${c.mid}" stroke="${c.dark}" stroke-width=".9" stroke-linejoin="round"><path d="${LEAVES}" fill="${c.light}"/><path d="${ROOT}"/></g>${MARKS}${SHINE}</g>`;
}

/** The desktop client can be older than the server: a medal it can't draw counts as none, so the run is still listed. */
export const knownMedal = (m: Medal): boolean => MEDAL_IDS.includes(m);

let uid = 0;
/**
 * The carrot, as SVG text (24 x 24). Null draws the empty one, a dashed outline. Each has its own gradient id: two
 * drawings sharing one lose their fill when the first is hidden.
 */
export function medalSvg(m: Medal | null, o: { crown?: boolean } = {}): string {
  if (m && !knownMedal(m)) m = null;
  const label = `${m ? MEDAL_LOOK[m].label : "No medal"}${o.crown ? ", world record" : ""}`;
  const open = `<svg class="medal${m ? ` medal-${m}` : " medal-none"}" viewBox="0 0 24 24" role="img" aria-label="${label}">`;
  const crown = o.crown ? `<path class="medal-crown" d="${CROWN}" transform="rotate(-14 9.8 4)" fill="#ffd45e" stroke="#8a5a10" stroke-width=".5" stroke-linejoin="round"/>` : "";
  if (!m) return `${open}<g fill="none" stroke="currentColor" stroke-opacity=".35" stroke-width="1.2" stroke-dasharray="2 2.2" stroke-linejoin="round"><path d="${LEAVES}"/><path d="${ROOT}"/></g>${crown}</svg>`;
  const c = MEDAL_LOOK[m];
  const id = `medal-${m}-${++uid}`;
  return (
    `${open}<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c.light}"/><stop offset=".55" stop-color="${c.mid}"/><stop offset="1" stop-color="${c.dark}"/></linearGradient></defs>` +
    `<g fill="url(#${id})" stroke="${c.dark}" stroke-width=".9" stroke-linejoin="round"><path d="${LEAVES}"/><path d="${ROOT}"/></g>` +
    `${MARKS}${SHINE}${crown}</svg>`
  );
}
