// Small supporter extras (v0.1.0, lane progress), each with its own switch. All on since 2026-12-21 (owner). Off means it
// is nowhere: not in a picker, not on a card, not in an API answer, refused if asked for.
// One place for the web page and the API (apps/api imports it), so the two can't disagree. None of them touches
// physics, times, ranking points or verification, and none changes what a supporter has today.
//
//   cardEffects  two more card effects, Strafes and Blocks (supporter-looks.ts NEW_CARD_EFFECTS)
//   since        "Supporter since October 2026" on the player page, for a supporter who shows the badge
//   finishMark   a small drawing under your own time on a personal best (finish-mark.ts), seen only by you
//
// Turning one off again later: a saved Strafes or Blocks pick stays in the row and shows as no effect (cardEffectOf).

export interface SupporterExtras {
  cardEffects: boolean;
  since: boolean;
  finishMark: boolean;
}

export const SUPPORTER_EXTRAS: SupporterExtras = {
  cardEffects: true,
  since: true,
  finishMark: true,
};

/** The month support began ("2026-10"): what the player page gets, never the day. */
export const supporterMonth = (since: number): string => new Date(since).toISOString().slice(0, 7);

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "Supporter since October 2026"; null for anything that isn't a month. */
export function supporterSinceText(month: string | null | undefined): string | null {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month ?? "");
  return m ? `Supporter since ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : null;
}
