// The room clock of your state batches (net/mp.ts afterTick), stretched while practice timescale or Slow-Mo slows you
// (practice-mode/timescale.ts; 0.0.46), and the other end of it: a slowed player's run time as others read it (remoteTime).
// Receivers place each sample at 10 ms of their own time per net tick (net/interp.ts), so
// a clock that moved one net tick per sim tick would put a slowed player's samples ahead of their real pace: the
// others saw stop-motion (frozen, then a 60 u snap; ~70% of frames frozen at 0.5x). Here a sim tick at `scale` moves
// the clock 1 / scale net ticks, so net ticks keep the wall clock's pace (100 a second) and every receiver, older tabs
// and native included, sees an ordinary player moving slowly. At 1x it is exactly the clock before 0.0.46: one tick
// per sim tick, a sample on every multiple of SAMPLE_TICKS, a batch on every multiple of SEND_TICKS.
//
// Nothing here reaches the simulation, the recording or the timer: only the tick numbers on the wire. DOM-free
// (test/slow-clock.test.ts).

import { TIMESCALE_MIN } from "../practice-mode/timescale";
import { remoteSpeed } from "../hud/practice-line";
import { REWIND_TO } from "../tas/tools";
import { SAMPLE_TICKS, SEND_TICKS, TICK_MS, styleAt, TIMER_FINISHED, TIMER_RUNNING, type ClientMsg, type NetMeta } from "./protocol";

/** What one sim tick does on the wire. */
export interface NetStep {
  /** The net tick this sim tick is labelled with. */
  tick: number;
  /** Take a sample now (the clock crossed a multiple of SAMPLE_TICKS). */
  sample: boolean;
  /** Send the batch now (the clock crossed a multiple of SEND_TICKS). */
  send: boolean;
}

/** The most one tick can count for: a stall is one, as in the frame loop (practice-mode/timescale.ts runTicks). */
const MAX_REAL_MS = 250;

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
   * can't make its net clock outrun the wall clock from here). `real`: the real ms this tick took, from a clock that knows
   * (tas/tools.ts): the speed changes in the middle of a tick there, and a single tick while time stands still takes none.
   * The returned object is reused.
   */
  step(scale: number, real?: number): NetStep {
    const s = scale >= 1 || !Number.isFinite(scale) ? 1 : Math.max(TIMESCALE_MIN, scale);
    const prev = this.t;
    if (real !== undefined && Number.isFinite(real)) {
      this.f += Math.max(0, Math.min(MAX_REAL_MS, real)) / TICK_MS;
      // (1e-3: boundaries from the frame clock are off by its rounding.)
      this.t = Math.max(this.t, Math.floor(this.f + 1e-3));
    } else if (s === 1) {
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

/**
 * How fast a TAS player's timer runs, per second: they stop time, slow it and go back in it, and nothing on the wire says
 * when. So it goes on as it did between their last two metas, which come with every batch (rooms/room.ts relay), measured on
 * their own clock: the ticks of the newest samples the metas came with. Undefined in every other style (remoteSpeed knows
 * theirs) and before two metas of one run.
 */
export function metaRate(was: NetMeta | null, wasTick: number | undefined, m: NetMeta, tick: number | undefined): number | undefined {
  if (styleAt(m.style) !== "tas" || was?.style !== m.style || was.track !== m.track || was.timer !== TIMER_RUNNING || m.timer !== TIMER_RUNNING || wasTick === undefined || tick === undefined || tick <= wasTick) return undefined;
  return Math.max(-REWIND_TO, Math.min(1, (m.timerTicks - was.timerTicks) / (tick - wasTick)));
}
/** How long a TAS player's timer goes on by itself: no meta for longer is a menu, which stops them. */
const TAS_TIMER_MS = 500;

/**
 * The speed number of the player you watch, in game speed as their own HUD reads. `drawn`: their velocity in the room, which
 * is per real second (net/mp.ts afterTick). `feed`: the speed in their HUD feed, null while none comes; in TAS time also
 * stops and goes back, which nothing else tells.
 */
export function watchedSpeed(p: Parameters<typeof remoteSpeed>[0] | undefined, drawn: number, feed: number | null): number {
  const slow = p ? remoteSpeed(p) : 1;
  if (p && feed !== null && (slow !== 1 || (styleAt(p.meta?.style ?? -1) ?? p.info?.style) === "tas")) return feed;
  return drawn / slow;
}

/** Current run time of a remote player from their latest meta (display only; never trusted for records). */
export function remoteTime(p: { meta: NetMeta | null; metaAt: number; rate?: number; info?: { practice?: boolean; slow?: number | null; style?: string } }, now: number): { status: number; seconds: number } | null {
  const m = p.meta;
  if (!m) return null;
  // Their timer shows game time: a slowed player's (roster `slow`, 0.0.46; Slow-Mo) runs at their speed between metas, so
  // a spectator's clock doesn't run ahead and jump back at each meta.
  const since = Math.max(0, p.rate === undefined ? now - p.metaAt : Math.min(TAS_TIMER_MS, now - p.metaAt));
  if (m.timer === TIMER_RUNNING) return { status: m.timer, seconds: Math.max(0, m.timerTicks / 100 + (since / 1000) * (p.rate ?? remoteSpeed(p))) };
  if (m.timer === TIMER_FINISHED) return { status: m.timer, seconds: m.timerTicks / 100 };
  return { status: m.timer, seconds: 0 };
}
