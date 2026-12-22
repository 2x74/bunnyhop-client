// The input check's measurements on the website (and the desktop app, which is the same browser engine): a second
// instance of the game's own Input (input.ts) on an element of the check's, so the numbers are those of the real
// pointer lock, motion source, spike filter and timed input with the player's settings, while the game's own input,
// ticks and recording are untouched. The game's Input ignores everything while it doesn't hold the lock, and main.ts
// runs no ticks then. The check drives its instance with the game's tick schedule (runTicks, 10 ms ticks) on its own
// requestAnimationFrame loop and builds commands nobody uses, so lateness is counted exactly as in play.

import { Input, rawHonoured, type InputSettings } from "../input";
import { InputStats, EV_SPIKE } from "../mouse-filter";
import { plausibleStamp } from "../timed-input";
import { runTicks } from "../practice-mode/timescale";
import { summary } from "../input-debug";
import { gpuLatency } from "../gpu-latency";
import { prefs, type Prefs } from "../ui/settings";
import { gpuInfo } from "../gpu-info";
import { nativeClient } from "../client-bridge";
import { touchOnly } from "../platform/touch";
import { VERSION } from "../version";
import { browserLabel, platformLabel, warpSized, type CheckStats, type StepId } from "./rules";
import { FLICK_COUNTS, type CheckProgress, type InputCheckSource, type ReleaseReason } from "./source";
import { setInputCheckHoldsLock } from "./active";

/** A simulation tick (ms): the game's tick interval (0.01 s). */
const TICK_MS = 10;
/** Half-second windows for the report rate, as RunPollRate measures a run's. */
const POLL_WINDOW_MS = 500;
/** A frame gap longer than this isn't counted as time the mouse moved (a hitch or a pause). */
const MAX_MOTION_FRAME_MS = 50;
const MOVES = ["forward", "back", "left", "right"] as const;
type Move = (typeof MOVES)[number];
const OPPOSITE: Record<Move, Move> = { forward: "back", back: "forward", left: "right", right: "left" };

/** One Input and one lock target for every check on this page: Input's listeners stay for the page's life. */
let probe: Input | null = null;
let target: HTMLCanvasElement | null = null;

function probeInput(): { input: Input; canvas: HTMLCanvasElement } {
  if (!probe || !target) {
    target = document.createElement("canvas");
    target.className = "ic-lock";
    target.width = target.height = 1;
    target.setAttribute("aria-hidden", "true");
    probe = new Input(target);
  }
  return { input: probe, canvas: target };
}

const median = (v: readonly number[]) => {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};

export class BrowserInputCheck implements InputCheckSource {
  readonly stage: HTMLElement;
  onRelease: ((why: ReleaseReason) => void) | null = null;
  onProgress: ((p: CheckProgress) => void) | null = null;
  onSkip: (() => void) | null = null;
  private readonly input: Input;
  private readonly canvas: HTMLCanvasElement;
  private step: StepId | null = null;
  private captured = false;
  private releasing = false;
  private raf = 0;
  private last = 0;
  private acc = 0;
  private lastEmit = 0;
  private lastWindow = 0;
  private movedSinceFrame = false;
  /** Counts at reset() (TimedInput keeps counting for the page's life). */
  private base = { reports: 0, late: 0, pulses: 0, latePulses: 0, presses: 0, latePresses: 0 };
  private p: CheckProgress = BrowserInputCheck.empty();
  private windows: number[] = [];
  private run = 0;
  private perReport = false;
  private stampEvents = 0;
  private offClock = 0;
  private keyAges: number[] = [];
  private held = new Map<string, Move>();
  private opposite = 0;
  private focusLosses = 0;
  private heldOnFocusLoss = 0;
  private locks = 0;
  private lockRefusals = 0;
  /** How the last lock was obtained (the Input's lockMode reads "none" once released). */
  private lockMode: "raw" | "os" | "none" = "none";
  private readonly off: (() => void)[] = [];

  constructor(private readonly game: Input | null = null) {
    const { input, canvas } = probeInput();
    this.input = input;
    this.canvas = canvas;
    this.stage = canvas;
    // After the probe's own listeners (registered when it was made): they see each event first.
    this.listen(document, "pointerlockchange", () => this.lockChanged());
    this.listen(document, "pointermove", (e) => this.motion(e as PointerEvent, "pointermove"), { passive: true });
    if ("onpointerrawupdate" in window) this.listen(document, "pointerrawupdate", (e) => this.motion(e as PointerEvent, "pointerrawupdate"), { passive: true });
    this.listen(document, "mousemove", (e) => this.motion(e as PointerEvent, "mousemove"), { passive: true });
    this.listen(document, "keydown", (e) => this.key(e as KeyboardEvent, true));
    this.listen(document, "keyup", (e) => this.key(e as KeyboardEvent, false));
    this.listen(document, "wheel", (e) => this.wheel(e as WheelEvent), { passive: true });
    this.listen(window, "blur", () => this.focusLost());
    this.listen(document, "visibilitychange", () => document.visibilityState !== "visible" && this.focusLost());
  }

  private static empty(): CheckProgress {
    return { captured: false, motionMs: 0, pollWindows: 0, pollHz: 0, reversals: 0, taps: { forward: 0, back: 0, left: 0, right: 0 }, notches: 0 };
  }

  private listen(t: EventTarget, type: string, f: (e: Event) => void, o?: AddEventListenerOptions): void {
    t.addEventListener(type, f, o);
    this.off.push(() => t.removeEventListener(type, f, o));
  }

  unavailable(): string | null {
    if (touchOnly()) return "The input check needs a mouse and keyboard. This device only has touch.";
    if (typeof HTMLElement.prototype.requestPointerLock !== "function") return "This browser can't capture the mouse, which the check needs.";
    return null;
  }

  /** The player's input settings on the check's Input, as the game applies them (main.ts prefs.watch). */
  private configure(p: Prefs): void {
    const inp = this.input;
    inp.rawInput = p.rawInput;
    inp.filter.enabled = p.spikeFilter;
    inp.timed = p.timedInput;
    inp.rawUpdates = p.graphics.uncapped;
    inp.collectReports = true;
    const s: InputSettings = { sensitivity: p.sensitivity, m_yaw: p.mYaw, m_pitch: p.mPitch, verticalSensitivityEnabled: p.verticalSensitivityEnabled, verticalSensitivity: p.verticalSensitivity };
    inp.settings = s;
    // Only what the check asks for: the movement keys, and the wheel on jump (whatever it does in your binds) so every
    // notch is a timed pulse. Nothing else fires.
    inp.updateBinds({ forward: p.binds.forward, back: p.binds.back, left: p.binds.left, right: p.binds.right, jump: ["MouseWheel"] });
  }

  reset(): void {
    this.configure(prefs.get());
    const t = this.input.timedStats;
    const k = this.input.pressStats;
    this.base = { reports: t.reports, late: t.late, pulses: t.pulses, latePulses: t.latePulses, presses: k.presses, latePresses: k.late };
    this.input.filter.stats.reset();
    this.p = BrowserInputCheck.empty();
    this.windows = [];
    this.run = 0;
    this.perReport = false;
    this.stampEvents = this.offClock = 0;
    this.keyAges = [];
    this.held.clear();
    this.opposite = this.focusLosses = this.heldOnFocusLoss = this.locks = this.lockRefusals = 0;
    this.lockMode = "none";
  }

  setStep(step: StepId | null): void {
    this.step = step;
  }

  async capture(): Promise<string | null> {
    if (this.captured) return null;
    setInputCheckHoldsLock(true);
    const ok = await this.input.lock();
    if (!ok) {
      this.lockRefusals++;
      setInputCheckHoldsLock(false);
      const why = this.input.rawError;
      return why === "SecurityError" || !why
        ? "The browser didn't let the check capture the mouse. Click Continue again; after Esc, Chrome waits about a second before it allows it."
        : `The browser didn't let the check capture the mouse (${why}). Click Continue to try again.`;
    }
    this.lockMode = this.input.lockMode;
    return null;
  }

  release(): void {
    if (document.pointerLockElement !== this.canvas) return;
    this.releasing = true;
    document.exitPointerLock();
  }

  private lockChanged(): void {
    const mine = document.pointerLockElement === this.canvas;
    if (mine && !this.captured) {
      this.captured = true;
      this.locks++;
      this.last = performance.now();
      this.acc = 0;
      this.lastWindow = this.last;
      this.input.filter.stats.skipFrame(this.last);
      this.raf = requestAnimationFrame((t) => this.frame(t));
      this.emit(true);
      return;
    }
    if (mine || !this.captured) return;
    this.captured = false;
    cancelAnimationFrame(this.raf);
    this.held.clear();
    const asked = this.releasing;
    this.releasing = false;
    // The other pointer lock listeners have seen this change: from here a lock change is the game's again.
    setTimeout(() => setInputCheckHoldsLock(false));
    this.emit(true);
    if (!asked) this.onRelease?.(document.hasFocus() && document.visibilityState === "visible" ? "esc" : "focus");
  }

  private frame(now: number): void {
    if (!this.captured) return;
    this.raf = requestAnimationFrame((t) => this.frame(t));
    const elapsed = now - this.last;
    this.last = now;
    // Commands nobody uses, at the boundaries the game would give them: the late counts are the game's.
    this.acc = runTicks(this.acc, elapsed, now, 1, TICK_MS, (at) => void this.input.sample({ at }));
    const st = this.input.filter.stats;
    st.frame(now, performance.now(), true);
    if (this.movedSinceFrame) this.p.motionMs += Math.min(MAX_MOTION_FRAME_MS, elapsed);
    this.movedSinceFrame = false;
    const mouseStep = this.step === "circles" || this.step === "flicks";
    if (now - this.lastWindow >= POLL_WINDOW_MS) {
      this.lastWindow = now;
      const hz = st.pollHz(performance.now(), POLL_WINDOW_MS);
      if (hz && mouseStep) this.windows.push(hz);
      this.p.pollWindows = this.windows.length;
      this.p.pollHz = median(this.windows);
    }
    if (now - this.lastEmit >= 100) this.emit();
  }

  private emit(force = false): void {
    this.lastEmit = performance.now();
    this.p.captured = this.captured;
    if (force || this.captured) this.onProgress?.(this.progress());
  }

  progress(): CheckProgress {
    return { ...this.p, taps: { ...this.p.taps } };
  }

  /** Every motion event while captured: timestamps, reports, and the flicks step's direction changes. */
  private motion(e: PointerEvent, type: "pointermove" | "mousemove" | "pointerrawupdate"): void {
    if (!this.captured || this.input.motionEvent !== type) return;
    if (type !== "mousemove" && e.pointerType !== "mouse") return;
    const dx = e.movementX || 0;
    if (!(dx || e.movementY)) return;
    this.movedSinceFrame = true;
    this.stampEvents++;
    if (!plausibleStamp(e.timeStamp, performance.now())) this.offClock++;
    if (type === "pointerrawupdate") this.perReport = true;
    else if (type === "pointermove" && !this.perReport && typeof e.getCoalescedEvents === "function" && e.getCoalescedEvents().length > 1) this.perReport = true;
    if (!dx) return;
    if (this.run && Math.sign(dx) !== Math.sign(this.run)) {
      if (Math.abs(this.run) >= FLICK_COUNTS && this.step === "flicks") this.p.reversals++;
      this.run = 0;
    }
    this.run += dx;
  }

  private key(e: KeyboardEvent, down: boolean): void {
    if (!this.captured) return;
    if (down && e.code === "Enter") {
      e.preventDefault();
      if (!e.repeat) this.onSkip?.();
      return;
    }
    // Esc reaching a locked page (keyboard lock; some browsers deliver it): pause, as the browser's own Esc does.
    if (down && e.code === "Escape") {
      e.preventDefault();
      if (!e.repeat) document.exitPointerLock();
      return;
    }
    // While captured the keys are the check's: the menus behind it don't see them (the game's Input ignores them).
    e.stopPropagation();
    if (e.repeat) return;
    const move = MOVES.find((m) => prefs.get().binds[m]?.includes(e.code));
    if (down) {
      const now = performance.now();
      if (plausibleStamp(e.timeStamp, now)) this.keyAges.push(now - e.timeStamp);
      else this.offClock++;
      this.stampEvents++;
      if (!move) return;
      if ([...this.held.values()].includes(OPPOSITE[move])) this.opposite++;
      this.held.set(e.code, move);
      return;
    }
    if (!move || !this.held.has(e.code)) return;
    this.held.delete(e.code);
    if (this.step === "keys") this.p.taps[move]++;
  }

  private wheel(e: WheelEvent): void {
    if (!this.captured) return;
    const delta = e.deltaY !== 0 ? e.deltaY : e.shiftKey ? e.deltaX : 0;
    if (delta) this.p.notches++;
  }

  private focusLost(): void {
    if (!this.captured && !this.held.size) return;
    this.focusLosses++;
    if (this.held.size) this.heldOnFocusLoss++;
    this.held.clear();
  }

  stats(steps: CheckStats["steps"]): CheckStats {
    const inp = this.input;
    const st = inp.filter.stats;
    const t = inp.timedStats;
    const k = inp.pressStats;
    const raw = inp.rawSource;
    const p = prefs.get();
    let warp = 0;
    for (let i = 0; i < InputStats.EVENTS; i++) if (st.evFlag[i] === EV_SPIKE && warpSized(st.evRaw[i]!, innerWidth)) warp++;
    const wheelAges = Array.from(st.whAge).filter((a) => a >= 0);
    const frame = InputStats.pct(st.frDur, 0.5);
    const s = this.game ? summary(this.game) : null;
    const pads = typeof navigator.getGamepads === "function" ? [...navigator.getGamepads()].filter(Boolean).length : 0;
    return {
      steps,
      motionMs: Math.round(this.p.motionMs),
      events: st.events,
      reports: st.samples,
      pollHz: median(this.windows),
      pollWindows: [...this.windows],
      perReport: this.perReport,
      lock: this.lockMode,
      rawAsked: p.rawInput,
      rawError: inp.rawError,
      rawHonoured: rawHonoured(),
      lockRefusals: this.lockRefusals,
      source: inp.motionEvent,
      rawUpdates: raw.asked,
      rawAvailable: raw.available,
      rawTripped: raw.tripped,
      rawStalls: raw.stalls,
      stampEvents: this.stampEvents,
      offClock: this.offClock,
      keyAgeP50: this.keyAges.length ? Math.round(median(this.keyAges) * 100) / 100 : -1,
      timed: inp.timed,
      timedOff: t.unreliable,
      holdbackMs: t.holdbackMs,
      lateReports: t.late - this.base.late,
      presses: k.presses - this.base.presses,
      latePresses: k.late - this.base.latePresses,
      filter: inp.filter.enabled,
      spikes: st.spikes,
      maxSpike: st.maxSpike,
      warpSpikes: warp,
      discards: st.discards,
      locks: this.locks,
      viewW: innerWidth,
      notches: this.p.notches,
      wheelAgeP50: Math.round(median(wheelAges) * 10) / 10,
      wheelAgeMax: Math.round((wheelAges.length ? Math.max(...wheelAges) : 0) * 10) / 10,
      pulses: t.pulses - this.base.pulses,
      latePulses: t.latePulses - this.base.latePulses,
      uncapped: p.graphics.uncapped,
      lowLatency: p.graphics.lowLatency,
      fpsLimit: p.graphics.fpsLimit,
      refreshHz: frame > 0 ? Math.round(1000 / frame) : 0,
      opposite: this.opposite,
      nullBinds: p.nullBinds,
      focusLosses: this.focusLosses,
      heldOnFocusLoss: this.heldOnFocusLoss,
      gamepads: pads,
      session: {
        reports: this.game?.timedStats.reports ?? 0,
        lateShare: s?.lateShare ?? 0,
        holdbackMs: s?.holdbackMs ?? 0,
        timedOff: s?.timedOff ?? false,
        pulses: s?.pulses ?? 0,
        pulseLateShare: s?.pulseLateShare ?? 0,
        wheelAgeP50: s?.wheelAgeP50 ?? 0,
      },
    };
  }

  environment(): string[] {
    const ua = navigator.userAgent;
    const p = prefs.get();
    const g = p.graphics;
    const gpu = gpuInfo(true);
    const lag = gpuLatency.summary();
    const on = (v: boolean) => (v ? "on" : "off");
    return [
      `game: v${VERSION}${nativeClient() ? " (desktop app)" : ""}`,
      `browser: ${browserLabel(ua)} · ${platformLabel(ua)}`,
      `ua: ${ua}`,
      `gpu: ${gpu ? `${gpu.renderer} (${gpu.vendor})` : "unknown"}`,
      `screen: ${screen.width}x${screen.height} · window ${innerWidth}x${innerHeight} · pixel ratio ${Math.round(devicePixelRatio * 100) / 100}`,
      `mouse: sensitivity ${p.sensitivity} · m_yaw ${p.mYaw} · ${p.dpi} DPI${p.dpiConfirmed ? "" : " (not set)"} · raw input ${on(p.rawInput)} · spike filter ${on(p.spikeFilter)} · timestamped input ${on(p.timedInput)}`,
      `frames: Exceed monitor FPS ${on(g.uncapped)} · FPS limit ${g.fpsLimit || "none"} · low-latency canvas ${on(g.lowLatency)}`,
      ...(lag ? [`gpu delay: ${lag.gpuP50} ms · p95 ${lag.gpuP95} · max ${lag.gpuMax} · first minute ${lag.gpuFirst}`] : []),
      `keys: null binds ${on(p.nullBinds)} · release W on jump ${on(p.wRelease)}`,
    ];
  }

  dispose(): void {
    this.release();
    this.captured = false;
    cancelAnimationFrame(this.raf);
    for (const f of this.off) f();
    this.off.length = 0;
    this.onRelease = this.onProgress = this.onSkip = null;
    if (document.pointerLockElement !== this.canvas) setInputCheckHoldsLock(false);
  }
}
