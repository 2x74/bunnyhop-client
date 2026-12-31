// Replay presentation on the simulation's clock, for every player model that plays a recording (the replay viewer and
// head to head: viewer/player.ts replayTicks; ghosts: ghost.ts). Presentation only: nothing here reaches the simulation.
import type { PlayerPose } from "./pose";

/** A model the TickStepper drives (PlayerModel). */
export interface TickedModel {
  setState(p: PlayerPose): void;
  update(dt: number): void;
  snap(): void;
  preroll(poseAgo: (secondsAgo: number) => PlayerPose | null, seconds?: number): void;
  present(a: number, hold?: boolean): void;
}

/** A recording for the TickStepper: its tick interval and the pose at each whole tick. */
export interface TickSource {
  interval: number;
  /** Last tick. */
  n: number;
  /** The pose at whole tick k (its own ground flag, no events). */
  poseAt(k: number): PlayerPose;
  /** Pre-roll poses ending at tick k (PlayerModel.preroll), stopping at a teleport. */
  prerollTo(k: number): (secondsAgo: number) => PlayerPose | null;
  /** Tick k teleported (no blending into it). */
  teleported(k: number): boolean;
}

/**
 * One frame's events for the model: a carrot swing or an inspect (kept until the model's next tick if this frame has
 * none), and whether an inspect is held (every tick this frame steps).
 */
export type TickEvents = Pick<PlayerPose, "attack" | "inspect" | "inspectHeld">;

/**
 * How often a ghost's body is worked out: every this many ticks, blended in between (a tick is 100 a second, so a phone at
 * 26 frames a second worked out four a frame, for each ghost), and where the processor poses its triangles too
 * (bunny/plain-body.ts), on every this many frames. 1 on a computer; a phone sets them (session.ts). The replay viewer
 * always takes every tick.
 */
export const ghostPose = { ticks: 1, frames: 1 };

/**
 * Replay presentation on the simulation's clock: the model updates once per tick, on that tick's exact pose (its own
 * ground flag, so a bhop's one-tick contact, a landing and a jump happen at the same replay time whatever the playback
 * speed or frame rate), and each frame blends between the last two ticks (PlayerModel.present). Showing display tick t
 * keeps the model at tick ceil(t) and shows it (t - ceil(t) + 1) of the way from the tick before. A cut (seek, first
 * frame, a jump of more than 30 ticks, going backwards) pre-rolls into the tick before and steps one tick.
 * With `every` above 1 it updates on every such tick only (counted from 0, and on the last one); a contact between two of
 * them counts for the second, and the caller puts the feet where they are at t (standAt).
 */
export class TickStepper {
  /** The tick the model has been updated to (-1: none yet). */
  tick = -1;
  /** The one before it. */
  private before = -1;
  /** Whether the last step crossed a teleport. */
  private cutIn = false;
  private pending: { attack: number; inspect: number } | null = null;

  reset(): void {
    this.tick = this.before = -1;
    this.pending = null;
  }

  show(model: TickedModel, src: TickSource, t: number, cut: boolean, events?: TickEvents, every = 1): void {
    let target = Math.max(1, Math.min(src.n, Math.ceil(t / every - 1e-9) * every));
    // (`every` just changed: still inside the last step.)
    if (target < this.tick && this.before >= 0 && t > this.before) target = this.tick;
    if (events && (events.attack || events.inspect)) this.pending = { attack: events.attack ?? 0, inspect: events.inspect ?? 0 };
    const held = !!events?.inspectHeld;
    if (cut || this.tick < 0 || target < this.tick || target - this.tick > 30) {
      const k0 = Math.floor((target - 1) / every) * every;
      model.preroll(src.prerollTo(k0));
      model.setState(src.poseAt(k0));
      model.update(1 / 60);
      this.tick = k0;
      this.before = -1;
      this.pending = null;
    }
    while (this.tick < target) {
      const from = this.tick, k = Math.min(target, (Math.floor(from / every) + 1) * every);
      this.before = from;
      this.tick = k;
      let touched = false, cutIn = src.teleported(k);
      for (let j = from + 1; j < k; j++) (touched ||= src.poseAt(j).grounded), (cutIn ||= src.teleported(j));
      let p = src.poseAt(k);
      if (touched && !p.grounded) p = { ...p, grounded: true };
      if (held) p = { ...p, inspectHeld: true };
      if (this.pending && k === target) {
        p = { ...p, ...this.pending };
        this.pending = null;
      }
      this.cutIn = cutIn;
      if (cutIn) model.snap();
      model.setState(p);
      model.update((k - from) * src.interval);
    }
    const from = this.before >= 0 && this.before < target ? this.before : target - 1;
    model.present((t - from) / (target - from), this.cutIn);
  }
}
