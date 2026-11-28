// Settings -> Viewmodel (registered into the settings screen through ui/settings-registry.ts; imported by main.ts).
// Prefs live in ui/settings.ts (`viewmodel`), applied live by viewmodel.ts. The paused game keeps rendering behind the
// settings screen: holding the FOV / offset sliders in game hides the menu but that row to show the hands
// (ui/controls.ts peek, the same as every setting you can see in the world).

import { registerSettingsSection } from "../ui/settings-registry";
import { DEFAULT_PREFS, horizontalFovAt, keyLabel, prefs, type Action, type Prefs, type ViewmodelHand } from "../ui/settings";
import { VIEWMODEL_BOB, VIEWMODEL_POS, VIEWMODEL_POS_V2 } from "./defaults";
import { getLoadout, onLoadout } from "../player/cosmetics";
import { h } from "../ui/dom";
import { loadoutSummary } from "../ui/loadout-ui";
import { openLoadout } from "../ui/unlocks";

const P = () => prefs.get();
const set = <K extends keyof Prefs["viewmodel"]>(k: K) => (v: Prefs["viewmodel"][K]) => prefs.update((p) => (p.viewmodel[k] = v));
const key = (a: Action) => {
  const c = P().binds[a]?.[0];
  return c ? keyLabel(c) : "unbound";
};

/** The carrot's keys as keycaps. */
function keycaps(ui: { keycap: (t: string) => HTMLElement }, keys: string[]): HTMLElement {
  const s = document.createElement("span");
  s.className = "keycaps";
  s.append(...keys.map((k) => ui.keycap(k)));
  return s;
}

/**
 * Position presets (viewmodel_fov + viewmodel_offset_x / _y / _z). Our offsets are Source units like CS:GO's (the rig
 * is the CS:S knife viewmodel skeleton), so CS:GO numbers carry over, but the bunny's hands and blades are bigger than
 * CS's, so the same numbers frame them differently. Default (viewmodel/defaults.ts VIEWMODEL_POS): CS:GO's "you can see
 * your hands" framing, gloves, cuffs and some sleeve in view. CS:S: the v0.0.6-v0.0.28 default, CS:S's FOV 54 and its
 * knife's small footprint, low on the right (offsets 0 / 0 / 0 is CS:S's own pose, which with the bunny's bigger hands
 * and longer blades covers more of the screen than CS:S's knife did).
 */
type PresetId = "default" | "css" | "csgo" | "minimal";
const PRESETS: Record<PresetId, { label: string; fov: number; x: number; y: number; z: number }> = {
  default: { label: "Default", ...VIEWMODEL_POS },
  css: { label: "CS:S", ...VIEWMODEL_POS_V2 },
  // CS:GO's defaults (viewmodel_presetpos 1, "Desktop").
  csgo: { label: "CS:GO default", fov: 60, x: 1, y: 1, z: -1 },
  // Hands out wide, pulled back and down: as little of the screen covered as the sliders allow.
  minimal: { label: "Minimal", fov: 68, x: 2.5, y: -2, z: -2 },
};
const presetOf = (): PresetId | "custom" => {
  const v = P().viewmodel;
  for (const [id, p] of Object.entries(PRESETS) as [PresetId, (typeof PRESETS)[PresetId]][]) if (v.fov === p.fov && v.x === p.x && v.y === p.y && v.z === p.z) return id;
  return "custom";
};

/** The equipped knife / finish / gloves (kept current), with the way into the Loadout screen. */
function loadoutRow(ui: { row: (label: string, el: HTMLElement, o?: { desc?: string; hint?: string; keywords?: string }) => HTMLElement; button: (label: string, fn: () => void) => HTMLElement }): HTMLElement {
  const items = h("span.vm-loadout-items");
  const paint = () => {
    const s = loadoutSummary(getLoadout());
    items.replaceChildren(h("span", null, `${s.knife} · ${s.finish}`), h("small", null, `${s.glove} gloves`));
  };
  paint();
  const off = onLoadout(() => (items.isConnected ? paint() : off()));
  return ui.row("Equipped", h("div.vm-loadout", null, items, ui.button("Loadout", () => openLoadout("knife"))), {
    desc: "Your knife, finish and gloves show in first person, on your bunny, in replays and ghosts, and to other players. Every knife is free; finishes and gloves unlock by playing. Change them in the Loadout.",
    keywords: "knife finish skin gloves sunset nebula frost karambit karrotbit butterfly bunnyfly loadout cosmetic inspect",
  });
}

registerSettingsSection(
  "viewmodel",
  (ui, ctx) => {
    const preset = ui.segmented<PresetId | "custom">("Position preset", presetOf, (id) => {
      if (id === "custom") return;
      const p = PRESETS[id];
      prefs.update((q) => Object.assign(q.viewmodel, { fov: p.fov, x: p.x, y: p.y, z: p.z }));
      ctx.refresh();
    }, (Object.entries(PRESETS) as [PresetId, (typeof PRESETS)[PresetId]][]).map(([id, p]) => [id, p.label]), {
      desc: `Default: your gloves, cuffs and a bit of sleeve in view, the weapon low on the right (FOV ${VIEWMODEL_POS.fov}, offsets ${VIEWMODEL_POS.x} / ${VIEWMODEL_POS.y} / ${VIEWMODEL_POS.z}). CS:S: smaller and lower, about CS:S's knife on screen (the default before v0.0.29: FOV ${VIEWMODEL_POS_V2.fov}, ${VIEWMODEL_POS_V2.x} / ${VIEWMODEL_POS_V2.y} / ${VIEWMODEL_POS_V2.z}). CS:GO default: FOV 60, 1 / 1 / -1. Minimal: FOV 68, hands out wide, back and down.`,
      keywords: "viewmodel_presetpos default classic css cs:s csgo cs:go minimal",
    }) as HTMLElement & { repaint?: () => void };
    /** Slider setter that also re-highlights the matching preset (or none: custom). */
    const live = <K extends "fov" | "x" | "y" | "z">(k: K) => (v: number) => (set(k)(v), preset.repaint?.());
    const offset = (axis: "x" | "y" | "z", label: string, min: number, max: number, desc: string, keywords: string) =>
      ui.range(label, () => P().viewmodel[axis], live(axis), { min, max, step: 0.1, peek: true, desc, keywords: `viewmodel_offset_${axis} offset position ${keywords}` });
    const swing = ui.row("Swing", keycaps(ui, [key("attack"), key("attack2"), key("inspect")]), {
      desc: () =>
        `${key("attack")} slashes (alternating sides, like the CS:S knife), ${key("attack2")} stabs, ${key("inspect")} inspects (tap it again during an inspect for the next trick, hold it to keep a spin going). Purely cosmetic: swings never touch your movement or your run (a mouse button bound to jump stays a jump), but replays, ghosts and other players show them. Rebind in Keys.`,
      keywords: "slash stab inspect attack mouse1 mouse2 swing knife",
    });
    return {
      columns: [
        [
          ui.group(
            "Viewmodel",
            ui.toggle("Show viewmodel", () => P().viewmodel.show, set("show"), {
              desc: "Your gloved bunny hands with the carrot blade, CS:S knife style.",
              hint: `${key("viewmodel")} toggles it in game`,
              keywords: "hands knife carrot weapon r_drawviewmodel first-person",
            }),
            ui.range("Viewmodel FOV", () => P().viewmodel.fov, live("fov"), {
              min: 40,
              max: 90,
              step: 1,
              unit: "°",
              desc: () => `viewmodel_fov: horizontal at 4:3 like your FOV (default ${VIEWMODEL_POS.fov}; CS:S 54, CS:GO 60). Your screen: ${horizontalFovAt(P().viewmodel.fov, innerWidth / innerHeight).toFixed(0)}° horizontal.`,
              hint: "Lower is bigger",
              peek: true,
              keywords: "viewmodel_fov fov hands size bigger smaller",
            }),
            ui.segmented<ViewmodelHand>("Hand", () => P().viewmodel.hand, set("hand"), [
              ["right", "Right"],
              ["left", "Left"],
            ], { desc: "cl_righthand: which hand holds the carrot.", keywords: "cl_righthand left handed right hand" }),
            preset,
          ),
        ],
        [
          ui.group(
            "Loadout",
            loadoutRow(ui),
            swing,
            ui.segmented<"tricks" | "quiet">("Inspect", () => P().viewmodel.inspect, set("inspect"), [
              ["tricks", "Tricks"],
              ["quiet", "Quiet"],
            ], {
              desc: () => `Tricks: ${key("inspect")} starts your knife's own tricks. Quiet: a short, calm look along the blade first; press ${key("inspect")} again during it for the tricks. Only you see the quiet look: other players and replays see the tricks.`,
              keywords: "inspect quiet calm blade check tricks flourish",
            }),
          ),
        ],
      ],
      advanced: [
        ui.group(
          "Position",
          offset("x", "Offset X", -2, 2.5, "viewmodel_offset_x: sideways, + = outward (away from the centre, for either hand). Units like CS:GO.", "right left side"),
          offset("y", "Offset Y", -2, 2, "viewmodel_offset_y: + = forward (further from you), - = closer.", "forward back"),
          offset("z", "Offset Z", -2, 2, "viewmodel_offset_z: + = up, - = down.", "up down height"),
          ui.actions("Reset to default", [ui.button("Reset", () => (prefs.update((q) => Object.assign(q.viewmodel, { fov: VIEWMODEL_POS.fov, x: VIEWMODEL_POS.x, y: VIEWMODEL_POS.y, z: VIEWMODEL_POS.z })), ctx.refresh()))], {
            desc: `Viewmodel FOV and offsets back to the default (FOV ${VIEWMODEL_POS.fov}, ${VIEWMODEL_POS.x} / ${VIEWMODEL_POS.y} / ${VIEWMODEL_POS.z}); keeps your hand, bob and sway. 0 / 0 / 0 is CS:S's own pose.`,
            keywords: "reset offset position fov default",
          }),
        ),
        ui.group(
          "Movement feel",
          ui.range("Bob", () => P().viewmodel.bob, set("bob"), {
            min: 0,
            max: 1.5,
            step: 0.05,
            scale: 100,
            unit: "%",
            desc: `Walk bob (cl_bob style, on the ground only), landing dip and breathing. 0 = perfectly still, 100% = CS:S, default ${Math.round(VIEWMODEL_BOB * 100)}%.`,
            keywords: "cl_bob bobbing",
          }),
          ui.range("Sway", () => P().viewmodel.sway, set("sway"), {
            min: 0,
            max: 1.5,
            step: 0.05,
            scale: 100,
            unit: "%",
            desc: "Lag behind mouse movement (CS:S viewmodel lag) and the tilt when strafing. 0 = locked to the view.",
            keywords: "lag tilt cl_viewmodel",
          }),
          ui.toggle("Hard landing settle", () => P().viewmodel.landSettle, set("landSettle"), {
            desc: "After a really hard fall your view dips a little and comes straight back (at most 1.8 units, gone in about a third of a second). Bhop landings never trigger it. Only the picture moves: your aim, view angles and movement are untouched. Off by default.",
            keywords: "landing camera dip fall impact shake settle",
          }),
          ui.toggle("Speed FOV", () => P().viewmodel.speedFov, set("speedFov"), {
            desc: "Widens your FOV by 3° once you're going faster than 750 u/s, easing back below 550, so it doesn't pump hop to hop. Off by default, and off with reduced motion.",
            keywords: "fov speed zoom fast velocity feedback",
          }),
          ui.toggle("Smooth stairs", () => P().viewmodel.smoothStairs, set("smoothStairs"), {
            desc: "Walking up or down steps, your view glides instead of jumping a step at a time, as in CS:S (cl_smoothstairs). Only while you walk on the ground: bhops, jumps and teleports look exactly the same either way. Only the picture moves: your aim, movement and replays are untouched. On by default.",
            keywords: "cl_smoothstairs stairs steps smooth camera view height glide",
          }),
        ),
      ],
    };
  },
  {
    label: "Viewmodel",
    blurb: "",
    icon: "viewmodel",
    order: 65,
    reset: () => prefs.update((p) => (p.viewmodel = JSON.parse(JSON.stringify(DEFAULT_PREFS.viewmodel)))),
  },
);
