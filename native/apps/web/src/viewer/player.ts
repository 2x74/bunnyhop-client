// Replay playback on the viewer's own physics-only sim instance (never the live game's core).
//
// Opening a replay runs ONE full re-simulation through sim.ts simulate() (so the style filter, timer, prespeed
// clamp and checkpoints are exactly what the verifier uses) and caches every tick: position, velocity, view angles,
// stepped command, events, and the timer-derived HUD values. Rendering, the HUD, the timeline and the MP4 export
// all read that cache, so they can show any fractional time without stepping anything.
//
// The core itself is only needed for what isn't cached (brush entity origins: doors, bhop blocks, platforms) and for
// camera collision traces against the world as it is at that tick. It is kept in sync with the displayed tick:
// forward by stepping (sim.ts replayStep, the same code simulate() runs), anywhere else by restoring the nearest
// keyframe — a full sim snapshot (core state_snapshot: player, entities, triggers, I/O queue) plus clones of the
// JS-side timer and style filter — and stepping at most one keyframe interval. Restore + step is bit-exact
// (crates/core/tests/snapshot.rs); every stepped tick is also checked against the cache.

import { collectingOn, type ItemCount } from "../collectibles";
import { freeState, hasStateSnapshots, restoreState, snapshotBytes, snapshotState, type Core, type PlayerState } from "../core";
import { BrushHeights, EVENT_JUMPED, EVENT_LANDED, EVENT_TELEPORTED, type BrushTransform } from "../core";
import type { Replay } from "../replay";
import type { PlayerPose } from "../player/pose";
import { waterLevelAt } from "../player/map-volumes";
import type { TickSource } from "../player/tick-stepper";
import { replayStep, simulate } from "../sim";
import type { StyleFilter } from "../styles";
import { RideCheck, type StairTickIn, type StairTrack } from "./stair-smooth";
import type { RunTimer, Split } from "../timer";

export const F_CROUCHED = 1;
export const F_GROUNDED = 2;
export const F_TELEPORTED = 4;
export const F_JUMPED = 8;
export const F_LANDED = 16;
export const F_RESTARTED = 32;
/** On a ladder after the tick (jump stats skip ladder ticks, ssj/stats.ts). */
export const F_LADDER = 64;
/**
 * Walked on the ground into this tick on something that carried the feet (a lift, a train): the stair smoothing's
 * ride check (stair-smooth.ts RideCheck) against the replay's own brushes at every ground tick.
 */
export const F_RIDING = 128;

export const STATUS_IDLE = 0;
export const STATUS_RUNNING = 1;
export const STATUS_FINISHED = 2;

/** Everything the viewer shows, per tick t = 0..n (t = 0: after reset/spawn; t: after command t - 1). */
export interface RunData {
  replay: Replay;
  n: number;
  /** Canonical (f32) tick interval and rate. */
  interval: number;
  tickrate: number;
  pos: Float32Array;
  vel: Float32Array;
  viewZ: Float32Array;
  /** Stepped command's yaw/pitch (row 0: the first command's, like simulate frames). */
  view: Float32Array;
  flags: Uint8Array;
  /** Stepped (style-filtered) command that produced tick t (row 0: zeros). */
  buttons: Uint16Array;
  forward: Int16Array;
  side: Int16Array;
  /** Horizontal speed. */
  speed: Float32Array;
  /** Exact clean core observations; NaN for unjudgeable ticks / older WASM. */
  airSpeedGain: Float32Array;
  airBestGain: Float32Array;
  status: Uint8Array;
  runTicks: Int32Array;
  /** A finished run's time in whole milliseconds (run-timing.ts, what the boards show), 0 while not finished. */
  finishMs: Int32Array;
  /** Run counters per tick: u32 (a multi-hour run passes 65,535 strafes, which u16 wrapped). */
  jumps: Uint32Array;
  strafes: Uint32Array;
  sync: Float32Array;
  perf: Float32Array;
  perfectTick: Int32Array;
  track: Uint8Array;
  inStart: Uint8Array;
  splitCount: Uint8Array;
  /** Ticks of every jump (all, idle included), splits of the final run, timer starts/restarts. */
  jumpTicks: number[];
  splits: (Split & { tick: number })[];
  starts: number[];
  /** Final run (as simulate reports it): start / end tick (0 = never / unfinished) and track. */
  startTick: number;
  endTick: number;
  runTrack: number;
  maxSpeed: number;
  desyncTick: number | null;
  styleViolations: number;
  /** The map's items (collectibles.ts): every change of the count, in tick order; empty on a map without any. */
  items: ItemChange[];
}

/** The count from `tick` on (null: none shown); `landed`: an item was picked up on that tick. */
export interface ItemChange {
  tick: number;
  count: ItemCount | null;
  landed: boolean;
}

/** The last item change at or before tick `i`: its place in the list, or -1. */
export function itemChangeAt(list: readonly ItemChange[], i: number): number {
  let lo = 0, hi = list.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (list[m].tick <= i) lo = m + 1;
    else hi = m;
  }
  return lo - 1;
}

interface Keyframe {
  tick: number;
  handle: number;
  timer: RunTimer;
  filter: StyleFilter;
  state: PlayerState;
}

/** Shallow class clone (RunTimer / StyleFilter only hold plain fields; splits are copied). */
function cloneObj<T extends object>(o: T): T {
  const c = Object.assign(Object.create(Object.getPrototypeOf(o)) as T, o);
  const s = (c as unknown as { splits?: Split[] }).splits;
  if (Array.isArray(s)) (c as unknown as { splits: Split[] }).splits = s.map((x) => ({ ...x }));
  return c;
}

/** Keyframes every second; thinned (doubling the interval) if their memory exceeds the budget. */
const KEYFRAME_TICKS = 100;
const KEYFRAME_BUDGET = 160 << 20;

export class ReplayPlayer {
  readonly data: RunData;
  private keyframes: Keyframe[] = [];
  /** Core tick (the core's state is "after tick cur"); -1 = unknown (core used for something else). */
  private cur = -1;
  private timer!: RunTimer;
  private filter!: StyleFilter;
  private pre!: PlayerState;
  private warned = false;
  /** ms the initial pass took, and the keyframe interval in use (diagnostics). */
  readonly stats = { prepassMs: 0, keyframeTicks: KEYFRAME_TICKS, keyframes: 0, keyframeBytes: 0, lastSeekMs: 0 };

  constructor(
    readonly core: Core,
    readonly replay: Replay,
  ) {
    const t0 = performance.now();
    const h = replay.header;
    const n = h.totalTicks;
    const interval = Math.fround(h.settings.tickInterval);
    const d: RunData = {
      replay,
      n,
      interval,
      tickrate: Math.round(1 / interval),
      pos: new Float32Array((n + 1) * 3),
      vel: new Float32Array((n + 1) * 3),
      viewZ: new Float32Array(n + 1),
      view: new Float32Array((n + 1) * 2),
      flags: new Uint8Array(n + 1),
      buttons: new Uint16Array(n + 1),
      forward: new Int16Array(n + 1),
      side: new Int16Array(n + 1),
      speed: new Float32Array(n + 1),
      airSpeedGain: new Float32Array(n + 1).fill(NaN),
      airBestGain: new Float32Array(n + 1).fill(NaN),
      status: new Uint8Array(n + 1),
      runTicks: new Int32Array(n + 1),
      finishMs: new Int32Array(n + 1),
      jumps: new Uint32Array(n + 1),
      strafes: new Uint32Array(n + 1),
      sync: new Float32Array(n + 1),
      perf: new Float32Array(n + 1).fill(NaN),
      perfectTick: new Int32Array(n + 1).fill(-1),
      track: new Uint8Array(n + 1),
      inStart: new Uint8Array(n + 1),
      splitCount: new Uint8Array(n + 1),
      jumpTicks: [],
      splits: [],
      starts: [],
      startTick: 0,
      endTick: 0,
      runTrack: h.track ?? 0,
      maxSpeed: 0,
      desyncTick: null,
      styleViolations: 0,
      items: [],
    };
    this.data = d;
    // Followed through the initial pass only: playback and seeks read the list.
    const items = (core.follower = collectingOn(core, h.map));
    let picks = 0;
    const itemsAt = (t: number) => {
      if (!items) return;
      const count = items.count();
      const last = d.items[d.items.length - 1]?.count ?? null;
      if (count?.have !== last?.have) d.items.push({ tick: t, count, landed: items.picks !== picks });
      picks = items.picks;
    };
    const snapshots = hasStateSnapshots(core);
    let kfBytes = 0;
    // Keyframe interval: doubled as soon as the kept keyframes pass the budget, during the pass (a multi-hour replay
    // took a snapshot every second for hours before the thinning below: GBs of wasm memory, which never shrinks). The
    // keyframes kept are the ones the thinning would keep: a set over the budget at an interval only grows by the end.
    let every = KEYFRAME_TICKS;
    const thin = () => {
      every *= 2;
      const keep: Keyframe[] = [];
      kfBytes = 0;
      for (const k of this.keyframes) {
        if (k.tick % every === 0) (keep.push(k), (kfBytes += snapshotBytes(core, k.handle)));
        else freeState(core, k.handle);
      }
      this.keyframes = keep;
    };
    const put = (t: number, s: PlayerState, events: number, timer: RunTimer | null) => {
      d.pos.set(s.position, t * 3);
      d.vel.set(s.velocity, t * 3);
      d.viewZ[t] = s.viewOffsetZ;
      const sp = Math.sqrt(s.velocity[0] * s.velocity[0] + s.velocity[1] * s.velocity[1]);
      d.speed[t] = sp;
      d.airSpeedGain[t] = s.airSpeedGain ?? NaN;
      d.airBestGain[t] = s.airBestGain ?? NaN;
      d.flags[t] =
        (s.crouched ? F_CROUCHED : 0) | (s.grounded ? F_GROUNDED : 0) | (events & EVENT_TELEPORTED ? F_TELEPORTED : 0) | (events & EVENT_JUMPED ? F_JUMPED : 0) | (events & EVENT_LANDED ? F_LANDED : 0) | (s.onLadder ? F_LADDER : 0);
      if (!timer) return;
      d.status[t] = timer.status === "running" ? STATUS_RUNNING : timer.status === "finished" ? STATUS_FINISHED : STATUS_IDLE;
      d.runTicks[t] = timer.ticks();
      d.finishMs[t] = timer.status === "finished" ? timer.timeMs() : 0;
      d.jumps[t] = timer.jumps;
      d.strafes[t] = timer.strafes;
      d.sync[t] = timer.syncPercent();
      d.perf[t] = timer.measuredJumps ? timer.perfPercent() : NaN;
      d.perfectTick[t] = timer.lastPerfectTick;
      d.track[t] = timer.track;
      d.inStart[t] = timer.inStart ? 1 : 0;
      d.splitCount[t] = timer.splits.length;
    };

    // The stair smoothing's ride check: a tick walked on the ground that moved the feet as far as some brush moved
    // since the tick before (as the live camera looks while you walk) rides it, so a step onto a lift is told from a
    // stair. Every ground tick keeps a raw copy of the brush heights; only a walked tick reads its copy and the one
    // before (a multi-hour replay spent standing would otherwise build brushOrigins' maps millions of times).
    const ride = new RideCheck();
    let heights = new BrushHeights(), before = new BrushHeights();
    const rideAt = (t: number) => {
      const f = d.flags[t];
      if (!(f & F_GROUNDED) || f & F_LADDER) return;
      const older = before;
      before = heights;
      heights = older;
      core.brushHeights(heights);
      const z = d.pos[t * 3 + 2];
      const prev = t > 0 ? d.flags[t - 1] : 0;
      const walked = t > 0 && !(f & F_TELEPORTED) && prev & F_GROUNDED && !(prev & F_LADDER) && z !== d.pos[t * 3 - 1];
      if (!walked) return;
      ride.updateHeights(t - 1, d.pos[t * 3 - 1], before);
      if (ride.updateHeights(t, z, heights)) d.flags[t] |= F_RIDING;
    };

    // Tick 0 (reset + start-zone restart point): simulate's own prologue.
    const zero = simulate(core, replay, h.zones, { untilTick: 0 });
    put(0, zero.final, 0, zero.timer);
    rideAt(0);
    itemsAt(0);
    d.view[0] = n > 0 ? replay.yaw[0] : zero.final.teleportAngles[1];
    d.view[1] = n > 0 ? replay.pitch[0] : zero.final.teleportAngles[0];

    let runSplits: (Split & { tick: number })[] = [];
    const sim = simulate(core, replay, h.zones, {
      onTick: (t, s, events, ctx) => {
        put(t, s, events, ctx.timer);
        d.view[t * 2] = ctx.cmd.yaw;
        d.view[t * 2 + 1] = ctx.cmd.pitch;
        d.buttons[t] = ctx.cmd.buttons;
        d.forward[t] = ctx.cmd.forward;
        d.side[t] = ctx.cmd.side;
        if (d.speed[t] > d.maxSpeed) d.maxSpeed = d.speed[t];
        if (events & EVENT_JUMPED) d.jumpTicks.push(t);
        if (ctx.update.started) (d.starts.push(t), (runSplits = []));
        if (ctx.update.restarted) (d.flags[t] |= F_RESTARTED), (runSplits = []);
        rideAt(t);
        itemsAt(t);
        if (ctx.update.split) runSplits.push({ ...ctx.update.split, tick: t });
        if (snapshots && t % every === 0 && t < n) {
          const handle = snapshotState(core);
          if (handle) {
            kfBytes += snapshotBytes(core, handle);
            this.keyframes.push({ tick: t, handle, timer: cloneObj(ctx.timer), filter: cloneObj(ctx.filter), state: s });
            while (kfBytes > KEYFRAME_BUDGET && this.keyframes.length > 1) thin();
          }
        }
      },
    });
    core.follower = null;
    d.splits = runSplits;
    d.startTick = sim.startTick;
    d.endTick = sim.endTick;
    if (sim.startTick) d.runTrack = sim.track;
    d.desyncTick = sim.checkpointsMatch ? null : sim.firstMismatchTick;
    d.styleViolations = sim.styleViolations;
    this.timer = sim.timer;
    this.filter = sim.filter;
    this.pre = sim.final;
    this.cur = n;
    // (Kept within the budget as they were taken; this only ever runs for a set that ends over it.)
    while (kfBytes > KEYFRAME_BUDGET && this.keyframes.length > 1) thin();
    this.stats.keyframeTicks = every;
    this.stats.keyframes = this.keyframes.length;
    this.stats.keyframeBytes = kfBytes;
    this.stats.prepassMs = performance.now() - t0;
  }

  get tick(): number {
    return this.cur;
  }

  /** The core no longer holds this replay's state (it was used to simulate something else). */
  invalidate(): void {
    this.cur = -1;
  }

  /**
   * Brings the core to "after tick t" (0..n). Cheap for small forward steps; otherwise keyframe restore + step.
   * `onStep(tick, events)`: called after every tick stepped on the way (the core is "after tick" then), including the
   * ones from a restored keyframe up; callers watching playback ignore ticks they've already seen.
   */
  seek(t: number, onStep?: (tick: number, events: number) => void): void {
    const d = this.data;
    t = Math.max(0, Math.min(d.n, Math.floor(t)));
    if (t === this.cur) return;
    const t0 = performance.now();
    const gap = this.stats.keyframeTicks;
    if (!(this.cur >= 0 && t > this.cur && t - this.cur <= gap)) {
      let kf: Keyframe | null = null;
      for (const k of this.keyframes) if (k.tick <= t) kf = k;
      if (kf && restoreState(this.core, kf.handle)) {
        this.timer = cloneObj(kf.timer);
        this.filter = cloneObj(kf.filter);
        this.pre = kf.state;
        this.cur = kf.tick;
      } else {
        // Start: simulate()'s own prologue (reset, restart point, fresh timer and filter).
        const z = simulate(this.core, this.replay, this.replay.header.zones, { untilTick: 0 });
        this.timer = z.timer;
        this.filter = z.filter;
        this.pre = z.final;
        this.cur = 0;
      }
    }
    while (this.cur < t) {
      const r = replayStep(this.core, this.timer, this.filter, this.replay, this.cur, this.pre);
      this.pre = r.state;
      this.cur++;
      onStep?.(this.cur, r.events);
      if (!this.warned) {
        const o = this.cur * 3;
        const p = r.state.position;
        if (!Object.is(Math.fround(p[0]), d.pos[o]) || !Object.is(Math.fround(p[1]), d.pos[o + 1]) || !Object.is(Math.fround(p[2]), d.pos[o + 2])) {
          this.warned = true;
          console.warn(`replay viewer: playback diverged from the initial pass at tick ${this.cur}`);
        }
      }
    }
    this.stats.lastSeekMs = performance.now() - t0;
  }

  /** Brush entity model origins at the core's current tick (`only`: just these models, Core.brushOrigins). */
  brushOrigins(only?: ReadonlySet<number>): Map<number, BrushTransform> {
    return this.core.brushOrigins(only);
  }

  /** Frees the keyframes (the core instance is reused for the next replay). */
  dispose(): void {
    for (const k of this.keyframes) freeState(this.core, k.handle);
    this.keyframes = [];
    this.cur = -1;
  }
}

// ---------------------------------------------------------------------------------------------
// Sampling at fractional ticks

export interface ViewSample {
  /** Fractional tick. */
  t: number;
  /** Feet position (Source). */
  pos: [number, number, number];
  vel: [number, number, number];
  /** Eye height above the feet. */
  viewZ: number;
  yaw: number;
  pitch: number;
  speed: number;
  crouched: boolean;
  grounded: boolean;
  forward: number;
  side: number;
  /** Integer tick the sample is based on (floor of t). */
  i: number;
}

const wrap180 = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;

/** Interpolated state at fractional tick t (no interpolation across teleports). */
export function sampleAt(d: RunData, t: number, out?: ViewSample): ViewSample {
  t = Math.max(0, Math.min(d.n, t));
  const i = Math.min(d.n, Math.floor(t));
  const j = Math.min(d.n, i + 1);
  const a = j === i || d.flags[j] & F_TELEPORTED ? 0 : t - i;
  const s: ViewSample = out ?? { t, pos: [0, 0, 0], vel: [0, 0, 0], viewZ: 64, yaw: 0, pitch: 0, speed: 0, crouched: false, grounded: true, forward: 0, side: 0, i };
  s.t = t;
  s.i = i;
  for (let k = 0; k < 3; k++) {
    s.pos[k] = d.pos[i * 3 + k] + (d.pos[j * 3 + k] - d.pos[i * 3 + k]) * a;
    s.vel[k] = d.vel[i * 3 + k] + (d.vel[j * 3 + k] - d.vel[i * 3 + k]) * a;
  }
  s.viewZ = d.viewZ[i] + (d.viewZ[j] - d.viewZ[i]) * a;
  s.yaw = d.view[i * 2] + wrap180(d.view[j * 2] - d.view[i * 2]) * a;
  s.pitch = d.view[i * 2 + 1] + (d.view[j * 2 + 1] - d.view[i * 2 + 1]) * a;
  s.speed = d.speed[i] + (d.speed[j] - d.speed[i]) * a;
  s.crouched = (d.flags[i] & F_CROUCHED) !== 0;
  s.grounded = (d.flags[i] & F_GROUNDED) !== 0 || (d.flags[j] & F_GROUNDED) !== 0;
  s.forward = d.forward[j];
  s.side = d.side[j];
  return s;
}

/** Run timer seconds at fractional tick t (advances smoothly between ticks while running). */
/** The final run's time in seconds (milliseconds, as the boards show it), or null when it didn't finish. */
export function finalRunTime(d: RunData): number | null {
  if (!d.endTick) return null;
  return d.finishMs[d.endTick] > 0 ? d.finishMs[d.endTick] / 1000 : (d.endTick - d.startTick) * d.interval;
}

export function runTimeAt(d: RunData, t: number): number {
  const i = Math.max(0, Math.min(d.n, Math.floor(t)));
  // The running clock counts ticks; a finished run shows its millisecond time.
  if (d.status[i] === STATUS_FINISHED && d.finishMs[i] > 0) return d.finishMs[i] / 1000;
  const running = d.status[i] === STATUS_RUNNING;
  return (d.runTicks[i] + (running && i < d.n ? t - i : 0)) * d.interval;
}

/** On a ladder at display tick t (F_LADDER of the tick it's based on): the bunny climbs (player/bunny/legs.ts). */
export function ladderAt(d: RunData, t: number): boolean {
  const i = Math.max(0, Math.min(d.n, Math.floor(t)));
  return (d.flags[i] & F_LADDER) !== 0;
}

/** FL_ONGROUND of the tick display tick t is based on (no look-ahead to the next tick, unlike sampleAt's `grounded`). */
export function groundedAt(d: RunData, t: number): boolean {
  const i = Math.max(0, Math.min(d.n, Math.floor(t)));
  return (d.flags[i] & F_GROUNDED) !== 0;
}

/** The pose at simulation tick k exactly (its own ground flag), for advanceModel's steps. */
export function tickPose(d: RunData, k: number): PlayerPose {
  const s = sampleAt(d, k);
  return { visualTime: k * d.interval, position: [...s.pos], velocity: [...s.vel], yaw: s.yaw, pitch: s.pitch, crouched: s.crouched, grounded: groundedAt(d, k), forwardmove: s.forward, sidemove: s.side, ladder: ladderAt(d, k), water: waterLevelAt(s.pos, s.viewZ, s.crouched) };
}

const stairTracks = new WeakMap<RunData, StairTrack>();

/** A replay's ticks as the stair smoothing reads them (stair-smooth.ts StairReplay): the same object per replay. */
export function stairTrackOf(d: RunData): StairTrack {
  let track = stairTracks.get(d);
  if (!track) {
    track = {
      n: d.n,
      // The recorded interval as the desktop client reads it (not the f32 one the viewer steps time with).
      tick: d.replay?.header.settings.tickInterval ?? d.interval,
      at: (k: number, out: StairTickIn) => {
        const f = d.flags[k];
        out.z = d.pos[k * 3 + 2];
        out.grounded = (f & F_GROUNDED) !== 0 && (f & F_LADDER) === 0;
        out.viewZ = d.viewZ[k];
        out.riding = (f & F_RIDING) !== 0;
        out.cut = (f & F_TELEPORTED) !== 0;
      },
    };
    stairTracks.set(d, track);
  }
  return track;
}

/** A replay as a TickSource. */
export function replayTicks(d: RunData): TickSource {
  return {
    interval: d.interval,
    n: d.n,
    poseAt: (k) => tickPose(d, k),
    prerollTo: (k) => prerollFrom(d, k),
    teleported: (k) => k > 0 && k <= d.n && (d.flags[k] & F_TELEPORTED) !== 0,
  };
}

/** Seconds of run the models pre-roll after a cut (PlayerModel.preroll), like the cameras (cameras.ts PREROLL). */
export const MODEL_PREROLL = 0.6;

/**
 * The poses before display tick t for PlayerModel.preroll (a seek, an export's first frame, head to head's other view
 * jumping): u seconds earlier, back to MODEL_PREROLL or the last teleport before t, whichever is later (null past it).
 * Fresh objects (the model keeps none of them).
 */
export function prerollFrom(d: RunData, t: number): (secondsAgo: number) => PlayerPose | null {
  let from = Math.max(0, t - MODEL_PREROLL * d.tickrate);
  for (let k = Math.min(d.n, Math.floor(t)); k > from; k--)
    if (d.flags[k] & F_TELEPORTED) {
      from = k;
      break;
    }
  return (u) => {
    const tt = t - u * d.tickrate;
    if (tt < from) return null;
    const s = sampleAt(d, tt);
    return { visualTime: tt * d.interval, position: [...s.pos], velocity: [...s.vel], yaw: s.yaw, pitch: s.pitch, crouched: s.crouched, grounded: groundedAt(d, tt), forwardmove: s.forward, sidemove: s.side, ladder: ladderAt(d, tt), water: waterLevelAt(s.pos, s.viewZ, s.crouched) };
  };
}
