// The shape of a hop in the bunny's body (player/bunny/model.ts): the CS:S jump animation moves the legs and holds
// everything above the hips still, so a bhop read as a statue on moving legs. This layer gives the body the hop's four
// beats, all worked out from the vertical speed (301.993 u/s up at the takeoff, 0 at the top, the same down again), so a
// ghost, a replay, a room player and your own bunny show the same body at the same moment of the same hop:
//
//   open    on the way up: the chest lifts, the arms trail, the legs hang long behind the travel
//   tuck    over the top: the chest folds over the knees, the arms float up
//   reach   on the way down: the arms go out for balance, the feet swing forward for the ground
//   squash  the bounce itself: follow.ts load, which this layer lets through before it opens again
//
// The ears take the same beats (earLift): laid back on the way up, blown upright on the way down, so from behind the
// silhouette itself pumps with the hop.
//
// Only while the motion is ballistic (not on a ladder, in water or on a lift) and off the ground; over the CS:S
// animations only. The eased channels settle well inside the replay viewer's pre-roll (0.6 s). Presentation only: poses
// in, matrices out. Reduced motion scales it (feel.ts motionScale). No allocation per frame.

import { motionScale } from "../../viewmodel/feel";
import { type Rig } from "./rig";
import { turnLevel, turnToward } from "./posture";

export const HOP_SHAPE = {
  /** The takeoff's vertical speed (u/s): 1 on the phase scale. */
  jump: 301.993,
  /** How fast the channels follow the phase (1/s), and how fast the layer comes in off the ground / leaves on it. */
  rate: 15,
  inRate: 16,
  outRate: 9,
  /** Degrees per beat [open, tuck, reach]: the chest (+ = up), the arms at the shoulder (+ = up), the arms out from the body. */
  chest: [11, -15, 3],
  arms: [-26, 24, 0],
  out: [4, 6, 3],
  /** How far the forearms open per beat (0 = where the animation has them), toward `open`: ahead, out, up. */
  elbow: [0.2, 0, 0.12],
  open: [0.45, 0.85, -0.25],
  /** The share of the chest's turn the head gives back (the eyes stay on the route). */
  head: 0.75,
  /** The feet along the travel (units, + = ahead) and up, per beat, at `speed` u/s and over. */
  legs: [-9, 1, 8],
  lift: [-1.6, 2.4, -0.6],
  speed: 380,
  /** The toes (deg, + = up) per beat. */
  toes: [-16, 12, 16],
  /** Ears per beat (model.ts earWant: + pricked up, - laid back). */
  ears: [-0.12, 0.1, 0.6],
  /** A long fall: the arms go further out, from 1 to 3 takeoffs' speed. */
  fall: 20,
};

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth01 = (x: number) => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};

/** The beats' weights at a vertical speed (u/s): [open, tuck, reach], and the long fall's 0..1, into out. */
export function hopBeats(vz: number, out: Float64Array): void {
  const u = vz / HOP_SHAPE.jump;
  out[0] = smooth01((u - 0.12) / 0.6);
  out[2] = smooth01((-u - 0.12) / 0.7);
  out[1] = 1 - Math.max(out[0], out[2]);
  out[3] = smooth01((-u - 1) / 2);
}
const B = new Float64Array(4);

export class HopShape {
  /** The ankles' offset in the air (model units: x ahead, y left, z up), for legs.ts (LegInput.air). */
  readonly air = { x: 0, y: 0, z: 0 };
  /** What the ears want on top of rest (model.ts updateEars). */
  earLift = 0;
  /** Debug / tests: the layer's weight and its beats now. */
  w = 0;
  readonly beats = new Float64Array(4);

  /** How much of the arms the hop has (an inspect takes them over; carve.ts reads it too). */
  armW = 1;
  private spine1: number;
  private spine2: number;
  private head: number;
  private sub1: number[];
  private sub2: number[];
  private subHead: number[];
  private arms: { bone: number; sub: number[]; fore: number; subFore: number[]; hand: number; side: number }[];
  private feet: { bone: number; sub: number[] }[];

  constructor(private r: Rig) {
    const sub = (root: number) => {
      const out = [root];
      for (let i = root + 1; i < r.csBones; i++) if (out.includes(r.parent[i])) out.push(i);
      return out;
    };
    this.spine1 = r.bone("Spine1");
    this.spine2 = r.bone("Spine2");
    this.head = r.bone("Head1");
    this.sub1 = sub(this.spine1);
    this.sub2 = sub(this.spine2);
    this.subHead = sub(this.head);
    this.arms = ([["L", 1], ["R", -1]] as const).map(([n, side]) => {
      const bone = r.bone(`${n}_UpperArm`), fore = r.bone(`${n}_Forearm`);
      return { bone, sub: sub(bone), fore, subFore: sub(fore), hand: r.bone(`${n}_Hand`), side };
    });
    this.feet = ["L_Foot", "R_Foot"].map((n) => ({ bone: r.bone(n), sub: sub(r.bone(n)) }));
  }

  /**
   * `ballistic`: off the ground under gravity (legs.ts mode "air"); `vel` the velocity and `yaw` the model's yaw (deg),
   * for which way the legs trail; `load` the bounce's squash now (follow.ts), which holds the opening back; `busy`: an
   * inspect poses the arms, so this leaves them to it.
   */
  update(dt: number, snap: boolean, on: boolean, ballistic: boolean, crouched: boolean, vel: ArrayLike<number>, yaw: number, load: number, busy = false): void {
    const to = (cur: number, target: number, rate: number) => (snap ? target : dt <= 0 ? cur : cur + (target - cur) * (1 - Math.exp(-rate * dt)));
    const want = on && ballistic ? motionScale() : 0;
    this.w = to(this.w, want, want > this.w ? HOP_SHAPE.inRate : HOP_SHAPE.outRate);
    this.armW = to(this.armW, busy ? 0 : 1, 10);
    hopBeats(vel[2], B);
    // The bounce first, then the opening.
    B[0] *= 1 - 0.75 * clamp(load, 0, 1);
    for (let i = 0; i < 4; i++) this.beats[i] = to(this.beats[i], B[i], HOP_SHAPE.rate);
    const b = this.beats, k = this.w, c = crouched ? 0.35 : 1;
    const mix = (v: readonly number[]) => v[0] * b[0] + v[1] * b[1] + v[2] * b[2];
    const speed = Math.hypot(vel[0], vel[1]);
    const trail = (speed > 1 ? Math.min(1, speed / HOP_SHAPE.speed) / speed : 0) * mix(HOP_SHAPE.legs) * k * c;
    const cy = Math.cos((yaw * Math.PI) / 180), sy = Math.sin((yaw * Math.PI) / 180);
    this.air.x = (vel[0] * cy + vel[1] * sy) * trail;
    this.air.y = (-vel[0] * sy + vel[1] * cy) * trail;
    this.air.z = mix(HOP_SHAPE.lift) * k * c;
    this.earLift = mix(HOP_SHAPE.ears) * k;
  }

  /** The upper body on the skinning matrices S (model space: the feet face +x, z up). */
  apply(S: Float32Array): void {
    const k = this.w, arms = this.armW;
    if (k < 1e-3) return;
    const o = this.spine2 * 12, fx = -S[o + 1], fy = -S[o + 5], fh = Math.hypot(fx, fy);
    if (fh < 1e-4) return;
    // The level axis across the chest (posture.ts: a positive turn raises the forward direction), and the one ahead.
    const ax = fy / fh, ay = -fx / fh, hx = fx / fh, hy = fy / fh, r = this.r, b = this.beats;
    const mix = (v: readonly number[]) => (v[0] * b[0] + v[1] * b[1] + v[2] * b[2]) * k;
    const chest = mix(HOP_SHAPE.chest);
    turnLevel(S, r, this.sub1, this.spine1, ax, ay, chest * 0.5);
    turnLevel(S, r, this.sub2, this.spine2, ax, ay, chest * 0.5);
    turnLevel(S, r, this.subHead, this.head, ax, ay, -chest * HOP_SHAPE.head);
    if (arms <= 0) return;
    const up = mix(HOP_SHAPE.arms) * arms, out = (mix(HOP_SHAPE.out) + HOP_SHAPE.fall * b[3] * k) * arms;
    const elbow = mix(HOP_SHAPE.elbow) * arms;
    for (const a of this.arms) {
      turnLevel(S, r, a.sub, a.bone, ax, ay, up);
      turnLevel(S, r, a.sub, a.bone, hx, hy, out * a.side);
      // The forearms open to the sides (left is ahead turned a quarter: (-hy, hx)).
      const f = HOP_SHAPE.open[0], l = HOP_SHAPE.open[1] * a.side;
      turnToward(S, r, a.subFore, a.fore, a.hand, hx * f - hy * l, hy * f + hx * l, HOP_SHAPE.open[2], elbow);
    }
  }

  /** The toes, after the legs (legs.ts keeps the animation's feet). */
  applyFeet(S: Float32Array): void {
    const k = this.w;
    if (k < 1e-3) return;
    const b = this.beats, t = HOP_SHAPE.toes, deg = (t[0] * b[0] + t[1] * b[1] + t[2] * b[2]) * k;
    for (const f of this.feet) turnLevel(S, this.r, f.sub, f.bone, 0, -1, deg);
  }
}
