// Is the player riding a surf ramp? DOM-free. In free air a tick changes the vertical speed by gravity alone; a ramp under
// the player pushes back every tick. While that lasts the stick's A and D are the player's own again (go.ts): a ramp is
// ridden by holding the key towards it, turning view or not.

/** Gravity per tick (sv_gravity 800, 100 tick), u/s, until a jump shows the map's own. */
const FALL = 8;
/** Leaving the ground faster than this is a jump: its first ticks are free air. */
const JUMP_VZ = 200;
/** A push under this is rounding. */
const PUSH = 0.5;
/** Ticks in a row that push back before it is a ramp: a bump, a booster or a teleport is one. */
export const RAMP_TICKS = 3;
/** It stays one this many ticks after the last push: over the seams and the little hops of a ride. */
export const RAMP_KEEP = 12;

export class RampSense {
  private vz = NaN;
  private pushed = 0;
  private keep = 0;
  private fall = FALL;
  private jumped = false;

  /** (a new map also ends here: the next jump measures its gravity) */
  private stop(): void {
    this.vz = NaN;
    this.jumped = false;
    this.pushed = this.keep = 0;
  }

  /** The state before this tick; `free`: in the air, off ladders and not flying. */
  tick(free: boolean, vz: number): boolean {
    if (!free) return this.stop(), false;
    if (Number.isNaN(this.vz)) this.jumped = vz > JUMP_VZ;
    else if (this.jumped) {
      const d = this.vz - vz;
      if (d > 1 && d <= FALL + PUSH) this.fall = d;
      this.jumped = false;
    }
    // (NaN on the first tick: not a push)
    this.pushed = Math.abs(vz - (this.vz - this.fall)) > PUSH ? this.pushed + 1 : 0;
    this.vz = vz;
    if (this.pushed >= RAMP_TICKS) this.keep = RAMP_KEEP;
    else if (this.keep) this.keep--;
    return this.keep > 0;
  }
}
