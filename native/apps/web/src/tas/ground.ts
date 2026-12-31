// The TAS style's two ground tools (research/TAS.md), each its own switch and nothing outside that style (run.ts).
// What they do ends up in the recorded command like the strafer's push: a movement direction, or the jump button.
//
// Ground start. A ground tick takes 4% of the speed off and then adds up to 13 u/s along the push while the velocity's
// share along it stays under 260 (the core's ground_friction and accelerate, 100 ticks). With p that share
//     speed'^2 = speed^2 + 26 p + 169        for p up to 247
//     speed'^2 = speed^2 + 260^2 - p^2       from there
// so the most speed is at p = 247. Straight ahead that is only true up to 247 u/s; past it the push stands off to the
// side, the left and right one in turn, and the speed settles at 290 where friction takes what the push gives: the most
// a run may leave the start zone with, and what a good prestrafe reaches. Running straight stops at 260.
//
// Edge jump. Jumps on the last tick the ground carries you. Which one that is, the core says: it plays the tick, and is put
// back (withRestoredState).

import { withRestoredState, type Core, type PlayerState } from "../core";
import { bwDir } from "../styles";
import type { TickCmd } from "../timer";

const IN_JUMP = 1 << 1;
const IN_DUCK = 1 << 2;

/** What a ground tick leaves of the speed (sv_friction 4 at 100 ticks). */
const KEPT = 0.96;
/** The share along the push that gains the most: max speed 260 less one tick's 13. */
const SHARE = 247;
/** The push's length: any at or over 260 runs at full speed. */
const PUSH = 450;

/**
 * The push for the most ground speed towards the view, from velocity (vx, vy) before the tick. Null: running straight at
 * the view is best (slow, or the view is far enough to the side to be steering).
 */
export function groundPush(yaw: number, vx: number, vy: number): { forward: number; side: number } | null {
  const v = Math.sqrt(vx * vx + vy * vy);
  const kept = v * KEPT;
  if (!(kept > SHARE)) return null;
  const [cx, cy] = bwDir(yaw); // the view; its right is (cy, -cx)
  const ux = vx / v, uy = vy / v;
  const ahead = cx * ux + cy * uy;
  // cos of the best push's angle to the velocity. The view is that far off or further: push at the view.
  const a = SHARE / kept;
  if (ahead <= a) return null;
  // The velocity is left of the view: push right of it, and the other way round.
  const dir = cx * uy - cy * ux > 0 ? -1 : 1;
  const q = Math.sqrt(1 - a * a) * dir;
  const dx = a * ux - q * uy, dy = a * uy + q * ux;
  const f = dx * cx + dy * cy, r = dx * cy - dy * cx;
  // Whole numbers turn it a little. Past the best share the gain falls twenty times as fast as before it, so of a few
  // lengths: the one that comes closest from below.
  const right = cy * ux - cx * uy;
  let bf = 0, bs = 0, best = -Infinity;
  for (let len = PUSH; len > PUSH - 24; len--) {
    const F = Math.round(f * len), S = Math.round(r * len);
    const n = F * F + S * S;
    if (n > PUSH * PUSH) continue;
    const share = kept * ((F * ahead + S * right) / Math.sqrt(n));
    if (share <= SHARE && share > best) (best = share), (bf = F), (bs = S);
  }
  return bf ? { forward: bf, side: bs + 0 } : null; // (+ 0: no -0, which a recorded command can't hold)
}

/** Running on the ground with W alone: what the ground start speeds up. Crouching stays slow on purpose. */
export const runsStraight = (c: TickCmd, s: Pick<PlayerState, "grounded" | "onLadder">): boolean =>
  s.grounded && !s.onLadder && c.forward > 0 && c.side === 0 && !(c.buttons & (IN_JUMP | IN_DUCK));

/** Further than a tick can fall or run: a teleport took the player. */
const FAR = 64;

/**
 * Whether the ground ends under this tick's command: the player walks off with it. A push up, a teleport or a door
 * taking the floor away is not an edge.
 */
export function leavesGround(core: Core, cmd: TickCmd, s: PlayerState): boolean {
  return withRestoredState(core, () => {
    core.step(cmd.forward, cmd.side, cmd.yaw, cmd.pitch, cmd.buttons);
    const n = core.state();
    const dx = n.position[0] - s.position[0], dy = n.position[1] - s.position[1];
    return !n.grounded && !n.onLadder && n.velocity[2] <= 0 && dx * dx + dy * dy < FAR * FAR && Math.abs(n.position[2] - s.position[2]) < FAR;
  }) ?? false;
}
