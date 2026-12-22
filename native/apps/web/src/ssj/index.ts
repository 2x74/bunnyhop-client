// Jump stats in the game (the !ssj of bhop servers): the live tracker session.ts feeds every tick, the chat line, the
// !ssj command and its panel, and the settings rows the panel shares with Settings → Trainer & stats → Jump stats.
// The formulas are in stats.ts (DOM-free, tested); the HUD element in view.ts; sources in research/SSJ.md.
//
//   session.ts   ssj.feed(cmd, state, events, { inStart, time }) after every tick, ssj.reset(state) on restarts
//   chat         one local system line per reported jump (net/hud.ts postLocalLine: the line a command's ctx.reply
//                writes), solo and rooms, when "Chat" is on
//   console      every reported jump, chat on or off (console/view.ts printConsole)
//   !ssj         chat-commands.ts registry: opens the panel (pauses the game like the HUD editor, resumes on close)

import { EVENT_JUMPED, EVENT_TELEPORTED, type PlayerState } from "../core";
import { registerChatCommand } from "../chat-commands";
import { takeFreeCursor } from "../free-cursor";
import { postLocalLine } from "../net/hud";
import { printConsole } from "../console/view";
import { resumePlay } from "../play-lock";
import type { TickCmd } from "../timer";
import { check, color, group, range, segmented, toggle } from "../ui/controls";
import { h } from "../ui/dom";
import { icon } from "../ui/icons";
import { prefs, type Prefs } from "../ui/settings";
import "../ui/settings.css";
import { DEFAULT_JHUD, HIDE_ABOVE_MAX, JHUD_BANDS, JHUD_SPEED_JUMPS, jhudSpeedLines, speedThresholds, JhudTracker, type JhudBand, type JhudReport } from "./jhud";
import { SSJ_FIELDS, SsjTracker, ssjItems, ssjPassesGain, ssjText, type SsjField, type SsjMode, type SsjReport, type SsjState, StartPreTracker } from "./stats";
import { ssjNodes } from "./view";
import { GainLogs, GainLogTracker, logsCommand } from "./logs";
import type { GainLogReport } from "../net/protocol";
import { dismissOutside } from "../ui/dismiss";

const P = () => prefs.get().hud.ssj;
const up = (fn: (p: Prefs) => void) => prefs.update(fn);

/** The live run's tracker. The state after each tick is the next tick's "before". */
export class LiveSsj {
  private tracker = new SsjTracker(P().mode);
  private pre: SsjState | null = null;
  private startPre = new StartPreTracker();
  private jhud = new JhudTracker();
  /** Every-6th reports for a room's spectators (their "6th jump" and "Every 6th" settings), whatever this mode is. */
  private sixths = new SsjTracker("everySixth");
  /**
   * A room's spectators get this player's reports (net/spectate-input.ts): every jump's (with the JHUD's JSS), every
   * 6th jump's, and the start prespeed.
   */
  relay: ((r: { kind: 1 | 2; ssj: SsjReport & { jss: number | null } } | { kind: 3; speed: number | null }) => void) | null = null;
  /** Gain logs (logs.ts): six-jump windows without turn-bind jumps, to the session (its line, and a room's relay). */
  private logs = new GainLogTracker();
  gainLog: ((r: GainLogReport) => void) | null = null;

  constructor(private report: (r: SsjReport) => void, private reportStartPre: (speed: number | null) => void = () => {}, private reportJhud: (r: JhudReport | null) => void = () => {}) {
    prefs.watch((p) => this.tracker.setMode(p.hud.ssj.mode));
  }

  /** Restart: the count starts over from `state` (the state the next tick starts from). */
  reset(state: PlayerState | null): void {
    this.tracker.reset();
    this.sixths.reset();
    this.logs.reset();
    this.startPre.reset();
    this.reportStartPre(null);
    this.relay?.({ kind: 3, speed: null });
    this.jhud.reset();
    this.reportJhud(null);
    this.pre = state;
  }

  /**
   * A checkpoint teleport, a Segmented load, practice from a replay: play goes on from `state`. The jump count and the
   * stats carry on, as in CS:S, where only standing still starts them over (shavit's
   * !tele is a teleport like a map's, and no SSJ plugin hooks it; research/SSJ.md). The start prespeed starts over.
   */
  moved(state: PlayerState): void {
    this.startPre.reset();
    this.reportStartPre(null);
    this.relay?.({ kind: 3, speed: null });
    this.pre = state;
  }

  /**
   * One simulated tick: `cmd` exactly as stepped, `state` after it. `inStart` / `time`: the timer before the tick (in a
   * start zone; run time if running). `noclip`: practice noclip (not sampled).
   */
  feed(cmd: TickCmd, state: PlayerState, events: number, o: { inStart: boolean; time: number | null; noclip?: boolean }): void {
    const pre = this.pre;
    this.pre = state;
    if (!pre) return;
    const startPre = this.startPre.tick(pre, { jumped: (events & EVENT_JUMPED) !== 0, teleported: (events & EVENT_TELEPORTED) !== 0, ...o });
    if (startPre !== undefined) this.reportStartPre(startPre), this.relay?.({ kind: 3, speed: startPre });
    const r = this.tracker.tick(pre, cmd, { jumped: (events & EVENT_JUMPED) !== 0, ...o });
    if (r) this.report(r);
    const j = this.jhud.tick(pre, cmd, { jumped: (events & EVENT_JUMPED) !== 0, ...o });
    if (j) this.reportJhud(j);
    const six = this.sixths.tick(pre, cmd, { jumped: (events & EVENT_JUMPED) !== 0, ...o });
    if (j && this.jhud.lastSsj) this.relay?.({ kind: 1, ssj: { ...this.jhud.lastSsj, jss: j.jss } });
    if (six) this.relay?.({ kind: 2, ssj: { ...six, jss: null } });
    const log = this.logs.tick(pre, cmd, { jumped: (events & EVENT_JUMPED) !== 0, ...o });
    if (log) this.gainLog?.(log);
  }
}

/** Gain logs (!logs, logs.ts): the console and local chat lines. */
export const gainLogs = new GainLogs(() => prefs.get().hud.logs, {
  console: (text) => printConsole(text),
  chat: (text, items) => void postLocalLine(text, ssjNodes(items, false)),
});

/**
 * A report in the console, always (so earlier jumps can be read back with the chat off), and in the chat if Chat is on
 * and the jump passes the gain filter: "Jump 6 · 1013 u/s (+87) · Gain 87.5% · Sync 92% · 5 strafes".
 */
export function ssjChat(r: SsjReport): void {
  const p = P();
  const text = ssjText(r, p.fields);
  printConsole(text);
  if (!p.chat || !ssjPassesGain(r.gain, p.minGain)) return;
  postLocalLine(text, ssjNodes(ssjItems(r, p.fields), false));
}

// ---------------------------------------------------------------------------------------------
// Settings rows (Settings → Trainer & stats → Jump stats, and the !ssj panel)

const FIELD_LABELS: Record<SsjField, [string, string]> = {
  speed: ["Speed", "Horizontal speed at take-off."],
  diff: ["Difference", "Speed gained since jump 1 (6th jump), jump 6k + 1 (every 6th) or the last jump (every jump)."],
  gain: ["Gain", "How much of the possible air acceleration you got, tick by tick, as SSJ plugins count it."],
  sync: ["Sync", "Air ticks where your strafe added speed."],
  strafes: ["Strafes", "W / A / S / D presses in the air."],
  eff: ["Efficiency", "Gain, times how straight your path was."],
  height: ["Height", "Height difference to the same jump as Difference."],
  time: ["Time", "Run time at the jump."],
};

const MODES: [SsjMode, string][] = [
  ["sixth", "6th jump"],
  ["every", "Every jump"],
  ["everySixth", "Every 6th"],
];

/** The Jump stats rows: chat, HUD element, which jumps, which fields. */
export const ssjRows = (): HTMLElement[] => [...ssjMainRows(), ...gainLogRows()];

export function ssjMainRows(): HTMLElement[] {
  return [
    toggle("In chat", () => P().chat, (v) => up((p) => (p.hud.ssj.chat = v)), {
      hint: "!ssj",
      desc: "A line in chat for each jump picked below. The console gets every one either way, to read back later.",
      keywords: "ssj jump stats speed sixth jump gain sync strafes efficiency chat",
    }),
    toggle("On the HUD", () => prefs.get().hud.layout.jumpStats.on, (v) => up((p) => (p.hud.layout.jumpStats.on = v)), {
      desc: "The same numbers on the HUD. Edit layout moves it.",
      keywords: "ssj jump stats hud element show hide",
    }),
    range("Least gain to show", () => P().minGain, (v) => up((p) => (p.hud.ssj.minGain = Math.round(v))), {
      min: 0, max: 100, step: 5, unit: "%",
      desc: "Chat only shows jumps with at least this gain. 0 shows every jump. !ssj 80 sets it from chat.",
      keywords: "only gain from ssj gain filter minimum threshold only good jumps bash 80 90 chat log",
    }),
    segmented<SsjMode>("Which jumps", () => P().mode, (v) => up((p) => (p.hud.ssj.mode = v)), MODES, {
      desc: "The jump count starts over once you stand still. Hops in the start zone count. 6th jump and Every 6th add up the jumps since the last report.",
      keywords: "ssj mode sixth every repeat usage",
    }),
    h(
      "div.check-grid",
      null,
      ...SSJ_FIELDS.map((f) =>
        check(FIELD_LABELS[f][0], () => P().fields[f], (v) => up((p) => (p.hud.ssj.fields[f] = v)), { desc: FIELD_LABELS[f][1], keywords: `ssj jump stats ${f}` }),
      ),
    ),
  ];
}

/** Gain logs: their own group behind Advanced, the end of the !ssj panel. */
export function gainLogRows(): HTMLElement[] {
  return [
    toggle("Gain logs in servers", () => prefs.get().hud.logs.others, (v) => up((p) => (p.hud.logs.others = v)), {
      hint: "!logs",
      desc: "Every 6 jumps, a line in chat when someone in the server, you included, gets 85% gain or more over those jumps. Normal style only, and jumps turned with turn binds don't count. Each player's game works the numbers out.",
      keywords: "gain logs log spj strafes per jump sync six jumps average chat server others everyone",
    }),
    toggle("All my gain logs", () => prefs.get().hud.logs.own, (v) => up((p) => (p.hud.logs.own = v)), {
      hint: "!logs me",
      desc: "Your own line every 6 jumps, whatever the gain, in any style and solo too.",
      keywords: "gain logs log spj strafes per jump sync six jumps average chat own mine",
    }),
    range("Gain logs from", () => prefs.get().hud.logs.minGain, (v) => up((p) => (p.hud.logs.minGain = Math.round(v))), {
      min: 0, max: 100, step: 5, unit: "%",
      desc: "Only lines with at least this gain. At 0 you get every line of yours, and the server's 85% for everyone's. !logs 90 sets it from chat.",
      keywords: "gain logs filter minimum threshold",
    }),
  ];
}

// ---------------------------------------------------------------------------------------------
// JHUD settings rows (Settings → Trainer & stats, and the !jhud panel)

const J = () => prefs.get().hud.jhud;
const BAND_LABELS: Record<JhudBand, string> = { reallyBad: "Under 60%", bad: "60-70%", meh: "70-80%", good: "80-90%", reallyGood: "90% and up" };

export const jhudRows = (): HTMLElement[] => [...jhudMainRows(), ...jhudLookRows()];

export function jhudMainRows(): HTMLElement[] {
  return [
    toggle("JHUD", () => prefs.get().hud.layout.jhud.on, (v) => up((p) => (p.hud.layout.jhud.on = v)), {
      hint: "!jhud",
      desc: "Speed and gain of every jump, near the crosshair, coloured by how it went. Edit layout moves it.",
      keywords: "jhud jump hud gain speed sync center screen",
    }),
    h(
      "div.check-grid",
      null,
      check("Sync", () => J().sync, (v) => up((p) => (p.hud.jhud.sync = v)), { desc: "Air ticks where your strafe added speed, after the gain.", keywords: "jhud sync" }),
      check("JSS", () => J().jss, (v) => up((p) => (p.hud.jhud.jss = v)), { desc: "How fast you turned against the turn that gains the most at your speed. 100% is ideal.", keywords: "jhud jss strafe speed turn" }),
      check("Strafe analyzer", () => J().analyzer, (v) => up((p) => (p.hud.jhud.analyzer = v)), { desc: "An arrow by the gain: down when you turned too fast, up when too slow.", keywords: "jhud analyzer arrow fast slow" }),
    ),
  ];
}

/** JHUD's colours and limits: behind Advanced in Settings. */
export function jhudLookRows(): HTMLElement[] {
  return [
    range("Speed colours until jump", () => J().speedColors, (v) => up((p) => (p.hud.jhud.speedColors = v)), {
      min: 1,
      max: 16,
      step: 1,
      desc: () => {
        const n = Math.min(J().speedColors, JHUD_SPEED_JUMPS);
        return `Up to this jump the colour says if your speed is on pace; after it, how good the gain was. The plugins use 6, or 16 for Extra Jumps. Jump ${n}: ${speedThresholds(n, J().colors)}. !jhud speeds lists every jump.`;
      },
      keywords: "jhud extra jumps speed colours colors thresholds white table speeds",
    }),
    range("Stop after jump", () => J().cutoff, (v) => up((p) => (p.hud.jhud.cutoff = v)), { min: 0, max: 30, step: 1, desc: "Hides it after this jump, for when you only care about the start. 0 never hides it.", keywords: "jhud cutoff limit" }),
    range("Hide above", () => J().hideAbove, (v) => up((p) => (p.hud.jhud.hideAbove = v)), { min: 0, max: 2000, step: 10, unit: "u/s", inputRange: [0, HIDE_ABOVE_MAX], inputStep: 1, desc: "Hides jumps faster than this, and shows them again once you slow down. 0 never hides it.", keywords: "jhud hide max speed above fast velocity limit cutoff hud_jhud_hideabove" }),
    ...JHUD_BANDS.map((b) => color(BAND_LABELS[b], () => J().colors[b], (v) => up((p) => (p.hud.jhud.colors[b] = v)), { swatches: Object.values(DEFAULT_JHUD.colors), keywords: "jhud colour color gain" })),
  ];
}

// ---------------------------------------------------------------------------------------------
// !ssj and !jhud panels

let open: HTMLDialogElement | null = null;

/** The Jump stats panel over the game. */
export const openSsjPanel = (): void => openPanel("Jump stats", ssjRows());

/** The JHUD panel over the game: the plugin's !jhud menu. */
export const openJhudPanel = (): void => openPanel("JHUD", jhudRows());

/** A settings panel over the game. Play pauses while it's open and resumes when it closes (the HUD editor's way). */
function openPanel(title: string, rows: HTMLElement[]): void {
  if (open) return;
  // From the chat (!ssj) the cursor is already free: play pauses under the panel all the same.
  const relock = !!document.pointerLockElement || takeFreeCursor();
  if (document.pointerLockElement) document.exitPointerLock();
  document.body.classList.add("ssj-open");
  const d = h("dialog.acct-dialog.ssj-dialog", { "aria-label": title }) as HTMLDialogElement;
  let viaClick = false;
  d.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape" && !e.defaultPrevented) (e.preventDefault(), d.close());
  });
  dismissOutside(d, () => ((viaClick = true), d.close()));
  d.addEventListener("close", () => {
    d.remove();
    open = null;
    document.body.classList.remove("ssj-open");
    // A click can take the pointer back (Esc can't: the pause menu shows, as after any Esc).
    if (relock && viaClick) void resumePlay();
  });
  const done = h("button.btn.btn-sm.primary", { type: "button", onclick: () => ((viaClick = true), d.close()) }, "Done");
  d.append(
    h("header.acct-head", null, h("h2", null, title), h("button.acct-close", { type: "button", "aria-label": "Close", onclick: () => ((viaClick = true), d.close()) }, icon("close"))),
    h("div.acct-body.quick-set", null, group(null, ...rows), h("div.acct-actions", null, done)),
  );
  document.body.append(d);
  open = d;
  d.showModal();
  done.focus({ preventScroll: true });
}

registerChatCommand({
  name: "jhud",
  args: "[on|off|speeds]",
  help: "JHUD",
  about: "speed and gain of every jump near the crosshair, coloured by how it went. !jhud opens its settings; !jhud on or off just switches it; !jhud speeds lists the speed each colour starts at, for each jump.",
  group: "more",
  where: "both",
  run: (ctx, arg) => {
    const v = arg.toLowerCase();
    if (!v) return openJhudPanel();
    if (v === "speeds" || v === "speed") return void jhudSpeedLines(J()).forEach((l) => ctx.reply(l));
    if (v !== "on" && v !== "off") return void ctx.reply("Usage: !jhud [on|off|speeds]");
    up((p) => (p.hud.layout.jhud.on = v === "on"));
    ctx.reply(`JHUD ${v}. !jhud for its settings; Edit layout moves it.`);
  },
});
registerChatCommand({
  name: "ssj",
  args: "[on|off|%]",
  help: "jump stats",
  about: "speed, gain and sync on your 6th jump, as a chat line. !ssj opens its settings; !ssj on or off switches the line; !ssj 80 shows only jumps with 80% gain or more, !ssj 0 every jump.",
  group: "more",
  where: "both",
  run: (ctx, arg) => {
    const v = arg.trim().toLowerCase().replace(/%$/, "");
    if (!v) return openSsjPanel();
    if (v === "on" || v === "off") {
      up((p) => (p.hud.ssj.chat = v === "on"));
      return void ctx.reply(v === "on" ? "Jump stats on in chat." : "Jump stats off in chat.");
    }
    const n = Number(v);
    if (!/^\d+(\.\d+)?$/.test(v) || !(n >= 0 && n <= 100)) return void ctx.reply("Usage: !ssj [on|off|gain %], e.g. !ssj 80");
    const min = Math.round(n);
    up((p) => ((p.hud.ssj.minGain = min), (p.hud.ssj.chat = true)));
    ctx.reply(min > 0 ? `Jump stats in chat: only jumps with ${min}% gain or more.` : "Jump stats in chat: every jump.");
  },
});
registerChatCommand({
  name: "logs",
  args: "[on|off|me|%]",
  help: "gain logs",
  about: "every 6 jumps, a chat line with gain, strafes per jump and sync; in servers everyone's at 85% or more show. !logs off turns them off, !logs me shows only yours, !logs 90 only lines with 90% gain or more.",
  group: "more",
  where: "both",
  run: (ctx, arg) => {
    const r = logsCommand(arg, prefs.get().hud.logs);
    if (!r) return void ctx.reply("Usage: !logs [on|off|me|gain %], e.g. !logs 85");
    up((p) => (p.hud.logs = r.next));
    ctx.reply(r.reply);
  },
});
