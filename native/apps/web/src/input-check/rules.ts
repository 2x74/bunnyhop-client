// Input check verdicts (Settings → Mouse & view → Input check): what a short capture of the player's mouse, keys and
// wheel says about their input, in plain words. DOM-free, so every rule is unit-tested with made-up stats
// (apps/web/test/input-check.test.ts); the capture that fills CheckStats is source.ts / browser-source.ts.
//
// Each verdict is a statement, a state and, when it isn't fine, what it means in play and what to do. The thresholds
// are the game's own constants where it has one, else measurements from the 0.0.45 input-path audit (audit2/
// input-path.md: a simulator over the real Input / TimedInput / FrameLoop, 989 production runs, headless Chromium
// 153). Each one says where it comes from. There is no score: a player with one problem should see that problem.

import { HOLDBACK_MAX, LATE_HIGH, GIVE_UP_SHARE } from "../timed-input";
import { RECENTRE_FRAC, POLL_RATES } from "../mouse-filter";

/** input.ts RAW_MAX_HZ / RAW_RETRIES, repeated so this module stays free of the DOM-bound input.ts. */
export const RAW_MAX_HZ = 2500;
export const RAW_RETRIES = 3;

export type StepId = "circles" | "flicks" | "keys" | "wheel";
/** done: enough samples; short: it timed out with too few; skipped: the player skipped it. */
export type StepResult = "done" | "short" | "skipped";

/** Everything a capture measured, as plain numbers. Missing data is 0 / false / "none", never undefined. */
export interface CheckStats {
  steps: Record<StepId, StepResult>;
  /** Milliseconds of mouse movement captured. */
  motionMs: number;
  /** Motion events and the mouse reports in them. */
  events: number;
  reports: number;
  /** Polling rate over the whole capture (InputStats.pollHz: reports over the time they cover; 0 = unreadable). */
  pollHz: number;
  /** The same per half second of movement (RunPollRate's windows). */
  pollWindows: number[];
  /** The browser gave each report separately (coalesced reports or raw updates), not one sum per frame. */
  perReport: boolean;

  /** How the pointer lock was obtained, and whether raw was asked for (Settings → Raw input). */
  lock: "raw" | "os" | "none";
  rawAsked: boolean;
  /** Why the browser refused raw ("" = it didn't). */
  rawError: string;
  /** This browser really turns raw on when asked (input.ts rawHonoured). */
  rawHonoured: boolean;
  /** Pointer lock requests the browser refused during the check. */
  lockRefusals: number;

  source: "pointermove" | "mousemove" | "pointerrawupdate" | "none";
  /** Exceed monitor FPS (graphics.uncapped): the game asks for raw updates. */
  rawUpdates: boolean;
  /** The browser has pointerrawupdate. */
  rawAvailable: boolean;
  /** Raw updates went back to pointermove for the session (more than RAW_MAX_HZ a second). */
  rawTripped: boolean;
  /** Raw stalls in the last lock. */
  rawStalls: number;

  /** Events looked at for their timestamps, and how many weren't on the page clock (timed-input.ts plausibleStamp). */
  stampEvents: number;
  offClock: number;
  /** Key presses: how long after their own timestamp the page received them (ms, median; -1 = none measured). */
  keyAgeP50: number;

  /** Settings → Timestamped input. */
  timed: boolean;
  /** Timed input gave up on this browser's timestamps (timed-input.ts unreliable). */
  timedOff: boolean;
  /** The check's holdback when it ended (ms). */
  holdbackMs: number;
  lateReports: number;
  presses: number;
  latePresses: number;

  /** Settings → Spike filter. */
  filter: boolean;
  /** Reports the spike filter dropped, the largest (counts), and how many of them were re-centre-sized. */
  spikes: number;
  maxSpike: number;
  warpSpikes: number;
  /** Motion events discarded right after a lock, and the locks taken. */
  discards: number;
  locks: number;
  /** The window's width (CSS px = movement units). */
  viewW: number;

  /** Wheel notches the game took, their delivery delay (ms) and how many reached a tick after their own. */
  notches: number;
  wheelAgeP50: number;
  wheelAgeMax: number;
  pulses: number;
  latePulses: number;

  /** Exceed monitor FPS, Low-latency canvas, the FPS limit (0 = none) and the display's refresh rate (measured, Hz). */
  uncapped: boolean;
  lowLatency: boolean;
  fpsLimit: number;
  refreshHz: number;

  /** Times opposite movement keys (A + D, W + S) were held together, and Settings → Null binds. */
  opposite: number;
  nullBinds: boolean;
  /** The window lost focus during the capture, and how many times keys were held when it did. */
  focusLosses: number;
  heldOnFocusLoss: number;
  /** Gamepads connected (not part of the check). */
  gamepads: number;

  /** This page load while playing (the game's own input stats); reports 0 when nothing was played yet. */
  session: { reports: number; lateShare: number; holdbackMs: number; timedOff: boolean; pulses: number; pulseLateShare: number; wheelAgeP50: number };
}

export type VerdictState = "fine" | "note" | "problem";
/** A setting a verdict's button changes. */
export type FixId = "rawInput" | "spikeFilterOff" | "timedInput" | "uncappedOff" | "nullBinds";

export interface Verdict {
  id: string;
  /** What it's about, a word or two ("Report rate"). */
  topic: string;
  state: VerdictState;
  /** The plain statement. */
  text: string;
  /** For anything not fine: what it means in play and what to do. */
  advice?: string;
  fix?: FixId;
  /** The check didn't measure it (a skipped step, a browser that doesn't say). */
  unmeasured?: boolean;
}

export const STATE_LABEL: Record<VerdictState, string> = { fine: "Fine", note: "Worth knowing", problem: "Problem" };
export const FIX_LABEL: Record<FixId, string> = {
  rawInput: "Turn on Raw input",
  spikeFilterOff: "Turn off Spike filter",
  timedInput: "Turn on Timestamped input",
  uncappedOff: "Turn off Exceed monitor FPS",
  nullBinds: "Turn on Null binds",
};

// ---- thresholds (each with its source)

/**
 * A mouse under this is a 125 Hz one (POLL_RATES' lowest common rate is 125, the next 250). The USB poll wait alone is
 * 1/(2 × rate) on average: 4 ms at 125 Hz against 0.5 ms at 1000 Hz (audit §2d), and a 10 ms tick gets one or two
 * reports.
 */
export const SLOW_POLL_HZ = 200;
/** A half-second window is "at" a rate within this share of it (mouse-filter.ts RunPollRate's 15 %). */
export const POLL_TOLERANCE = 0.15;
/** RunPollRate counts a rate once 3 windows land on it: fewer windows can't say whether the rate is steady. */
export const POLL_MIN_WINDOWS = 3;
/** Steady: most windows (over half) at the mouse's rate. Slow movement reads low, so the circles step moves fast. */
export const POLL_STEADY_SHARE = 0.5;
/**
 * Off-clock events, as a share of those looked at, that mean the browser uses another clock. Firefox sessions with the
 * problem had every event off the page clock (timed-input.ts CLOCKS: input age up to 10^6 ms); a stray stamp after a
 * stall over MAX_AGE_MS is one event in thousands.
 */
export const OFF_CLOCK_SHARE = 0.5;
/**
 * Key presses reach a Chromium page 0.1-0.2 ms after their timestamp (audit §1b, measured). Over HOLDBACK_MAX the game
 * can't wait that long for input stamped just before a tick: it lands a tick late, or timed input gives up.
 */
export const KEY_AGE_LATE_MS = HOLDBACK_MAX;
/** Late share up to LATE_HIGH (1 %) is what the holdback tolerates without rising (timed-input.ts adapt). */
export const LATE_FINE = LATE_HIGH;
/** Over GIVE_UP_SHARE (5 %) at the largest holdback, timed input gives up (timed-input.ts adapt). */
export const LATE_PROBLEM = GIVE_UP_SHARE;
/**
 * Holdback a healthy setup sits at: 0 in 93 % of production runs, p90 0.5 ms with Exceed monitor FPS (audit §0). Each
 * ms of holdback delays keys and the wheel by as much: at 1-2 ms, 12-21 % of presses landed a tick late (audit §3.2).
 */
export const HOLDBACK_FINE_MS = 0.5;
/** Dropped reports a healthy mouse gives the filter: 0-15 in 1.1 billion counts of real motion (mouse-filter.ts). */
export const REAL_SPIKES_PROBLEM = 2;
/**
 * Wheel notches a tick late: 0 on display-synced frames and 11-13 % with Exceed monitor FPS when the wheel reaches
 * the page promptly (input2 lane simulator: 0.889 own tick); with a 17 ms delivery delay, 74-100 % (audit §2a).
 */
export const WHEEL_LATE_FINE = 0.15;
export const WHEEL_LATE_PROBLEM = 0.5;
/**
 * A wheel delivery delay over one tick (10 ms) puts a notch made just before a tick into the next. Headless Chromium
 * delivers wheel events 25-27 ms after their timestamp where keys take 0.1 ms (audit §1c); the real figure varies.
 */
export const WHEEL_AGE_LATE_MS = 10;
/** Notches needed before the late share means anything (the wheel step asks for 12). */
export const WHEEL_MIN_NOTCHES = 6;
/** Keys: presses needed before their late share or timestamp age means anything (the keys step asks for 8). */
export const MIN_PRESSES = 6;
/**
 * A display at or under this refresh rate: at 60 Hz the view shows a movement about 34 ms after it (model), against
 * about 14 ms at 144 Hz (audit §2a, rAF rows). Ticks still take the input on time.
 */
export const SLOW_DISPLAY_HZ = 75;

const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 1000) / 10}%` : "0%");
const ms = (v: number) => `${Math.round(v * 10) / 10} ms`;

/** The common rate (POLL_RATES) the windows point at, as RunPollRate.hz() decides it; 0 when none. */
export function pollRateOf(windows: readonly number[]): number {
  const bins = POLL_RATES.map((r) => windows.filter((hz) => Math.abs(hz - r) <= r * POLL_TOLERANCE).length);
  for (let k = POLL_RATES.length - 1; k >= 0; k--) if (bins[k]! >= POLL_MIN_WINDOWS && bins[k]! >= windows.length * 0.1) return POLL_RATES[k]!;
  return 0;
}

function pollVerdict(s: CheckStats): Verdict {
  const topic = "Report rate";
  if (s.steps.circles === "skipped" && s.steps.flicks === "skipped") return { id: "poll", topic, state: "fine", text: "Not measured: the mouse steps were skipped.", unmeasured: true };
  // One movement per frame with no reports inside: the "rate" would be the frame rate.
  if (!s.perReport) {
    return {
      id: "poll", topic, state: "note", unmeasured: true,
      text: "This browser doesn't say how often your mouse reports.",
      advice: "It hands the game one movement per frame with no reports inside, so the rate can't be read here. Chrome, Edge, Firefox and Safari 18.2 or later do give them.",
    };
  }
  if (s.pollWindows.length < POLL_MIN_WINDOWS) return { id: "poll", topic, state: "fine", text: "Not measured: not enough mouse movement.", unmeasured: true };
  // A common rate (RunPollRate), else the median when most windows agree on it (a mouse at an unusual rate).
  const mid = [...s.pollWindows].sort((a, b) => a - b)[Math.floor(s.pollWindows.length / 2)]!;
  const near = (r: number) => s.pollWindows.filter((hz) => Math.abs(hz - r) <= r * POLL_TOLERANCE).length;
  const rate = pollRateOf(s.pollWindows) || (near(mid) / s.pollWindows.length > POLL_STEADY_SHARE ? mid : 0);
  if (!rate) {
    return {
      id: "poll", topic, state: "note",
      text: `Your mouse's report rate kept changing (${Math.min(...s.pollWindows)}-${Math.max(...s.pollWindows)} Hz).`,
      advice: "A wireless mouse saving power, a busy USB hub or a mouse moved slowly does this. Run the check again moving faster; if it stays uneven, try another USB port or the cable.",
    };
  }
  const at = near(rate);
  const steady = at / s.pollWindows.length > POLL_STEADY_SHARE;
  if (rate < SLOW_POLL_HZ) {
    return {
      id: "poll", topic, state: "note",
      text: `Your mouse reports ${rate} times a second.`,
      advice: "Each report waits for the next poll, 4 ms on average at 125 Hz against 0.5 ms at 1000 Hz, and a tick gets one or two reports. If your mouse has software, set its polling rate to 1000 Hz.",
    };
  }
  if (!steady) {
    return {
      id: "poll", topic, state: "note",
      text: `Your mouse reports up to ${rate} times a second, but only ${at} of ${s.pollWindows.length} half-seconds were at that rate.`,
      advice: "A wireless mouse saving power or a busy USB hub does this. Moving slowly reads low too: run the check again moving faster; if it stays uneven, try another USB port or the cable.",
    };
  }
  return { id: "poll", topic, state: "fine", text: `Your mouse reports ${rate} times a second, steadily.` };
}

function lockVerdict(s: CheckStats): Verdict {
  const topic = "Raw input";
  if (s.lock === "none") {
    return {
      id: "lock", topic, state: "problem", unmeasured: true,
      text: s.lockRefusals ? "The browser refused to capture the mouse." : "The mouse was never captured.",
      advice: "Click Continue to try again. After you leave a capture with Esc, Chrome waits about a second before it allows another.",
    };
  }
  if (s.lock === "raw") return { id: "lock", topic, state: "fine", text: "Raw input is on: your system's pointer speed and acceleration don't touch your aim." };
  if (!s.rawAsked) {
    return {
      id: "lock", topic, state: "problem", fix: "rawInput",
      text: "Raw input is off, so your system's pointer speed and acceleration apply to your aim.",
      advice: "With acceleration on (Windows: Enhance pointer precision), the same hand movement turns you further when it is faster. Turn Raw input on.",
    };
  }
  // Asked for raw and got the OS's motion: the browser can't (Chromium on Linux: NotSupportedError) or ignores it.
  const why = s.rawError === "NotSupportedError" ? "This browser can't give the game raw input" : !s.rawHonoured ? "This browser ignores the request for raw input" : `The browser turned raw input down (${s.rawError || "no reason given"})`;
  return {
    id: "lock", topic, state: "note",
    text: `${why}, so your system's pointer speed and acceleration apply.`,
    advice: "Turn off pointer acceleration in your system's mouse settings (Windows: Enhance pointer precision) and keep the pointer speed at its middle step. Chrome and Edge on Windows and macOS give raw input.",
  };
}

function sourceVerdict(s: CheckStats): Verdict {
  const topic = "Motion events";
  if (s.source === "none") return { id: "source", topic, state: "fine", text: "Not measured: no mouse movement.", unmeasured: true };
  if (s.source === "pointerrawupdate") return { id: "source", topic, state: "fine", text: "Each mouse report reaches the game as it arrives (raw updates, for Exceed monitor FPS)." };
  if (s.rawUpdates && s.rawTripped) {
    return {
      id: "source", topic, state: "note",
      text: `Exceed monitor FPS asks for every mouse report, but more than ${RAW_MAX_HZ} a second arrived, so the game takes them once per display frame for this page load.`,
      advice: "The frames drawn between display refreshes then get no new mouse movement. See Frame pacing.",
    };
  }
  if (s.rawUpdates && s.rawStalls > RAW_RETRIES) {
    return {
      id: "source", topic, state: "note",
      text: `The browser's per-report mouse updates stopped ${s.rawStalls} times, so the game went back to once-per-frame movement for this capture.`,
      advice: "No movement is lost; frames drawn between display refreshes get no new movement. Clicking back into the game tries raw updates again.",
    };
  }
  if (s.rawUpdates && !s.rawAvailable) {
    return {
      id: "source", topic, state: "note",
      text: "Exceed monitor FPS is on, but this browser only hands the mouse over once per display frame.",
      advice: "Frames drawn between display refreshes get no new movement, so Exceed monitor FPS can't make aiming smoother here.",
    };
  }
  if (!s.perReport) {
    return {
      id: "source", topic, state: "note",
      text: "The browser hands the game one movement per frame, without the reports inside it.",
      advice: "The game can only time the whole frame's movement, not each report, so ticks between frames share it. Chrome, Edge, Firefox and Safari 18.2 or later give the reports.",
    };
  }
  if (s.source === "mousemove") return { id: "source", topic, state: "fine", text: "Mouse movement arrives as mouse events, once per frame, each report timed by the game." };
  return { id: "source", topic, state: "fine", text: "Mouse movement arrives once per display frame with every report inside, each timed by the game." };
}

function clockVerdict(s: CheckStats): Verdict {
  const topic = "Timestamps";
  if (s.timedOff) {
    return {
      id: "clock", topic, state: "note",
      text: "This browser's input timestamps are no use to the game, so it times input by when it arrives.",
      advice: "Ticks take what had arrived when they ran, as before timed input: within one frame of where you made it. Chrome, Edge and the desktop app stamp input on time.",
    };
  }
  if (s.stampEvents && s.offClock / s.stampEvents > OFF_CLOCK_SHARE) {
    return {
      id: "clock", topic, state: "note",
      text: `This browser stamps input on another clock (${pct(s.offClock, s.stampEvents)} of events), so the game times it by when it arrives.`,
      advice: "Ticks take what had arrived when they ran: within one frame of where you made it. Firefox does this in some sessions; restarting it, or Chrome, Edge or the desktop app, stamps input on time.",
    };
  }
  if (s.keyAgeP50 > KEY_AGE_LATE_MS) {
    return {
      id: "clock", topic, state: "note",
      text: `Key presses reach the game ${ms(s.keyAgeP50)} after you make them (Chrome: under 1 ms).`,
      advice: "That is longer than the game waits for late input, so presses made just before a tick count in the next one. Safari does this; Chrome, Edge and the desktop app don't.",
    };
  }
  if (s.keyAgeP50 < 0) return { id: "clock", topic, state: "fine", text: "Input timestamps are on the game's clock (keys not measured)." };
  return { id: "clock", topic, state: "fine", text: `Input timestamps are on the game's clock; keys arrive ${ms(s.keyAgeP50)} after you press them.` };
}

function lateVerdict(s: CheckStats): Verdict {
  const topic = "Late input";
  if (!s.timed) {
    return {
      id: "late", topic, state: "note", fix: "timedInput",
      text: "Timestamped input is off: each tick takes your input as of the frame that runs it.",
      advice: "Strafe gain and !ssj then read lower than CS:S for the same strafes, the more so the lower your frame rate. Turn Timestamped input on.",
    };
  }
  if (s.timedOff) return { id: "late", topic, state: "fine", text: "Not measured: the game times input by arrival on this browser (see Timestamps).", unmeasured: true };
  if (!s.reports && !s.presses) return { id: "late", topic, state: "fine", text: "Not measured: no mouse movement or key presses.", unmeasured: true };
  const motion = s.reports ? s.lateReports / s.reports : 0;
  const keys = s.presses >= MIN_PRESSES ? s.latePresses / s.presses : 0;
  const worst = Math.max(motion, keys);
  const keyPart = s.presses ? `${pct(s.latePresses, s.presses)} of key presses` : "no key presses";
  const text = `${pct(s.lateReports, s.reports)} of mouse reports and ${keyPart} reached a tick after the one they were made in.`;
  if (!s.lateReports && !s.latePresses) return { id: "late", topic, state: "fine", text: "Every mouse report and key press reached the tick it was made in." };
  if (worst <= LATE_FINE) return { id: "late", topic, state: "fine", text };
  return {
    id: "late", topic, state: worst > LATE_PROBLEM ? "problem" : "note",
    text,
    advice: s.uncapped
      ? "With Exceed monitor FPS, ticks run between display refreshes, before the browser has handed over what came in. Turn it off to have each tick wait for the display frame's input."
      : "Your browser hands input over later than it stamps it. The game waits a little to catch it (see Holdback); a busy computer or another browser makes it worse.",
    fix: s.uncapped ? "uncappedOff" : undefined,
  };
}

function holdbackVerdict(s: CheckStats): Verdict {
  const topic = "Holdback";
  if (!s.timed || s.timedOff) return { id: "holdback", topic, state: "fine", text: "No holdback: ticks take input as it arrives.", unmeasured: !s.timed };
  // While playing counts more than a few seconds of the check: the holdback adapts over minutes of play.
  const h = s.session.reports > s.reports ? s.session.holdbackMs : s.holdbackMs;
  if (h <= HOLDBACK_FINE_MS) return { id: "holdback", topic, state: "fine", text: h ? `Ticks wait ${ms(h)} for late input.` : "Ticks wait for no late input (holdback 0 ms)." };
  return {
    id: "holdback", topic, state: h >= HOLDBACK_MAX ? "problem" : "note",
    text: `Ticks wait ${ms(h)} for input that reaches the game late${h >= HOLDBACK_MAX ? ", the most they will" : ""}.`,
    advice: `Keys, buttons and the wheel count ${ms(h)} later than you press them, so a press made that close before a tick lands in the next one. It goes down by itself once input arrives on time.`,
  };
}

function filterVerdict(s: CheckStats): Verdict {
  const topic = "Spike filter";
  const extra = s.discards > s.locks ? ` ${s.discards - s.locks} more movements right after clicking in were set aside (the browser's own jumps happen then); hold the mouse still as you click in.` : "";
  if (!s.filter) return { id: "filter", topic, state: "fine", text: `The spike filter is off: no movement is thrown away.` };
  const real = s.spikes - s.warpSpikes;
  if (real >= 1) {
    return {
      id: "filter", topic, state: real >= REAL_SPIKES_PROBLEM ? "problem" : "note", fix: "spikeFilterOff",
      text: `The spike filter dropped ${real} mouse report${real === 1 ? "" : "s"} that could have been real movement (largest ${Math.round(s.maxSpike)} counts).`,
      advice: `Real flicks almost never trip it, so a very high DPI or an unusual mouse may be. If your aim ever skips, turn the filter off and check again.${extra}`,
    };
  }
  if (s.warpSpikes) {
    return {
      id: "filter", topic, state: "note",
      text: `The spike filter dropped ${s.warpSpikes} jump${s.warpSpikes === 1 ? "" : "s"} about a third of the window wide: the browser re-centring the hidden cursor, not your hand.`,
      advice: `That is what the filter is for (Chrome and Edge on Windows do this now and then). Raw input on makes it rarer.${extra}`,
    };
  }
  return { id: "filter", topic, state: extra ? "note" : "fine", text: "No mouse movement was thrown away.", advice: extra.trim() || undefined };
}

function wheelVerdict(s: CheckStats): Verdict {
  const topic = "Scroll wheel";
  if (s.notches < WHEEL_MIN_NOTCHES) return { id: "wheel", topic, state: "fine", text: s.steps.wheel === "skipped" ? "Not measured: the wheel step was skipped." : "Not measured: too few scroll notches.", unmeasured: true };
  const delay = s.wheelAgeP50 > 0 ? ` and reach the game ${ms(s.wheelAgeP50)} after you scroll` : "";
  const slowBrowser = "Your browser hands the wheel over late, so a scroll jump comes a tick (10 ms) after you made it. The game can't change this; the desktop client reads the wheel itself.";
  if (!s.timed || s.pulses === 0) {
    // Not timed: nothing counts late notches, but a delivery over a tick puts a notch made just before one in the next.
    if (s.wheelAgeP50 <= WHEEL_AGE_LATE_MS) return { id: "wheel", topic, state: "fine", text: `Scroll notches register${delay}.` };
    return { id: "wheel", topic, state: "note", text: `Scroll notches register${delay}.`, advice: slowBrowser };
  }
  const late = s.latePulses / s.pulses;
  if (late <= WHEEL_LATE_FINE) return { id: "wheel", topic, state: "fine", text: `Scroll notches land on their own tick${delay}.` };
  // Prompt delivery but late notches: Exceed monitor FPS's ticks between refreshes (the input2 lane's 11 %).
  const frames = s.uncapped && s.wheelAgeP50 <= WHEEL_AGE_LATE_MS;
  return {
    id: "wheel", topic, state: late > WHEEL_LATE_PROBLEM ? "problem" : "note", fix: frames ? "uncappedOff" : undefined,
    text: `${pct(s.latePulses, s.pulses)} of scroll notches landed a tick after you made them${delay}.`,
    advice: frames ? "With Exceed monitor FPS, ticks between display refreshes run before the browser hands the wheel over. A scroll jump then comes a tick (10 ms) after you made it." : slowBrowser,
  };
}

function pacingVerdict(s: CheckStats): Verdict {
  const topic = "Frame pacing";
  const shown = s.refreshHz ? `${s.refreshHz} Hz` : "unknown";
  if (s.uncapped && s.pollHz > RAW_MAX_HZ) {
    return {
      id: "pacing", topic, state: "problem", fix: "uncappedOff",
      text: `Exceed monitor FPS is on with a mouse reporting ${pollRateOf(s.pollWindows) || Math.round(s.pollHz)} times a second.`,
      advice: `Over ${RAW_MAX_HZ} reports a second the game takes the mouse once per display frame, while ticks run between frames: most keys land a tick late and the game waits up to 6 ms for the mouse. Turn Exceed monitor FPS off, or set the mouse to 2000 Hz or lower.`,
    };
  }
  const mode = s.uncapped ? `Exceed monitor FPS${s.fpsLimit ? ` (limit ${s.fpsLimit})` : ""} on a ${shown} display` : `frames synced to your ${shown} display`;
  if (s.refreshHz && s.refreshHz <= SLOW_DISPLAY_HZ && !s.uncapped) {
    // Information, not a finding: nothing is wrong with the player's setup and there is no setting to change.
    return {
      id: "pacing", topic, state: "fine",
      text: `The game draws ${mode}.`,
      advice: "At 60 Hz the screen shows a movement about twice as late as at 144 Hz. Ticks still take your input on time; a faster display shows it sooner.",
    };
  }
  return { id: "pacing", topic, state: "fine", text: `The game draws ${mode}.` };
}

function keysVerdict(s: CheckStats): Verdict {
  const topic = "Keys";
  if (s.heldOnFocusLoss) {
    return {
      id: "keys", topic, state: "note",
      text: `The window lost focus ${s.focusLosses} time${s.focusLosses === 1 ? "" : "s"} with keys held; the game let go of them.`,
      advice: "Browsers can lose a key's release while another window has focus, so the game releases every key then. Press them again after coming back. Notifications and overlays that take focus cause this.",
    };
  }
  if (s.opposite && !s.nullBinds) {
    return {
      id: "keys", topic, state: "note", fix: "nullBinds",
      text: `You held opposite movement keys together ${s.opposite} time${s.opposite === 1 ? "" : "s"}; with both held you stop moving that way, as in CS:S.`,
      advice: "If that wasn't on purpose, Null binds makes the key pressed last win (any style but Legit Scroll).",
    };
  }
  if (s.steps.keys === "skipped" && !s.presses) return { id: "keys", topic, state: "fine", text: "Not measured: the keys step was skipped.", unmeasured: true };
  return { id: "keys", topic, state: "fine", text: "Every key press and release arrived." };
}

/** The verdicts, in reading order: the mouse, timing, discards, the wheel, frames, keys. */
export function verdicts(s: CheckStats): Verdict[] {
  return [pollVerdict(s), lockVerdict(s), sourceVerdict(s), clockVerdict(s), lateVerdict(s), holdbackVerdict(s), filterVerdict(s), wheelVerdict(s), pacingVerdict(s), keysVerdict(s)];
}

/** Is a report run of `m` counts re-centre-sized in a window `viewW` wide (mouse-filter.ts RECENTRE_FRAC)? */
export const warpSized = (m: number, viewW: number): boolean => viewW > 0 && m >= RECENTRE_FRAC * viewW;

/** The browser and its version, from the user agent (Edge and Opera before Chrome, which they also name). */
export function browserLabel(ua: string): string {
  const pick = (re: RegExp, name: string) => {
    const m = re.exec(ua);
    return m ? `${name} ${m[1]}` : null;
  };
  return pick(/\bEdg\/(\d+)/, "Edge") ?? pick(/\bOPR\/(\d+)/, "Opera") ?? pick(/\bFirefox\/(\d+)/, "Firefox") ?? pick(/\b(?:Headless)?Chrome\/(\d+)/, "Chrome") ?? pick(/\bVersion\/(\d+(?:\.\d+)?).*Safari\//, "Safari") ?? "unknown browser";
}

export function platformLabel(ua: string): string {
  if (/Windows/.test(ua)) return "Windows";
  if (/Mac OS X|Macintosh/.test(ua)) return "macOS";
  if (/Android/.test(ua)) return "Android";
  if (/CrOS/.test(ua)) return "ChromeOS";
  if (/Linux/.test(ua)) return "Linux";
  return "unknown OS";
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const share = (n: number, of: number) => (of ? `${r1((n / of) * 100)}% (${n}/${of})` : "–");

/**
 * The copied report: a compact block staff can read in a bug report or a feedback thread. `env` is the source's lines
 * (browser, GPU, display, settings); `at` the time it was made.
 */
export function reportText(s: CheckStats, list: readonly Verdict[], env: readonly string[], at: Date): string {
  const steps = (Object.keys(s.steps) as StepId[]).map((k) => `${k} ${s.steps[k]}`).join(" · ");
  const windows = s.pollWindows.length ? `${Math.min(...s.pollWindows)}-${Math.max(...s.pollWindows)} Hz over ${s.pollWindows.length} windows` : "no windows";
  const lines = [
    `bunnyhop input check · ${at.toISOString().slice(0, 16).replace("T", " ")} UTC`,
    ...env,
    `steps: ${steps} · movement ${r1(s.motionMs / 1000)} s`,
    `lock: ${s.lock}${s.rawError ? ` (raw refused: ${s.rawError})` : ""} · locks ${s.locks}${s.lockRefusals ? ` · refused ${s.lockRefusals}` : ""} · source ${s.source}${s.perReport ? " per report" : " per frame"} · raw updates ${s.rawUpdates ? "asked" : "off"}${s.rawTripped ? " tripped" : ""}${s.rawStalls ? ` · stalls ${s.rawStalls}` : ""}`,
    `mouse: ${pollRateOf(s.pollWindows) || "?"} Hz (median ${s.pollHz}; ${windows}) · ${s.events} events · ${s.reports} reports`,
    `clock: off-clock ${share(s.offClock, s.stampEvents)} · key age p50 ${s.keyAgeP50 < 0 ? "–" : `${s.keyAgeP50} ms`}`,
    `timed: ${s.timed ? (s.timedOff ? "gave up (arrival times)" : "on") : "off"} · holdback ${s.holdbackMs} ms · late reports ${share(s.lateReports, s.reports)} · late presses ${share(s.latePresses, s.presses)}`,
    `filter: ${s.filter ? "on" : "off"} · spikes ${s.spikes} (warp-sized ${s.warpSpikes}, max ${Math.round(s.maxSpike)}) · post-lock ${s.discards} · window ${s.viewW} px`,
    `wheel: ${s.notches} notches · age p50 ${s.wheelAgeP50} max ${s.wheelAgeMax} ms · late ${share(s.latePulses, s.pulses)}`,
    `display: ${s.refreshHz || "?"} Hz measured`,
    `keys: opposite held ${s.opposite} · focus lost ${s.focusLosses} (keys held ${s.heldOnFocusLoss}) · gamepads ${s.gamepads}`,
    `playing this page load: ${s.session.reports ? `holdback ${s.session.holdbackMs} ms · late ${r1(s.session.lateShare * 100)}% of ${s.session.reports} reports${s.session.timedOff ? " · timed gave up" : ""} · wheel age p50 ${s.session.wheelAgeP50} ms · wheel late ${r1(s.session.pulseLateShare * 100)}% of ${s.session.pulses}` : "not played yet"}`,
    "results:",
    ...list.map((v) => `  ${v.state === "fine" ? "ok     " : v.state === "note" ? "note   " : "PROBLEM"} ${v.topic}: ${v.text}`),
  ];
  return lines.join("\n");
}
