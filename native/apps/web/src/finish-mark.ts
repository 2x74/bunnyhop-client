// Finish marks (supporter-extras.ts finishMark, off until the owner turns it on): a small drawing under the time when a
// supporter beats their own best. Only the player sees it, on their own result; it is part of the result (hud/result.ts),
// so it can only be there after a run, never over the course. The pick lives on this device: no request, no column.

import { SUPPORTER_EXTRAS } from "./supporter-extras";

export type FinishMarkId = "hops" | "stroke" | "sparks";
export const FINISH_MARKS: readonly { id: FinishMarkId; name: string }[] = [
  { id: "hops", name: "Hops" },
  { id: "stroke", name: "Stroke" },
  { id: "sparks", name: "Sparks" },
];

const KEY = "bunnyhop:finish-mark";
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const local = (): Store | null => (typeof localStorage === "undefined" ? null : localStorage);

export function finishMark(store: Store | null = local()): FinishMarkId | null {
  try {
    const v = store?.getItem(KEY);
    return FINISH_MARKS.find((m) => m.id === v)?.id ?? null;
  } catch {
    return null;
  }
}

export function setFinishMark(id: FinishMarkId | null, store: Store | null = local()): void {
  try {
    if (id) store?.setItem(KEY, id);
    else store?.removeItem(KEY);
  } catch {
    // Storage blocked: the pick is only not kept.
  }
}

/** The mark this result wears: a personal best with a time, by a supporter who picked one, with the switch on. */
export function markFor(o: { pb: boolean; supporter: boolean; pick: FinishMarkId | null }, on = SUPPORTER_EXTRAS.finishMark): FinishMarkId | null {
  return on && o.pb && o.supporter ? o.pick : null;
}

const star = (x: number, y: number, r: number): string => {
  const k = +(r * 0.22).toFixed(2);
  return `M${x} ${y - r}Q${x + k} ${y - k} ${x + r} ${y}Q${x + k} ${y + k} ${x} ${y + r}Q${x - k} ${y + k} ${x - r} ${y}Q${x - k} ${y - k} ${x} ${y - r}Z`;
};

/** Each drawing, 220 x 22, in the text colour round it (green for a best, gold for the record). */
export const MARK_SVG: Record<FinishMarkId, string> = {
  hops: `<svg viewBox="0 0 220 22"><path d="M8 19Q34 -9 60 19Q84 -5 108 19Q130 -1 152 19Q170 3 188 19Q200 9 212 19" fill="none" stroke="currentColor" stroke-width="3.8" stroke-dasharray="0.1 7.6" stroke-linecap="round"/></svg>`,
  stroke: `<svg viewBox="0 0 220 22"><path d="M6 14C50 6 120 5 214 9C150 9.5 90 12 40 17.5C28 18.6 14 18 6 14z" fill="currentColor"/></svg>`,
  sparks: `<svg viewBox="0 0 220 22"><path d="${star(28, 12, 8)}${star(66, 9, 5.5)}${star(110, 11, 11)}${star(154, 9, 5.5)}${star(192, 12, 8)}${star(48, 17, 3.4)}${star(87, 16, 4)}${star(133, 16, 4)}${star(172, 17, 3.4)}" fill="currentColor"/></svg>`,
};
