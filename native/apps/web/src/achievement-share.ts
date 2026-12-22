// How many players have an achievement, in words: "4.2% of players" beside it, "Earned by about 410 of the 18,600
// players who have finished a map" when you look closer, "4.2% of players have this" where one is announced. The numbers come with the profile and with a
// verified run (api.ts achievementShares); the server counts them once a day (apps/api src/achievement-shares.ts).
//
// Who is counted: players who have finished a map (hold First Hop). Shadowed accounts are in neither number, an account
// merged into another isn't counted on its own, and what someone without a finish holds (a flag, a gift) doesn't count.
//
// The numbers sent are coarse on purpose: fewer than ten holders is all it says, and the counts are rounded. Exact ones
// would let someone work out that a holder they know of (or they themselves) had been left out. DOM-free.

export interface AchievementShares {
  /** Players counted, rounded to 100. */
  players: number;
  /**
   * By achievement id: [share in tenths of a percent, holders rounded]. Holders 0 = fewer than FEW, and the share is
   * then the most it can be. An id that isn't here has no share to show (no count yet).
   */
  of: Record<string, [number, number]>;
}

/** Below this many holders the number isn't told. */
export const FEW = 10;
/** With fewer players counted than this a share says nothing (a fresh database). */
export const MIN_PLAYERS = 100;

export const publicPlayers = (players: number): number => Math.max(100, Math.round(players / 100) * 100);

/** Exact numbers to what is sent. The share is worked out from the rounded ones, so it says nothing they don't. */
export function publicShare(n: number, players: number): [number, number] {
  const all = publicPlayers(players);
  if (n < FEW) return [Math.max(1, Math.ceil((FEW * 1000) / all)), 0];
  const step = n < 1000 ? 10 : 100;
  const held = Math.max(FEW, Math.round(n / step) * step);
  // Never rounded up to everyone.
  return [n >= players ? 1000 : Math.min(999, Math.round((held * 1000) / all)), held];
}

type Shares = AchievementShares | null | undefined;
const entry = (s: Shares, id: string): [number, number] | null => (s && Object.hasOwn(s.of, id) ? s.of[id] : null);

/** "4.2%", "41%", "Under 0.1%"; one decimal below ten percent. */
function percent([tenths, n]: [number, number]): string {
  const p = (t: number) => `${t < 100 ? +(t / 10).toFixed(1) : Math.round(t / 10)}%`;
  if (!n || !tenths) return `Under ${p(Math.max(1, tenths))}`;
  // 99.6% isn't everyone.
  return tenths > 990 && tenths < 1000 ? "Over 99%" : p(tenths);
}

/** "4.2% of players"; null: nothing to say. */
export function shareLabel(s: Shares, id: string): string | null {
  const e = entry(s, id);
  return e && `${percent(e)} of players`;
}

/** "4.2% of players have this", for the moment one is announced; null: nothing to say. */
export function shareHave(s: Shares, id: string): string | null {
  const l = shareLabel(s, id);
  return l && `${l} have this`;
}

/** "Earned by about 410 of the 18,600 players who have finished a map"; null: nothing to say. */
export function shareDetail(s: Shares, id: string): string | null {
  const e = entry(s, id);
  if (!e) return null;
  const f = (n: number) => n.toLocaleString("en-US");
  if (e[0] === 1000) return "Earned by everyone who has finished a map";
  return `Earned by ${e[1] ? `about ${f(e[1])}` : `fewer than ${FEW}`} of the ${f(s!.players)} players who have finished a map`;
}

/** For sorting: rarest first; without a share, last. */
export const shareOrder = (s: Shares, id: string): number => {
  const e = entry(s, id);
  return e ? (e[1] ? e[0] * 1e6 + e[1] : 0) : Infinity;
};
