// Source's stair smoothing for the live first-person eye (cl_smoothstairs, C_BasePlayer::SmoothViewOnStairs): walking
// up or down steps, the eye glides after the body instead of jumping by the step height on the tick it happens.
// Render only: nothing here reaches the commands, the core, the server or the replay. Pure maths, no DOM / three.js,
// no allocation; native ports stairTick / stairDraw / stairChase and passes the same frames (stair-smooth-vectors.json).
//
// The rule (Source's, in continuous time): a remembered feet Z chases the drawn feet Z at STAIR_SPEED u/s and is never
// more than STAIR_STEP behind or ahead; the eye is drawn at its usual height plus (remembered - drawn). Source steps
// that once per rendered frame by the frame time, which starts every glide up to one frame early (2.5 units at 60 fps).
// Here the drawn feet move in a straight line through each tick (the renderer's interpolation), so the chase is solved
// exactly per tick span (stairChase): the offset depends on the ticks and on alpha only, the same at 60 or 500 fps and
// after a hitch. Two more changes from Source so bunnyhopping looks exactly as it did:
//   - a span is smoothed only when both of its ticks are on the ground (Source: on ground this frame). A hop that
//     touches the ground for one tick never has two, so a bhop chain draws the same eye with it on or off;
//   - a smoothed span after an unsmoothed one starts from 0 at its first tick, so the last bit of a landing's
//     interpolation is never smoothed (Source softens a fall that walks on).
// Off the ground, on a ladder, on moving ground, across a view-height change (ducking), a teleport or anything moving
// the feet more than a step in one tick: offset 0 and nothing carried.

import type { BrushHeights } from "../core";

/** CS:S: the chase speed, units per second (Source hard-codes 150). */
export const STAIR_SPEED = 150;
/** CS:S sv_stepsize: the most the eye may lag (or lead) the body. */
export const STAIR_STEP = 18;
/** A tick moving the feet more than this is no step (a teleport, a respawn, a push): never smoothed. Step + slack. */
export const STAIR_JUMP = STAIR_STEP + 0.5;
/** View heights closer than this are the same (Source compares exactly). */
const VIEW_EPS = 1e-4;

/**
 * The exact chase over `seconds` of a span whose drawn feet move at `v` u/s: from offset `o` (remembered - drawn),
 * the remembered Z moves toward the feet at STAIR_SPEED, the offset clamped to +-STAIR_STEP. At most two pieces.
 */
export function stairChase(o: number, v: number, seconds: number): number {
  let t = seconds;
  for (let piece = 0; piece < 3 && t > 0; piece++) {
    if (o > 0) {
      // Above the feet: coming down at STAIR_SPEED while the feet move at v.
      const rate = -STAIR_SPEED - v;
      if (rate >= 0) return Math.min(STAIR_STEP, o + rate * t);
      const reach = o / -rate;
      if (reach >= t) return o + rate * t;
      o = 0;
      t -= reach;
    } else if (o < 0) {
      const rate = STAIR_SPEED - v;
      if (rate <= 0) return Math.max(-STAIR_STEP, o + rate * t);
      const reach = -o / rate;
      if (reach >= t) return o + rate * t;
      o = 0;
      t -= reach;
    } else {
      // With the feet: it keeps up unless they move faster than the chase, then it falls behind.
      if (Math.abs(v) <= STAIR_SPEED) return 0;
      const rate = v > 0 ? STAIR_SPEED - v : -STAIR_SPEED - v;
      return Math.max(-STAIR_STEP, Math.min(STAIR_STEP, rate * t));
    }
  }
  return o;
}

/** One simulation tick, as the stair smoothing reads it. */
export interface StairTickIn {
  /** Feet Z (PlayerState.position[2]). */
  z: number;
  /** On the ground and not on a ladder (Source: a ground entity). */
  grounded: boolean;
  /** View height (PlayerState.viewOffsetZ). */
  viewZ: number;
  /** Standing on something that moved the feet this tick (Source: a ground entity that isn't MOVETYPE_NONE). */
  riding: boolean;
  /** A teleport: the span ending at this tick is a cut, not motion. */
  cut: boolean;
}

/** What carries between ticks and frames: the span being drawn (from the previous tick to the newest). */
export interface StairState {
  /** A tick has been seen since the last reset. */
  have: boolean;
  /** The newest tick's feet Z, ground and view height (the end of the drawn span). */
  z: number;
  grounded: boolean;
  viewZ: number;
  /** The drawn span is smoothed, its offset at its first tick and its feet speed (u/s). */
  active: boolean;
  o0: number;
  v: number;
}

export function stairState(): StairState {
  return { have: false, z: 0, grounded: false, viewZ: 0, active: false, o0: 0, v: 0 };
}

/** Forget everything (map load, restart, checkpoint, resync): the next tick starts over. */
export function stairReset(s: StairState): void {
  s.have = false;
  s.active = false;
  s.o0 = 0;
  s.v = 0;
}

/** A new tick: the drawn span so far is finished and the span to `t` begins. `tick`: seconds per tick. */
export function stairTick(s: StairState, t: StairTickIn, tick: number): void {
  if (!s.have) {
    s.have = true;
    s.active = false;
    s.o0 = 0;
    s.v = 0;
  } else {
    const end = s.active ? stairChase(s.o0, s.v, tick) : 0;
    const dz = t.z - s.z;
    const active = !t.cut && s.grounded && t.grounded && !t.riding && Math.abs(t.viewZ - s.viewZ) <= VIEW_EPS && Math.abs(dz) <= STAIR_JUMP;
    // A smoothed span carries the last one's offset on; after an unsmoothed one it starts from the feet.
    s.o0 = active && s.active ? end : 0;
    s.v = active ? dz / tick : 0;
    s.active = active;
  }
  s.z = t.z;
  s.grounded = t.grounded;
  s.viewZ = t.viewZ;
}

/**
 * The offset (units, + = up) to add to the drawn eye Z this frame, `alpha` of the way through the drawn span. `eye`:
 * cl_smoothstairs is on and this is your own first-person eye; otherwise 0, and the span in progress stays unsmoothed.
 */
export function stairDraw(s: StairState, alpha: number, eye: boolean, tick: number): number {
  if (!eye) {
    s.active = false;
    s.o0 = 0;
    return 0;
  }
  if (!s.active) return 0;
  return stairChase(s.o0, s.v, Math.min(1, Math.max(0, alpha)) * tick);
}

/** Brush transforms by model (core.brushOrigins(): [x, y, z, ...]), the part RideCheck reads. */
export type BrushZ = ReadonlyMap<number, ArrayLike<number>>;

/**
 * The web's stand-in for Source's "ground entity moves" (the core exports no ground entity): since the last look, did
 * the feet move vertically by the same amount as some brush entity? Then they ride it (a lift, a train, a platform).
 * A coincidence costs one unsmoothed tick (how it always looked).
 */
export class RideCheck {
  // Each brush's last Z in a typed array (a number stored in a Map is a heap object each time it changes or is set).
  private readonly slot = new Map<number, number>();
  private z = new Float64Array(64);
  // The update each slot was last seen in: a key given twice in one look (BrushHeights) counts once.
  private seenIn = new Uint32Array(64);
  private pass = 0;
  private tick = NaN;
  private feet = NaN;
  riding = false;
  // One update's working values and its per-brush step, kept here so a frame's look allocates nothing (a for...of
  // over the map made an entry array per brush, every frame).
  private dz = NaN;
  private hit = false;
  private readonly see = (bz: number, model: number): void => {
    let i = this.slot.get(model);
    if (i === undefined) {
      i = this.slot.size;
      this.slot.set(model, i);
      if (i >= this.z.length) this.grow();
    } else if (this.seenIn[i] === this.pass) return;
    else if (this.dz === this.dz) {
      const moved = bz - this.z[i];
      if (Math.abs(moved) > 0.01 && Math.abs(this.dz - moved) < 0.1) this.hit = true;
    }
    this.z[i] = bz;
    this.seenIn[i] = this.pass;
  };
  private readonly look = (t: ArrayLike<number>, model: number): void => this.see(t[2], model);

  private grow(): void {
    const z = new Float64Array(this.z.length * 2), seenIn = new Uint32Array(this.z.length * 2);
    z.set(this.z);
    seenIn.set(this.seenIn);
    this.z = z;
    this.seenIn = seenIn;
  }

  reset(): void {
    this.slot.clear();
    this.tick = NaN;
    this.feet = NaN;
    this.riding = false;
  }

  /** The newest tick, its feet Z and the brush transforms at that tick. Returns `riding`. */
  update(tick: number, feetZ: number, brushes: BrushZ): boolean {
    if (tick === this.tick) return this.riding;
    this.begin(feetZ);
    brushes.forEach(this.look);
    return this.end(tick, feetZ);
  }

  /** update() from the brush heights copied at that tick (Core.brushHeights): the same keys and Z, the same answer. */
  updateHeights(tick: number, feetZ: number, brushes: BrushHeights): boolean {
    if (tick === this.tick) return this.riding;
    this.begin(feetZ);
    brushes.forEach(this.see);
    return this.end(tick, feetZ);
  }

  private begin(feetZ: number): void {
    this.dz = feetZ - this.feet;
    this.hit = false;
    this.pass++;
  }

  private end(tick: number, feetZ: number): boolean {
    this.riding = this.hit;
    this.tick = tick;
    this.feet = feetZ;
    return this.riding;
  }
}

/** The tick fields the live camera reads (core.ts PlayerState). */
export interface StairPlayer {
  position: ArrayLike<number>;
  viewOffsetZ: number;
  grounded: boolean;
  onLadder: boolean;
  tick: number;
}

/**
 * The live camera's stair smoothing (main.ts, and the evidence harness the same way): tick() after every simulation
 * tick, frame() once per rendered frame, reset() on a restart / checkpoint / resync.
 */
export class StairCamera {
  readonly state = stairState();
  readonly ride = new RideCheck();
  private readonly input: StairTickIn = { z: 0, grounded: false, viewZ: 0, riding: false, cut: false };

  reset(): void {
    stairReset(this.state);
  }

  /** After a tick. `cut`: it teleported. `brushes`: read only when the feet moved on the ground (the ride check). */
  tick(p: StairPlayer, cut: boolean, brushes: () => BrushZ, tick: number): void {
    const s = this.state, t = this.input;
    t.z = p.position[2];
    t.grounded = p.grounded && !p.onLadder;
    t.viewZ = p.viewOffsetZ;
    t.cut = cut;
    t.riding = !cut && s.have && s.grounded && t.grounded && t.z !== s.z ? this.ride.update(p.tick, t.z, brushes()) : false;
    stairTick(s, t, tick);
  }

  /**
   * Once per frame: the offset for the eye. `brushes`: this frame's transforms. The ride check's history is kept up
   * only while a step could be smoothed (your own walking eye, feet on the ground): in the air, which is every tick of
   * a bhop but one, nothing is looked at. Coming back, the first walked tick compares against an older look and at
   * worst smooths that one tick of a lift. The desktop client does the same (stair_camera.hpp).
   */
  frame(p: StairPlayer, brushes: BrushZ, alpha: number, eye: boolean, tick: number): number {
    if (eye && p.grounded && !p.onLadder) this.ride.update(p.tick, p.position[2], brushes);
    return stairDraw(this.state, alpha, eye, tick);
  }
}

// ---------------------------------------------------------------------------------------------
// Recorded ticks: the replay viewer's eye camera, exports, and spectating in a room.

/**
 * How much recorded run a jump (a seek, a scrub, a loop, playing backwards, an export's first frame) replays to rebuild
 * the stair state: the cameras' pre-roll (cameras.ts PREROLL, the desktop client's replay_preroll_seconds). Enough
 * because the state forgets its past: any span that isn't smoothed (in the air, a ladder, a duck, a teleport, a lift)
 * leaves it exactly as a fresh start would, and so do 0.13 s of standing or walking on flat ground (the chase closes
 * the largest offset, a whole step, in 0.12 s). Only a walk that keeps climbing or descending without a break for the
 * whole window could remember more, and then by less than the offset at the window's start.
 */
export const STAIR_REBUILD_SECONDS = 0.6;

/** Ticks in STAIR_REBUILD_SECONDS (rounded like the desktop client's replay_preroll_start). */
export const stairRebuildTicks = (tick: number): number => Math.max(1, Math.round(STAIR_REBUILD_SECONDS / tick));

/** A player's recorded ticks 0..n, as stairTick reads them (viewer/player.ts stairTrackOf for a replay). */
export interface StairTrack {
  readonly n: number;
  /** Seconds per tick. */
  readonly tick: number;
  at(k: number, out: StairTickIn): void;
}

/**
 * The stair offset for a recorded player's first-person eye at display tick `t` (fractional). The span drawn is
 * (ceil(t) - 1 -> ceil(t)) at `t - (ceil(t) - 1)`, so a whole tick shows the end of the span arriving at it, as the
 * live eye does. Playing forward feeds each new tick once; any other move rebuilds from STAIR_REBUILD_SECONDS earlier,
 * so the offset depends on the ticks only: the same after a seek as in playback, frame for frame in an export, on the
 * website and the desktop client.
 */
export class StairReplay {
  readonly state = stairState();
  private readonly input: StairTickIn = { z: 0, grounded: false, viewZ: 0, riding: false, cut: false };
  private track: StairTrack | null = null;
  /** The newest tick fed (-1: none). */
  private fed = -1;

  /** Forget everything: the next offset() rebuilds. */
  reset(): void {
    this.track = null;
    this.fed = -1;
    stairReset(this.state);
  }

  offset(track: StairTrack, t: number): number {
    if (track.n < 1) return 0;
    const end = Math.min(track.n, Math.max(1, Math.ceil(t)));
    this.feedTo(track, end);
    return stairDraw(this.state, t - (end - 1), true, track.tick);
  }

  /** Brings the state to the span ending at `end`: forward one tick at a time, or rebuilt. */
  private feedTo(track: StairTrack, end: number): void {
    const window = stairRebuildTicks(track.tick);
    if (track !== this.track || end < this.fed || end - this.fed > window) {
      this.track = track;
      stairReset(this.state);
      this.fed = Math.max(0, end - window) - 1;
    }
    while (this.fed < end) {
      track.at(++this.fed, this.input);
      stairTick(this.state, this.input, track.tick);
    }
  }
}

/** One sample of a player in a room (net/interp.ts NetSample), as the stair smoothing reads it. */
export interface StairSample {
  /** The sender's tick (100 per second). */
  tick: number;
  z: number;
  grounded: boolean;
  viewZ: number;
  /** A teleport (SF_TELEPORT): the span ending here is a cut. */
  cut: boolean;
}

/** Two spans' feet moves this close are one motion (StairSamples' ride check), as RideCheck's brush match. */
const SAMPLE_RIDE_MATCH = 0.1;
const SAMPLE_RIDE_MOVED = 0.01;

/**
 * Spectating a player in a room: their samples arrive a few ticks apart (25 a second from current clients), and each
 * span between two of them is a stair span of that length. There are no brushes on the sender's clock to ride-check,
 * so a span counts as riding when its feet move matches the span before or after it (a lift or a ramp moves the feet
 * steadily; a stair moves them once and stops): those draw as before. A change of cadence or a skipped sample starts
 * over from the span being drawn.
 */
export class StairSamples {
  readonly state = stairState();
  private readonly input: StairTickIn = { z: 0, grounded: false, viewZ: 0, riding: false, cut: false };
  /** The span fed last: its first and last tick, and its feet move when both ends were on the ground (else NaN). */
  private from = NaN;
  private to = NaN;
  private move = NaN;

  reset(): void {
    this.from = this.to = this.move = NaN;
    stairReset(this.state);
  }

  /**
   * The offset for the eye drawn `f` of the way from sample `a` to sample `b`. `next`: the sample after `b` when it has
   * arrived (the ride check looks ahead to it). `tick`: seconds per sender tick.
   */
  offset(a: StairSample, b: StairSample, next: StairSample | null, f: number, tick: number): number {
    const ticks = b.tick - a.tick;
    if (!(ticks > 0)) return 0;
    if (b.tick !== this.to || a.tick !== this.from) {
      const continues = a.tick === this.to && ticks === this.to - this.from;
      if (!continues) {
        this.reset();
        this.feed(a, NaN, null, tick * ticks);
      }
      this.feed(b, this.move, { a, next }, tick * ticks);
      this.from = a.tick;
      this.to = b.tick;
    }
    return stairDraw(this.state, f, true, tick * ticks);
  }

  private feed(s: StairSample, before: number, span: { a: StairSample; next: StairSample | null } | null, seconds: number): void {
    const t = this.input;
    t.z = s.z;
    t.grounded = s.grounded;
    t.viewZ = s.viewZ;
    t.cut = s.cut;
    t.riding = false;
    this.move = NaN;
    if (span && span.a.grounded && s.grounded) {
      const dz = s.z - span.a.z;
      this.move = dz;
      const next = span.next;
      const after = next && next.grounded && !next.cut && next.tick - s.tick === s.tick - span.a.tick ? next.z - s.z : NaN;
      const same = (m: number) => Math.abs(m - dz) < SAMPLE_RIDE_MATCH;
      t.riding = Math.abs(dz) > SAMPLE_RIDE_MOVED && (same(before) || same(after));
    }
    stairTick(this.state, t, seconds);
  }
}
