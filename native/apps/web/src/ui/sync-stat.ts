// Average sync on Stats (sdot's ask): the mean sync of your Normal PB runs, with how many runs it is over. You always
// see yours on Stats, Your stats; a profile shows it only once its player turns on "Show average sync on my profile"
// (apps/api src/stats.ts: `sync` isn't sent to anyone else before that). On Stats the line beside the switch says how
// many PBs it is over; a profile has that as the figure's tooltip. No DOM here (tests).

import { toolStrafed } from "../tas/modes";

/** One run's sync ("91.3%"). Null for a TAS run its tool strafed: "0.0%" would only read as a mistake (tas/modes.ts). */
export const runSync = (r: { style: string; strafes?: number | null; sync: number }): string | null => (toolStrafed(r.style, r.strafes ?? -1) ? null : `${r.sync.toFixed(1)}%`);

export interface SyncStat {
  avg: number;
  runs: number;
}

/** "86.4%": one decimal, as the end card writes a run's sync. Null when there's no number. */
export function syncValue(sync: SyncStat | null | undefined): string | null {
  return sync && sync.runs > 0 && Number.isFinite(sync.avg) ? `${sync.avg.toFixed(1)}%` : null;
}

/** "702 Normal PBs": what the average is over. */
export function syncOver(sync: SyncStat): string {
  return `${sync.runs.toLocaleString()} Normal ${sync.runs === 1 ? "PB" : "PBs"}`;
}

/** The figure's [label, value] ("Average sync", "86.4%"), or null when there's no number. */
export function syncFigure(sync: SyncStat | null | undefined): [string, string] | null {
  const v = syncValue(sync);
  return v === null ? null : ["Average sync", v];
}

/**
 * What a profile's overview shows. For visitors the server already decided (`sync` is only there when it's public);
 * on your own profile `syncPublic` says whether others see it, and it shows the same as they get.
 */
export function profileSyncFigure(s: { sync?: SyncStat | null; syncPublic?: boolean }): [string, string, string] | null {
  const f = s.syncPublic === false ? null : syncFigure(s.sync);
  return f && s.sync ? [...f, `Over ${syncOver(s.sync)}`] : null;
}

/**
 * The line under your numbers on Stats, beside the switch: what the average is over, and who sees it now.
 * "Over your 702 Normal PBs. Only you see it"
 */
export function syncNote(sync: SyncStat, shown: boolean): string {
  return `Over your ${syncOver(sync)}. ${shown ? "Anyone who opens your profile sees it" : "Only you see it"}`;
}
