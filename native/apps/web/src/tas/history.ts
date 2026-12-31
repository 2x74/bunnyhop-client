// A TAS attempt's way back (research/TAS.md): core snapshots along the run, so holding the rewind key can show any tick
// of it. A snapshot is the whole simulation (checkpoints.ts), 0.1 to 1.75 MB by map, so they're kept every EVERY ticks and
// the ticks between come from the recorded commands, played again from the snapshot before (session.ts tasSeek).
//
// Memory stays inside BUDGET_BYTES however long the run is: when it's reached, every second snapshot goes and the next
// ones are taken twice as far apart. Going back into a stretch with wide gaps fills it with FILL snapshots as it's played
// once (fill), and drops them again on the way past, so a frame of rewinding never plays more than a few hundred ticks.
// DOM-free (test/tas-rewind.test.ts).

import type { SnapshotStore } from "../practice-mode/checkpoints";

/** Half a second at 100 tick. */
export const EVERY = 50;
/** On top of the checkpoints' own budget (checkpoints.ts). bhop_eazy: 5 minutes before the first thinning; bhop_treason: 18 s. */
export const BUDGET_BYTES = 64 * 1024 * 1024;
/** Most snapshots a wide gap gets while you go back through it. */
export const FILL = 16;

export interface Keyframe<T> {
  /** Commands run before it (the core's tick). */
  readonly tick: number;
  readonly handle: number;
  readonly bytes: number;
  /** What goes with the core: the timer, the style's filter, the strafer. */
  readonly data: T;
}

export class History<T> {
  private list: Keyframe<T>[] = [];
  private bytes = 0;
  private every: number;

  constructor(private store: SnapshotStore, private limits: { every: number; budget: number; fill: number } = { every: EVERY, budget: BUDGET_BYTES, fill: FILL }) {
    this.every = limits.every;
  }

  /** A new attempt: nothing to go back to. */
  clear(): void {
    for (const k of this.list) this.store.free(k.handle);
    this.list = [];
    this.bytes = 0;
    this.every = this.limits.every;
  }

  get size(): number {
    return this.list.length;
  }

  get retainedBytes(): number {
    return this.bytes;
  }

  /** The earliest tick it can go back to, or null (nothing kept). */
  get from(): number | null {
    return this.list.length ? this.list[0].tick : null;
  }

  /** Whether the state after `tick` commands should be kept, going forward. */
  due(tick: number): boolean {
    const last = this.list[this.list.length - 1];
    return !last || tick >= last.tick + this.every;
  }

  /** Keeps the core as it is now, after `tick` commands. False: no snapshot could be taken. */
  keep(tick: number, data: () => T): boolean {
    this.cut(tick - 1);
    const k = this.take(tick, data);
    if (!k) return false;
    this.list.push(k);
    this.bytes += k.bytes;
    // Every second one goes, never the first (the attempt's start) or the newest.
    while (this.bytes > this.limits.budget && this.list.length > 2) {
      const all = this.list;
      this.list = [];
      all.forEach((x, i) => (i % 2 === 0 || i === all.length - 1 ? this.list.push(x) : this.drop(x)));
      this.every *= 2;
    }
    return true;
  }

  /** The newest one at or before `tick`, or null. */
  at(tick: number): Keyframe<T> | null {
    const i = this.index(tick);
    return i < 0 ? null : this.list[i];
  }

  /** Forgets those after `tick`: the run is being played on from there. */
  cut(tick: number): void {
    while (this.list.length && this.list[this.list.length - 1].tick > tick) this.drop(this.list.pop()!);
  }

  /**
   * How far apart to keep snapshots while playing from `k` to `tick` on the way back, or 0 (it's close enough to play
   * every frame). Only when `k` is the newest one left: the caller cuts first.
   */
  fillEvery(k: Keyframe<T>, tick: number): number {
    const gap = tick - k.tick;
    return gap <= this.limits.every + 1 ? 0 : Math.max(this.limits.every, Math.ceil(gap / this.limits.fill));
  }

  /** One of the snapshots fillEvery asked for. They may pass the budget by FILL snapshots until they're cut again. */
  fill(tick: number, data: () => T): void {
    if (this.list.length && this.list[this.list.length - 1].tick >= tick) return;
    const k = this.take(tick, data);
    if (k) this.list.push(k), (this.bytes += k.bytes);
  }

  private index(tick: number): number {
    let i = this.list.length - 1;
    while (i >= 0 && this.list[i].tick > tick) i--;
    return i;
  }

  private take(tick: number, data: () => T): Keyframe<T> | null {
    const handle = this.store.save();
    return handle ? { tick, handle, bytes: this.store.bytes(handle), data: data() } : null;
  }

  private drop(k: Keyframe<T>): void {
    this.store.free(k.handle);
    this.bytes -= k.bytes;
  }
}
