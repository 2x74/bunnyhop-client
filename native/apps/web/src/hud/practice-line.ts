// The Practice line under the crosshair and the yellow timer (hud.ts drawPractice): your own attempt's, or while you
// spectate someone in a room, theirs (0.0.44, hena's "Timer" report: a practising player's timer showed plain white).
// DOM-free (test/spectate-hud.test.ts).

import { styleAt } from "../net/protocol";
import { timescaleLabel } from "../practice-mode/timescale";
import { isSegmented } from "../styles";

/** What the line shows: `label` (null: hidden), the quiet Segmented look, a warning line, and the yellow timer. */
export interface PracticeLine {
  label: string | null;
  segmented: boolean;
  warn: string | null;
  yellow: boolean;
}

/**
 * Your attempt's line (session.ts setPractice), or the watched player's: their practice attempt says Practice with the
 * yellow timer, a Segmented run says Segmented (the room doesn't send their load count), anything else nothing. Your
 * own warning line never shows over theirs.
 */
export function practiceLine(own: { label: string | null; segmented: boolean; warn: string | null }, watched: { practice?: boolean; segmented?: boolean; slow?: number | null } | null): PracticeLine {
  if (!watched) return { ...own, yellow: !!own.label && !own.segmented };
  const segmented = !watched.practice && !!watched.segmented;
  // Slowed (0.0.46): "Practice · 0.5x", as on your own line (session.ts).
  const label = watched.practice ? `Practice${slowSuffix(watched.slow)}` : segmented ? "Segmented" : null;
  return { label, segmented, warn: null, yellow: !!watched.practice };
}

/** A room player's practice / Segmented state, from the roster (`practice`, their style) and their latest meta's style. */
export function watchedPractice(p: { info: { practice?: boolean; slow?: number | null; style: string }; meta: { style: number } | null }): { practice: boolean; segmented: boolean; slow: number | null } {
  return { practice: !!p.info.practice, segmented: isSegmented(styleAt(p.meta?.style ?? -1) ?? p.info.style), slow: practiceSlow(p.info) };
}

/** A room player's practice timescale (roster `slow`, 0.0.46) while practising slowed, else null (1x). */
export function practiceSlow(info: { practice?: boolean; slow?: number | null }): number | null {
  const s = info.slow;
  return info.practice && typeof s === "number" && s > 0 && s < 1 ? s : null;
}

const slowSuffix = (slow: number | null | undefined) => (slow && slow < 1 ? ` · ${timescaleLabel(slow)}` : "");

/** The tag a practising player's time gives way to: "practice", or "practice · 0.5x" while slowed (nameplate, scoreboard). */
export function practiceTag(info: { practice?: boolean; slow?: number | null }): string {
  return `practice${slowSuffix(practiceSlow(info))}`;
}
