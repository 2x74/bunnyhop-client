// In-game HUD (timer-plugin style). Every element (speed, timer, split, track, stage, stats, sync bar,
// keys overlay, ghost keys, speed graph, jump stats, map line, PB, FPS) is a positioned box whose
// visibility / anchor / offset / scale come from prefs.hud.layout and can be edited live (hud/editor.ts).
// Also: crosshair, the end-of-run card (with online submission status). The chat element is empty on the tutorial.
// Toasts and celebrations are notifications (notify/): the HUD tells them when a run is going so they hold back.
//
// Data flow: session.ts calls tick(cmd, state, events) once per simulated tick (live, replay and
// debug-scripted alike: exactly what the sim received) and update(frame) once per rendered frame.
// Per-frame work only writes text/class/transform when a value changed; positions are written
// once per layout change. Styles: hud/hud.css (+ crosshair / toast / end card in style.css).

import type { MapTimes } from "./map-time";
import type { MedalResult } from "./medals";
import "./hud/hud.css";
import { StrafeTrainer, trainerCommand, trainerZone, type TrainerSample, type TrainerZone } from "./hud/strafe-trainer";
import { StrafeTrainerView } from "./hud/strafe-trainer-view";
import { registerChatCommand } from "./chat-commands";
import type { Settings } from "./core";
import type { Submission } from "./api";
import { EVENT_JUMPED, EVENT_TELEPORTED, type PlayerState } from "./core";
import type { ItemCount } from "./collectibles";
import { HudEditor } from "./hud/editor";
import { SpeedGraph } from "./hud/graph";
import { ItemsView } from "./hud/items";
import { JumpTracker } from "./hud/jumps";
import { JHUD_DEMO, JhudView, SSJ_DEMO, SsjView } from "./ssj/view";
import type { SsjReport } from "./ssj/stats";
import { aboveSpeed, JHUD_HOLD, type JhudReport } from "./ssj/jhud";
import { formatSpeedDiff } from "./closest-pos";
import type { MovementReading } from "./movement-stats";
import type { LjReport } from "./movement-stats/stats";
import { LjView, fjtNodes, offsetNodes, startPreNodes } from "./movement-stats/view";
import { KeysOverlay, PREVIEW_BITS } from "./hud/keys";
import { clearOfTimer, EDGE_PAD, HUD_ELEMENTS, hudPoints, keepOnScreen, placeStyle, remFraction, touchSpread, type HudElId, type HudLayout } from "./hud/layout";
import { TOUCH_PLAY } from "./touch/mode";
import { settled } from "./touch/settle";
import { spectatorLines } from "./net/spectators";
import { TAS_DEMO, TasPanel, type TasView } from "./tas/panel";
import { IS_RESET, type NetInputTick } from "./net/protocol";
import { watchedSample, type InputSettings } from "./net/spectate-input";
import { EVENT_RESPAWNED, formatTime, type RunStatus, type TickCmd } from "./timer";
import { practiceKeys, practiceLine } from "./hud/practice-line";
import { h } from "./ui/dom";
import { bindLabel, keyLabel, prefs, type Prefs } from "./ui/settings";
import { trackName } from "./zones";
import { clampTier, tierLabel, tierName } from "./tiers";
import { runSounds, sfx } from "./audio";
import { nudge, setRunActive, toast as notifyToast } from "./notify";
import { spring, SPRINGS } from "./notify/spring";
import { uiHidden } from "./ui/hide-ui";
import { countWord, formatDelta, TimeFace } from "./hud/time-face";
import { ResultCard, type ResultNext } from "./hud/result";
import type { UploadFailure } from "./uploads";
import { hudLine, type GauntletProgress } from "./gauntlet/state";
import { LIVE_VARS, liveVars, type LiveVar } from "./custom-css/live";

export { formatDelta } from "./hud/time-face";

/** The strafe trainer's per-jump tick: high for on pace, low for far off. */
const TRAINER_PITCH: Record<TrainerZone, number> = { good: 1.5, ok: 1.1, bad: 0.75 };
registerChatCommand({
  name: "ghosts", args: "[on|off]", help: "ghosts", group: "more", where: "both",
  about: "shows or hides the ghosts you race. Settings → Ghosts & players picks which ones.",
  run: (ctx, arg) => {
    const value = arg.toLowerCase();
    if (value && value !== "on" && value !== "off") return void ctx.reply("Usage: !ghosts [on|off]");
    const on = value ? value === "on" : !prefs.get().showGhost;
    prefs.update((p) => (p.showGhost = on));
    ctx.reply(`Ghosts ${on ? "on" : "off"}.`);
  },
});
registerChatCommand(trainerCommand(() => prefs.get().hud.layout.strafeTrainer.on, (on) => prefs.update(p => { p.hud.layout.strafeTrainer.on = on; })));

export interface HudFrame {
  perf?: number | null;
  perfectHop?: boolean;
  speed: number;
  status: RunStatus;
  time: number;
  /** Seconds on the clock of a run still inside the start zone (timer.ts pendingTicks); 0 or absent: none. */
  pending?: number;
  jumps: number;
  strafes: number;
  sync: number;
  pb: number | null;
  split: number | null;
  /** Leaderboard place the time would take ("#4 · top 3%", board-place.ts), beside the split; null: not shown. */
  place?: string | null;
  /** Player is inside the start zone. */
  inStart?: boolean;
  /** Map has a start/end zone pair (otherwise the timer can't run). */
  hasZones?: boolean;
  /** Track of the current run: 0 = main, N = bonus N. */
  track?: number;
  /** Split progress on staged / checkpointed tracks, e.g. "Stage 2/5" (null when the track has none). */
  stage?: string | null;
  /** Current tick of this track's PB ghost (drives the ghost keys overlay); null/undefined = no ghost shown. */
  ghostTick?: number | null;
  /** Your speed minus the race ghost's at the closest point on its route (u/s); null/undefined = nothing to compare. */
  ghostSpeed?: number | null;
}

/** Per-tick commands of a PB ghost's replay (index i = command that produced tick i + 1). */
export interface GhostInputs {
  buttons: ArrayLike<number>;
  yaw: ArrayLike<number>;
}

export interface RunResult {
  time: number;
  /** PB before this run (null = first finish). */
  previousPB: number | null;
  newPB: boolean;
  /** Under the leaderboard's minimum length (run-limits.ts): the card says "Too short" instead of the time. */
  tooShort?: boolean;
  jumps: number;
  strafes: number;
  sync: number;
  /** Style name of the run ("W-Only"). */
  style?: string;
  /** A fun style's run (styles.ts isFunStyle): the best time on its board is a place, not a world record. */
  fun?: boolean;
  /** The tool did all the strafing (tas/modes.ts toolStrafed): no strafes and sync. */
  toolStrafed?: boolean;
  /** Track label for bonus runs ("Bonus 1"); null/absent on the main track. */
  track?: string | null;
  /** No replay to watch (a practice mode finish): the card's hint line leaves out V. */
  noReplay?: boolean;
  /** The map's attempts and time played on this device (map-time.ts), this run included. */
  onMap?: MapTimes;
  /** The map's medal times and what this run does for yours, before the verdict (session.ts medalOf). Null: no medals here. */
  medal?: MedalResult | null;
}

/** What the end-of-run card shows about online submission. Session/online code drives this. */
export type SubmissionView =
  | Submission
  | { status: "local" } // saved locally only (offline / API not configured)
  | { status: "submitting" }
  | { status: "error"; reason?: string }
  // The upload failed in a way a retry can fix; the run is kept on this device and sent again (uploads.ts).
  | { status: "unsent"; failure: UploadFailure };

/** Draws a CS-style crosshair into `el` (also used by the settings preview). */
export function renderCrosshair(el: HTMLElement, c: Prefs["crosshair"]): void {
  el.replaceChildren();
  el.className = el.className.replace(/\bxh-\S+/g, "").trim() + ` xh-${c.style}${c.outline ? " xh-outline" : ""}`;
  el.style.setProperty("--xh-color", c.color);
  el.style.setProperty("--xh-size", `${c.size}px`);
  el.style.setProperty("--xh-thick", `${c.thickness}px`);
  el.style.setProperty("--xh-gap", `${c.gap}px`);
  el.style.opacity = String(c.alpha);
  const parts: string[] = [];
  if (c.style === "cross" || c.style === "cross-dot") parts.push("t", "r", "b", "l");
  if (c.style === "t") parts.push("r", "b", "l");
  if (c.style === "dot" || c.style === "cross-dot") parts.push("dot");
  if (c.style === "circle") parts.push("ring", "dot");
  for (const p of parts) el.append(h(`i.xh-${p}`));
}

/** The player you spectate in a room, as net/mp.ts feeds it every frame. */
export interface Spectated {
  speed: number;
  status: RunStatus;
  time: number;
  inStart: boolean;
  /** Their attempt is practice (the roster's `practice`): the timer goes yellow, as it does for them. */
  practice?: boolean;
  /** They run Segmented or TAS (and aren't practising): a quiet line with the style's name. */
  segmented?: boolean;
  /** Their style's id. */
  style?: string;
  /** Their practice timescale while slowed (roster `slow`, 0.0.46): the line says "Practice · 0.5x". */
  slow?: number | null;
}

/** Sample values shown while editing the layout, so every element has content to grab. */
const DEMO: HudFrame = {
  speed: 412,
  status: "running",
  time: 23.456,
  jumps: 18,
  strafes: 36,
  sync: 88.4,
  pb: 25.012,
  split: -0.231,
  ghostSpeed: 42,
  place: "#4 · top 3%",
  inStart: false,
  hasZones: true,
  track: 1,
  stage: "Stage 2/4",
};

/** The world record element's sample while editing the layout. */
const DEMO_WR = 21.391;

const GHOST_COLOR = "#66b3ff";
/** The layout editor's sample for the movement elements. */
const LJ_DEMO: LjReport = { kind: "LJ", distance: 254.32, displacement: 222.32, pre: 278.1, max: 342.2, strafes: 6, sync: 91.4, airtime: 0.72, crouched: true };
const MOVEMENT_DEMO: MovementReading = { offset: { ticks: -1, gap: false, overlap: false, streak: 2 }, slow: 3, fjt: 1, lj: LJ_DEMO };
/** The spectator list in the layout editor. */
const SPEC_DEMO = ["hopper", "strafegod"];
/** The items count in the layout editor. */
const ITEMS_DEMO: ItemCount = { kind: "coin", have: 2, of: 3 };
const text = () => document.createTextNode("");

/** What the ammo readout shows (GunPresenter.ammo()). */
export interface AmmoState {
  clip: number;
  size: number;
  reloading: boolean;
}

/** A clip this low tints the readout: the last fifth (at least the last round). */
export const lowClip = (size: number) => Math.max(1, Math.ceil(size * 0.2));

/** The small round beside the clip count: our own shape (a rounded tip, a straight case, a rim), in the text colour. */
function ammoGlyph(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 10 26");
  svg.setAttribute("class", "ammo-glyph");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", "M2 11C2 6 3.6 2.4 5 1c1.4 1.4 3 5 3 10v10H2ZM1.2 22.4h7.6V25H1.2Z");
  path.setAttribute("fill", "currentColor");
  svg.append(path);
  return svg;
}

/** Speeds that pulse the speed readout once per attempt when first crossed (u/s). */
const MILESTONE_STEP = 100;
const MILESTONE_FROM = 300;
/** A jump's gain below this (u/s) shows no tick. */
const GAIN_MIN = 3;
/** How long a split's delta stays up bright before the live ghost delta takes the element back (ms). */
const SPLIT_HOLD_MS = 1500;
/** Edge glow (Settings → HUD, off by default; never on potato): from this speed, in this many steps. */
const GLOW_FROM = 600;
const GLOW_STEP = 150;
const GLOW_STEPS = 6;

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export class Hud {
  private root: HTMLElement;
  /** One positioned box per layout element. */
  readonly els = {} as Record<HudElId, HTMLElement>;
  private speedEl: HTMLElement;
  private speedNum = text();
  /** "+14" floating off the speed on each jump (one reused element; restarted, never stacked). */
  private gainEl = h("i.gain-tick", { "aria-hidden": "true" });
  /** "Jump held" under the speed while Hold jump (toggle) is on (setJumpHeld; input.ts setJumpToggle). */
  private jumpHeldEl = h("span.hud-jumpheld", null, "Jump held");
  private timerEl: HTMLElement;
  private timeFace = new TimeFace();
  /** "Practice" under the crosshair while this attempt won't count (layout element "practice"; setPractice). */
  private practiceText = text();
  private practiceLabel: string | null = null;
  /** A second line under "Practice" (a run someone likely thinks counts: session.ts onPracticeSpawn). */
  private practiceWarnText = text();
  private practiceWarn: string | null = null;
  private practiceKeysText = text();
  /** This attempt is practice: the timer (and a practice finish) is yellow. */
  private practiceOn = false;
  /** The start zone's green line under the timer; it wipes out as the run starts (ignite). */
  private zoneLine = h("i.zone-line", { "aria-hidden": "true" });
  private splitText = text();
  private splitEl!: HTMLElement;
  /** The leaderboard place beside the split (Settings → HUD → Leaderboard place). */
  private placeText = text();
  private trackText = text();
  private stageText = text();
  private stageEl!: HTMLElement;
  private statJumps = text();
  private statJumpsWord = text();
  private statStrafes = text();
  private statStrafesWord = text();
  private statSync = text();
  private trainer = new StrafeTrainer();
  private trainerView = new StrafeTrainerView();
  private syncFill: HTMLElement;
  private syncText = text();
  private perfText = text();
  private perfEl = h("span.sync-label.hud-perf", { hidden: true }, this.perfText);
  private statPerf = h("span.hud-perf", { hidden: true });
  private mapLine: HTMLElement;
  private pbText = text();
  private pbVal = h("b.pb-val", null, this.pbText);
  /** The world record element (layout id "wr"), from `wr`. */
  private wrText = text();
  private fpsText = text();
  /** net_graph: " · 38 ms" after the FPS in servers (pingMs, net/mp.ts); empty otherwise. */
  private pingText = text();
  /** Your round trip to the room (net/mp.ts sets it; null in solo). */
  pingMs: (() => number | null) | null = null;
  /** The end of a run: the timer becomes the result (hud/result.ts). */
  private card = new ResultCard();
  private xhair: HTMLElement;
  /** Container of the movable chat element (layout id "chat"); net/ui/chat.ts renders into it. */
  chatEl!: HTMLElement;
  private keys = new KeysOverlay();
  private ghostKeys = new KeysOverlay("GHOST");
  private graph = new SpeedGraph();
  private jumps = new JumpTracker();
  /** Jump stats (!ssj): the last reported jump (ssj/view.ts), fed by session.ts. */
  private ssjView = new SsjView();
  private ssjLast: SsjReport | null = null;
  /** JHUD (!jhud): the last jump, for JHUD_HOLD seconds (ssj/view.ts), fed by session.ts. */
  private jhudView = new JhudView();
  private jhudLast: JhudReport | null = null;
  private jhudUntil = 0;
  /** Speed vs ghost: the number and its sign last written (NaN: empty). */
  private gspeedText = text();
  private gspeedEl = h("div.hud-gspeed", null, this.gspeedText, h("span.unit", null, " u/s"));
  private gspeedShown = NaN;
  private startPre: number | null = null;
  private startPreEl = h("div.mv-pre");
  private movement: MovementReading = { offset: null, slow: null, fjt: null, lj: null };
  private offsetEl = h("div.mv-line");
  private fjtEl = h("div.mv-line");
  private ljView = new LjView();
  /** What the movement elements last drew (skip unchanged writes). */
  private movementShown = { offset: "", fjt: "", pre: "" };
  private editor: HudEditor;
  private editing = false;
  /** Last run state given to notify's run gate. */
  private runActive = false;
  private lastSpeed = 0;
  private lastT = performance.now();
  private accel = 0;
  private speedClass = "";
  private frames = 0;
  private fpsT = performance.now();
  private p: Prefs;
  /** Last values written to the DOM (skip unchanged writes). */
  private shown = Hud.blank();
  /** Custom CSS's live numbers (custom-css/live.ts) as last written on #hud and #custom-art. */
  private live: Record<LiveVar, string> = { speed: "", sync: "", jumps: "", strafes: "" };
  private liveVersion = 0;
  private liveEls: HTMLElement[] = [];
  private static blank() {
    return { speed: "", state: "", time: "", split: "?", place: "?", splitEmpty: null as boolean | null, stats: "?", pb: "", wr: "?", track: "?", stage: "?", sync: -1, ghost: null as boolean | null, perf: "?", trainerAbove: false };
  }
  private ghostIn = new Map<number, GhostInputs>();
  private ghostAt = -1;
  private ghostTrack = -1;
  // --- run feedback (all event-driven: a write on a jump, a split, a milestone, a sign change; never per frame)
  /** A jump's gain waiting for the next rendered frame (ticks run inside the sim loop; the DOM is touched per frame). */
  private pendingGain: number | null = null;
  /** Highest speed milestone pulsed this attempt (u/s). */
  private milestone = 0;
  /** A split's delta holds the split element until then (performance.now()). */
  private splitHold = 0;
  /** Sign of the live ghost delta last shown (-1 ahead, 1 behind, 0 none). */
  private ghostSign = 0;
  /** World record of the current board (session.ts), for the provisional WR at the finish. */
  private wr: number | null = null;
  /** The PB readout is mid-swap (pbLedger): update() leaves it alone until then. */
  private pbLocked = 0;
  private ledgerTimers: number[] = [];
  /** Spectating someone (net/mp.ts): their speed and timer replace yours. */
  private spectated: Spectated | null = null;
  /** Gauntlet mode (gauntlet/mode.ts): the one line under the timer (total so far, live delta to your PB's split). */
  private gauntlet: GauntletProgress | null = null;
  private gauntletText = text();
  private gauntletDelta = h("span.hud-g-delta");
  private gauntletEl = h("div.hud-gauntlet", null, this.gauntletText, this.gauntletDelta);
  private gauntletShown = "";
  /** The Daily Challenge's line (setDaily), in the gauntlet line's place and look. */
  private dailyEl = h("div.hud-gauntlet.hud-daily");
  /** Edge glow (P12): its element and the bucket last written. */
  private glowEl: HTMLElement | null = null;
  private glowStep = -1;
  /** fit()'s keep-on-screen shift per element (CSS px). */
  private shift = new Map<HTMLElement, { dx: number; dy: number }>();

  constructor() {
    this.root = document.getElementById("hud")!;
    this.root.replaceChildren();
    this.xhair = h("div#crosshair");
    this.speedEl = h("div.hud-speed", null, h("span.speed-num", null, this.speedNum), h("span.unit", null, "u/s"), this.gainEl, this.jumpHeldEl);
    this.timerEl = h("div.hud-timer", null, this.timeFace.el, this.zoneLine);
    this.syncFill = h("i.sync-fill");
    this.mapLine = h("div.hud-map");
    const content: Record<HudElId, HTMLElement> = {
      speed: this.speedEl,
      timer: this.timerEl,
      split: (this.splitEl = h("div.hud-split", null, h("span.split-delta", null, this.splitText), h("span.split-place", null, this.placeText))),
      track: h("div.hud-track", null, this.trackText),
      stage: (this.stageEl = h("div.hud-stage", null, h("span.stage-text", null, this.stageText))),
      stats: h(
        "div.hud-stats",
        null,
        h("span", null, h("b", null, this.statJumps), this.statJumpsWord),
        h("span", null, h("b", null, this.statStrafes), this.statStrafesWord),
        h("span", null, h("b", null, this.statSync), " sync"),
        this.statPerf,
      ),
      sync: h("div.hud-sync", null, h("div.sync-readouts", null, h("span.sync-label", null, "sync ", h("b", null, this.syncText)), this.perfEl), h("span.sync-bar", null, this.syncFill)),
      keys: this.keys.el,
      ghostKeys: this.ghostKeys.el,
      graph: this.graph.el,
      jumpStats: this.ssjView.el,
      jhud: this.jhudView.el,
      ghostSpeed: this.gspeedEl,
      startPre: this.startPreEl,
      strafeOffsets: this.offsetEl,
      firstJump: this.fjtEl,
      longJump: this.ljView.el,
      map: this.mapLine,
      pb: h("div.hud-pb", null, h("small", null, "PB"), this.pbVal),
      // The PB's look (hud.css .hud-pb), its own element so it can sit anywhere.
      wr: h("div.hud-pb.hud-wr", null, h("small", null, "WR"), h("b", null, this.wrText)),
      items: this.itemsView.el,
      tas: this.tasPanel.el,
      fps: h("div.hud-fps", null, this.fpsText, " fps", this.pingText),
      // Chat (net/hud.ts ChatBox: net/mp.ts in a room, solo-chat.ts in solo play); demo lines only in the layout editor.
      chat: (this.chatEl = h(
        "div.hud-chat",
        null,
        h("div.chat-demo", { "aria-hidden": "true" }, h("div.chat-line", null, h("b", null, "hopper"), ": gg that last stage"), h("div.chat-line.server", null, "Next map: bhop_eazy")),
      )),
      ammo: this.ammoEl,
      strafeTrainer: this.trainerView.el,
      spectators: this.specEl,
      practice: h("div.hud-practice", null, this.practiceText, h("span.hud-practice-warn", null, this.practiceWarnText), h("span.hud-practice-keys", null, this.practiceKeysText)),
      // The talker list (voice/hud.ts VoiceHud mounts #voice-hud in here while in a room); demo rows only in the layout editor.
      voice: h(
        "div.hud-voice",
        null,
        h("div.voice-demo", { "aria-hidden": "true" }, ...["hopper", "strafegod"].map((n) => h("div.vh-row", null, h("span.vh-av.letter", null, n[0].toUpperCase()), h("span.vh-name", null, n)))),
      ),
    };
    const boxes: HTMLElement[] = [];
    for (const { id, label } of HUD_ELEMENTS) {
      const box = h("div.hud-el", { "data-el": id, "data-label": label }, content[id], h("i.hud-handle", { title: "Drag to resize" }));
      this.els[id] = box;
      boxes.push(box);
    }
    this.root.append(this.xhair, ...boxes, this.card.el, this.card.pops.el);
    this.card.onRecord = (t) => (this.wr = t);
    this.els.chat.classList.add("empty"); // shown by the chat (net/mp.ts, solo-chat.ts)
    this.els.ammo.classList.add("empty"); // shown while a gun is out (setAmmo)
    this.els.spectators.classList.add("empty"); // shown while someone watches (setSpectators, net/mp.ts)
    this.els.practice.classList.add("empty"); // shown while the attempt is practice (setPractice, session.ts)
    this.els.jhud.classList.add("empty"); // shown for a moment after each jump (setJhud)
    this.els.ghostSpeed.classList.add("empty"); // shown while there's a ghost to compare with (update)
    this.els.wr.classList.add("empty"); // shown while the board has a world record (update)
    this.els.items.classList.add("empty"); // shown while a map's items count (setItems, session.ts)
    this.els.tas.classList.add("empty"); // shown in the TAS style (setTas)
    this.jumps.onJump = (n, _speed, gain) => {
      this.graph.mark(gain, n === 1);
      if (n > 1) this.pendingGain = gain;
    };
    this.editor = new HudEditor({
      root: this.root,
      els: this.els,
      preview: (id, place, at) => this.placeAll({ ...this.p.hud.layout, [id]: place }, at && { id, ...at }),
      setEditing: (on) => this.setEditing(on),
    });
    this.p = prefs.get();
    prefs.watch((p) => this.applyPrefs(p));
    // Keep-on-screen (fit): an element's size changes with the viewport (rem), the HUD scale, its content, and from
    // nothing when the HUD first shows.
    const fitWatch = new ResizeObserver(() => this.fit());
    for (const box of boxes) fitWatch.observe(box);
    // The centre column's pivots depend on the window's shape (remFraction); positions are re-placed on resize.
    addEventListener("resize", () => this.placeAll(this.p.hud.layout));
    // A phone being turned reports sizes on the way that it doesn't keep, with the HUD's own box a step behind them: again once it is still.
    if (TOUCH_PLAY) new ResizeObserver(settled(() => this.placeAll(this.p.hud.layout))).observe(this.root);
  }

  // -------------------------------------------------------------------------------------------
  // Prefs / layout

  /** The layout on screen: the saved one, or the editor's while something is dragged. */
  private placed: HudLayout | null = null;

  /**
   * Positions every element for `layout` at the HUD scale (hud/layout.ts hudPoints: the gaps grow with the scale too),
   * then keeps them on screen (fit). Layout changes only, never per frame.
   */
  private placeAll(layout: HudLayout, held?: { id: HudElId; left: number; top: number }): void {
    this.placed = layout;
    const rem = remFraction(innerWidth, innerHeight);
    // (A phone: the presets' centre block with room between its lines, hud/layout.ts touchSpread.)
    const at = hudPoints(layout, this.p.hud.scale, rem, TOUCH_PLAY ? touchSpread(layout, this.p.hud.scale, rem) : 1);
    for (const { id } of HUD_ELEMENTS) {
      const el = this.els[id];
      const p = layout[id];
      const st = placeStyle(p, at[id]);
      el.style.left = st.left;
      el.style.top = st.top;
      el.style.translate = st.translate;
      el.style.setProperty("--s", String(p.s));
    }
    // The element being dragged in the layout editor sits exactly where the pointer holds it (CSS px), whatever its
    // place works out to on the way; the others are laid out around the place it would take.
    if (held) {
      const el = this.els[held.id];
      el.style.left = `${held.left}px`;
      el.style.top = `${held.top}px`;
      el.style.translate = "none";
    }
    this.fit();
  }

  /**
   * Moves any element that a big HUD scale or element size pushed past the screen's edge back onto it, and the items
   * count clear of the timer (margins, so the stored layout is untouched). On layout changes, on resize, and when an element's size changes (fitWatch): reads
   * every box first, then writes.
   */
  private fit(): void {
    const vw = innerWidth;
    const vh = innerHeight;
    const moves: [HTMLElement, { dx: number; dy: number }][] = [];
    const unmoved = (id: HudElId) => {
      const r = this.els[id].getBoundingClientRect();
      const old = this.shift.get(this.els[id]) ?? { dx: 0, dy: 0 };
      return { left: r.left - old.dx, top: r.top - old.dy, width: r.width, height: r.height };
    };
    for (const { id } of HUD_ELEMENTS) {
      const el = this.els[id];
      const r = unmoved(id);
      if (!r.width && !r.height) continue; // not shown (off, or no HUD on screen)
      const old = this.shift.get(el) ?? { dx: 0, dy: 0 };
      const n = keepOnScreen(r, vw, vh, EDGE_PAD);
      if (id === "items") n.dx += clearOfTimer(this.placed ?? this.p.hud.layout, r, unmoved("timer"));
      if (n.dx !== old.dx || n.dy !== old.dy) moves.push([el, n]);
    }
    for (const [el, n] of moves) {
      this.shift.set(el, n);
      el.style.marginLeft = n.dx ? `${n.dx}px` : "";
      el.style.marginTop = n.dy ? `${n.dy}px` : "";
    }
  }

  private applyPrefs(p: Prefs): void {
    this.p = p;
    const r = this.root;
    r.style.setProperty("--hud-scale", String(p.hud.scale));
    for (const { id } of HUD_ELEMENTS) this.els[id].classList.toggle("off", !p.hud.layout[id].on);
    this.placeAll(p.hud.layout);
    this.graph.visible = p.hud.layout.graph.on;
    this.keys.visible = this.editing || p.hud.layout.keys.on;
    this.trainerView.configure(p.hud.strafeTrainer);
    this.trainer.smoothing = p.hud.strafeTrainer.smoothing;
    this.trainer.zone = p.hud.strafeTrainer.style === "bar" ? 10 : p.hud.strafeTrainer.zone;
    this.keys.configure(p.hud.keys);
    this.ghostKeys.configure({ ...p.hud.keys, pressed: GHOST_COLOR });
    renderCrosshair(this.xhair, p.crosshair);
    this.drawSsj(); // (fields may have changed)
    this.drawJhud();
    this.drawPractice(); // (its keys)
    this.shown = Hud.blank();
    this.timeFace.set("");
    this.speedClass = "?";
    this.glowStep = -1;
    this.placeGauntlet();
    if (!this.glowOn() && this.glowEl) {
      this.glowEl.remove();
      this.glowEl = null;
    }
  }

  private setEditing(on: boolean): void {
    this.editing = on;
    if (on) {
      this.graph.demo();
      this.keys.preview(PREVIEW_BITS);
      this.ghostKeys.preview(PREVIEW_BITS);
    } else this.resetTicks();
    this.drawAmmo();
    this.drawSpecs();
    this.drawPractice();
    this.drawItems();
    this.drawTas();
    this.applyPrefs(this.p);
  }

  /**
   * The TAS style's tools as they are now (main.ts, every frame there), or null in any other style. With the strafer on,
   * strafes and sync say nothing about you, so they go.
   */
  setTas(v: TasView | null): void {
    this.tasView = v;
    this.card.pops.inTas = !!v;
    this.drawTas();
  }
  private tasView: TasView | null = null;
  private tasPanel = new TasPanel();
  private tasShown: boolean | null = null;

  private drawTas(): void {
    const v = this.tasView ?? (this.editing ? TAS_DEMO : null);
    if (v) this.tasPanel.render(v, bindLabel);
    if (!!v !== this.tasShown) this.els.tas.classList.toggle("empty", !(this.tasShown = !!v));
    this.root.classList.toggle("tas-strafer", !!this.tasView && this.tasView.strafer !== "off");
  }

  /** Jump stats: a reported jump (ssj/index.ts LiveSsj via session.ts). Shown until the next one. */
  setJumpStats(r: SsjReport | null): void {
    this.ssjLast = r;
    this.drawSsj();
  }

  /** JHUD: a jump (ssj/index.ts LiveSsj via session.ts); null clears it. Up until the next jump, or JHUD_HOLD. */
  setJhud(r: JhudReport | null): void {
    this.jhudLast = r;
    this.jhudUntil = r ? performance.now() + JHUD_HOLD * 1000 : 0;
    this.drawJhud();
  }

  private drawJhud(): void {
    this.els.jhud.classList.toggle("empty", !this.jhudView.show(this.editing ? JHUD_DEMO : this.jhudLast, this.p.hud.jhud));
  }

  setStartPre(speed: number | null): void {
    this.startPre = speed;
    this.drawSsj();
  }

  setMovementStats(reading: MovementReading): void {
    this.movement = { ...reading };
    this.drawMovement();
  }

  private drawMovement(): void {
    const r = this.editing ? MOVEMENT_DEMO : this.movement;
    const slow = this.editing || this.p.hud.movement.slowTicks ? r.slow : null;
    const offset = r.offset || slow !== null ? JSON.stringify([r.offset, slow]) : "";
    if (offset !== this.movementShown.offset) {
      this.movementShown.offset = offset;
      this.offsetEl.replaceChildren(...offsetNodes(r.offset, slow));
    }
    const fjt = r.fjt === null ? "" : String(r.fjt);
    if (fjt !== this.movementShown.fjt) {
      this.movementShown.fjt = fjt;
      this.fjtEl.replaceChildren(...(r.fjt === null ? [] : fjtNodes(r.fjt)));
    }
    this.els.strafeOffsets.classList.toggle("empty", !offset);
    this.els.firstJump.classList.toggle("empty", !fjt);
    const lj = this.ljView.show(r.lj && (this.editing || this.p.hud.movement.lj) ? r.lj : null, this.editing);
    this.els.longJump.classList.toggle("empty", !lj);
  }

  private drawSsj(): void {
    this.drawMovement();
    const speed = this.editing ? 276 : this.startPre;
    const pre = speed === null ? "" : String(speed);
    if (pre !== this.movementShown.pre) {
      this.movementShown.pre = pre;
      this.startPreEl.replaceChildren(...(speed === null ? [] : startPreNodes(speed)));
    }
    this.els.startPre.classList.toggle("empty", speed === null);
    const has = this.ssjView.show(this.editing ? SSJ_DEMO : this.ssjLast, this.p.hud.ssj.fields);
    this.els.jumpStats.classList.toggle("empty", !has);
  }

  /** Opens / closes the layout editor (also bound to the hudEditor key, default F2). */
  toggleEditor(): void {
    this.editor.toggle();
  }

  setInfo(map: string, style: string, tickrate: number): void {
    if (this.info?.map !== map || this.info?.style !== style) this.setStartPre(null);
    this.info = { map, style, tickrate };
    this.drawMapLine();
    this.graph.setTickRate(tickrate);
  }

  // --- ammo: the clip in big HUD digits with a small round beside it, CS:S's corner readout in our own type. No
  // reserve (it's infinite: research/WEAPONS.md), no weapon name. Low clip tints it, empty turns it red, a reload dims
  // it (a shotgun's count climbs shell by shell while dim). Hidden with the knife; the layout editor shows a sample.
  private ammoNum = text();
  private ammoEl = h("div.hud-ammo", null, h("span.ammo-num", null, this.ammoNum), ammoGlyph());
  private ammo: AmmoState | null = null;

  /** The gun's clip (null: the knife or no weapon, the readout hides). Call on change; cheap when unchanged. */
  setAmmo(a: AmmoState | null): void {
    const o = this.ammo;
    if (o === a || (o && a && o.clip === a.clip && o.size === a.size && o.reloading === a.reloading)) return;
    this.ammo = a ? { ...a } : null;
    this.drawAmmo();
  }

  private drawAmmo(): void {
    const a = this.ammo ?? (this.editing ? { clip: 30, size: 30, reloading: false } : null);
    this.els.ammo.classList.toggle("empty", !a);
    if (!a) return;
    const clip = Math.max(0, a.clip);
    this.ammoNum.data = String(clip);
    const el = this.ammoEl.classList;
    el.toggle("reloading", a.reloading);
    el.toggle("out", !a.reloading && clip === 0);
    el.toggle("low", !a.reloading && clip > 0 && clip <= lowClip(a.size));
  }

  // --- items: how many of a map's things you hold (collectibles.ts), yours or the watched player's.
  private itemsView = new ItemsView();
  private items: ItemCount | null = null;

  /**
   * The count (null: none here, the element hides); `landed`: an item was picked up since the last call. Every frame on
   * the maps that have items (session.ts), cheap when unchanged.
   */
  setItems(c: ItemCount | null, landed = false): void {
    const o = this.items;
    if (!landed && (o === c || (o && c && o.have === c.have && o.of === c.of && o.kind === c.kind))) return;
    this.items = c;
    if (!this.spectated) this.drawItems(landed);
  }

  /** The watched player's count, from their feed (net/mp.ts); a client that sends none has none shown. */
  setWatchedItems(c: ItemCount | null, landed = false): void {
    this.watchedItems = c;
    this.drawItems(landed);
  }
  private watchedItems: ItemCount | null = null;

  private drawItems(landed = false): void {
    const shown = this.itemsView.show(this.editing ? ITEMS_DEMO : this.spectated ? this.watchedItems : this.items, landed && !this.editing);
    this.els.items.classList.toggle("empty", !shown);
  }

  // --- spectators: who is watching you in a room (or, while you spectate, who else watches them), plain white lines on
  // the left like a CS:S server's spectator list (net/spectators.ts). Hidden when nobody is; a sample while editing.
  private specEl = h("div.hud-specs");
  private specNames: readonly string[] = [];
  private specShown = "";

  /** Names watching (net/mp.ts, 5 Hz); empty hides the list. Cheap when unchanged. */
  setSpectators(names: readonly string[]): void {
    this.specNames = names;
    this.drawSpecs();
  }

  private drawSpecs(): void {
    const lines = spectatorLines(this.editing && !this.specNames.length ? SPEC_DEMO : this.specNames);
    const key = lines.join("\n");
    if (key === this.specShown) return;
    this.specShown = key;
    this.specEl.replaceChildren(...lines.map((t, i) => h(i ? "div.spec-name" : "div.spec-head", null, t)));
    this.els.spectators.classList.toggle("empty", !lines.length);
  }

  /**
   * This attempt is practice ("Practice", "Practice · noclip"; session.ts, every frame): the line under the crosshair
   * and the yellow timer. Null: a run that counts. Cheap when unchanged. `warn`: a second line, for a run the player may
   * well think counts; shown even with the Practice element turned off.
   */
  /** Hold jump (toggle) is on: a small line under the speed (it doesn't move the readout or change its box). */
  setJumpHeld(on: boolean): void {
    this.jumpHeldEl.classList.toggle("on", on);
  }

  setPractice(label: string | null, segmented = false, warn: string | null = null): void {
    if (label === this.practiceLabel && segmented === this.segmentLine && warn === this.practiceWarn) return;
    this.practiceLabel = label;
    this.practiceWarn = warn;
    // A Segmented run's line ("Segmented · 2 loads") sits in the same place but the run counts: no yellow timer.
    this.segmentLine = segmented;
    this.drawPractice();
  }
  private segmentLine = false;

  /**
   * The Practice line and the yellow timer: your attempt's (setPractice), or while spectating the watched player's
   * (setSpectated, 0.0.44): their practice attempt is yellow and says Practice, their Segmented or TAS run says its style (the
   * room doesn't send the load count). Yours stays as it was for when you're back.
   */
  private drawPractice(): void {
    const line = practiceLine({ label: this.practiceLabel, segmented: this.segmentLine, warn: this.practiceWarn }, this.spectated);
    const { label: real, segmented, warn, yellow } = line;
    const label = real ?? (this.editing ? "Practice" : null);
    this.practiceOn = yellow;
    this.timerEl.classList.toggle("practice", this.practiceOn);
    this.els.practice.classList.toggle("segmented", segmented);
    this.practiceText.data = label ?? "";
    this.practiceWarnText.data = warn ?? "";
    this.practiceKeysText.data = (this.p.practice.showKeys ? practiceKeys(this.editing ? { ...line, yellow: true } : line, !this.spectated, bindLabel) : null) ?? "";
    this.els.practice.classList.toggle("empty", !label);
    this.els.practice.classList.toggle("warn", !!warn);
  }

  /** Debug hook opted in outside dev (session.ts): a small corner badge, runs are practice only. */
  showDebugBadge(): void {
    if (this.root.querySelector("#hud-debug")) return;
    this.root.append(h("div#hud-debug", { title: "Debug mode: runs are practice only (not submitted or saved as PBs)" }, "debug"));
  }

  // --- tiers: "bhop_badges · T5 · Normal · 100 tick" (map line)
  private info: { map: string; style: string; tickrate: number } | null = null;
  /** Map tier (clamped 1..10; null = unrated "T?"); undefined until known. */
  private tier: number | null | undefined = undefined;

  setTier(tier: number | null): void {
    this.tier = clampTier(tier);
    this.drawMapLine();
  }

  private drawMapLine(): void {
    const i = this.info;
    if (!i) return;
    const tier = this.tier !== undefined ? [h("span", null, " · "), h(`span.hud-tier${this.tier ? `.t${this.tier}` : ""}`, { title: tierName(this.tier) }, tierLabel(this.tier))] : [];
    this.mapLine.replaceChildren(h("b", null, i.map), ...tier, h("span", null, ` · ${i.style} · ${i.tickrate} tick`));
  }

  /** The world record of the board being run (seconds; null: none known). A finish under it shows as a provisional WR. */
  setWorldRecord(time: number | null): void {
    this.wr = time;
  }

  /** A finish in `time` would beat the world record we know of. */
  beatsRecord(time: number): boolean {
    return this.wr !== null && time < this.wr;
  }

  // -------------------------------------------------------------------------------------------
  // Per-tick feed (the API session.ts uses)

  /**
   * One simulated tick: `cmd` is exactly what core.step received, `state` the post-tick state.
   * Drives the keys overlay, speed graph (jump marks) and sync bar; the jump stats element is fed by session.ts (setJumpStats).
   */
  tick(cmd: TickCmd, state: PlayerState, events: number, trainer?: { settings: Settings; noclip?: boolean; turnYaw?: number }): void {
    // A room's spectators get exactly this feed (net/spectate-input.ts), the layout editor open or not.
    if (trainer) this.tap?.tick(cmd, state, events, trainer);
    if (this.editing) return;
    // Spectating: the watched player's feed drives the per-tick readouts (watchedTick). A player whose client sends
    // none (older clients, native) only has position and speed in the room's samples: the graph draws that speed, and
    // the keys, trainer and jump readouts stay hidden (net.css).
    if (this.spectated) return void (this.watching || this.graph.push(this.spectated.speed));
    const v = state.velocity;
    const speed = Math.sqrt(v[0] * v[0] + v[1] * v[1]);
    this.feed(cmd, {
      airSpeedGain: state.airSpeedGain, airBestGain: state.airBestGain,
      speed, velYaw: Math.atan2(v[1], v[0]) * 180 / Math.PI, grounded: state.grounded, onLadder: state.onLadder, tick: state.tick,
      dt: trainer?.settings.tickInterval ?? NaN, maxSpeed: trainer?.settings.maxSpeed ?? NaN, airAccelerate: trainer?.settings.airAccelerate ?? NaN,
      interrupted: !!trainer?.noclip || !!(events & (EVENT_TELEPORTED | EVENT_RESPAWNED)), jumped: (events & EVENT_JUMPED) !== 0,
      ...(trainer?.turnYaw !== undefined ? { turnYaw: trainer.turnYaw } : {}),
    }, !!trainer);
  }

  private feed(cmd: TickCmd, s: TrainerSample, trainer: boolean): void {
    if (trainer && this.p.hud.layout.strafeTrainer.on) this.trainer.feed(cmd, s);
    else this.trainer.reset();
    const jump = this.trainer.takeLanding();
    if (jump !== null && this.p.hud.strafeTrainer.sound) sfx("count_tick", 1.6, TRAINER_PITCH[trainerZone(jump, this.trainer.zone)]);
    this.keys.feed(cmd.buttons, cmd.yaw);
    this.graph.push(s.speed);
    this.jumps.feed(cmd.side, cmd.yaw, s.speed, s.grounded, !!s.jumped);
  }

  /** Taps the per-tick feed and its resets for a room's spectators (net/mp.ts). */
  tap: { tick(cmd: TickCmd, state: PlayerState, events: number, o: { settings: Settings; noclip?: boolean; turnYaw?: number }): void; reset(): void } | null = null;
  /** The watched player's feed is coming (net/mp.ts): the per-tick readouts are theirs, from watchedTick. */
  private watching = false;

  /** Spectating: whether the watched player's feed is coming (their keys and jump readouts show, net.css). */
  setWatching(on: boolean): void {
    if (on === this.watching) return;
    this.watching = on;
    this.clearTicks();
    this.setJumpStats(null);
    this.setJhud(null);
    this.setStartPre(null);
    this.setWatchedItems(null);
  }

  /** One tick of the watched player's feed (net/spectate-input.ts InputFeed), as their own HUD got it. */
  watchedTick(t: NetInputTick, s: InputSettings): void {
    if (this.editing) return;
    // Their restart (their HUD's resetTicks): what their own screen drops then, as LiveSsj.reset clears the JHUD.
    if (t.state & IS_RESET) this.clearTicks(), this.setJhud(null);
    const w = watchedSample(t, s);
    this.feed(w.cmd, w.sample, true);
  }

  /** Forget per-tick history (restart, replay seek, watch start/exit). */
  resetTicks(): void {
    this.tap?.reset();
    this.clearTicks();
  }

  private clearTicks(): void {
    this.keys.reset();
    this.ghostKeys.reset();
    this.graph.reset();
    this.jumps.reset();
    this.trainer.reset();
    this.ghostAt = -1;
    // The speed's gain/loss smoothing must not run across a teleport (a restart showed a red "0").
    this.accel = 0;
    this.lastSpeed = 0;
    this.lastT = performance.now();
    this.pendingGain = null;
    this.milestone = 0;
    this.splitHold = 0;
    this.ghostSign = 0;
  }

  /**
   * A restart (session.ts onReset after a run had time on the clock): the digits roll back to zero and the speed drops
   * to its idle look. One short transform, no blur. The sound plays with reduced motion too.
   */
  restarted(): void {
    if (this.editing || this.spectated) return;
    sfx("restart");
    if (reducedMotion()) return;
    const t = this.timeFace.el;
    t.getAnimations().forEach((a) => a.cancel());
    t.animate({ transform: ["translateY(-0.55em)", "translateY(0.12em)", "none"], opacity: [0.2, 1, 1], offset: [0, 0.7, 1] }, { duration: 160, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)" });
  }

  /** Leaving the start zone: the timer kicks (a quick horizontal squash back to size) and the zone line wipes out. */
  private ignite(): void {
    if (reducedMotion()) return;
    this.timeFace.el.animate({ transform: ["scaleX(1.15)", "none"] }, { duration: 160, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)" });
    this.zoneLine.animate({ transform: ["scaleX(1)", "scaleX(2.4)"], opacity: [1, 0] }, { duration: 320, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
  }

  /** Commands of the PB ghost for `track` (null removes it). */
  setGhostInputs(track: number, inputs: GhostInputs | null): void {
    if (inputs) this.ghostIn.set(track, inputs);
    else this.ghostIn.delete(track);
    this.ghostAt = -1;
  }

  private feedGhost(track: number, tick: number | null | undefined): boolean {
    const g = tick === null || tick === undefined ? undefined : this.ghostIn.get(track);
    if (!g || tick === null || tick === undefined) return false;
    const n = g.buttons.length;
    if (track !== this.ghostTrack || this.ghostAt < 0 || tick < this.ghostAt || tick - this.ghostAt > 64) {
      const i = Math.min(n - 1, tick - 1);
      this.ghostKeys.reset(i >= 0 ? g.buttons[i] : 0, i >= 0 ? g.yaw[i] : NaN);
      this.ghostTrack = track;
      this.ghostAt = tick;
    }
    for (let t = this.ghostAt + 1; t <= tick; t++) if (t - 1 < n) this.ghostKeys.feed(g.buttons[t - 1], g.yaw[t - 1]);
    this.ghostAt = tick;
    return true;
  }

  /**
   * Spectating (net/mp.ts, per rendered frame): the watched player's speed and timer show in your HUD in place of
   * yours, and the speed graph draws their speed (tick); null gives them back. Your own run's other readouts hide
   * meanwhile (net.css body.mp-spectating).
   */
  setSpectated(v: Spectated | null): void {
    const was = this.spectated;
    this.spectated = v;
    if (!was !== !v || (was && v && (!!was.practice !== !!v.practice || !!was.segmented !== !!v.segmented || was.style !== v.style || (was.slow ?? null) !== (v.slow ?? null)))) this.drawPractice();
    if (!was !== !v) this.drawItems();
  }

  // -------------------------------------------------------------------------------------------
  // Per-frame update

  /** `frames`: game frames this update covers (the uncapped loop draws the HUD once per display frame), for the FPS readout. */
  update(frame: HudFrame, frames = 1): void {
    const sp0 = this.spectated;
    const f = this.editing ? { ...DEMO, place: this.p.hud.place === "place" ? "#4" : this.p.hud.place === "top" ? DEMO.place : null } : sp0 ? { ...frame, speed: sp0.speed, status: sp0.status, time: sp0.time, inStart: sp0.inStart, split: null, place: null, stage: null } : frame;
    const s = this.shown;
    const now = performance.now();

    // Speed + gain/loss color (smoothed rate of change so it doesn't flicker).
    const dt = Math.max(1, now - this.lastT) / 1000;
    this.lastT = now;
    this.accel = this.accel * 0.75 + ((f.speed - this.lastSpeed) / dt) * 0.25;
    this.lastSpeed = f.speed;
    const sc = !this.p.hud.speedColors || this.editing ? "" : this.accel > 15 ? "gain" : this.accel < -15 ? "loss" : "";
    if (sc !== this.speedClass) {
      this.speedClass = sc;
      this.speedEl.className = `hud-speed ${sc}`;
    }
    const sp = String(Math.round(f.speed));
    if (sp !== s.speed) this.speedNum.data = s.speed = sp;
    // A jump's gain floats off the number; crossing 300 / 400 / 500 ... in a run pulses it once.
    if (this.pendingGain !== null) {
      this.gainTick(this.pendingGain);
      this.pendingGain = null;
    }
    if (f.status === "running" && !this.editing) {
      const m = Math.floor(f.speed / MILESTONE_STEP) * MILESTONE_STEP;
      if (m >= MILESTONE_FROM && m > this.milestone) {
        this.milestone = m;
        this.pulseSpeed();
        if (!sp0 && prefs.get().audio.speedNotes) runSounds.speed(m);
      }
    }
    this.edgeGlow(f.speed);
    if (this.jhudUntil && now >= this.jhudUntil) this.setJhud(null);

    // Tick-driven widgets (each touches the DOM only if it changed).
    this.keys.render();
    const ghost = this.editing || (this.p.showGhost && this.p.hud.layout.ghostKeys.on && this.feedGhost(frame.track ?? 0, frame.ghostTick));
    if (ghost !== s.ghost) this.els.ghostKeys.classList.toggle("empty", !(s.ghost = ghost));
    if (ghost) this.ghostKeys.render();
    this.graph.render();
    if (this.editing) this.trainerView.render({ cue: "good", pace: 100, side: 0, gain: 1 }, 100);
    else if (this.p.hud.layout.strafeTrainer.on) this.trainerView.render(this.trainer.reading, this.trainer.lastJump);
    // Hide above (Settings → Trainer & stats → Strafe trainer): over the player's speed limit it's hidden until they slow down.
    const above = !this.editing && aboveSpeed(f.speed, this.p.hud.strafeTrainer.hideAbove);
    if (above !== s.trainerAbove) this.trainerView.el.classList.toggle("st-above", (s.trainerAbove = above));
    const sync = this.editing ? 87 : this.p.hud.layout.sync.on ? Math.round(this.jumps.sync) : s.sync;
    if (sync !== s.sync) {
      s.sync = sync;
      this.syncText.data = `${sync}%`;
      this.syncFill.style.transform = `scaleX(${sync / 100})`;
      this.syncFill.className = `sync-fill ${sync >= 85 ? "good" : sync >= 65 ? "ok" : "bad"}`;
    }

    // FPS (updated twice a second).
    this.frames += frames;
    if (now - this.fpsT > 500) {
      this.fpsText.data = String(Math.round((this.frames * 1000) / (now - this.fpsT)));
      const ping = prefs.get().hud.netGraph ? this.pingMs?.() ?? null : null;
      this.pingText.data = ping !== null && ping > 0 ? ` · ${Math.round(ping)} ms` : "";
      this.frames = 0;
      this.fpsT = now;
    }

    if (frame.status !== "finished" && this.card.shown) this.hideCard();
    // Notifications hold celebrations while a run is going (on change only: nothing per frame).
    const running = frame.status === "running";
    if (running !== this.runActive) setRunActive((this.runActive = running));
    this.card.pops.starting = (frame.pending ?? 0) > 0;

    // Timer / start-zone state. In the start zone: a dim zero over a zone-green line (no pill).
    let state: string = f.status;
    if (f.status === "idle") state = f.hasZones === false ? "nozones" : f.inStart ? "start" : "idle";
    if (state !== s.state) {
      if (s.state === "start" && state === "running" && !this.editing && !this.spectated) this.ignite();
      this.timerEl.className = `hud-timer ${(s.state = state)}${this.practiceOn ? " practice" : ""}`;
    }
    const time = state === "nozones" ? "No zones on this map" : formatTime(f.status === "idle" ? (f.pending ?? 0) : f.time);
    if (time !== s.time) this.timeFace.set((s.time = time));

    // Split: the live ghost delta, except for a moment after a stage, when it holds that stage's delta (split()).
    if (now >= this.splitHold) {
      if (this.splitHold) {
        this.splitHold = 0;
        this.splitEl.classList.remove("hold");
      }
      const split = f.split === null ? "" : formatDelta(f.split);
      if (split !== s.split) {
        this.splitText.data = s.split = split;
        const side = f.split === null ? "" : f.split <= 0 ? "ahead" : "behind";
        if (this.splitEl.className !== `hud-split ${side}`) this.splitEl.className = `hud-split ${side}`;
      }
      // Ahead turns to behind (or back): one nudge, on the change only.
      const sign = f.split === null || f.status !== "running" ? 0 : f.split <= 0 ? -1 : 1;
      if (sign && this.ghostSign && sign !== this.ghostSign && !reducedMotion()) nudge(this.splitEl);
      this.ghostSign = sign;
    }
    // Your speed against the ghost's. (A number compare first: the text is made only when it changes.)
    const gs = f.ghostSpeed === null || f.ghostSpeed === undefined || this.spectated ? NaN : Math.round(f.ghostSpeed) + 0;
    if (gs !== this.gspeedShown && !(gs !== gs && this.gspeedShown !== this.gspeedShown)) {
      this.gspeedShown = gs;
      if (gs === gs) {
        this.gspeedText.data = formatSpeedDiff(gs);
        const side = `hud-gspeed${gs > 0 ? " ahead" : gs < 0 ? " behind" : ""}`;
        if (this.gspeedEl.className !== side) this.gspeedEl.className = side;
      }
      this.els.ghostSpeed.classList.toggle("empty", gs !== gs);
    }
    // The leaderboard place beside it (its own colour: it isn't ahead or behind anything).
    const place = f.place ?? "";
    if (place !== s.place) this.placeText.data = s.place = place;
    const splitEmpty = !s.split && !place;
    if (splitEmpty !== s.splitEmpty) this.els.split.classList.toggle("empty", (s.splitEmpty = splitEmpty));

    const track = f.track ? trackName(f.track) : "";
    if (track !== s.track) {
      this.trackText.data = s.track = track;
      this.els.track.classList.toggle("empty", !track);
    }
    const stage = f.stage && f.status !== "idle" ? f.stage : "";
    if (stage !== s.stage) {
      const old = s.stage;
      this.stageText.data = s.stage = stage;
      this.els.stage.classList.toggle("empty", !stage);
      // "Stage 2/5" -> "Stage 3/5" during a run ticks over like an odometer.
      if (old && old !== "?" && stage && f.status === "running" && !this.editing) this.odometer(old);
    }

    const audio = prefs.get().audio;
    const perfHidden = f.perf === undefined || (!audio.perfHud && !audio.perfectIndicator);
    const perfOn = audio.perfHud ? `perf ${f.perf == null ? "—" : `${f.perf.toFixed(1)}%`}` : "";
    const perfect = audio.perfectIndicator && f.perfectHop ? "Perfect" : "";
    const perf = `${perfHidden ? 1 : 0}${this.p.hud.layout.sync.on ? 1 : 0}|${perfOn && perfect ? `${perfOn}  ${perfect}` : perfOn || perfect}`;
    if (perf !== s.perf) {
      s.perf = perf;
      this.perfText.data = perf.slice(3);
      const none = perfHidden || !this.perfText.data;
      this.perfEl.hidden = none;
      this.statPerf.hidden = this.p.hud.layout.sync.on || none;
      this.statPerf.textContent = this.perfText.data;
    }
    const stats = f.status === "idle" ? "" : `${f.jumps}|${f.strafes}|${f.sync.toFixed(1)}`;
    if (stats !== s.stats) {
      s.stats = stats;
      this.els.stats.classList.toggle("empty", !stats);
      if (stats) {
        this.statJumps.data = String(f.jumps);
        this.statJumpsWord.data = ` ${countWord(f.jumps, "jump")}`;
        this.statStrafes.data = String(f.strafes);
        this.statStrafesWord.data = ` ${countWord(f.strafes, "strafe")}`;
        this.statSync.data = `${f.sync.toFixed(1)}%`;
      }
    }
    const pb = f.pb === null ? "—" : formatTime(f.pb);
    if (pb !== s.pb && now >= this.pbLocked) this.pbText.data = s.pb = pb;
    // The world record (setWorldRecord, or your own new one: card.onRecord); hidden on a board without one.
    const wr = this.editing ? formatTime(DEMO_WR) : this.wr === null ? "" : formatTime(this.wr);
    if (wr !== s.wr) {
      this.wrText.data = s.wr = wr;
      this.els.wr.classList.toggle("empty", !wr);
    }
    if (liveVars.on || liveVars.version !== this.liveVersion) this.writeLive({ speed: sp, sync: String(Math.round(f.sync)), jumps: String(f.jumps), strafes: String(f.strafes) });

    if (this.gauntlet && !this.editing) {
      const line = hudLine(this.gauntlet, { running: f.status === "running" && (f.track ?? 0) === 0, time: f.time });
      const d = line.delta === null ? "" : formatDelta(line.delta);
      const key = `${line.text}|${d}`;
      if (key !== this.gauntletShown) {
        this.gauntletShown = key;
        this.gauntletText.data = line.text;
        this.gauntletDelta.textContent = d;
        this.gauntletDelta.className = `hud-g-delta${line.delta === null ? "" : line.delta <= 0 ? " ahead" : " behind"}`;
      }
    }
  }

  /** Custom CSS's live numbers: only those its CSS mentions, only when they change. */
  private writeLive(v: Record<LiveVar, string>): void {
    if (liveVars.version !== this.liveVersion) {
      this.liveVersion = liveVars.version;
      this.liveEls = [this.root, document.getElementById("custom-art")].filter((e): e is HTMLElement => !!e);
      for (const el of this.liveEls) for (const k of LIVE_VARS) if (!liveVars[k]) el.style.removeProperty(`--hud-${k}`);
      this.live = { speed: "", sync: "", jumps: "", strafes: "" };
    }
    for (const k of LIVE_VARS) {
      if (!liveVars[k] || v[k] === this.live[k]) continue;
      this.live[k] = v[k];
      for (const el of this.liveEls) el.style.setProperty(`--hud-${k}`, v[k]);
    }
  }

  /** Gauntlet mode's line under the timer (null removes it). Set again when the progress changes (the PB arrives). */
  setGauntlet(p: GauntletProgress | null): void {
    this.gauntlet = p;
    this.gauntletShown = "";
    this.placeGauntlet();
  }

  /** The Daily Challenge's line under the map line (daily/mode.ts); null removes it. */
  setDaily(text: string | null): void {
    if (text === null) return void this.dailyEl.remove();
    if (this.dailyEl.textContent !== text) this.dailyEl.textContent = text;
    const host = this.p.hud.layout.map.on ? this.els.map : this.els.timer;
    if (this.dailyEl.parentElement !== host) host.append(this.dailyEl);
  }

  /** The line sits under the map line (top left by default), or under the timer when the map line is off. */
  private placeGauntlet(): void {
    if (!this.gauntlet) return void this.gauntletEl.remove();
    const host = this.p.hud.layout.map.on ? this.els.map : this.els.timer;
    if (this.gauntletEl.parentElement !== host) host.append(this.gauntletEl);
  }

  /** The result is on screen (a mode's line goes under it with setCardExtra; else it says it in a toast). */
  get cardShown(): boolean {
    return this.card.shown;
  }

  /** The result's last line ("R to go again"): replaced, or hidden with null. Back to normal with the next result. */
  setCardHint(text: string | null): void {
    this.card.setHint(text);
  }

  /** The result is a first PB or a new one. */
  get cardIsPB(): boolean {
    return this.card.isPB;
  }

  /** The result's rows: go again, and the next map on Enter (next-map-mode.ts). They go when the result does. */
  setCardNext(n: ResultNext): void {
    this.card.setNext(n);
  }

  // -------------------------------------------------------------------------------------------
  // Run feedback: gain ticks, milestones, splits at the crosshair (design audit ingame.md P4, P5)

  private gainTick(gain: number): void {
    if (!this.p.hud.gainTicks || Math.abs(gain) < GAIN_MIN || this.editing || this.spectated) return;
    const el = this.gainEl;
    el.textContent = `${gain > 0 ? "+" : "-"}${Math.round(Math.abs(gain))}`;
    el.className = `gain-tick ${gain > 0 ? "up" : "down"}`;
    el.getAnimations().forEach((a) => a.cancel());
    if (reducedMotion()) {
      el.animate({ opacity: [1, 0] }, { duration: 450, easing: "ease-in", fill: "forwards" });
      return;
    }
    el.animate(
      [
        { transform: "translateY(0.15em)", opacity: 1 },
        { transform: "translateY(-0.2em)", opacity: 1, offset: 0.35 },
        { transform: "translateY(-0.7em)", opacity: 0 },
      ],
      { duration: 450, easing: "cubic-bezier(0.2, 0.7, 0.4, 1)", fill: "forwards" },
    );
  }

  private pulseSpeed(): void {
    if (reducedMotion()) return;
    const n = this.speedEl.firstElementChild as HTMLElement;
    n.animate({ transform: ["none", "scale(1.1)", "none"] }, { duration: 220, easing: "ease-out" });
  }

  /**
   * A stage / checkpoint split (session.ts): its delta to the PB's split pops in the split element, bright, for 1.5 s,
   * then the live ghost delta takes the element back. Returns false when the HUD can't show it (the split element is
   * off or the UI is hidden): the caller says it in a toast instead. `delta` null: no PB split to compare.
   */
  split(delta: number | null): boolean {
    if (!this.p.hud.layout.split.on || uiHidden()) return false;
    if (delta === null) return true;
    const el = this.splitEl;
    const text = formatDelta(delta);
    this.splitText.data = this.shown.split = text;
    this.els.split.classList.remove("empty");
    this.shown.splitEmpty = false;
    el.className = `hud-split hold ${delta <= 0 ? "ahead" : "behind"}`;
    this.splitHold = performance.now() + SPLIT_HOLD_MS;
    this.ghostSign = 0;
    if (!reducedMotion()) el.animate({ transform: ["scale(1.3)", "none"] }, { ...spring(SPRINGS.bouncy), duration: 260 });
    return true;
  }

  /** The stage line ticks over: the old text slides up and out, the new one comes up from below. */
  private odometer(old: string): void {
    if (reducedMotion()) return;
    const box = this.stageEl;
    const ghost = h("span.stage-old", { "aria-hidden": "true" }, old);
    box.append(ghost);
    const o = { duration: 180, easing: "cubic-bezier(0.3, 0.7, 0.4, 1)" };
    ghost.animate({ transform: ["none", "translateY(-0.9em)"], opacity: [1, 0] }, o).finished.then(() => ghost.remove(), () => ghost.remove());
    (box.firstElementChild as HTMLElement).animate({ transform: ["translateY(0.9em)", "none"], opacity: [0, 1] }, o);
  }

  // -------------------------------------------------------------------------------------------
  // Edge glow (P12): a soft vignette that steps up with speed from 600 u/s. Off by default, never on potato; one
  // opacity write per bucket change.

  private glowOn(): boolean {
    return !!this.p.hud.edgeGlow && !document.body.classList.contains("potato");
  }

  private edgeGlow(speed: number): void {
    if (!this.glowOn()) return;
    const step = Math.max(0, Math.min(GLOW_STEPS, Math.floor((speed - GLOW_FROM) / GLOW_STEP) + 1));
    if (step === this.glowStep) return;
    this.glowStep = step;
    if (!this.glowEl) {
      this.glowEl = h("div#hud-glow", { "aria-hidden": "true" });
      this.root.prepend(this.glowEl);
    }
    this.glowEl.style.opacity = String((step / GLOW_STEPS) * 0.9);
  }

  /**
   * A toast in game (notify/: top centre, one at a time). `key`: a newer one with the same key updates it in place.
   * `tone` "bad": an error (red !, its own sound).
   */
  toast(msg: string, ms = 3000, key?: string, tone?: "info" | "good" | "bad"): void {
    notifyToast(msg, { ms, key, tone });
  }

  // -------------------------------------------------------------------------------------------
  // End of run (hud/result.ts): the timer becomes the result

  /** The result. Stays up until the timer leaves "finished" (restart / start zone). */
  runFinished(r: RunResult, submission: SubmissionView = { status: "local" }): void {
    // The time flies from where the HUD timer's digits are (if they're on screen).
    const digits = this.timeFace.el;
    const from = this.p.hud.layout.timer.on && !uiHidden() && digits.isConnected ? digits.getBoundingClientRect() : null;
    this.root.classList.add("result");
    this.card.show(r, { from: from && from.height > 0 ? from : null, wr: this.wr, restartKey: keyHint("restart") });
    // A practice finish keeps the timer's yellow (its line under the time says it wasn't submitted).
    this.card.el.classList.toggle("practice", this.practiceOn);
    this.card.setSubmission(submission);
    if (r.newPB && !r.tooShort && r.previousPB !== null) this.pbLedger(r.previousPB, r.time);
  }

  /**
   * The corner PB readout is the ledger: the old time gets a line through it, then the new time drops in from above and
   * the old one falls away. (session.ts saves the new PB right after; update() leaves the readout alone meanwhile.)
   */
  private pbLedger(old: number, now: number): void {
    for (const t of this.ledgerTimers) clearTimeout(t);
    const val = this.pbVal;
    const box = val.parentElement!;
    const to = formatTime(now);
    this.pbText.data = this.shown.pb = formatTime(old);
    this.pbLocked = performance.now() + 900;
    if (!this.p.hud.layout.pb.on || reducedMotion()) {
      this.pbText.data = this.shown.pb = to;
      return;
    }
    this.ledgerTimers = [
      window.setTimeout(() => val.classList.add("struck"), 450),
      window.setTimeout(() => {
        const was = h("b.pb-val.pb-old.struck", { "aria-hidden": "true" }, val.textContent ?? "");
        box.append(was);
        was.animate({ transform: ["none", "translateY(0.9em) rotate(4deg)"], opacity: [1, 0] }, { duration: 320, easing: "cubic-bezier(0.55, 0, 0.75, 0.3)" }).finished.then(() => was.remove(), () => was.remove());
        val.classList.remove("struck");
        this.pbText.data = this.shown.pb = to;
        val.animate({ transform: ["translateY(-0.9em)", "none"], opacity: [0, 1] }, { ...spring(SPRINGS.pop), fill: "backwards" });
      }, 650),
    ];
  }

  /** Updates the submission line under the result (queued -> verifying -> verified #3). `mine` false: an earlier run's. */
  setSubmission(s: SubmissionView, mine = true): void {
    this.card.setSubmission(s, mine);
  }

  /** Extra content under the result (null: none). Set it when the run finishes; it goes when the result does. */
  setCardExtra(el: Node | null): void {
    this.card.setExtra(el);
  }

  /** The guest's "Keep this run" line under the result (ui/keep-run.ts). */
  setKeepRun(text: string): void {
    if (this.card.shown) this.card.setKeep(text);
  }

  private hideCard(): void {
    this.card.hide();
    this.root.classList.remove("result");
  }
}

function keyHint(action: "restart"): string {
  const code = prefs.get().binds[action][0];
  return code ? keyLabel(code) : "Restart";
}
