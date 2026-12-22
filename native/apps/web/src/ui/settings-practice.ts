// Settings → Practice: checkpoints, what the world shows (zones, triggers, clips, where you'd land), paint and measuring.
// Paint and Measure register themselves under it (settings-registry.ts `under`).

import { check, color, group, range, segmented, toggle, SWATCHES } from "./controls";
import { prefs, type Prefs } from "./settings";
import type { SettingsContent } from "./settings-registry";
import { DEFAULT_LANDING_COLOR, LANDING_MODES, type LandingMode } from "../landing/prefs";
import { DEFAULT_TRIGGER_PREFS, KINDS, TRIGGER_OPACITY, TRIGGER_STYLES, TRIGGER_THICKNESS, type TriggerStyle } from "../triggers/volumes";

const P = () => prefs.get();
const up = (fn: (p: Prefs) => void) => prefs.update(fn);

export function practiceSection(): SettingsContent {
  const t = () => P().triggers;
  const ut = (fn: (t: Prefs["triggers"]) => void) => up((p) => fn(p.triggers));
  const l = () => P().landing;
  const ul = (fn: (l: Prefs["landing"]) => void) => up((p) => fn(p.landing));
  return {
    columns: [
      [
        group(
          "Checkpoints",
          toggle("Teleport keeps speed", () => P().practice.keepVelocity, (v) => up((p) => (p.practice.keepVelocity = v)), {
            desc: "On: a checkpoint teleport gives you back the speed you saved it with. Off: you arrive standing still.",
            keywords: "checkpoint teleport velocity speed keep zero stop practice",
          }),
          toggle("Keep checkpoints", () => P().practice.keepCheckpoints, (v) => up((p) => (p.practice.keepCheckpoints = v)), {
            desc: "On: your checkpoints stay on this device and come back when you return to the map. Doors and buttons reset. Not for Segmented.",
            keywords: "checkpoint save keep persist remember reload leave map practice cl_cp_keep",
          }),
          toggle("No slide", () => P().practice.noSlide, (v) => up((p) => (p.practice.noSlide = v)), {
            hint: "!noslide",
            desc: "Practice mode only. Landing without a jump stops you dead, for small blocks and KZ jumps. Never in a run that counts.",
            keywords: "noslide no slide stop dead landing kz block friction practice cl_noslide",
          }),
          toggle("Practice keys on screen", () => P().practice.showKeys, (v) => up((p) => (p.practice.showKeys = v)), {
            hint: () => (P().practice.showKeys && !P().hud.layout.practice.on ? "Needs Practice reminder in HUD" : undefined),
            desc: "While you practise, your keys for saving, loading and noclip under the word Practice.",
            keywords: "checkpoint keys help hint noclip save load teleport hud show binds practice reminder hud_practicekeys",
          }),
        ),
        group(
          "Zones, triggers and clips",
          toggle("Start and end zones", () => P().showZones, (v) => up((p) => (p.showZones = v)), { desc: "Start (green) and end (red) zone boxes in the world.", keywords: "zones start end box show zones" }),
          toggle("Triggers", () => t().show, (v) => ut((x) => (x.show = v)), { desc: "Teleports, boosters and other map triggers in the world. !triggers picks which.", keywords: "show triggers teleport booster push gravity showtriggers" }),
          toggle("Clips", () => t().clips, (v) => ut((x) => (x.clips = v)), { desc: "Player clips and invisible walls in the world.", keywords: "show clips playerclip invisible walls showclips" }),
          segmented<TriggerStyle>("Style", () => t().style, (v) => ut((x) => (x.style = v)), [...TRIGGER_STYLES], {
            desc: "Filled: see-through boxes. Outline: their edges. Bottom: only the edges of each floor.",
            keywords: "trigger triggers clip clips style look outline wireframe edges bottom floor line filled transparent box",
          }),
          range("Line thickness", () => t().thickness, (v) => ut((x) => (x.thickness = v)), { min: TRIGGER_THICKNESS[0], max: TRIGGER_THICKNESS[1], step: 0.5, unit: "px", peek: true, desc: "Width of the edges.", keywords: "trigger triggers clip clips line lines width thick thin outline edges" }),
          range("Fill opacity", () => t().opacity, (v) => ut((x) => (x.opacity = v)), { min: TRIGGER_OPACITY[0], max: TRIGGER_OPACITY[1], step: 0.01, scale: 100, unit: "%", peek: true, when: () => t().style === "filled", needs: "the Filled style", desc: "How solid the filled boxes look.", keywords: "trigger triggers clip clips fill alpha transparency transparent see-through opacity" }),
        ),
      ],
      [
        group(
          "Landing spot",
          segmented<LandingMode>("Landing spot", () => l().mode, (v) => ul((x) => (x.mode = v)), LANDING_MODES, {
            desc: "While you're in the air, marks where you'd land if you stopped strafing. Practice shows it only in practice. !landing turns it on and off.",
            keywords: "landing spot predict prediction land marker where route routing cylinder trajectory practice",
          }),
          check("Path", () => l().arc, (v) => ul((x) => (x.arc = v)), { when: () => l().mode !== "off", needs: "Landing spot", desc: "Dots along the way to the landing spot.", keywords: "landing arc path trajectory dots line" }),
          color("Colour", () => l().color, (v) => ul((x) => (x.color = v)), {
            when: () => l().mode !== "off", needs: "Landing spot",
            swatches: [DEFAULT_LANDING_COLOR, ...SWATCHES.filter((s) => s !== DEFAULT_LANDING_COLOR)],
            desc: "Colour of the landing spot. A path into a teleport shows red.",
            keywords: "landing spot colour color",
          }),
        ),
      ],
    ],
    advanced: [
      group(
        "Trigger and clip colours",
        ...KINDS.map((k) => {
          const def = DEFAULT_TRIGGER_PREFS.colors[k.id];
          return color(k.label, () => t().colors[k.id], (v) => ut((x) => (x.colors[k.id] = v)), {
            swatches: [def, ...SWATCHES.filter((s) => s !== def)],
            peek: true,
            desc: `Colour of ${k.label.toLowerCase()}.`,
            keywords: `trigger triggers clip clips colour color ${k.id}`,
          });
        }),
      ),
    ],
  };
}
