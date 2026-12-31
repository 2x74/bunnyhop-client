// The touch controls as one command's movement, decided once per tick: the stick, the Jump button, auto run and auto
// jump. DOM-free and deterministic.

import { IN_DUCK, IN_JUMP } from "../input";
import { AIR_FORWARD, groundMove, groundSpeed, KEY_MOVE, keys8, moveBits, type Stick } from "./stick";

/** Auto jump: the speed (u/s) a run-up hops from, just under a knife's 250 run speed (a gentler push: most of its own). */
export const HOP_FROM = 220;
/** Auto jump: a landing slower than this starts a new run-up (a teleport back, a wall). */
export const RUN_AGAIN = 150;
/** A run-up still under BLOCKED_SPEED after this many ticks is against a step or a wall: hop. */
export const BLOCKED_TICKS = 15;
export const BLOCKED_SPEED = 60;
/** Any run-up hops after this many ticks. */
export const RUN_TICKS = 60;
/** Auto jump with nobody running: under this speed it stands. */
export const STILL = 30;

export interface GoInput {
  /** The stick on the ground (and climbing, and in practice flight). */
  stick: Stick | null;
  /** The stick in the air: which keys it holds at a standstill (`slow`) or at speed; absent with no thumb on it. */
  air: { keys(slow: boolean): [number, number] } | null;
  /** The Jump button, as held (JumpHold). It means jump and nothing else, like the space bar. */
  jump: boolean;
  duck: boolean;
  /** The view is turning, and the strafe is the style's: the stick's A and D wait. */
  turning?: boolean;
  /** Riding a surf ramp (ramp.ts): the stick holds A or D for as long as it is pushed that way. */
  ramp?: boolean;
  autoRun: boolean;
  autoJump: boolean;
  grounded: boolean;
  onLadder: boolean;
  /** A landing the sim takes back unless this command jumps: still the air. */
  edgeLanding?: boolean;
  /** Horizontal speed. */
  speed: number;
  /** Practice flight: the stick flies, analog. */
  flying?: boolean;
}

export interface GoMove {
  forward: number;
  side: number;
  buttons: number;
}

const AHEAD: Stick = { angle: 0, push: 1 };

export class Go {
  private hopping = false;
  private ran = 0;
  /** Ticks in a row that started on the ground. The first after a landing still counts as the air (styles.ts, the assist). */
  private ground = 2;

  reset(): void {
    this.hopping = false;
    this.ran = 0;
    this.ground = 2;
  }

  tick(i: GoInput): GoMove {
    this.ground = i.grounded ? Math.min(this.ground + 1, 2) : 0;
    // The stick is the player's hand: it overrides auto run.
    const want = i.stick ?? (i.autoRun ? AHEAD : null);
    const buttons = (i.duck ? IN_DUCK : 0) | (i.jump || this.hops(i, want) ? IN_JUMP : 0);
    // Any direction while walking; keys in the air, on the tick that jumps and on a ladder (styles.ts, Mobile).
    if (i.flying || (this.ground > 1 && !(buttons & IN_JUMP) && !i.onLadder && !i.edgeLanding)) {
      if (!want) return { forward: 0, side: 0, buttons };
      const [forward, side] = groundMove(want);
      return { forward, side, buttons: buttons | moveBits(...keys8(want.angle)) };
    }
    const slow = i.speed < AIR_FORWARD;
    const [f, hand] = i.onLadder ? (want ? keys8(want.angle) : [0, 0]) : i.air ? i.air.keys(slow) : [i.autoRun && slow ? 1 : 0, 0];
    // On a ramp the stick is read where it is, not by where it moves: easing off must not flip the key and drop you.
    const into = i.ramp && i.stick && !i.onLadder ? keys8(i.stick.angle)[1] : 0;
    if (into) return { forward: 0, side: into * KEY_MOVE, buttons: buttons | moveBits(0, into) };
    const s = i.turning && !i.onLadder ? 0 : hand;
    return { forward: f * KEY_MOVE + 0, side: s * KEY_MOVE + 0, buttons: buttons | moveBits(f, s) };
  }

  /** Auto jump this tick: always once there's speed, after a run-up when there's a standstill to leave. Not while pulling back. */
  private hops(i: GoInput, want: Stick | null): boolean {
    if (!i.autoJump || (i.stick && Math.abs(i.stick.angle) > 112.5)) {
      this.hopping = false;
      this.ran = 0;
      return false;
    }
    if (!i.grounded) return this.hopping;
    if (this.hopping && i.speed < RUN_AGAIN) (this.hopping = false), (this.ran = 0);
    if (!this.hopping) {
      if (!want) this.hopping = i.speed >= STILL;
      else {
        this.ran++;
        this.hopping = i.speed >= Math.min(HOP_FROM, groundSpeed(want.push) * 0.85) || this.ran > RUN_TICKS || (this.ran > BLOCKED_TICKS && i.speed < BLOCKED_SPEED);
      }
    }
    return this.hopping;
  }
}

/** Lifting a thumb that was swiping from Jump keeps the jump this long: time to put it down for the next swipe. */
export const LIFT_MS = 300;
/** A touch that went this far (CSS px) was a swipe; less is a press. */
export const SWIPE_PX = 24;

/** With Jump as a switch: a touch this short that went no further than this turns it off; anything more was steering. */
export const TAP_MS = 400;
export const TAP_PX = 12;

/**
 * The Jump button: the fingers on it, a tap shorter than a tick, and the grace after a swipe. As a switch (`toggle`) a
 * touch turns the hopping on at once, and the next tap turns it off; swiping from it only turns the view.
 */
export class JumpHold {
  private readonly ids = new Set<number>();
  /** The switch, the finger that turned it on, and when the last one went down. */
  on = false;
  private starter: number | null = null;
  private downAt = 0;
  toggle = false;
  private tapped = false;
  private until = -Infinity;

  down(id: number, now: number): void {
    this.ids.add(id);
    this.tapped = true;
    this.downAt = now;
    if (!this.toggle) return;
    this.starter = this.on ? null : id;
    this.on = true;
  }

  /** `travelled`: how far the finger went, in px. */
  up(id: number, travelled: number, now: number): void {
    if (!this.ids.delete(id)) return;
    if (this.toggle) {
      if (id !== this.starter && travelled <= TAP_PX && now - this.downAt <= TAP_MS) this.on = false;
      return;
    }
    if (!this.ids.size && travelled >= SWIPE_PX) this.until = now + LIFT_MS;
  }

  /** A swipe from Jump just lifted: the next touch carries the jump on, wherever on the turning side it lands. */
  carries(now: number): boolean {
    return !this.ids.size && now < this.until;
  }

  /** Held for this tick (a tap that came and went between two ticks counts once). */
  tick(now: number): boolean {
    const held = this.on || (!this.toggle && this.ids.size > 0) || this.tapped || now < this.until;
    this.tapped = false;
    return held;
  }

  clear(): void {
    this.ids.clear();
    this.on = false;
    this.starter = null;
    this.tapped = false;
    this.until = -Infinity;
  }
}
