// Timestamped input (Settings → Mouse & view → Timestamped input; replay header timedInput). DOM-free, unit-tested in
// apps/api/test/timed-input.test.ts.
//
// WHY. The browser hands mouse motion over once per frame (pointermove is rAF-aligned), and before this every tick the
// frame ran took the view as of that frame: at 144 Hz a tick's yaw came from up to 7 ms after its boundary, at 60 Hz two
// ticks shared one view (one turned twice, the next not at all). CS:S builds each usercmd from the mouse reports that
// arrived before it, and players run it at 300-1000 fps, so its per-tick yaw is close to the hand's. Gain is very
// sensitive to that error at speed (600 u/s: 1 ms of a 286°/s strafe turn is 0.3°, about 10% of that tick's gain), so
// web gain and SSJ read lower than CS:S for the same strafes, and lower the lower the frame rate.
//
// HOW. Every accepted mouse report keeps its own time (the coalesced reports' timestamps, the spike filter's verdict
// per report). The camera shows all motion at once, as before. Each command takes only the motion stamped at or before
// its tick's boundary minus the holdback (main.ts frame(): boundary = frame time - what's left in the accumulator), and
// the movement keys' presses and releases the same way, so a strafe switch lands on the tick it was made in. The tick
// schedule, the commands' format and the counted yaw grid are unchanged; only which tick a report counts in changes.
//
// HOLDBACK. A report reaches the page a little after its timestamp (the OS and the browser's input pipeline). One
// stamped just before a boundary can arrive after that tick ran: it then counts in the next tick, a one-tick error for
// that report. The holdback makes each tick wait that long in command time (the camera doesn't wait), adapted from the
// share of reports that arrive late: up while more than LATE_HIGH of them do, down slowly while hardly any do.
//
// CLOCKS (prod diagnostics 10-26..10-28). Chromium stamps events on the page clock, about 1-2 ms before they reach
// the page. 8% of Firefox runs had event times that aren't on it at all (input age up to 10^6 ms), and Safari's run
// ~24 ms behind. A time more than MAX_AGE_MS old (or in the future) counts as received now, never as late (after a
// freeze, see FREEZES, it can be true). If reports
// still arrive late at the largest holdback (STUCK_WINDOWS windows over GIVE_UP_SHARE), the stamps are no use here:
// the session goes back to arrival times, i.e. each command takes what had arrived, as before timed input (holdback 0).
//
// FREEZES. While the main thread is blocked nothing ticks and nothing arrives; then everything made meanwhile arrives at
// once, up to the freeze's length old. Counted as received now, the turn of a 400 ms freeze went into one command (426
// counts where a tick has 10) after 25 catch-up commands without any. The newest command's cutoff says how long the game
// stood still, so a stamp over MAX_AGE_MS old is believed when it is no older than that (stamp(), FREEZE_MAX_AGE_MS). A
// clock that is simply behind stays "received now": while the game runs, the newest cutoff is a frame ago, not 250 ms.
// main.ts catches up 250 ms at most, so input from before that is in the first catch-up command, with its time gone.

/** Movement direction bits (input.ts IN_FORWARD | IN_BACK | IN_MOVELEFT | IN_MOVERIGHT): timed like the mouse. */
export const TIMED_KEY_BITS = (1 << 3) | (1 << 4) | (1 << 9) | (1 << 10);
/**
 * TIMED PRESSES (v0.0.41; the switch). On: every other bound button (jump, duck, use, attack, the turn binds) is timed
 * like W/A/S/D, and a wheel notch is a pulse in the first command whose cutoff is at or after its stamp, for that one
 * command (addPulse). Before, those were read once per rendered frame and a notch went into the frame's first tick:
 * at 60 Hz a scroll jump could reach 60% of ticks, and in a long frame a press landed on the first catch-up tick.
 * Recordings made this way carry the replay header flag timedPresses (replay.ts FLAG_TIMED_PRESSES), which the
 * anticheat reads (apps/api/src/input-analysis.ts). Off: those inputs are frame-sampled as before and no flag is written.
 */
export const TIMED_PRESSES = true;
/**
 * Holdback at the start of a session (ms). 0: Chromium stamps reports about 1-2 ms before they reach the page, which
 * is well inside a tick, and 93% of prod runs end at 0 (11-28). A 2 ms start put 12-21% of the presses made in the
 * first seconds of every page load a tick late until it decayed; a machine whose reports really are late raises it
 * within one window (0.4 s of 1 kHz motion).
 */
export const HOLDBACK_START = 0;
export const HOLDBACK_MAX = 8;
/** Reports per adaptation window. */
const WINDOW = 400;
/** Late share over a window that raises the holdback, and the share under which LOWER_AFTER calm windows lower it. */
export const LATE_HIGH = 0.01;
const LATE_LOW = 0.001;
const LOWER_AFTER = 4;
const RAISE_MS = 0.5;
const LOWER_MS = 0.25;
/** A timestamp older than this (ms before it was received) is treated as received now: a clock that isn't the page's. */
export const MAX_AGE_MS = 250;
/** After a freeze a stamp up to this old is believed, if no command has run since it was made (see FREEZES). */
export const FREEZE_MAX_AGE_MS = 2000;
/**
 * ...or it was made at most this long before the newest command's cutoff: a report still on its way when that command
 * ran. Without it one such report, the first of the event a freeze hands over, would count as now and take the reports
 * after it along (input.ts keeps an event's reports in order). Well under MAX_AGE_MS, or a clock that far behind passes.
 */
export const FREEZE_GRACE_MS = 50;
/** Late share at HOLDBACK_MAX, over this many windows in a row, that gives timed input up for the session. */
export const GIVE_UP_SHARE = 0.05;
const STUCK_WINDOWS = 3;

interface Motion {
  t: number;
  /** Yaw counts and pitch degrees. */
  x: number;
  p: number;
  /** Motion event serial (several reports share one). */
  ev: number;
}
interface Edge {
  t: number;
  code: string;
  down: boolean;
}
interface Pulse {
  t: number;
  bits: number;
}

export interface Taken {
  /** Motion events (distinct) and reports this command took. */
  events: number;
  reports: number;
  /** Pulse bits (wheel notches) this command holds for itself alone. */
  pulse: number;
}

/**
 * Is event time `t` on the performance.now() clock it was received at (`now`)? Not when it is more than MAX_AGE_MS old,
 * in the future (by more than 1 ms), or not a time at all: another clock (see CLOCKS).
 */
export function plausibleStamp(t: number, now: number): boolean {
  return Number.isFinite(t) && t > 0 && t <= now + 1 && now - t <= MAX_AGE_MS;
}

/** Sorted insert from the back (reports arrive in order nearly always). */
function insert<T extends { t: number }>(q: T[], head: number, v: T): void {
  let i = q.length;
  while (i > head && q[i - 1].t > v.t) i--;
  if (i === q.length) q.push(v);
  else q.splice(i, 0, v);
}

export class TimedInput {
  /** Current holdback (ms). */
  holdbackMs = HOLDBACK_START;
  /** Motion received but not yet in a command: what the camera shows beyond the last command (counts / degrees). */
  pendingX = 0;
  pendingP = 0;
  /** Movement-key codes held as of the last command, in press order (null binds keep the newest). */
  readonly keys = new Set<string>();
  /**
   * Codes pressed and released again before the last command's cutoff: a tap shorter than a tick. They hold that one
   * command, as CS:S's "impulse down" does (a kbutton pressed since the last usercmd counts for it even if it is up
   * again); before, both edges applied at once and the press never reached a command. By latest press (`order` places
   * them among `keys`).
   */
  readonly taps: string[] = [];
  /**
   * Every code the last command holds (`keys` and `taps`) in the order of its latest press, for null binds' "newest
   * wins": the keys held since before the command, then the ones pressed within it. A tap pressed before a key that is
   * still held is older than that key.
   */
  readonly order: string[] = [];
  /** Codes with a press applied since the last command, by latest press (taps are the ones not held at its cutoff). */
  private readonly pressedSinceTake: string[] = [];
  /** Diagnostics: reports received and how many arrived after their tick had run, since the session began. */
  reports = 0;
  late = 0;
  /** Diagnostics: pulses (wheel notches) received, and how many were stamped at or before a command that already ran. */
  pulseCount = 0;
  latePulses = 0;
  /** Diagnostics: key and button presses received, and how many were stamped at or before a command that already ran. */
  pressCount = 0;
  latePresses = 0;
  private motion: Motion[] = [];
  private head = 0;
  private edges: Edge[] = [];
  private edgeHead = 0;
  private pulses: Pulse[] = [];
  private pulseHead = 0;
  /** The newest command cutoff (a report stamped at or before it is late). */
  private cut = -Infinity;
  private winSeen = 0;
  private winLate = 0;
  private calm = 0;

  /** The browser's event times are no use (see CLOCKS): every report counts as received now. */
  unreliable = false;
  private stuck = 0;

  /** `t` as a usable report time on the performance.now() clock it was received at (`now`). */
  stamp(t: number, now: number): number {
    if (this.unreliable) return now;
    return plausibleStamp(t, now) || this.frozenSince(t, now) ? Math.min(t, now) : now;
  }

  /** Was `t`, too old for plausibleStamp, made while the game stood still (see FREEZES)? Not before the first command. */
  private frozenSince(t: number, now: number): boolean {
    return this.cut > -Infinity && t > this.cut - FREEZE_GRACE_MS && t <= now && now - t <= FREEZE_MAX_AGE_MS;
  }

  get pending(): number {
    return this.motion.length - this.head;
  }

  /** One accepted mouse report: `x` yaw counts, `p` pitch degrees, `ev` its motion event. */
  addMotion(t: number, x: number, p: number, ev: number): void {
    const late = t <= this.cut;
    this.reports++;
    if (late) this.late++;
    this.winSeen++;
    if (late) this.winLate++;
    if (this.winSeen >= WINDOW) this.adapt();
    insert(this.motion, this.head, { t, x, p, ev });
    this.pendingX += x;
    this.pendingP += p;
  }

  /**
   * A movement key went down / up at `t`. A key's edges keep the order they arrived in: after a stall over MAX_AGE_MS a
   * press can be stamped "now" while its release keeps its own, earlier time, which would sort the release first and
   * leave the key stuck down.
   */
  addEdge(t: number, code: string, down: boolean): void {
    if (down) {
      this.pressCount++;
      if (t <= this.cut) this.latePresses++;
    }
    t = Math.max(t, this.lastEdge.get(code) ?? -Infinity);
    this.lastEdge.set(code, t);
    insert(this.edges, this.edgeHead, { t, code, down });
  }
  /** The newest edge time per key code (addEdge). */
  private readonly lastEdge = new Map<string, number>();

  /**
   * A one-command press made at `t` (a wheel notch: Source presses and releases the bound key at once, and the button
   * counts for the next usercmd only). Notches in the same command merge into one press, as they do in CS:S. A notch
   * stamped at or before a command that already ran goes into the next one, like a late report.
   */
  addPulse(t: number, bits: number): void {
    if (!bits) return;
    this.pulseCount++;
    if (t <= this.cut) this.latePulses++;
    insert(this.pulses, this.pulseHead, { t, bits });
  }

  /** Pulses not yet in a command, as bits (timed presses turned off: they go into the next command). */
  pendingPulse(): number {
    let b = 0;
    for (let i = this.pulseHead; i < this.pulses.length; i++) b |= this.pulses[i].bits;
    return b;
  }

  /**
   * Once per WINDOW reports. Given up (unreliable): the holdback is 0 from that window on and never raised again, so each
   * command takes what had arrived by its boundary, as before timed input (at 8 ms every input landed 8 ms late until
   * the holdback had decayed, minutes later).
   */
  private adapt(): void {
    const share = this.winLate / this.winSeen;
    this.winSeen = this.winLate = 0;
    if (this.unreliable) return;
    if (this.holdbackMs >= HOLDBACK_MAX && share > GIVE_UP_SHARE) {
      if (++this.stuck >= STUCK_WINDOWS) {
        this.unreliable = true;
        this.holdbackMs = 0;
        return;
      }
    } else this.stuck = 0;
    if (share > LATE_HIGH) {
      this.holdbackMs = Math.min(HOLDBACK_MAX, this.holdbackMs + RAISE_MS);
      this.calm = 0;
    } else if (share < LATE_LOW) {
      if (++this.calm >= LOWER_AFTER) {
        this.holdbackMs = Math.max(0, this.holdbackMs - LOWER_MS);
        this.calm = 0;
      }
    } else this.calm = 0;
  }

  /**
   * The command for the tick whose boundary is `at` (performance.now() clock): applies the motion and key edges stamped
   * at or before `at - holdbackMs` (`onMotion` per report). `at` undefined (a scripted / debug tick): everything.
   */
  take(at: number | undefined, onMotion: (x: number, p: number) => void): Taken {
    const cut = at === undefined ? Infinity : at - this.holdbackMs;
    if (at !== undefined && cut > this.cut) this.cut = cut;
    let reports = 0;
    let events = 0;
    let lastEv = -1;
    const q = this.motion;
    while (this.head < q.length && q[this.head].t <= cut) {
      const m = q[this.head++];
      this.pendingX -= m.x;
      this.pendingP -= m.p;
      onMotion(m.x, m.p);
      reports++;
      if (m.ev !== lastEv) {
        events++;
        lastEv = m.ev;
      }
    }
    if (this.head === q.length) {
      q.length = this.head = 0;
      this.pendingX = this.pendingP = 0; // no float drift once nothing is pending
    } else if (this.head > 1024) {
      q.splice(0, this.head);
      this.head = 0;
    }
    const e = this.edges;
    while (this.edgeHead < e.length && e[this.edgeHead].t <= cut) this.applyEdge(e[this.edgeHead++]);
    if (this.edgeHead === e.length) e.length = this.edgeHead = 0;
    this.takeTaps();
    let pulse = 0;
    const ps = this.pulses;
    while (this.pulseHead < ps.length && ps[this.pulseHead].t <= cut) pulse |= ps[this.pulseHead++].bits;
    if (this.pulseHead === ps.length) ps.length = this.pulseHead = 0;
    return { events, reports, pulse };
  }

  /** A press moves the key to the newest, in `keys` and in the presses since the last command. */
  private applyEdge(k: Edge): void {
    this.keys.delete(k.code);
    if (!k.down) return;
    this.keys.add(k.code);
    const i = this.pressedSinceTake.indexOf(k.code);
    if (i >= 0) this.pressedSinceTake.splice(i, 1);
    this.pressedSinceTake.push(k.code);
  }

  /** This command's taps (keys pressed since the last command that are already up again) and its press order. */
  private takeTaps(): void {
    this.taps.length = this.order.length = 0;
    for (const code of this.keys) if (!this.pressedSinceTake.includes(code)) this.order.push(code);
    for (const code of this.pressedSinceTake) {
      if (!this.keys.has(code)) this.taps.push(code);
      this.order.push(code);
    }
    this.pressedSinceTake.length = 0;
  }

  /**
   * A frame in which the simulation is stopped (paused, a menu, loading, a countdown, the replay viewer): nothing
   * ticks, so the key edges apply now (the held keys follow) and the presses made meanwhile are dropped, with the
   * pending pulses. A key tapped or a notch scrolled while stopped never reaches the first command after it, as on the
   * desktop client (native InputTimeline::begin_frame).
   */
  idle(): void {
    for (; this.edgeHead < this.edges.length; this.edgeHead++) this.applyEdge(this.edges[this.edgeHead]);
    this.edges.length = this.edgeHead = 0;
    this.taps.length = this.order.length = this.pressedSinceTake.length = 0;
    this.clearPulses();
  }

  /** Everything pending into the next command now (`onMotion` per report): a sensitivity change, a release. */
  flushMotion(onMotion: (x: number, p: number) => void): Taken {
    let events = 0;
    let lastEv = -1;
    for (let i = this.head; i < this.motion.length; i++) {
      onMotion(this.motion[i].x, this.motion[i].p);
      if (this.motion[i].ev !== lastEv) {
        events++;
        lastEv = this.motion[i].ev;
      }
    }
    const reports = this.motion.length - this.head;
    this.motion.length = this.head = 0;
    this.pendingX = this.pendingP = 0;
    return { events, reports, pulse: 0 };
  }

  /** The view's yaw was set (spawn, restart, raw set): pending yaw motion is forgotten (pitch stays). */
  dropYaw(): void {
    for (let i = this.head; i < this.motion.length; i++) this.motion[i].x = 0;
    this.pendingX = 0;
  }

  /** The view's pitch was set: pending pitch motion is forgotten. */
  dropPitch(): void {
    for (let i = this.head; i < this.motion.length; i++) this.motion[i].p = 0;
    this.pendingP = 0;
  }

  /** Keys released (blur, unlock, rebinding): no held keys and no pending edges. Pending pulses stay (clearPulses). */
  releaseKeys(): void {
    this.keys.clear();
    this.taps.length = this.order.length = this.pressedSinceTake.length = 0;
    this.edges.length = this.edgeHead = 0;
  }

  /** Pending pulses dropped (blur, unlock: as a frame-sampled wheel notch was). */
  clearPulses(): void {
    this.pulses.length = this.pulseHead = 0;
  }

  /** Back to the start (turned on / off): the holdback keeps what it learned. */
  reset(): void {
    this.motion.length = this.head = 0;
    this.pendingX = this.pendingP = 0;
    this.releaseKeys();
    this.clearPulses();
    this.cut = -Infinity;
  }
}
