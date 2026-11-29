// Settings → Mouse & view → Input check (also the console's `inputcheck`): a short guided capture of the player's real
// mouse, keys and wheel, then a plain verdict per part of the input path and what to change (rules.ts), and a report to
// copy into a bug report. Four steps, each ending by itself once it has enough samples (or after STEP_LIMIT_MS of
// capture), each skippable with Enter; Esc or the window losing focus pauses. The dialog shell and buttons are the
// game's own (account.css dialog.acct-dialog, .btn).

import { h } from "../ui/dom";
import { icon } from "../ui/icons";
import { keyLabel, prefs } from "../ui/settings";
import type { Input } from "../input";
import { BrowserInputCheck } from "./browser-source";
import { refuseOverPlay } from "../live-play";
import { registeredSource, type CheckProgress, type InputCheckSource, type ReleaseReason } from "./source";
import { FIX_LABEL, reportText, STATE_LABEL, verdicts, type FixId, type StepId, type StepResult, type Verdict } from "./rules";
import "../ui/account.css";
import "./input-check.css";

/** A step ends as "short" after this much captured time without enough samples. */
const STEP_LIMIT_MS = 20_000;

interface Step {
  id: StepId;
  title: string;
  /** What to do, with the player's own keys. */
  doing: () => string;
  /** 0..1 */
  done: (p: CheckProgress) => number;
}

const firstKey = (a: "forward" | "back" | "left" | "right") => {
  const code = prefs.get().binds[a]?.[0];
  return code ? keyLabel(code) : "?";
};

const STEPS: Step[] = [
  {
    id: "circles", title: "Move the mouse in circles",
    doing: () => "Big, quick circles, the way you would turn in a strafe.",
    // Eight half-second windows of readable reports, or four seconds of movement where the browser gives none.
    done: (p) => Math.min(1, Math.max(p.pollWindows / 8, p.motionMs / 4000)),
  },
  {
    id: "flicks", title: "Flick left and right",
    doing: () => "Fast flicks from side to side, as far as you like.",
    done: (p) => Math.min(1, p.reversals / 8),
  },
  {
    id: "keys", title: "Tap your movement keys",
    doing: () => `Tap ${firstKey("forward")}, ${firstKey("left")}, ${firstKey("back")} and ${firstKey("right")}, twice each or more.`,
    done: (p) => (Math.min(2, p.taps.forward) + Math.min(2, p.taps.back) + Math.min(2, p.taps.left) + Math.min(2, p.taps.right)) / 8,
  },
  {
    id: "wheel", title: "Scroll the wheel",
    doing: () => "One notch at a time, up or down, about twelve notches.",
    done: (p) => Math.min(1, p.notches / 12),
  },
];

const FIXES: Record<FixId, () => void> = {
  rawInput: () => prefs.update((p) => (p.rawInput = true)),
  spikeFilterOff: () => prefs.update((p) => (p.spikeFilter = false)),
  timedInput: () => prefs.update((p) => (p.timedInput = true)),
  uncappedOff: () => prefs.update((p) => (p.graphics.uncapped = false)),
  nullBinds: () => prefs.update((p) => (p.nullBinds = true)),
};

let gameInput: Input | null = null;
let current: CheckScreen | null = null;

/** main.ts: the game's Input, for the report's "while playing" numbers. */
export function initInputCheck(input: Input): void {
  gameInput = input;
}

/** Opens the input check (Settings, the console). Returns why it can't, or null. */
export function openInputCheck(): string | null {
  // Never over live play (a bind, an alias, the console over the chat's free cursor): its keys would reach the game.
  const live = refuseOverPlay("The input check");
  if (live) return live;
  if (current?.isOpen) return null;
  // A dialog's close event comes a task after close(): finish the last check now (its source shares the lock target).
  current?.closed();
  const src = registeredSource() ?? new BrowserInputCheck(gameInput);
  const why = src.unavailable();
  new CheckScreen(src, why).show();
  return why;
}

class CheckScreen {
  private readonly d: HTMLDialogElement;
  private readonly body: HTMLElement;
  private readonly results: Record<StepId, StepResult> = { circles: "skipped", flicks: "skipped", keys: "skipped", wheel: "skipped" };
  private index = -1;
  /** Captured time spent on the current step (ms), and when the capture last resumed. */
  private stepMs = 0;
  private since = 0;
  private bar: HTMLElement | null = null;
  private live: HTMLElement | null = null;
  private releasedAt = -Infinity;

  constructor(private readonly src: InputCheckSource, private readonly why: string | null) {
    this.d = h("dialog.acct-dialog.ic-dialog", { "aria-label": "Input check" }) as HTMLDialogElement;
    this.body = h("div.acct-body.ic-body", { "aria-live": "polite" });
    this.d.append(
      h("header.acct-head", null, h("h2", null, "Input check"), h("button.acct-close", { type: "button", "aria-label": "Close", onclick: () => this.d.close() }, icon("close"))),
      this.body,
      src.stage,
    );
    // Esc while captured is the browser's: it releases the mouse (the check pauses). The same press must not also close
    // the dialog; a later Esc does.
    this.d.addEventListener("cancel", (e) => {
      if (document.pointerLockElement === this.src.stage || performance.now() - this.releasedAt < 500) e.preventDefault();
    });
    this.d.addEventListener("close", () => this.closed());
    src.onProgress = (p) => this.progress(p);
    src.onRelease = (r) => this.released(r);
    src.onSkip = () => this.finishStep("skipped");
  }

  get isOpen(): boolean {
    return this.d.open;
  }

  show(): void {
    current = this;
    document.body.append(this.d);
    this.d.showModal();
    this.intro();
  }

  private done = false;

  /** The dialog closed (Close, Esc, the console opening another): the capture ends for good. Runs once. */
  closed(): void {
    if (this.done) return;
    this.done = true;
    this.src.dispose();
    this.d.remove();
    if (current === this) current = null;
  }

  private actions(...buttons: (HTMLElement | null)[]): HTMLElement {
    return h("div.acct-actions.ic-actions", null, ...buttons);
  }

  private btn(label: string, onclick: () => void, primary = false): HTMLButtonElement {
    return h(`button.btn${primary ? ".primary" : ""}`, { type: "button", onclick }, label) as HTMLButtonElement;
  }

  private intro(): void {
    if (this.why) {
      this.body.replaceChildren(h("p.ic-text", null, this.why), this.actions(this.btn("Close", () => this.d.close())));
      return;
    }
    const pads = typeof navigator.getGamepads === "function" && [...navigator.getGamepads()].some(Boolean);
    const start = this.btn("Start", () => void this.start(), true);
    const parts: HTMLElement[] = [
      h("p.ic-text", null, "About half a minute of moving the mouse, tapping keys and scrolling. Then it says whether your input reaches the game as it should, and what to change if it doesn't. Nothing here is played or recorded."),
      h("ol.ic-steps", null, ...STEPS.map((s) => h("li", null, s.title))),
      h("p.ic-small", null, "The mouse is captured while it runs. Enter skips a step, Esc pauses."),
    ];
    if (pads) parts.push(h("p.ic-small", null, "A gamepad is connected. The check covers mouse and keyboard only."));
    parts.push(this.actions(start, this.btn("Close", () => this.d.close())));
    this.body.replaceChildren(...parts);
    start.focus();
  }

  private async start(): Promise<void> {
    this.src.reset();
    for (const s of STEPS) this.results[s.id] = "skipped";
    this.index = 0;
    this.stepMs = 0;
    this.src.setStep(STEPS[0]!.id);
    this.running();
    await this.capture();
  }

  private async capture(): Promise<void> {
    const why = await this.src.capture();
    if (why) this.paused(why);
    else this.since = performance.now();
  }

  private running(): void {
    const s = STEPS[this.index]!;
    this.bar = h("i");
    this.live = h("small.ic-live");
    this.body.replaceChildren(
      h("p.ic-small", null, `Step ${this.index + 1} of ${STEPS.length}`),
      h("h3.ic-title", null, s.title),
      h("p.ic-text", null, s.doing()),
      h("div.ic-bar", { role: "progressbar", "aria-label": s.title }, this.bar),
      this.live,
      h("p.ic-small", null, "Enter skips this step · Esc pauses"),
    );
    this.progress(this.src.progress());
  }

  private progress(p: CheckProgress): void {
    const s = STEPS[this.index];
    if (!s || !this.bar) return;
    const now = performance.now();
    if (p.captured && this.since) {
      this.stepMs += now - this.since;
      this.since = now;
    }
    const f = s.done(p);
    this.bar.style.transform = `scaleX(${f})`;
    this.bar.parentElement?.setAttribute("aria-valuenow", String(Math.round(f * 100)));
    if (this.live) this.live.textContent = liveLine(s.id, p);
    if (f >= 1) this.finishStep("done");
    else if (this.stepMs >= STEP_LIMIT_MS) this.finishStep("short");
  }

  private finishStep(r: StepResult): void {
    const s = STEPS[this.index];
    if (!s) return;
    this.results[s.id] = r;
    this.index++;
    this.stepMs = 0;
    this.since = performance.now();
    if (this.index >= STEPS.length) {
      this.src.setStep(null);
      this.src.release();
      this.showResults();
      return;
    }
    this.src.setStep(STEPS[this.index]!.id);
    this.running();
  }

  private released(r: ReleaseReason): void {
    this.releasedAt = performance.now();
    if (this.index < 0 || this.index >= STEPS.length) return;
    this.since = 0;
    this.paused(r === "focus" ? "Paused: the window lost focus." : r === "refused" ? "The browser took the mouse back." : "Paused.");
  }

  private paused(message: string): void {
    this.since = 0;
    const cont = this.btn("Continue", () => {
      this.running();
      void this.capture();
    }, true);
    this.body.replaceChildren(
      h("p.ic-small", null, `Step ${this.index + 1} of ${STEPS.length}: ${STEPS[this.index]!.title}`),
      h("p.ic-text", null, message),
      this.actions(cont, this.btn("Skip this step", () => this.skipPaused()), this.btn("Show results", () => this.endEarly())),
    );
    cont.focus();
  }

  private skipPaused(): void {
    this.finishStep("skipped");
    if (this.index < STEPS.length) void this.capture();
  }

  private endEarly(): void {
    for (let i = this.index; i < STEPS.length; i++) this.results[STEPS[i]!.id] = "skipped";
    this.index = STEPS.length;
    this.src.setStep(null);
    this.src.release();
    this.showResults();
  }

  private showResults(): void {
    const stats = this.src.stats({ ...this.results });
    const list = verdicts(stats);
    const env = this.src.environment();
    const text = reportText(stats, list, env, new Date());
    const problems = list.filter((v) => v.state === "problem").length;
    const notes = list.filter((v) => v.state === "note").length;
    const fine = list.filter((v) => v.state === "fine");
    const head = problems ? `${problems} problem${problems === 1 ? "" : "s"}${notes ? `, and ${notes} thing${notes === 1 ? "" : "s"} worth knowing` : ""}.` : notes ? `No problems. ${notes} thing${notes === 1 ? "" : "s"} worth knowing.` : "No problems found.";
    const area = h("textarea.ic-report", { readonly: "", rows: "8", spellcheck: "false", "aria-label": "Report text" }, text) as HTMLTextAreaElement;
    const say = h("small.ic-copied", { role: "status" });
    const copy = this.btn("Copy report", () => void copyText(text, area).then((ok) => (say.textContent = ok ? "Copied. Paste it into your report." : "Select the text below and copy it.")), true);
    this.body.replaceChildren(
      h("p.ic-text.ic-head", null, head),
      // Problems first, then what's worth knowing (the copied report keeps the fixed order).
      h("ul.ic-results", null, ...list.filter((v) => v.state !== "fine").sort((a, b) => ORDER[a.state] - ORDER[b.state]).map((v) => verdictRow(v))),
      // What is fine stays out of the way: one line, opened by whoever wants the numbers.
      ...(fine.length ? [h("details.ic-details.ic-fine", list.length === fine.length ? { open: "" } : null, h("summary", null, `${fine.length} check${fine.length === 1 ? " is" : "s are"} fine`), h("ul.ic-results", null, ...fine.map((v) => verdictRow(v))))] : []),
      this.actions(copy, this.btn("Run again", () => void this.start()), this.btn("Close", () => this.d.close()), say),
      h("details.ic-details", null, h("summary", null, "Report text"), area),
    );
    copy.focus({ preventScroll: true });
    this.d.scrollTop = 0;
  }
}

const ORDER: Record<Verdict["state"], number> = { problem: 0, note: 1, fine: 2 };

function verdictRow(v: Verdict): HTMLElement {
  const fix = v.fix ? h("button.btn.btn-sm", { type: "button" }, FIX_LABEL[v.fix]) : null;
  const done = h("small.ic-fixed", { role: "status" });
  if (fix && v.fix) {
    const id = v.fix;
    fix.addEventListener("click", () => {
      FIXES[id]();
      (fix as HTMLButtonElement).disabled = true;
      done.textContent = "Changed. Run the check again to see the difference.";
    });
  }
  return h(
    `li.ic-row`,
    { "data-state": v.state },
    h("div.ic-row-head", null, h("span.ic-state", null, STATE_LABEL[v.state]), h("b", null, v.topic)),
    h("p.ic-row-text", null, v.text),
    v.advice ? h("p.ic-row-advice", null, v.advice) : null,
    fix ? h("div.ic-row-fix", null, fix, done) : null,
  );
}

function liveLine(step: StepId, p: CheckProgress): string {
  if (!p.captured) return "Click Continue to capture the mouse.";
  if (step === "circles") return `${p.pollHz ? `${p.pollHz} Hz` : "rate not read yet"} · ${(p.motionMs / 1000).toFixed(1)} s of movement`;
  if (step === "flicks") return `${p.reversals} of 8 flicks`;
  if (step === "keys") return `${firstKey("forward")} ${p.taps.forward} · ${firstKey("left")} ${p.taps.left} · ${firstKey("back")} ${p.taps.back} · ${firstKey("right")} ${p.taps.right}`;
  return `${p.notches} of 12 notches`;
}

async function copyText(text: string, fallback: HTMLTextAreaElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const details = fallback.closest("details");
    if (details) details.open = true;
    fallback.focus();
    fallback.select();
    return false;
  }
}
