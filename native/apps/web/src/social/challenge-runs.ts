// Which of your runs a challenge offers (social/send-run.ts), without the DOM.

import type { PlayerCommon } from "../api";

export interface SendRun {
  runId: string;
  map: string;
  style: string;
  track: number;
  time: number;
  rank?: number | null;
  players?: number | null;
  /** Your own run: it can be a challenge. */
  mine: boolean;
  /** Whose run, when it isn't yours. */
  by?: string;
}

export interface Mine extends SendRun {
  /** Their time there, seconds. */
  theirs: number | null;
}

/** Your runs to challenge `common`'s player with: boards you're ahead on, closest first, then maps they have no time on. */
export function challengeRuns(mine: SendRun[], common: PlayerCommon | null): Mine[] {
  const key = (map: string, style: string, track: number) => `${map}|${style}|${track}`;
  const at = new Map((common?.boards ?? []).map((b, i) => [key(b.map, b.style, b.track), { i, ms: b.them.ms }]));
  return mine
    .map((r) => ({ r, c: at.get(key(r.map, r.style, r.track)) }))
    .filter(({ r, c }) => !c || c.ms > Math.round(r.time * 1000))
    .sort((a, b) => (a.c && b.c ? a.c.i - b.c.i : a.c ? -1 : b.c ? 1 : 0))
    .map(({ r, c }) => ({ ...r, theirs: c ? c.ms / 1000 : null }));
}
