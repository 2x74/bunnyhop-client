// The benchmark's camera: first person along a baked route (bench/scenes.ts), at a fractional route tick. Positions
// and view angles are interpolated between ticks (never across a teleport); the eye height eases between standing and
// crouched per tick, as the sim's view offset does, so it is the same on every machine at every frame rate.

import type * as THREE from "three";
import { FRAME_CROUCHED, FRAME_STRIDE } from "../sim";

/** Eye height over the feet, standing and crouched (Source units), eased over the ticks of a duck. */
export const EYE_STAND = 64;
export const EYE_DUCK = 46;
const EYE_EASE = 0.25;
/** A route step this long (units in one tick) is a teleport: the camera cuts. */
const TELEPORT = 200;

/** A route's camera: eye position and view angles at a fractional route tick. */
export class RouteCamera {
  private eyes: Float32Array;
  readonly ticks: number;
  constructor(readonly frames: Float32Array) {
    this.ticks = frames.length / FRAME_STRIDE;
    // The eye eases between standing and crouched over a few ticks, as the sim's view offset does (per tick: the same
    // on every machine).
    this.eyes = new Float32Array(this.ticks);
    let e = EYE_STAND;
    for (let i = 0; i < this.ticks; i++) {
      const want = frames[i * FRAME_STRIDE + 3] & FRAME_CROUCHED ? EYE_DUCK : EYE_STAND;
      if (i && this.cut(i - 1)) e = want;
      e += (want - e) * EYE_EASE;
      this.eyes[i] = i ? e : want;
    }
  }

  /** The step from tick i to i + 1 is a teleport. */
  cut(i: number): boolean {
    const f = this.frames;
    const a = i * FRAME_STRIDE;
    const b = a + FRAME_STRIDE;
    return Math.abs(f[b] - f[a]) + Math.abs(f[b + 1] - f[a + 1]) + Math.abs(f[b + 2] - f[a + 2]) > TELEPORT;
  }

  /** Places `camera` (three.js space, rotation order YXZ) at route tick `t`. */
  place(camera: THREE.PerspectiveCamera, t: number): void {
    const f = this.frames;
    const n = this.ticks;
    t = Math.max(0, Math.min(n - 1, t));
    const i = Math.floor(t);
    const j = Math.min(n - 1, i + 1);
    const a = j === i || this.cut(i) ? 0 : t - i;
    const o = i * FRAME_STRIDE;
    const p = j * FRAME_STRIDE;
    const lerp = (k: number) => f[o + k] + (f[p + k] - f[o + k]) * a;
    let dy = f[p + 4] - f[o + 4];
    dy -= Math.round(dy / 360) * 360;
    const yaw = f[o + 4] + dy * a;
    const eye = this.eyes[i] + (this.eyes[j] - this.eyes[i]) * a;
    // Source (x, y, z) -> three (x, z, -y).
    camera.position.set(lerp(0), lerp(2) + eye, -lerp(1));
    camera.rotation.set((-lerp(5) * Math.PI) / 180, ((yaw - 90) * Math.PI) / 180, 0, "YXZ");
  }
}
