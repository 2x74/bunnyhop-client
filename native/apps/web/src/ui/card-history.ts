// Edit card's Undo and Put back (v0.1.0). Every change saves as it is picked, so undoing one is saving what was there
// before: the editor hands in what is on the card now, and gets back what to restore. DOM-free (test/card-history.test.ts).

export class CardHistory<S> {
  private past: S[] = [];
  private now: S;
  constructor(readonly start: S) {
    this.now = start;
  }

  /**
   * What the card shows now. `picked`: the player changed it (a save's echo or a refused save isn't a step of its own).
   * A pick that ends where the last step began, or a refused one going back there, takes that step off again.
   */
  see(s: S, picked: boolean): void {
    if (same(s, this.now)) return;
    if (this.past.length && same(s, this.past[this.past.length - 1])) this.past.pop();
    else if (picked) this.past.push(this.now);
    this.now = s;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }
  get changed(): boolean {
    return !same(this.now, this.start);
  }

  /** The state before the last pick; it is the current one from here. */
  undo(): S | null {
    const s = this.past.pop();
    if (s === undefined) return null;
    return (this.now = s);
  }
  /** The state the editor opened with. One step of its own: Undo after it brings the changes back. */
  reset(): S | null {
    if (!this.changed) return null;
    this.past.push(this.now);
    return (this.now = this.start);
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The fields of `to` that differ from `from`, a missing one as null: what to send to get back there. */
export function patchTo<T extends object>(from: T, to: T): Partial<T> {
  const out: Record<string, unknown> = {};
  const a = from as Record<string, unknown>, b = to as Record<string, unknown>;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[k] ?? null, b[k] ?? null)) out[k] = b[k] ?? null;
  return out as Partial<T>;
}

/** Runs the card has room for. */
export const MAX_PINS = 3;

/** The runs pinned to the card after a click on `id`: off if it is on, else last; the oldest makes room past `max`. */
export function togglePinned(cur: readonly string[], id: string, max: number): string[] {
  if (cur.includes(id)) return cur.filter((x) => x !== id);
  return [...cur, id].slice(-max);
}

/** `order` with `id` one place up (-1) or down (1). */
export function moved<T>(order: readonly T[], id: T, dir: 1 | -1): T[] {
  const i = order.indexOf(id), j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return [...order];
  const out = [...order];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}
