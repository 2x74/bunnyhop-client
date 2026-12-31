// The TAS style's strafer (research/TAS.md). DOM-free and pure: the same numbers in give the same command in
// every browser, so a tick stepped or played again after a rewind is the tick it was. What it does ends up as an ordinary
// recorded command; the verifier plays that back and never runs this file.
//
// Max gain. At 1000 air acceleration a tick in the air tops the velocity's share along the push up to 30 u/s (the core's
// air_accelerate), so with p = velocity . push
//     speed'^2 = speed^2 + 30^2 - p^2
// and nothing gains more than a push square to the velocity (p = 0): +900 on the squared speed, whatever the speed. There
// are two such pushes, left and right, and they turn the velocity by atan(30 / speed). Take the one on the side of the view.
// If the view gets further ahead than the square pushes can follow, lean the push back to turn faster. Leave the view
// itself alone. The push is a movement direction (forward and side as a stick would give them).
//
// Straight ahead the two pushes leave the velocity 0 to 30 u/s to one side of the view, wherever the alternation happened
// to start. TRIM takes the push up to 4 u/s off square (under 2% of that tick's gain) until it is 15 left, 15 right, so you
// fly where the crosshair is.
//
// Keys only. Auto-strafe's own rule (styles.ts, physics v28+): A or D from the way the mouse turns.
//
// Your own keys win: A, D or S held is a tick the strafer leaves alone, as in Auto-strafe. W doesn't: people hold it, and
// in the air at speed it does nothing. Max gain leaves ladders, water and surf ramps alone too (Riding).
//
// Only + - * / and Math.sqrt on doubles (both exact to the last bit by IEEE 754), and bwDir for the view's sine and
// cosine, which was written to be the same everywhere.

import type { PlayerState } from "../core";
import { bwDir, StyleFilter, styleDef } from "../styles";
import type { TickCmd } from "../timer";
import type { StraferMode } from "./modes";

export { isStraferMode, STRAFER_MODES, STRAFER_NAMES, type StraferMode } from "./modes";

/** The TAS style (styles.ts). Everything in this folder asks this and nothing else. */
export const isTas = (style: string): boolean => style === "tas";

/** The air wish speed cap (core Settings::policy air_speed_cap). */
export const AIR_CAP = 30;
/** The longest movement vector, what a keyboard's single key sends. */
export const PUSH = 450;
/** Most the push leaves square to centre the flight on the view, u/s. */
const TRIM = 4;
/** Limit the extra turn to asin(0.18), about 10.4 degrees per tick, even on a full reversal (research/TAS.md). */
const MAX_LEAN = 0.18;
/** Slower than this there is no heading to stand square to: push where the view looks. */
const STILL = 1;

const IN_JUMP = 1 << 1;

/**
 * The push (forward, side) that follows the view `yaw` from velocity (vx, vy) at the least cost in speed. Whole
 * numbers, at most PUSH long: what a recorded command holds.
 */
export function bestPush(yaw: number, vx: number, vy: number): { forward: number; side: number } {
  const [cx, cy] = bwDir(yaw); // the view; its right is (cy, -cx)
  const speed = Math.sqrt(vx * vx + vy * vy);
  if (!(speed > STILL)) return { forward: PUSH, side: 0 };
  /** How much of the velocity points left of the view (+) or right of it. */
  const left = cx * vy - cy * vx;
  const ahead = cx * vx + cy * vy;
  const away = left < 0 ? -left : left;
  // Towards the view: the velocity is left of it, so push right.
  const dir = left > 0 ? -1 : 1;
  // Straight flight can already be one push off centre. Allow another for this tick's turn of the view.
  // Beyond that, take the excess off with a negative p (the push adds AIR_CAP - p). Past 90 degrees the cross
  // product falls back to zero, so keep asking for the full turn, including when facing exactly backwards.
  const miss = ahead < 0 ? speed : away;
  const turning = miss > 2 * AIR_CAP;
  let p = 0;
  if (turning) p = -Math.min(speed * MAX_LEAN, miss - 2 * AIR_CAP);
  else if (ahead > 0 && away < AIR_CAP && speed > AIR_CAP) p = Math.max(-TRIM, Math.min(TRIM, AIR_CAP / 2 - away));
  // The unit push: p / speed along the velocity, the rest square to it.
  const a = p / speed;
  const q = Math.sqrt(1 - a * a) * dir;
  const ux = vx / speed, uy = vy / speed;
  const dx = a * ux - q * uy, dy = a * uy + q * ux;
  // In the view's frame. Whole numbers turn it by up to a tenth of a degree, which at 3000 u/s is a share of several u/s:
  // of a few lengths, the one whose own share comes closest.
  const f = dx * cx + dy * cy, s = dx * cy - dy * cx;
  let bf = 0, bs = 0, best = Infinity;
  // Even when a hard turn points the push right along the view, keep it distinct from a held W.
  for (let len = turning ? PUSH - 1 : PUSH; len > PUSH - 24; len--) {
    const F = Math.round(f * len), S = Math.round(s * len);
    const n = F * F + S * S;
    if (n > PUSH * PUSH) continue;
    // share = velocity . (F * view + S * right) / |(F, S)|; `left` is minus the share along the right
    const off = (F * ahead - S * left) / Math.sqrt(n) - p;
    const e = off < 0 ? -off : off;
    if (e < best) (best = e), (bf = F), (bs = S);
  }
  return { forward: bf + 0, side: bs + 0 }; // (+ 0: no -0, which a recorded command can't hold)
}

/** Gravity's share of a tick, u/s (sv_gravity 800 at 100 ticks). */
const FALL = 8;
/** Under this a difference is rounding. */
const SLIP = 0.5;
/** Ticks in a row on a ramp before the strafer lets go, and how long it stays off after the last one: over a ramp's seams. */
export const RIDE_TICKS = 2;
export const RIDE_KEEP = 12;

/**
 * Whether the player rides something the strafer keeps off: a surf ramp or water. In free air a tick changes the velocity
 * by gravity and by its own push. A ramp takes some off both, every tick; water drags both. A wall only takes the push
 * back, a low-gravity trigger only changes the fall: neither is a ride. Ladders count too, and RIDE_KEEP ticks after one.
 */
class Riding {
  private vx = NaN;
  private vy = NaN;
  private vz = NaN;
  private hits = 0;
  private keep = 0;

  /** Before the tick: the state it starts from. */
  sense(s: Pick<PlayerState, "velocity" | "grounded" | "onLadder">, air: boolean): boolean {
    if (s.onLadder) return (this.vx = NaN), (this.hits = 0), (this.keep = RIDE_KEEP), true;
    if (!air) return (this.vx = NaN), (this.hits = this.keep = 0), false;
    const [x, y, z] = s.velocity;
    if (this.vx === this.vx) {
      const dx = x - this.vx, dy = y - this.vy, dz = z - this.vz;
      const hit = dx * dx + dy * dy > SLIP * SLIP && dz * dz > SLIP * SLIP;
      this.hits = hit ? this.hits + 1 : 0;
      if (this.hits >= RIDE_TICKS) this.keep = RIDE_KEEP + 1;
    }
    if (this.keep) this.keep--;
    return this.keep > 0;
  }

  /** The command the tick runs with: what free air would make of it, for the next tick's sense(). */
  expect(s: Pick<PlayerState, "velocity">, c: TickCmd): void {
    const [x, y, z] = s.velocity;
    this.vz = z - FALL;
    const n = Math.sqrt(c.forward * c.forward + c.side * c.side);
    this.vx = x;
    this.vy = y;
    if (!(n > 0)) return;
    const [cx, cy] = bwDir(c.yaw);
    const dx = (c.forward * cx + c.side * cy) / n, dy = (c.forward * cy - c.side * cx) / n;
    const add = AIR_CAP - (x * dx + y * dy);
    if (add > 0) (this.vx = x + add * dx), (this.vy = y + add * dy);
  }

  forget(): void {
    this.vx = NaN;
    this.hits = this.keep = 0;
  }
}

/**
 * One TAS attempt's strafer. Plain fields only, so a checkpoint or a rewind keeps a copy (copy()). session.ts makes one
 * for a run in the TAS style and never for another: nothing else can call it.
 */
export class Strafer {
  private riding = new Riding();
  private keys: StyleFilter;
  /** The mode the last command ran with (a change of mode starts Keys only over). */
  private last: StraferMode = "off";

  constructor(physics: number) {
    this.keys = new StyleFilter(styleDef("autostrafe"), physics);
  }

  reset(): void {
    this.riding.forget();
    this.keys.reset();
    this.last = "off";
  }

  copy(): Strafer {
    const c = Object.create(Strafer.prototype) as Strafer;
    c.riding = Object.assign(new Riding(), this.riding);
    c.keys = Object.assign(Object.create(StyleFilter.prototype), this.keys) as StyleFilter;
    c.last = this.last;
    return c;
  }

  /**
   * A recorded tick played again (rewind.ts): what it leaves behind for the next one. Keys only starts over from the view
   * the player gets back.
   */
  observe(cmd: TickCmd, state: PlayerState): void {
    this.last = "off";
    const air = !state.grounded || (cmd.buttons & IN_JUMP) !== 0 || !!state.edgeLanding;
    this.riding.sense(state, air && !state.grounded);
    if (air) this.riding.expect(state, cmd);
  }

  /** Keys only moves with the view one tick late, as Auto-strafe does (StyleFilter.lagView). */
  lags(mode: StraferMode): boolean {
    return mode === "keys" && this.keys.lead;
  }

  /**
   * The command the tick runs with. `cmd`: what the player gave; `state`: the player before the tick. `look` is the view
   * record that travels with the command's yaw. Returns `cmd` itself where the strafer has nothing to do.
   */
  command<L>(mode: StraferMode, cmd: TickCmd, look: L, state: PlayerState): { cmd: TickCmd; look: L } {
    if (mode !== this.last) this.keys.reset();
    this.last = mode;
    const jump = (cmd.buttons & IN_JUMP) !== 0;
    // The jump's own tick is in the air by the time it accelerates; so is a landing on an edge that isn't taken.
    const air = !state.grounded || jump || !!state.edgeLanding;
    const ride = this.riding.sense(state, air && !state.grounded);
    if (mode === "keys") {
      let nextYaw = cmd.yaw;
      if (this.keys.lead) ({ cmd, look, nextYaw } = this.keys.lagView(cmd, look));
      cmd = this.keys.apply(cmd, state, true, nextYaw);
    } else if (mode === "max" && air && !ride && cmd.side === 0 && cmd.forward >= 0) {
      const p = bestPush(cmd.yaw, state.velocity[0], state.velocity[1]);
      if (p.forward !== cmd.forward || p.side !== cmd.side) cmd = { ...cmd, ...p };
    }
    if (air) this.riding.expect(state, cmd);
    return { cmd, look };
  }
}
