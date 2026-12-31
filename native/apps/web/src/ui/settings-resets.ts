// What each section's Reset puts back: every setting with a row in that section, and nothing else. A section whose rows
// live in one top-level key can say so in settings-panel.ts; the ones that share a key with another section (the HUD's
// layout and read-outs, sound, voice) are here, one place, so a moved row takes its reset with it
// (test/settings-reset.test.ts checks that together they put back everything, each only its own).

import { DEFAULT_PREFS, type Prefs } from "./settings";
import { uncommand } from "../console/exec";
import type { HudElId } from "../hud/layout";

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const D = DEFAULT_PREFS;

/** The top-level keys back to their defaults. */
function put(p: Prefs, ...keys: (keyof Prefs)[]): void {
  for (const k of keys) (p as unknown as Record<string, unknown>)[k] = clone(D[k]);
}

/** HUD pieces switched on and off in Trainer & stats (Ghosts & players for the last). HUD's reset leaves their switches alone but puts them back in place. */
const STATS_ELEMENTS: HudElId[] = ["jumpStats", "jhud", "strafeTrainer", "strafeOffsets", "firstJump", "longJump", "startPre"];

export const RESETS = {
  mouse: (p) => put(p, "sensitivity", "styleSens", "mYaw", "mPitch", "verticalSensitivityEnabled", "verticalSensitivity", "dpi", "dpiConfirmed", "dpiHidden", "invertY", "rawInput", "spikeFilter", "timedInput", "inputStats", "fov"),
  keys: (p) => {
    put(p, "binds", "holdRestart", "holdRestartAfter", "autoRestart", "landfix", "nullBinds", "wRelease", "yawSpeed", "angleSpeedKey", "tas");
    p.voice.key = D.voice.key;
    // A command on a key that has its default job back would share the key with it.
    for (const codes of Object.values(p.binds)) for (const c of codes) uncommand(p, c);
  },
  crosshair: (p) => put(p, "crosshair"),
  hud: (p) => {
    const was = clone(p.hud);
    put(p, "hud", "colorBlind", "lostRecords");
    for (const k of ["ssj", "jhud", "logs", "movement", "strafeTrainer"] as const) (p.hud as unknown as Record<string, unknown>)[k] = was[k];
    for (const id of [...STATS_ELEMENTS, "ghostSpeed"] as const) p.hud.layout[id].on = was.layout[id].on;
  },
  stats: (p) => {
    for (const k of ["ssj", "jhud", "logs", "movement", "strafeTrainer"] as const) (p.hud as unknown as Record<string, unknown>)[k] = clone(D.hud[k]);
    for (const id of STATS_ELEMENTS) p.hud.layout[id].on = D.hud.layout[id].on;
    p.audio.perfHud = D.audio.perfHud;
    p.audio.perfectIndicator = D.audio.perfectIndicator;
  },
  practice: (p) => put(p, "practice", "triggers", "landing", "showZones"),
  ghost: (p) => {
    put(p, "showGhost", "ghost", "tags", "showPlayerGlow", "showHopFx", "showPlayers");
    p.hud.layout.ghostSpeed.on = D.hud.layout.ghostSpeed.on;
  },
  graphics: (p) => put(p, "graphics", "menuMaps"),
  viewmodel: (p) => put(p, "viewmodel", "firstPersonGlow", "firstPersonRobe"),
  audio: (p) => {
    const { perfHud, perfectIndicator } = p.audio;
    const { key } = p.voice;
    put(p, "volume", "audio", "voice");
    Object.assign(p.audio, { perfHud, perfectIndicator });
    p.voice.key = key;
  },
} satisfies Record<string, (p: Prefs) => void>;
