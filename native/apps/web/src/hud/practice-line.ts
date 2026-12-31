// The Practice line under the crosshair and the yellow timer (hud.ts drawPractice): your own attempt's, or while you
// spectate someone in a room, theirs (0.0.44, hena's "Timer" report: a practising player's timer showed plain white).
// DOM-free (test/spectate-hud.test.ts).
//
// Speed, everywhere it's shown (this line, nameplates, the scoreboard): the real one, "0.5x", beside the word practice
// whenever it isn't 1x. A Slow-Mo run that counts shows no number, since its speed never changes: your HUD names the
// style as in any other, and the line under the crosshair says Slow-Mo to whoever watches you.

import { styleAt } from "../net/protocol";
import { timescaleLabel } from "../practice-mode/timescale";
import { isSegmented, styleLabel, styleSpeed } from "../styles";

/** What the line shows: `label` (null: hidden), the quiet Segmented look, a warning line, and the yellow timer. */
export interface PracticeLine {
  label: string | null;
  segmented: boolean;
  warn: string | null;
  yellow: boolean;
}

/**
 * Your attempt's line (session.ts setPractice), or the watched player's: their practice attempt says Practice with the
 * yellow timer, a Segmented or TAS run says its style (the room doesn't send their load count), anything else nothing. Your
 * own warning line never shows over theirs.
 */
export function practiceLine(own: { label: string | null; segmented: boolean; warn: string | null }, watched: { practice?: boolean; segmented?: boolean; style?: string; slow?: number | null } | null): PracticeLine {
  if (!watched) return { ...own, yellow: !!own.label && !own.segmented };
  const segmented = !watched.practice && (!!watched.segmented || styleSpeed(watched.style ?? "") !== 1);
  // Slowed (0.0.46): "Practice · 0.5x", as on your own line (session.ts).
  const label = watched.practice ? `Practice${slowSuffix(watched.slow)}` : segmented ? styleLabel(watched.style ?? "segmented") : null;
  return { label, segmented, warn: null, yellow: !!watched.practice };
}

/**
 * The keys under your own Practice line (Settings → Practice → Practice keys on screen): "C save · X load · Z noclip",
 * the bound ones only. Null: none bound, or nothing to say them for (a run that counts, someone else's attempt).
 */
export function practiceKeys(line: PracticeLine, own: boolean, key: (a: "cpSave" | "cpTeleport" | "noclip") => string | null): string | null {
  if (!own || !line.yellow || line.warn) return null;
  const parts = ([["cpSave", "save"], ["cpTeleport", "load"], ["noclip", "noclip"]] as const).flatMap(([a, what]) => (key(a) ? [`${key(a)} ${what}`] : []));
  return parts.length ? parts.join(" · ") : null;
}

/** A room player's practice / Segmented state, from the roster (`practice`, their style) and their latest meta's style. */
export function watchedPractice(p: { info: { practice?: boolean; slow?: number | null; style: string }; meta: { style: number } | null }): { practice: boolean; segmented: boolean; style: string; slow: number | null } {
  const style = styleAt(p.meta?.style ?? -1) ?? p.info.style;
  return { practice: !!p.info.practice, segmented: isSegmented(style), style, slow: practiceSlow(p.info) };
}

/** A room player's practice timescale (roster `slow`, 0.0.46) while practising slowed, else null (1x). */
export function practiceSlow(info: { practice?: boolean; slow?: number | null }): number | null {
  const s = info.slow;
  return info.practice && typeof s === "number" && s > 0 && s < 1 ? s : null;
}

const slowSuffix = (slow: number | null | undefined) => (slow && slow < 1 ? ` · ${timescaleLabel(slow)}` : "");

/** The speed a room player's game runs at: their practice timescale, else their style's own (styles.ts styleSpeed). */
export function remoteSpeed(p: { info?: { practice?: boolean; slow?: number | null; style?: string }; meta?: { style: number } | null }): number {
  if (p.info?.practice) return practiceSlow(p.info) ?? 1;
  return styleSpeed(styleAt(p.meta?.style ?? -1) ?? p.info?.style ?? "");
}

/** The tag a practising player's time gives way to: "practice", or "practice · 0.5x" while slowed (nameplate, scoreboard). */
export function practiceTag(info: { practice?: boolean; slow?: number | null }): string {
  return `practice${slowSuffix(practiceSlow(info))}`;
}
