// Going back through a TAS run (research/TAS.md). The run is its recorded commands, so the state after any tick is the
// newest snapshot before it (history.ts) with the commands since played again: the same calls the verifier makes
// (sim.ts), so it is the state the player was in, to the bit, doors and timer included. The recording and the history of
// Segmented paths (segments.ts) are cut to that tick at once. Nothing is written about it: the replay is the commands that
// are left, and it plays from the reset like any other. DOM-free (test/tas-rewind.test.ts).

import { restoreState, type Core, type PlayerState } from "../core";
import { loadTimer, saveTimer, type TimerSnapshot } from "../practice-mode/checkpoints";
import type { SegmentLog } from "../practice-mode/segments";
import type { ReplayRecorder } from "../replay";
import { afterStep, beforeStep } from "../sim";
import type { StyleFilter } from "../styles";
import type { RunTimer } from "../timer";
import type { History } from "./history";
import type { Strafer } from "./strafer";

/** What a snapshot needs beside the core. */
export interface RunParts {
  timer: TimerSnapshot;
  filter: StyleFilter;
  strafer: Strafer;
}

export interface LiveRun {
  core: Core;
  timer: RunTimer;
  filter: StyleFilter;
  strafer: Strafer;
  recorder: ReplayRecorder;
  log: SegmentLog;
}

const copyFilter = (f: StyleFilter): StyleFilter => Object.assign(Object.create(Object.getPrototypeOf(f)), f) as StyleFilter;

export const partsOf = (r: Pick<LiveRun, "timer" | "filter" | "strafer">): RunParts => ({ timer: saveTimer(r.timer), filter: copyFilter(r.filter), strafer: r.strafer.copy() });

/** Whether the recording is the way here from the attempt's reset: then any tick of it can be played again. */
export const rewindable = (r: Pick<LiveRun, "core" | "recorder" | "log">): boolean => {
  const n = r.recorder.length;
  return r.log.length === n && r.core.state().tick === n;
};

/**
 * Takes the run back to its first `tick` commands (no further than the history's first snapshot): `curr` is the state
 * there and `prev` the one a tick earlier, to draw between. `r`'s timer is set in place; its filter and strafer are
 * replaced. Null: nothing to go back to.
 */
export function rewindTo(r: LiveRun, h: History<RunParts>, tick: number): { prev: PlayerState; curr: PlayerState } | null {
  const from = h.from;
  if (from === null) return null;
  const n = Math.max(from, Math.min(tick, r.recorder.length));
  // (One at `n` itself has no state before it to draw from.)
  if (n > from) h.cut(n - 1);
  const k = h.at(n);
  if (!k || !restoreState(r.core, k.handle)) return null;
  loadTimer(r.timer, k.data.timer);
  r.filter = copyFilter(k.data.filter);
  r.strafer = k.data.strafer.copy();
  const every = h.fillEvery(k, n);
  let curr = r.core.state();
  let prev = curr;
  for (let i = k.tick; i < n; i++) {
    const cmd = r.recorder.command(i);
    prev = curr;
    r.strafer.observe(cmd, prev);
    r.filter.apply(cmd, prev, r.timer.started); // (a recorded command passes it unchanged: this keeps its state)
    r.timer.leadYaw = NaN;
    beforeStep(r.core, r.timer, cmd);
    const events = r.core.step(cmd.forward, cmd.side, cmd.yaw, cmd.pitch, cmd.buttons);
    curr = afterStep(r.core, r.timer, cmd, events).state;
    if (every && i + 1 < n && (i + 1 - k.tick) % every === 0) h.fill(i + 1, () => partsOf(r));
  }
  r.recorder.truncate(n);
  r.log.rewind(n);
  return { prev, curr };
}
