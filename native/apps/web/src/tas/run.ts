// What an attempt in the TAS style carries (session.ts): the strafer and the way back. Made by tasRunFor when the run
// style becomes TAS and gone when it is anything else, so in every other style there is no strafer to turn on: not by a
// setting, a bind, a command, a saved profile or practice mode (test/tas-only.test.ts).

import { freeState, hasStateSnapshots, restoreState, snapshotBytes, snapshotState, type Core, type PlayerState } from "../core";
import type { TickCmd } from "../timer";
import { History } from "./history";
import { partsOf, rewindable, rewindTo, type LiveRun, type RunParts } from "./rewind";
import { groundPush, leavesGround, runsStraight } from "./ground";
import type { TasOptions } from "./modes";
import { isTas, Strafer } from "./strafer";

const IN_JUMP = 1 << 1;

export class TasRun {
  strafer: Strafer;
  private readonly history: History<RunParts>;

  constructor(private core: Core, physics: number) {
    this.strafer = new Strafer(physics);
    this.history = new History<RunParts>({
      save: () => (hasStateSnapshots(core) ? snapshotState(core) : 0),
      restore: (h) => restoreState(core, h),
      free: (h) => freeState(core, h),
      bytes: (h) => snapshotBytes(core, h),
    });
  }

  /**
   * The attempt's command with what the tools make of it: the strafer's push, the ground start's, the edge jump's jump.
   * `o`: the player's settings (prefs.tas). The core is as it was afterwards.
   */
  command<L>(o: TasOptions, cmd: TickCmd, look: L, state: PlayerState): { cmd: TickCmd; look: L } {
    const edge = o.edge && state.grounded && !state.onLadder && !(cmd.buttons & IN_JUMP);
    const before = edge ? this.strafer.copy() : null;
    const run = this.pushed(o, cmd, look, state);
    if (!before || !leavesGround(this.core, run.cmd, state)) return run;
    this.strafer = before;
    return this.pushed(o, { ...cmd, buttons: (cmd.buttons | IN_JUMP) >>> 0 }, look, state);
  }

  private pushed<L>(o: TasOptions, given: TickCmd, look: L, state: PlayerState): { cmd: TickCmd; look: L } {
    const r = this.strafer.command(o.strafer, given, look, state);
    if (!o.ground || !runsStraight(r.cmd, state) || state.edgeLanding) return r;
    const p = groundPush(r.cmd.yaw, state.velocity[0], state.velocity[1]);
    return p ? { cmd: { ...r.cmd, ...p }, look: r.look } : r;
  }

  /** The core was reset, or put where the recording can't follow: nothing before now can be gone back to. */
  restarted(r: Omit<LiveRun, "strafer">, playable = true): void {
    this.strafer.reset();
    this.history.clear();
    if (playable) this.keep(r);
  }

  /** After a recorded tick: a snapshot when one is due. */
  keep(r: Omit<LiveRun, "strafer">): void {
    const tick = r.recorder.length;
    if (this.history.due(tick) && rewindable(r)) this.history.keep(tick, () => partsOf({ ...r, strafer: this.strafer }));
  }

  /**
   * A checkpoint load put the run on another path: the first `shared` ticks of it are still the ones the snapshots were
   * taken on (segments.ts shared; -1: none, not even the start).
   */
  loaded(r: Omit<LiveRun, "strafer">, shared: number): void {
    this.strafer.reset();
    if (shared < 0) this.history.clear();
    else this.history.cut(shared);
    this.keepNow(r);
  }

  private keepNow(r: Omit<LiveRun, "strafer">): void {
    if (rewindable(r) && this.history.at(r.recorder.length)?.tick !== r.recorder.length) this.history.keep(r.recorder.length, () => partsOf({ ...r, strafer: this.strafer }));
  }

  /** The first tick it can go back to, or null (the recording doesn't lead here: noclip, a kept checkpoint). */
  from(r: Omit<LiveRun, "strafer">): number | null {
    return rewindable(r) ? this.history.from : null;
  }

  /** rewind.ts rewindTo, with this run's strafer. `r.filter` is the run's new filter after it. */
  rewind(r: Omit<LiveRun, "strafer">, tick: number): { prev: PlayerState; curr: PlayerState } | null {
    if (this.from(r) === null) return null;
    const live: LiveRun = { ...r, strafer: this.strafer };
    const s = rewindTo(live, this.history, tick);
    if (s) (this.strafer = live.strafer), (r.filter = live.filter);
    return s;
  }

  get snapshots(): { count: number; bytes: number } {
    return { count: this.history.size, bytes: this.history.retainedBytes };
  }

  /** The run style is another one now. */
  end(): void {
    this.history.clear();
  }
}

/** The TAS tools for a run in `style`: null in every other style. */
export const tasRunFor = (style: string, core: Core, physics: number): TasRun | null => (isTas(style) ? new TasRun(core, physics) : null);
