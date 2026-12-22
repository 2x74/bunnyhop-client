// The words on a run or challenge card (social/cards.ts) and over the maps two players share (ui/profile-common.ts), without
// the DOM.

import type { PlayerCommon, RunCardMsg } from "../api";
import { formatTime } from "../timer";

const DAY = 86_400_000;

/** "5 days left", "3 hours left", "a few minutes left". */
export function timeLeft(until: number, now = Date.now()): string {
  const ms = until - now;
  if (ms >= DAY) return Math.round(ms / DAY) === 1 ? "1 day left" : `${Math.round(ms / DAY)} days left`;
  const hours = Math.floor(ms / 3_600_000);
  return hours > 1 ? `${hours} hours left` : hours === 1 ? "1 hour left" : "a few minutes left";
}

/** What happened, in one line (how long an open challenge has left is where the others say when they came). */
export function cardState(c: RunCardMsg): string {
  const them = c.player.name;
  if (c.state === "gone") return "This run is no longer on the leaderboards.";
  if (c.state === "beaten") return c.mine ? `${them} beat it with ${formatTime(c.best!.time)}` : `You beat it with ${formatTime(c.best!.time)}`;
  const best = c.mine ? (c.best?.time ?? null) : c.yours;
  const close = best === null ? "" : `${c.mine ? "Their best try is" : "Your best is"} ${formatTime(best)}`;
  if (c.state === "over") return [c.mine ? `${them} didn't beat it in time` : "This one has ended", close].filter(Boolean).join(". ");
  return close;
}

/** A challenge you haven't beaten yet and still can. */
export const waiting = (c: RunCardMsg): boolean => c.kind === "challenge" && !c.mine && c.state === "open";
/** The latest end of the open challenges in `cards` (0: none). */
export const lastEnd = (cards: readonly RunCardMsg[]): number => cards.filter(waiting).reduce((t, c) => Math.max(t, c.expiresAt ?? 0), 0);

/** "You're ahead on 12 of the 31 maps you've both finished." */
export function commonLine(c: Pick<PlayerCommon, "ahead" | "behind" | "level">, name: string): string {
  const all = c.ahead + c.behind + c.level;
  if (all === 1) return c.level ? "You're level on the one map you've both finished." : `${c.ahead ? "You're" : `${name} is`} ahead on the one map you've both finished.`;
  if (c.ahead === c.behind) return `You're even over the ${all.toLocaleString("en-US")} maps you've both finished.`;
  const [who, n] = c.ahead > c.behind ? ["You're", c.ahead] : [`${name} is`, c.behind];
  if (n === all) return `${who} ahead on all ${all.toLocaleString("en-US")} maps you've both finished.`;
  return `${who} ahead on ${n.toLocaleString("en-US")} of the ${all.toLocaleString("en-US")} maps you've both finished.`;
}
