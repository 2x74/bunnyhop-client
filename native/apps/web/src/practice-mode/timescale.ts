// Timescale (!timescale, !ts, and Timescale in the pause menu's This map tab): slow motion for working out a route, only in
// practice mode. Rooms allow it since 0.0.46 (hena's ask): the others see you move slowly at your real pace (the room
// clock stretch, net/slow-clock.ts) with a "practice · 0.5x" tag, never while spectating or racing. Only the frame loop's time accumulator is scaled (main.ts): the sim, the recording, the timer, SSJ and
// the HUD stay tick-based, and the timer shows game time. Mouse turn keeps its real-time rate, so each slowed tick
// carries more of it, as with CS:S host_timescale. Sounds fire on tick events and space out by themselves; no pitch
// shift. 0.1 to 1: above 1 isn't offered.
//
// A run can't keep a scale: frame() answers the style's own speed (styles.ts styleSpeed) the moment practice mode is off
// or anything else blocks it, and forgets the choice; a tick at another scale also makes the attempt practice
// (attempt.ts ticked).
//
// Slow-Mo (0.1.2) is the one style whose own speed isn't 1: every run of it goes at 0.5, no faster and no slower. The
// number is always the real speed, never a share of the style's: in practice there, !timescale 1 is full speed and 0.5 is
// how its runs go. What's shown: hud/practice-line.ts. DOM-free (test/practice-timescale.test.ts, slowmo-style.test.ts).

import { registerChatCommand } from "../chat-commands";

export const TIMESCALE_MIN = 0.1;
/** The pause menu's buttons (menu.ts timescaleGroup). */
export const TIMESCALE_STEPS = [1, 0.75, 0.5, 0.25] as const;

export interface TimescaleContext {
  practiceMode: boolean;
  /** Spectating in a room: you have no body to slow. */
  spectating: boolean;
  /** In a !race duel or a room race, from its countdown until it's over (net/race.ts racing). */
  racing: boolean;
  tutorial: boolean;
  gauntlet: boolean;
  segmented: boolean;
  experiment: boolean;
  /** The style's own speed (styles.ts styleSpeed; 1 when absent). */
  speed?: number;
}

/** Why the timescale can't be used now, or null. */
export function timescaleBlocked(c: TimescaleContext): string | null {
  if (c.spectating) return "No timescale while spectating.";
  if (c.racing) return "No timescale during a race.";
  if (c.tutorial) return "Timescale isn't available in the tutorial.";
  if (c.gauntlet) return "No timescale during a gauntlet.";
  if (c.experiment) return "Timescale is off while the input experiment runs.";
  if (c.segmented) return "Timescale isn't available in Segmented.";
  if (!c.practiceMode) return "Timescale only works in practice mode. Type !practice first.";
  return null;
}

/** "0.5x", "0.25x", "1x". */
export const timescaleLabel = (scale: number) => `${Math.round(scale * 100) / 100}x`;

/** A typed value: 0.1 to 1, "0.5", ".5", "50%" or "0.5x"; null when it isn't one. */
export function parseTimescale(arg: string): number | null {
  const m = /^(\d*\.?\d+)\s*(%|x)?$/i.exec(arg.trim());
  if (!m) return null;
  const v = m[2] === "%" ? Number(m[1]) / 100 : Number(m[1]);
  if (!Number.isFinite(v) || v < TIMESCALE_MIN - 1e-9 || v > 1 + 1e-9) return null;
  return Math.round(v * 100) / 100;
}

export class Timescale {
  /** Chosen in practice; null: the style's own speed. */
  private chosen: number | null = null;
  private own = 1;

  /** The speed now: the one chosen in practice, else the style's own. */
  get value(): number {
    return this.chosen ?? this.own;
  }

  /** The scale this frame runs at: the chosen one while it's allowed; otherwise the style's own, and the choice is forgotten. */
  frame(c: TimescaleContext): number {
    this.own = c.speed ?? 1;
    if (timescaleBlocked(c)) this.chosen = null;
    return this.value;
  }

  /** Sets the scale. The reply line, or the reason it can't. */
  set(scale: number, c: TimescaleContext): string {
    const blocked = timescaleBlocked(c);
    if (blocked) return blocked;
    this.own = c.speed ?? 1;
    this.chosen = scale === this.own ? null : scale;
    if (scale !== this.own) return `Timescale ${timescaleLabel(scale)}. It goes back to ${timescaleLabel(this.own)} when you leave practice.`;
    return this.own === 1 ? "Timescale back to normal." : `Timescale back to ${timescaleLabel(this.own)}, the speed of this style.`;
  }
}

/**
 * One frame's ticks. `acc`: the game milliseconds not yet ticked; `elapsed`: real milliseconds since the last frame
 * (250 at most count, so a stall doesn't run a burst). Each tick's boundary `at` is where it fell on the real clock,
 * for timed input (timed-input.ts take): with the scale, a tick of game time spans tickMs / scale of real time.
 * Returns what's left in the accumulator. At scale 1 this is exactly the loop as it ran before the timescale.
 */
export function runTicks(acc: number, elapsed: number, now: number, scale: number, tickMs: number, tick: (at: number) => void): number {
  acc += Math.min(elapsed, 250) * scale;
  const from = now - elapsed;
  while (acc >= tickMs) {
    // (After a change of scale the leftover was gathered at the old one: never before the last frame.)
    tick(Math.max(from, now - (acc - tickMs) / scale));
    acc -= tickMs;
  }
  return acc;
}

/**
 * !timescale [0.1-1] (alias !ts): practice mode only, also in rooms; where it's blocked it answers why not. In the TAS
 * style it sets that style's speed instead (`tas`, tas/tools.ts: the run still counts there).
 */
export function registerTimescaleCommand(t: Timescale, context: () => TimescaleContext, tas: () => { readonly speed: number; setSpeed(v: number): void } | null = () => null): () => void {
  return registerChatCommand({
    name: "timescale", aliases: ["ts"], args: "[0.1-1]", help: "slow motion in practice",
    about: "slows the game down in practice mode, from 0.1 to 1. The timer shows game time. It goes back when you leave practice. In a room the others see you slowed, with the speed on your practice tag. Not while spectating or in a race.",
    group: "practice", panelOnly: true, where: "both",
    run: (ctx, arg) => {
      const own = tas();
      if (own) {
        const v = arg.trim() ? parseTimescale(arg) : own.speed;
        if (v === null) return ctx.reply("Use !timescale 0.1 to 1, like !timescale 0.5");
        own.setSpeed(v);
        return ctx.reply(`Speed ${timescaleLabel(own.speed)}.`);
      }
      if (!arg.trim()) {
        const blocked = timescaleBlocked(context());
        return ctx.reply(blocked ?? `Timescale ${timescaleLabel(t.value)}. ${t.value === 1 ? "Type !timescale 0.5 to slow down." : "Type !timescale 1 for normal speed."}`);
      }
      const v = parseTimescale(arg);
      ctx.reply(v === null ? "Use !timescale 0.1 to 1, like !timescale 0.5" : t.set(v, context()));
    },
  });
}
