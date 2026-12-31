// The benchmark's screens (Settings → Graphics → Run benchmark, or `benchmark` in the console), in the game's own
// parts: the account dialogs (acct-dialog, btn), the Settings switch rows, the Stats screen's figures and chart
// (st-figs, st-plot, st-axis, st-cursor) and the Profile's tabs (pf-tabs). States:
//
//   start      what it does, the scenes, Keep my FPS limit, the last result
//   running    the game view full screen, the HUD off; a small strip says the scene, the step and Esc cancels
//   paused     the window was hidden, lost focus or changed size: the scene plays again from its start on Continue
//   results    the run's numbers, each scene's frame-time graph, what it ran on, a preset to try by rule, the result
//              card (Copy image / Save image), and earlier runs to compare (kept in this browser: bench/store.ts)
//
// From a map page Start goes to the main menu first (after saying what it ends), which opens this start screen on arrival
// (?benchmark=1: a link alone never starts a run).

import { appHref } from "../platform/navigation";
import { watchClientSettings } from "../client-bridge";
import { allowLeave } from "../play-lock";
import { toast } from "../notify";
import { modal } from "../ui/account-panel";
import { toggle } from "../ui/controls";
import { h } from "../ui/dom";
import { icon } from "../ui/icons";
import { confirmDialog } from "../ui/settings-transfer";
import { gameView, graphicsPreset, prefs, type GraphicsPreset } from "../ui/settings";
import { openDetectSettings, presetChanges, switchPreset } from "../ui/detect-settings";
import { bestPreset } from "../gfx-auto";
import { gpuInfo } from "../gpu-info";
import { drawBenchCard, settingsLine } from "./card";
import { gpuLabel } from "./env";
import { adviseAfter, displayCap } from "./recommend";
import { PRESET_NAME } from "../ui/preset-changes";
import { benchLeave, benchRunner, benchUrl } from "./runner";
import { refuseOverPlay } from "../live-play";
import { BENCH_SCENES } from "./scenes";
import { overallStats, percentChange, sceneResult, stutterThreshold, STUTTER_MS, STUTTER_RATIO } from "./stats";
import { forgetRuns, loadRuns, saveRun } from "./store";
import type { BenchProgress, BenchRaw, BenchRun, BenchRunner, BenchSceneResult, BenchSession } from "./types";
import "../ui/account.css";
import "../ui/settings.css";
import "../ui/stats-screen.css";
import "../ui/profile.css";
import "../movement-stats/movement.css";
import "./bench.css";

let session: BenchSession | null = null;
let dialog: HTMLDialogElement | null = null;

const fps = (n: number) => Math.round(n).toLocaleString();
const day = (at: number) => new Date(at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const totalSeconds = () => BENCH_SCENES.reduce((n, s) => n + s.seconds, 0);

function head(title: string, d: HTMLDialogElement): HTMLElement {
  return h("header.acct-head", null, h("h2", null, title), h("button.acct-close", { type: "button", "aria-label": "Close", onclick: () => d.close() }, icon("close")));
}

function open(title: string): HTMLDialogElement {
  dialog?.close();
  const d = modal("acct-dialog bench-dialog", title, () => dialog === d && (dialog = null));
  dialog = d;
  return d;
}

// The desktop app's F10 → Uncap the whole browser: frames aren't held to the display then either.
let wholeBrowser = false;
watchClientSettings((s) => void (wholeBrowser = s.browserUncapped === true));

/** The current settings as the run would use them (the start screen). */
function settingsPreview(): string {
  const g = prefs.get().graphics;
  const v = gameView(g, innerWidth, innerHeight);
  const look = g.potato ? "Potato mode" : `${{ source: "Source", classic: "Plain", enhanced: "Enhanced", cinematic: "Cinematic" }[g.preset] ?? g.preset} look`;
  const q = graphicsPreset(g);
  return [`${v.bufW}×${v.bufH}`, look, q ? PRESET_NAME[q] : "Custom", g.uncapped ? "Exceed monitor FPS" : wholeBrowser ? "Whole browser uncapped" : "Display-synced"].join(" · ");
}

/**
 * Settings → Graphics → Run benchmark: the start screen (or the run, when one is going). Returns why it can't open: never
 * over live play (a bind, an alias, the console over the chat's free cursor), where Start's keys would reach the game.
 */
export function openBenchmark(o: { keepFpsLimit?: boolean } = {}): string | null {
  const live = refuseOverPlay("The benchmark");
  if (live) return live;
  if (session) return null;
  const d = open("Benchmark");
  const g = prefs.get().graphics;
  const limited = g.fpsLimit > 0 && g.fpsLimit < 1000;
  let keep = limited && o.keepFpsLimit === true;
  const runs = loadRuns();
  const last = runs[0];
  d.append(
    head("Benchmark", d),
    h(
      "div.acct-body.bench-body",
      null,
      h("p.bench-lead", null, `Plays ${BENCH_SCENES.length} fixed scenes on the game's own maps at your current settings, then shows how they ran: about ${Math.round(totalSeconds() / 10) * 10 + 30} seconds with loading. Keep the game in front: it pauses if you switch away.`),
      h("ol.bench-scenes", null, ...BENCH_SCENES.map((s) => h("li", null, h("b", null, s.title), h("span", null, s.what)))),
      h("p.bench-settings", null, h("span.dim", null, "Settings: "), settingsPreview()),
      limited ? toggle(`Keep my FPS limit (${g.fpsLimit})`, () => keep, (v) => (keep = v), { desc: "Off: the limit is lifted for the test, so it shows what your PC can do." }) : null,
      last
        ? h(
            "p.bench-last",
            null,
            h("span.dim", null, `Last run, ${day(last.at)}: `),
            `${fps(last.overall.avgFps)} FPS average, 1% low ${fps(last.overall.low1Fps)} `,
            h("button.link-btn", { type: "button", onclick: () => showResults(last) }, "See results"),
          )
        : null,
      h("div.acct-actions.confirm-actions", null, h("button.btn", { type: "button", onclick: () => d.close() }, "Cancel"), h("button.btn.primary", { type: "button", "data-autofocus": "", onclick: () => (d.close(), void begin(keep)) }, "Start benchmark")),
    ),
  );
  d.showModal();
  return null;
}

/** Start: here on the main menu (or with a host's runner), else after going there. */
async function begin(keepFpsLimit: boolean): Promise<void> {
  const r = benchRunner();
  if (r) return run(r, keepFpsLimit);
  const leave = benchLeave();
  const lines = ["The benchmark runs from the main menu, so this map closes first."];
  if (leave?.run) lines.push("The run you're on won't be saved.");
  if (leave?.room) lines.push("You'll leave this server.");
  if (!(await confirmDialog({ title: "Run the benchmark?", body: lines.join(" "), confirm: "Go to the menu" }))) return;
  allowLeave();
  location.href = benchUrl(appHref(), keepFpsLimit);
}


/** The strip over the game view while it runs, and the paused box. */
function runningView(cancel: () => void, resume: () => void) {
  const step = h("span.bench-run-step");
  const title = h("div.bench-run-title");
  const detail = h("div.bench-run-detail");
  const bar = h("span");
  const strip = h("div#bench-run", { role: "status", "aria-live": "polite" },
    h("div.bench-run-head", null, h("b", null, "Benchmark"), step),
    title,
    detail,
    h("div.bench-run-bar", { "aria-hidden": "true" }, bar),
    h("div.bench-run-keys", null, h("kbd.keycap", null, "Esc"), " cancels"),
  );
  const reason = h("p.confirm-text");
  const go = h("button.btn.primary", { type: "button", onclick: resume }, "Continue");
  const paused = h("div.bench-paused", { role: "alertdialog", "aria-label": "Benchmark paused", hidden: true },
    h("h3", null, "Paused"),
    reason,
    h("p.confirm-text", null, "The scene starts again from its beginning, so the numbers stay fair."),
    h("div.acct-actions.confirm-actions", null, h("button.btn", { type: "button", onclick: cancel }, "Cancel"), go),
  );
  document.body.append(strip, paused);
  return {
    update(p: BenchProgress) {
      step.textContent = `${p.scene + 1} of ${p.of}`;
      title.textContent = p.title;
      const left = Math.max(0, Math.ceil(p.span - p.elapsed));
      detail.textContent =
        p.phase === "loading" ? `Loading: ${p.detail ?? ""}` : p.phase === "warming" ? "Compiling shaders" : p.phase === "settling" ? "Starting…" : p.phase === "measuring" ? `${left} s left` : "Paused";
      const done = p.phase === "measuring" ? p.elapsed / Math.max(1, p.span) : 0;
      bar.style.width = `${((p.scene + done) / p.of) * 100}%`;
      // (Black while a map loads and compiles: not the last scene's last frame.)
      document.body.classList.toggle("bench-loading", p.phase === "loading" || p.phase === "warming");
      const was = !paused.hidden;
      paused.hidden = p.phase !== "paused";
      if (p.phase === "paused") {
        reason.textContent = p.detail ?? "";
        if (!was) go.focus();
      }
    },
    remove() {
      document.body.classList.remove("bench-loading");
      strip.remove();
      paused.remove();
    },
  };
}

/** Plays the scenes, then the results. */
async function run(runner: BenchRunner, keepFpsLimit: boolean): Promise<void> {
  dialog?.close();
  // (Settings and other screens stay open underneath; the run hides them and they come back as they were.)
  document.body.classList.add("bench-running");
  let s: BenchSession | null = null;
  const view = runningView(() => s?.cancel(), () => s?.resume());
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape" && e.code !== "Escape") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    s?.cancel();
  };
  addEventListener("keydown", onKey, true);
  let raw: BenchRaw | null = null;
  try {
    s = runner.start({ scenes: BENCH_SCENES, keepFpsLimit }, (p) => view.update(p));
    session = s;
    raw = await s.done;
  } catch (e) {
    console.warn("benchmark:", e);
    toast(`The benchmark stopped: ${e instanceof Error ? e.message : String(e)}`, { ms: 8000 });
  } finally {
    session = null;
    removeEventListener("keydown", onKey, true);
    view.remove();
    document.body.classList.remove("bench-running");
  }
  if (!raw) {
    if (s) toast("Benchmark cancelled.", { ms: 3000 });
    return;
  }
  const result = runResult(raw, runner.kind);
  saveRun(result);
  showResults(result);
}

/** A runner's raw frames as a kept run. */
export function runResult(raw: BenchRaw, kind: BenchRunner["kind"], at = Date.now()): BenchRun {
  const scenes = raw.scenes.map((s) => {
    const def = BENCH_SCENES.find((d) => d.id === s.id) ?? { id: s.id, title: s.id, map: "" };
    return sceneResult(def, s.intervals);
  });
  return { version: 1, at, overall: overallStats(raw.scenes.map((s) => s.intervals)), scenes, env: { ...raw.env, renderer: kind } };
}

/** A scene's frame-time graph: the slowest frame of each slice (ms), the stutter line dashed, a cursor with the time. */
function graph(s: BenchSceneResult): HTMLElement {
  const W = 1000;
  const H = 100;
  const ms = s.graph.ms;
  const sorted = [...ms].sort((a, b) => a - b);
  const line = stutterThreshold(s.medianMs);
  // The scale: room above most slices and the stutter line; a spike past it is drawn at the top.
  const top = Math.max(line * 1.25, (sorted[Math.floor(sorted.length * 0.98)] ?? 0) * 1.3, 4);
  const x = (i: number) => (ms.length > 1 ? (i / (ms.length - 1)) * W : 0);
  const y = (v: number) => H - (Math.min(v, top) / top) * (H - 4);
  const path = ms.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const svgNs = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNs, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = `<path class="bench-stutter-line" d="M0,${y(line).toFixed(1)}H${W}" fill="none" stroke="var(--line-2)" stroke-width="1" stroke-dasharray="6 6" vector-effect="non-scaling-stroke"/><path class="st-line" d="${path}" fill="none" stroke="var(--accent)" stroke-width="1.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`;
  const cursor = h("div.st-cursor", { hidden: true }, h("span.st-cursor-dot"), h("span.st-cursor-tip"));
  const plot = h("div.st-plot.bench-plot", { role: "img", "aria-label": `Frame times in ${s.title}: median ${s.medianMs} ms, slowest ${s.maxMs} ms` }, svg, cursor, h("span.st-plot-max", null, `${Math.round(top)} ms`));
  plot.addEventListener("pointermove", (e) => {
    if (!ms.length) return;
    const r = plot.getBoundingClientRect();
    const i = Math.max(0, Math.min(ms.length - 1, Math.round(((e.clientX - r.left) / r.width) * (ms.length - 1))));
    cursor.hidden = false;
    cursor.style.setProperty("--x", `${(x(i) / W) * 100}%`);
    cursor.style.setProperty("--y", `${(y(ms[i]) / H) * 100}%`);
    cursor.classList.toggle("left", x(i) > W * 0.75);
    cursor.querySelector(".st-cursor-tip")!.textContent = `${(i * s.graph.step).toFixed(1)} s · ${ms[i].toFixed(1)} ms`;
  });
  plot.addEventListener("pointerleave", () => (cursor.hidden = true));
  const span = Math.round(ms.length * s.graph.step);
  return h("figure.st-online-chart.bench-graph", null, plot, h("figcaption.st-axis", null, h("span", null, "0 s"), h("span", null, `Frame time, slowest per ${Math.round(s.graph.step * 1000)} ms · dashed: stutter`), h("span", null, `${span} s`)));
}

function figures(items: [string, string][]): HTMLElement {
  return h("dl.st-figs.sm.bench-figs", null, ...items.map(([label, value]) => h("div", null, h("dd", null, value), h("dt", null, label))));
}

/** "+12%" / "−8%" / "same". */
function delta(before: number, after: number): string {
  const p = percentChange(before, after);
  return p === null ? "" : p === 0 ? "same" : `${p > 0 ? "+" : "−"}${Math.abs(p)}%`;
}

/** The results screen for `run` (the newest kept run by default). */
export function showResults(run: BenchRun): void {
  const d = open("Benchmark results");
  const runs = loadRuns();
  // Compared with the last run before it at the same settings (another resolution or pacing measures something else).
  const prev = runs.find((r) => r.at < run.at && settingsLine(r) === settingsLine(run));
  const o = run.overall;
  const body = h("div.acct-body.bench-body");
  d.append(head(runs[0]?.at === run.at ? "Benchmark results" : `Benchmark results · ${day(run.at)}`, d), body);

  body.append(
    figures([
      ["Average FPS", fps(o.avgFps)],
      ["1% low", fps(o.low1Fps)],
      ["0.1% low", fps(o.low01Fps)],
      ["Stutters", o.stutters.count ? `${o.stutters.count} · worst ${Math.round(o.stutters.worstMs)} ms` : "0"],
    ]),
  );
  if (prev)
    body.append(
      h("p.bench-vs", null, h("span.dim", null, `Against your last run at these settings (${day(prev.at)}): `), `${delta(prev.overall.avgFps, o.avgFps)} average, ${delta(prev.overall.low1Fps, o.low1Fps)} 1% low, ${delta(prev.overall.low01Fps, o.low01Fps)} 0.1% low`),
    );

  // Each scene: its tab, its numbers, its graph.
  const tabs = h("div.pf-tabs", { role: "tablist", "aria-label": "Scenes" });
  const panel = h("div.bench-scene", { role: "tabpanel" });
  const buttons = run.scenes.map((s, i) =>
    h("button.pf-tab", { type: "button", role: "tab", onclick: () => select(i) }, s.title, h("small", null, fps(s.avgFps))),
  );
  tabs.append(...buttons);
  const select = (i: number) => {
    buttons.forEach((b, k) => (b.classList.toggle("on", k === i), b.setAttribute("aria-selected", String(k === i))));
    const s = run.scenes[i];
    const def = BENCH_SCENES.find((x) => x.id === s.id);
    const was = prev?.scenes.find((x) => x.id === s.id);
    panel.replaceChildren(
      h("p.bench-scene-what", null, def?.what ?? "", h("span.dim", null, ` ${s.map}`)),
      figures([
        ["Average FPS", `${fps(s.avgFps)}${was ? ` (${delta(was.avgFps, s.avgFps)})` : ""}`],
        ["1% low", fps(s.low1Fps)],
        ["0.1% low", fps(s.low01Fps)],
        ["Stutters", s.stutters.count ? `${s.stutters.count} · worst ${Math.round(s.stutters.worstMs)} ms` : "0"],
      ]),
      graph(s),
    );
  };
  body.append(h("section.bench-sec", null, tabs, panel));
  if (run.scenes.length) select(0);

  // What it ran on.
  body.append(
    h("section.bench-sec.bench-env", null,
      h("h3.st-h", null, "Ran on"),
      h("p", null, h("b", null, gpuLabel(run.env.gpu) || "Unknown GPU"), h("span.dim", null, ` · ${run.env.browser}${run.env.renderer === "native" ? " · native renderer" : ""}`)),
      h("p.dim", null, settingsLine(run)),
    ),
  );

  // A preset to try, by rule (only for the newest run: it is about the settings you have now).
  if (runs[0]?.at === run.at) {
    const renderer = gpuInfo(true)?.renderer ?? "";
    const detected = bestPreset(renderer, (navigator as { deviceMemory?: number }).deviceMemory).preset;
    const current = graphicsPreset(prefs.get().graphics);
    const advice = adviseAfter(run, run.env.quality === "custom" ? null : (run.env.quality as GraphicsPreset), detected);
    const actions: HTMLElement[] = [];
    if (advice.preset && advice.preset !== current)
      actions.push(h("button.btn.btn-sm.primary", { type: "button", onclick: () => void switchPreset(advice.preset!, presetChanges(advice.preset!)).then((done) => done && d.close()) }, `Use ${PRESET_NAME[advice.preset]}…`));
    actions.push(h("button.btn.btn-sm", { type: "button", onclick: () => openDetectSettings() }, "Detect best settings"));
    body.append(h("section.bench-sec", null, h("h3.st-h", null, "Settings"), h("p.bench-advice", null, advice.text), h("div.btn-row", null, ...actions)));
  }

  // Earlier runs: compare (open one) or forget.
  if (runs.length > 1) {
    const rows = runs.map((r) =>
      h(
        "button.bench-hist-row",
        { type: "button", "aria-current": r.at === run.at ? "true" : undefined, onclick: () => r.at !== run.at && showResults(r) },
        h("span.bench-hist-when", null, day(r.at)),
        h("span.bench-hist-set", null, settingsLine(r)),
        h("b", null, fps(r.overall.avgFps)),
        h("span", null, fps(r.overall.low1Fps)),
        h("span.dim", null, r.at === run.at ? "this run" : settingsLine(r) !== settingsLine(run) ? "other settings" : delta(r.overall.avgFps, run.overall.avgFps)),
      ),
    );
    body.append(
      h("section.bench-sec", null,
        h("div.st-h-row", null, h("h3.st-h", null, "Runs in this browser"), h("button.link-btn", { type: "button", onclick: () => void forgetAll(d) }, "Clear")),
        h("div.bench-hist-head", { "aria-hidden": "true" }, h("span", null, "When"), h("span", null, "Settings"), h("span", null, "Average"), h("span", null, "1% low"), h("span", null, "This run against it")),
        h("div.bench-hist", null, ...rows),
      ),
    );
  }

  // The definitions and the limits, small.
  const cap = displayCap(run);
  body.append(
    h("p.bench-small", null,
      `Average FPS is frames drawn over seconds. The 1% low and 0.1% low are the average of the slowest 1% and 0.1% of frames, as FPS. A stutter is a frame over ${STUTTER_RATIO} times the median frame time and at least ${STUTTER_MS} ms over it. Loading maps and compiling shaders happen before the clock starts, and every scene plays the same recorded run for the same time on every machine. `,
      run.env.pacing === "uncapped"
        ? "This run used Exceed monitor FPS, so frames weren't held to your display. "
        : run.env.pacing === "browser"
          ? "This run had the desktop app's whole browser uncapped, so frames weren't held to your display. "
          : `This run was display-synced, so it can't go above your display's refresh rate${cap ? ` (it held at about ${cap} FPS: turn on Exceed monitor FPS to measure past it)` : ""}. `,
      "A browser can't report GPU load, so this can't tell whether the graphics card or the processor held it back. The knife, HUD and physics don't run in the benchmark; numbers in play can be a little lower.",
    ),
  );

  // The card, and Run again.
  const status = h("span.lj-status", { "aria-live": "polite" });
  const card = drawBenchCard(run);
  const blob = new Promise<Blob | null>((ok) => {
    try {
      card.toBlob(ok, "image/png");
    } catch {
      ok(null);
    }
  });
  const say = (t: string) => (status.textContent = t);
  const copy = h("button.btn", { type: "button", onclick: () => {
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") return say("Copying images isn't available here. Save the image instead.");
      const png = blob.then((b) => b ?? Promise.reject(new Error("no image")));
      navigator.clipboard.write([new ClipboardItem({ "image/png": png })]).then(() => say("Copied"), () => say("Couldn't copy. Save the image instead."));
    } catch {
      say("Couldn't copy. Save the image instead.");
    }
  } }, "Copy image");
  const save = h("button.btn", { type: "button", onclick: () => void blob.then((b) => {
    if (!b) return say("Couldn't make the image.");
    const url = URL.createObjectURL(b);
    const a = document.createElement("a");
    a.href = url;
    a.download = `bunnyhop-benchmark-${Math.round(run.overall.avgFps)}fps.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say("Saved");
  }) }, "Save image");
  card.className = "lj-card";
  body.append(
    h("details.bench-card", null, h("summary", null, "Result card"), h("div.lj-shot", null, card)),
    h("div.acct-actions.bench-actions", null, copy, save, status, h("span.bench-gap"), h("button.btn.primary", { type: "button", onclick: () => (d.close(), openBenchmark()) }, "Run again")),
  );
  d.showModal();
}

async function forgetAll(d: HTMLDialogElement): Promise<void> {
  if (!(await confirmDialog({ title: "Clear benchmark runs?", body: "Forgets every benchmark result kept in this browser.", confirm: "Clear", danger: true }))) return;
  forgetRuns(null);
  d.close();
}

/** For tests and the console: the kept runs. */
export { loadRuns as benchRuns };
