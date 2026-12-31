// A touch that comes down on the stick's side in the middle of a strafe. DOM-free. The style holds A and D while the view
// turns, so the stick has nothing to do in the air: a finger there is one that turns the view and came down a little far
// over (some play with a single finger, the phone flat on a desk), or a thumb at rest. Neither may become a key at speed.
//
//   alone       it turns the view, wherever it is; only a touch on the drawn stick that no swipe led to is the stick's
//   with another finger turning (or on Jump)   it is the stick's thumb, and waits
//
// A waiting thumb gets the stick once the player is back on the ground (controls.ts), or pushes the drawn stick on purpose.

import { AIR_FORWARD } from "./stick";

/** Horizontal speed (u/s) from which a jump is a strafe. Slower, the stick's forward still gets one going (go.ts). */
export const STRAFE_FROM = AIR_FORWARD;
/** Ticks out of the air before it is over: a hop touches the ground for one or two. */
export const LANDED_TICKS = 6;
/** A push this share of a full one, from where the thumb came down on the drawn stick, is on purpose. */
export const MEANT = 0.5;
/** A touch this soon (ms) after a turning finger lifted is that finger again. */
export const AGAIN_MS = 400;
/** A finger that turned the view less than this (px) is a thumb at rest: it may still be the stick's. */
export const REST_PX = 24;

/**
 * Whose a touch on the stick's side is, in the air. `fast`: a strafe; slower, it is the stick's unless the turning finger
 * only just lifted. `sinceTurn`: ms since it did.
 */
export const airTouch = (o: { fast: boolean; drawn: boolean; others: boolean; sinceTurn: number }): "look" | "stick" =>
  o.others || (o.sinceTurn >= AGAIN_MS && (o.drawn || !o.fast)) ? "stick" : "look";

export class AirTime {
  /** In the middle of a strafe. */
  on = false;
  /** In the air at any speed, the ground ticks between two hops included. */
  hopping = false;
  private out = 0;
  private down = 0;

  /** The state before this tick; `free`: in the air, off ladders and ramps, not flying. */
  tick(free: boolean, speed: number): boolean {
    if (free) (this.hopping = true), (this.down = 0);
    else if (this.hopping && ++this.down >= LANDED_TICKS) this.hopping = false;
    if (free && speed >= STRAFE_FROM) (this.on = true), (this.out = 0);
    else if (this.on && ++this.out >= LANDED_TICKS) this.on = false;
    return this.on;
  }

  reset(): void {
    this.on = this.hopping = false;
    this.out = this.down = 0;
  }
}
