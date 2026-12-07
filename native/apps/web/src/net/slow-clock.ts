// The room clock of your state batches (net/mp.ts afterTick), stretched while practice timescale slows you (0.0.46,
// practice-mode/timescale.ts). Receivers place each sample at 10 ms of their own time per net tick (net/interp.ts), so
// a clock that moved one net tick per sim tick would put a slowed player's samples ahead of their real pace: the
// others saw stop-motion (frozen, then a 60 u snap; ~70% of frames frozen at 0.5x). Here a sim tick at `scale` moves
// the clock 1 / scale net ticks, so net ticks keep the wall clock's pace (100 a second) and every receiver, older tabs
// and native included, sees an ordinary player moving slowly. At 1x it is exactly the clock before 0.0.46: one tick
// per sim tick, a sample on every multiple of SAMPLE_TICKS, a batch on every multiple of SEND_TICKS.
//
// Nothing here reaches the simulation, the recording or the timer: only the tick numbers on the wire. DOM-free
// (test/slow-clock.test.ts).

import { TIMESCALE_MIN } from "../practice-mode/timescale";
import { SAMPLE_TICKS, SEND_TICKS, type ClientMsg } from "./protocol";

/** What one sim tick does on the wire. */
export interface NetStep {
  /** The net tick this sim tick is labelled with. */
  tick: number;
  /** Take a sample now (the clock crossed a multiple of SAMPLE_TICKS). */
  sample: boolean;
  /** Send the batch now (the clock crossed a multiple of SEND_TICKS). */
  send: boolean;
}

export class NetClock {
  private t: number;
  /** The fractional clock while slowed; equal to `t` at 1x. */
  private f: number;
  private readonly out: NetStep = { tick: 0, sample: false, send: false };

  constructor(start = 1000) {
    this.t = this.f = start;
  }

  get tick(): number {
    return this.t;
  }

  /**
   * One sim tick at `scale` (1: normal; below 1: slowed; above 1 isn't offered and counts as 1, so a sped-up client
   * can't make its net clock outrun the wall clock from here). The returned object is reused.
   */
  step(scale: number): NetStep {
    const s = scale >= 1 || !Number.isFinite(scale) ? 1 : Math.max(TIMESCALE_MIN, scale);
    const prev = this.t;
    if (s === 1) {
      // Today's clock: whole ticks (a slowed stretch's fraction is dropped on the way back). The slowed branch can
      // already have rounded `t` up from just under a whole tick (the 1e-9), so never repeat it: at 1x f === t and
      // this is t + 1, the clock before 0.0.46 exactly.
      this.t = Math.max(this.t + 1, Math.floor(this.f + 1e-9) + 1);
      this.f = this.t;
    } else {
      this.f += 1 / s;
      this.t = Math.floor(this.f + 1e-9);
    }
    const o = this.out;
    o.tick = this.t;
    o.sample = Math.floor(this.t / SAMPLE_TICKS) > Math.floor(prev / SAMPLE_TICKS);
    o.send = Math.floor(this.t / SEND_TICKS) > Math.floor(prev / SEND_TICKS);
    return o;
  }
}

/**
 * The { t: "practice" } message for your attempt now: `scale` only while practising slowed (the others' "0.5x" tag;
 * absent means 1x, the same bytes as before 0.0.46).
 */
export function practiceMessage(practicing: boolean, timescale: number): Extract<ClientMsg, { t: "practice" }> {
  const scale = Math.round(timescale * 100) / 100;
  return practicing && scale < 1 && scale >= TIMESCALE_MIN ? { t: "practice", on: true, scale } : { t: "practice", on: practicing };
}
