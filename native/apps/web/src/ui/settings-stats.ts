// Settings → Trainer & stats: the strafe trainer and every jump and strafe read-out (JHUD, strafe timing, jump stats,
// longjumps, scroll feedback). They used to sit in the middle of HUD, among the rows everybody uses.

import * as ui from "./controls";
import { check, color, group, range, segmented, toggle } from "./controls";
import { h } from "./dom";
import { applyTrainerPreset, pickTrainerStyle, prefs, trainerPreset, type Prefs, type TrainerPreset, type TrainerStyle } from "./settings";
import type { SettingsContent } from "./settings-registry";
import { StrafeTrainerView } from "../hud/strafe-trainer-view";
import { trainerZone } from "../hud/strafe-trainer";
import { HIDE_ABOVE_MAX } from "../ssj/jhud";
import { gainLogRows, jhudLookRows, jhudMainRows, ssjMainRows } from "../ssj";
import { longjumpGroup, strafeTimingGroup } from "../movement-stats";

const P = () => prefs.get();
const up = (fn: (p: Prefs) => void) => prefs.update(fn);
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function statsSection(ctx: { refresh: () => void }): SettingsContent {
  // The trainer's preview: a made-up reading swinging through the zones, switching strafe side, so the look and
  // Follow the turn can be judged without a map. Stops once the settings close.
  const trainerPrev = new StrafeTrainerView();
  const trainerBox = h("div.keys-preview.st-preview", { "aria-hidden": "true" }, trainerPrev.el);
  const repaintTrainer = () => {
    trainerPrev.configure(P().hud.strafeTrainer);
    trainerBox.style.setProperty("--s", String(P().hud.layout.strafeTrainer.s));
  };
  repaintTrainer();
  const t0 = performance.now();
  let shown = false;
  const swing = (now: number) => {
    const t = (now - t0) / 1000;
    const side = Math.floor(t / 1.6) % 2 ? -1 : 1;
    const pace = reducedMotion() ? 108 : 100 + 38 * Math.sin(t * 2.3) + 22 * Math.sin(t * 0.7);
    const zone = trainerZone(pace, P().hud.strafeTrainer.zone);
    trainerPrev.render({ cue: zone === "good" ? "good" : pace < 100 ? "slow" : "fast", pace, side, bar: pace, barSide: side, gain: 1 - (pace / 100 - 1) ** 2 }, pace);
    if (trainerBox.isConnected) shown = true;
    if (trainerBox.isConnected || (!shown && now - t0 < 2000)) requestAnimationFrame(swing);
  };
  requestAnimationFrame(swing);
  const tp = (fn: (t: Prefs["hud"]["strafeTrainer"]) => void) => (up((p) => fn(p.hud.strafeTrainer)), repaintTrainer());

  return {
    columns: [
      [
        group(
          "Strafe trainer",
          trainerBox,
          // Its own switch here too (the same one as in Show on screen): setting the trainer up here used to leave it off.
          toggle("Show strafe trainer", () => P().hud.layout.strafeTrainer.on, (v) => (up((p) => (p.hud.layout.strafeTrainer.on = v)), ctx.refresh()), { desc: "On the HUD in every layout preset; !st toggles it in game. Move and resize it in Edit layout.", keywords: "strafetrainer strafe trainer show hide on off enable visible" }),
          // Picking a preset is asking for the trainer: it turns on too.
          segmented<TrainerPreset>("Preset", () => trainerPreset(P().hud.strafeTrainer) as TrainerPreset, (v) => (up((p) => (p.hud.layout.strafeTrainer.on = true)), tp((t) => applyTrainerPreset(t, v)), ctx.refresh()), [
            ["beginner", "Beginner"],
            ["standard", "Standard"],
            ["strict", "Strict"],
          ], { own: false, desc: "Beginner is wide and steady with hints. Strict is tight and quick. Colour, height, dimming and sound stay yours.", keywords: "strafetrainer strafe trainer preset new player beginner easy hard" }),
          // The Gauge is a dial to read by its needle: picking it hides the number (Percentage brings it back), leaving it shows it again.
          segmented<TrainerStyle>("Style", () => P().hud.strafeTrainer.style, (v) => (tp((t) => pickTrainerStyle(t, v)), ctx.refresh()), [
            ["classic", "Classic"],
            ["detailed", "Detailed"],
            ["minimal", "Minimal"],
            ["bar", "Bar"],
            ["gauge", "Gauge"],
            ["arc", "Arc"],
          ], { desc: "Classic is the original thin gauge. Detailed is a thick bar with coloured zones. Minimal is a thin zoned line with a marker. Bar fills from the left when you turn right and from the right when you turn left: stopping short of the middle tick is too slow, passing it is too fast. Its colour is red for speed loss, white for no change, then orange, green and blue for better gain. Gauge is a blue, white and red half dial whose needle lies flat on the left when you don't turn, stands straight up on the green line at 100% and tips right when you turn too fast. On a strafe switch it flicks flat blue when your key changed too early and flat red when it changed with or after your mouse. Arc is the same dial drawn as a thin line in the zone colours.", keywords: "strafetrainer strafe trainer look style bar line fill momentum synchronizer gauge dial needle speedometer meter arc" }),
          color("Trainer colour", () => P().hud.strafeTrainer.color, (v) => tp((t) => (t.color = v)), { desc: "Colour of the marker or needle, percentage and hints. Bar fill uses fixed gain colours. Pick a preset or any colour.", keywords: "strafetrainer strafe trainer colour color" }),
          check("Percentage", () => P().hud.strafeTrainer.showPace, (v) => tp((t) => (t.showPace = v)), { desc: "Show the pace number under the gauge. The Bar look shows your last jump's average instead of the live pace.", keywords: "strafetrainer strafe trainer number percent text" }),
          check("Jump sound", () => P().hud.strafeTrainer.sound, (v) => tp((t) => (t.sound = v)), { desc: "A tick on every jump: high when that jump was on pace, low when it was far off.", keywords: "strafetrainer strafe trainer sound audio tick beep jump" }),
        ),
        group("JHUD", ...jhudMainRows()),
        strafeTimingGroup(),
      ],
      [
        group(
          "Jump stats",
          ...ssjMainRows(),
          toggle("Start Pre", () => P().hud.layout.startPre.on, (v) => up((p) => (p.hud.layout.startPre.on = v)), { desc: "Speed just before your first takeoff from the start zone. Stays until the next start or restart. Edit layout moves it.", keywords: "prestrafe start pre first jump speed" }),
        ),
        longjumpGroup(),
        group(
          "Scroll feedback",
          toggle("Perf% HUD", () => P().audio.perfHud, v => up(p => p.audio.perfHud = v), { desc: "Timer-measured perfect hops beside Sync% in Legit Scroll and EZ Scroll. — until an eligible hop.", keywords: "perf perfect scroll sync hud" }),
          toggle("Perfect hop indicator", () => P().audio.perfectIndicator, v => up(p => p.audio.perfectIndicator = v), { desc: "Brief Perfect text after an eligible one-tick landing hop.", keywords: "perf landing scroll text" }),
        ),
      ],
    ],
    advanced: [
      group(
        "Trainer fine tuning",
        check("Follow the turn", () => P().hud.strafeTrainer.follow, (v) => tp((t) => (t.follow = v)), { when: () => !["bar", "gauge", "arc"].includes(P().hud.strafeTrainer.style), needs: "the Classic, Detailed or Minimal style", desc: "100% sits in the middle and turning faster moves the marker the way you turn. Off: 0% on the left, 200% on the right.", keywords: "strafetrainer strafe trainer centre center middle direction mirror left right" }),
        range("Smoothing", () => P().hud.strafeTrainer.smoothing, (v) => tp((t) => (t.smoothing = v)), { min: 1, max: 20, step: 1, hint: "ticks", desc: "Averages pace over this many ticks. Bar colour always shows this tick's gain. 1 shows each pace tick as it is.", keywords: "strafetrainer strafe trainer smooth average jitter tickrate" }),
        range("On pace within", () => P().hud.strafeTrainer.zone, (v) => tp((t) => (t.zone = v)), { when: () => P().hud.strafeTrainer.style !== "bar", needs: "another style than Bar", min: 2, max: 30, step: 1, unit: "%", desc: "How close to 100% counts as on pace. Amber reaches three times as far.", keywords: "on-pace zone strafetrainer strafe trainer zone width green tolerance" }),
        range("Gauge thickness", () => P().hud.strafeTrainer.height, (v) => tp((t) => (t.height = v)), { min: 0.5, max: 3, step: 0.1, scale: 100, unit: "%", desc: "Thickness of the gauge, or of the Gauge look's needle. Edit layout changes the whole size.", keywords: "height strafetrainer strafe trainer thick thickness bar size" }),
        range("Dim below", () => P().hud.strafeTrainer.dimBelow, (v) => tp((t) => (t.dimBelow = v)), { min: 0, max: 90, step: 5, unit: "%", desc: "The trainer fades while your pace is under this, and between strafes. 0 never fades it.", keywords: "strafetrainer strafe trainer dim fade threshold opacity" }),
        range("Hide above", () => P().hud.strafeTrainer.hideAbove, (v) => tp((t) => (t.hideAbove = v)), { min: 0, max: 2000, step: 10, unit: "u/s", inputRange: [0, HIDE_ABOVE_MAX], inputStep: 1, desc: "The trainer hides while you're faster than this and comes back when you slow down. 0 never hides it.", keywords: "strafetrainer strafe trainer hide max speed above fast velocity limit cutoff hud_trainer_hideabove" }),
        check("Turn hints", () => P().hud.strafeTrainer.hints, (v) => tp((t) => (t.hints = v)), { desc: "Show small turn more and ease turn hints beside the percentage.", keywords: "strafetrainer strafe trainer coaching feedback hints" }),
      ),
      group("JHUD colours and limits", ...jhudLookRows()),
      group("Gain logs", ...gainLogRows()),
    ],
  };
}
