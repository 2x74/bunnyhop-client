// A PB that moved you up the board: "#16 → #3" on the end card (hud/result.ts) and in a room's chat line (net/mp.ts).
// The server sends the old place only for a PB that improved it (apps/api src/boards.ts rankChange); this checks again,
// so a reply from an older or newer server can never draw a change that isn't one.

/** The place moved up from and to, or null: a first finish, the same place, or no place at all. */
export function rankChange(s: { rank?: number | null; prevRank?: number | null }): { from: number; to: number } | null {
  const to = s.rank;
  const from = s.prevRank;
  if (!Number.isInteger(to) || !Number.isInteger(from) || to! < 1 || from! <= to!) return null;
  return { from: from!, to: to! };
}

/** "#16 → #3", or "#3" alone when the place didn't move up; "" without a place. */
export function rankText(s: { rank?: number | null; prevRank?: number | null }): string {
  const c = rankChange(s);
  return c ? `#${c.from} → #${c.to}` : s.rank ? `#${s.rank}` : "";
}
