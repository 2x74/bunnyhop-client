// The bunny carving a strafe (player/bunny/model.ts), on top of the whole-body bank (bank.ts): the bank alone tips a stiff
// board. Here the upper body bends further into the turn than the hips, the head stays nearly level like a skater's (so
// the ears don't sweep across the view), and neither arm swings out with the roll: the one on the outside of the turn hangs
// back toward the ground, the inside one drops. Everything is a share of the bank, which already is eased, bounded and driven by the view's turn, so every
// viewer of the same run sees the same lean. No allocation per frame.

import { type Rig } from "./rig";
import { turnLevel } from "./posture";

export const CARVE = {
  /** The chest's roll over the bank's. */
  chest: 0.7,
  /** The share of the whole roll (bank + chest) the head gives back. */
  head: 0.72,
  /** The arms: the outside one lifts by this times the bank (negative: it hangs, giving that much of the roll back; at
   *  0.3 it stood out level at a long strafe's bounces), the inside one drops by `inside` times it. */
  outside: -0.6,
  inside: 0.5,
};

export class Carve {
  private spine1: number;
  private spine2: number;
  private head: number;
  private sub1: number[];
  private sub2: number[];
  private subHead: number[];
  private arms: { bone: number; sub: number[]; side: number }[];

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
    this.arms = ([["L_UpperArm", 1], ["R_UpperArm", -1]] as const).map(([n, side]) => ({ bone: r.bone(n), sub: sub(r.bone(n)), side }));
  }

  /** `bank`: the whole body's roll (deg, + = to its right); `arms`: 0..1, how much of the arms' part (an inspect: none). */
  apply(S: Float32Array, bank: number, arms = 1): void {
    if (Math.abs(bank) < 0.05) return;
    const r = this.r, chest = bank * CARVE.chest;
    // About the way ahead (model space: the feet face +x): + tips the left side up, to the right.
    turnLevel(S, r, this.sub1, this.spine1, 1, 0, chest * 0.5);
    turnLevel(S, r, this.sub2, this.spine2, 1, 0, chest * 0.5);
    turnLevel(S, r, this.subHead, this.head, 1, 0, -(bank + chest) * CARVE.head);
    if (arms > 0)
      for (const a of this.arms) {
        // Banking right, the left arm is outside.
        const out = bank * a.side;
        turnLevel(S, r, a.sub, a.bone, 1, 0, (out > 0 ? out * CARVE.outside : out * CARVE.inside) * a.side * arms);
      }
  }
}
