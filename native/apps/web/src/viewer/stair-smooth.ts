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
  private tick = NaN;
  private feet = NaN;
  riding = false;
  // One update's working values and its per-brush step, kept here so a frame's look allocates nothing (a for...of
  // over the map made an entry array per brush, every frame).
  private dz = NaN;
  private hit = false;
  private readonly look = (t: ArrayLike<number>, model: number): void => {
    const bz = t[2];
    let i = this.slot.get(model);
    if (i === undefined) {
      i = this.slot.size;
      this.slot.set(model, i);
      if (i >= this.z.length) {
        const grown = new Float64Array(this.z.length * 2);
        grown.set(this.z);
        this.z = grown;
      }
    } else if (this.dz === this.dz) {
      const moved = bz - this.z[i];
      if (Math.abs(moved) > 0.01 && Math.abs(this.dz - moved) < 0.1) this.hit = true;
    }
    this.z[i] = bz;
  };

  reset(): void {
    this.slot.clear();
    this.tick = NaN;
    this.feet = NaN;
    this.riding = false;
  }

  /** The newest tick, its feet Z and the brush transforms at that tick. Returns `riding`. */
  update(tick: number, feetZ: number, brushes: BrushZ): boolean {
    if (tick === this.tick) return this.riding;
    this.dz = feetZ - this.feet;
    this.hit = false;
    brushes.forEach(this.look);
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
