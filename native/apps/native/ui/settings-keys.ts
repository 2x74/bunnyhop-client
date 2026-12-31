// Website settings the native client doesn't have yet. Each one gets a native settings key named after its web pref
// path in camelCase ("hud.keys.opacity" -> "hudKeysOpacity"), takes the same values as the website and starts at the
// website's default. The menu shows a setting's row once the host lists its key (prefs-bridge.ts), so the C++ side can
// add them one at a time.

import { CHAT_SECS, DEFAULT_PREFS } from "../../web/src/ui/settings";
import { KINDS, TRIGGER_OPACITY, TRIGGER_THICKNESS } from "../../web/src/triggers/volumes";
import { HIDE_ABOVE_MAX, JHUD_BANDS } from "../../web/src/ssj/jhud";
import { SSJ_FIELDS } from "../../web/src/ssj/stats";
import { VIDEO_LIMITS } from "../../web/src/video-settings";
import { SENS_RANGE } from "../../web/src/sens-convert";
import { FPS_MENU_RANGE } from "../../web/src/console/cvars";

export type KeyRule =
  | { kind: "boolean" }
  | { kind: "choice"; values: readonly (string | number)[] }
  | { kind: "color" }
  | { kind: "number"; min: number; max: number; whole?: boolean }
  | { kind: "skyId" };

export interface RequestedKey {
  /** Dotted path into the web Prefs. */
  path: string;
  /** The native settings key. */
  key: string;
  rule: KeyRule;
  /** Who adds it: in-game HUD, input and audio (WS4) or rendering (WS5). */
  owner: "hud" | "render";
}

const boolean: KeyRule = { kind: "boolean" };
const color: KeyRule = { kind: "color" };
const choice = (...values: (string | number)[]): KeyRule => ({ kind: "choice", values });
const number = (min: number, max: number, whole = false): KeyRule => ({ kind: "number", min, max, whole });
/** A sky pack id (web sky-packs/manifest.ts) or null for none. */
const skyId: KeyRule = { kind: "skyId" };

/** "hud.keys.opacity" -> "hudKeysOpacity". */
export function nativeKeyFor(path: string): string {
  const [first, ...rest] = path.split(".");
  return first + rest.map((part) => part[0].toUpperCase() + part.slice(1)).join("");
}

const requestKey =
  (owner: RequestedKey["owner"]) =>
  (path: string, rule: KeyRule): RequestedKey => ({
    path,
    key: nativeKeyFor(path),
    rule,
    owner,
  });
const hud = requestKey("hud");
const render = requestKey("render");

export const REQUESTED_KEYS: readonly RequestedKey[] = [
  ...Object.keys(DEFAULT_PREFS.styleSens).map((style) => hud(`styleSens.${style}`, number(0, SENS_RANGE[1]))),
  hud("nullBinds", boolean),
  hud("wRelease", boolean),
  hud("landfix", boolean),
  hud("tas.strafer", choice("max", "keys", "off")),
  hud("tas.ground", boolean),
  hud("tas.edge", boolean),
  hud("autoRestart.when", choice("off", "pb", "wr", "ghost")),
  hud("autoRestart.action", choice("restart", "sound")),
  hud("holdRestartAfter", number(0, 60, true)),
  hud("practice.keepCheckpoints", boolean),
  hud("practice.showKeys", boolean),
  hud("hud.netGraph", boolean),
  hud("hud.chat.joins", boolean),
  hud("hud.chat.secs", number(CHAT_SECS[0], CHAT_SECS[1], true)),
  hud("audio.muteUnfocused", boolean),
  hud("hud.place", choice("off", "place", "top")),
  hud("hud.edgeGlow", boolean),
  hud("hud.hiddenKeeps", choice("speedKeys", "nothing")),
  hud("hud.keys.opacity", number(0.2, 1)),
  hud("hud.keys.pressed", color),
  hud("hud.keys.idle", color),
  hud("hud.keys.rows.wasd", boolean),
  hud("hud.keys.rows.actions", boolean),
  hud("hud.keys.rows.mouse", boolean),
  hud("hud.strafeTrainer.style", choice("classic", "detailed", "minimal", "bar", "gauge", "arc")),
  hud("hud.strafeTrainer.follow", boolean),
  hud("hud.strafeTrainer.zone", number(2, 30, true)),
  hud("hud.strafeTrainer.height", number(0.5, 3)),
  hud("hud.strafeTrainer.dimBelow", number(0, 90, true)),
  hud("hud.strafeTrainer.hideAbove", number(0, HIDE_ABOVE_MAX, true)),
  hud("hud.strafeTrainer.color", color),
  hud("hud.strafeTrainer.showPace", boolean),
  hud("hud.strafeTrainer.sound", boolean),
  hud("hud.ssj.chat", boolean),
  hud("hud.ssj.minGain", number(0, 100, true)),
  ...SSJ_FIELDS.map((field) => hud(`hud.ssj.fields.${field}`, boolean)),
  hud("hud.jhud.sync", boolean),
  hud("hud.jhud.jss", boolean),
  hud("hud.jhud.analyzer", boolean),
  hud("hud.jhud.speedColors", number(1, 16, true)),
  hud("hud.jhud.cutoff", number(0, 30, true)),
  hud("hud.jhud.hideAbove", number(0, HIDE_ABOVE_MAX, true)),
  ...JHUD_BANDS.map((band) => hud(`hud.jhud.colors.${band}`, color)),
  hud("ghost.compare", choice("auto", "pb", "wr", "custom")),
  hud("hud.movement.fjtChat", boolean),
  hud("hud.movement.lj", boolean),
  hud("hud.movement.ljChat", boolean),
  hud("hud.movement.slowTicks", boolean),
  hud("hud.movement.slowBelow", number(10, 99, true)),
  hud("triggers.style", choice("filled", "outline", "bottom")),
  hud("triggers.thickness", number(TRIGGER_THICKNESS[0], TRIGGER_THICKNESS[1])),
  hud("triggers.opacity", number(TRIGGER_OPACITY[0], TRIGGER_OPACITY[1])),
  ...KINDS.map((kind) => hud(`triggers.colors.${kind.id}`, color)),
  hud("audio.musicMode", choice("always", "menus", "off")),
  hud("audio.shuffle", boolean),
  hud("audio.perfHud", boolean),
  hud("audio.sounds", choice("new", "old")),
  hud("audio.moves", choice("new", "old")),
  hud("audio.menus", number(0, 1)),
  hud("audio.mute.menus", boolean),
  hud("audio.splits", boolean),
  hud("audio.speedNotes", boolean),
  hud("audio.keySounds.enabled", boolean),
  hud("audio.keySounds.set", choice("thock", "click", "wood", "blip")),
  hud("audio.keySounds.volume", number(0, 1)),
  hud("audio.keySounds.keys", choice("strafe", "movement")),
  hud("audio.perfectSound.set", choice("ping", "marimba", "chime", "pop")),
  hud("audio.perfectSound.volume", number(0, 1)),
  hud("audio.perfectSound.streak", boolean),
  hud("audio.perfectSound.length", choice("short", "long")),
  render("ghost.pb", boolean),
  render("ghost.wr", boolean),
  render("ghost.custom", boolean),
  render("ghost.trail", boolean),
  render("ghost.route", boolean),
  render("ghost.routeSource", choice("auto", "pb", "wr", "custom")),
  render("ghost.routeMode", choice("jumps", "path")),
  render("ghost.routeOnly", boolean),
  render("tags.players", boolean),
  render("showHopFx", boolean),
  render("showPlayers", boolean),
  render("firstPersonRobe", boolean),
  render("tags.throughWalls", boolean),
  render("graphics.potato", boolean),
  render("graphics.antialias", boolean),
  render("graphics.hdrMsaa", choice(4, 2, 0)),
  render("graphics.waterReflections", boolean),
  render("graphics.anisotropy", choice(1, 2, 4, 8, 16)),
  render("graphics.flashlight", boolean),
  render("graphics.menuBackground", choice("live", "still", "off")),
  render("graphics.brightness", number(VIDEO_LIMITS.brightness[0], VIDEO_LIMITS.brightness[1])),
  render("graphics.gamma", number(VIDEO_LIMITS.gamma[0], VIDEO_LIMITS.gamma[1])),
  render("graphics.vibrance", number(VIDEO_LIMITS.vibrance[0], VIDEO_LIMITS.vibrance[1])),
  render("graphics.fullbright", boolean),
  render("graphics.mapFog", boolean),
  render("graphics.modelLighting", choice("off", "subtle", "full")),
  render("graphics.propLighting", boolean),
  render("graphics.mapDetails", boolean),
  render("graphics.precipitation", choice("off", "light", "full")),
  render("graphics.resolutionScale", number(0.25, 2)),
  render("graphics.aspect", choice("native", "4:3", "5:4", "16:10", "16:9")),
  render("graphics.aspectFit", choice("stretch", "bars")),
  render("graphics.pixelated", boolean),
  // 0 or 10–1000: Settings' Custom… and fps_max_menu never send 1–9.
  render("graphics.menuFps", number(0, FPS_MENU_RANGE[1], true)),
  render("graphics.bloom", boolean),
  render("graphics.materialResponse", boolean),
  render("graphics.skyExposure", number(-4, 4)),
  render("graphics.preset", choice("source", "classic", "enhanced", "cinematic")),
  render("graphics.spatialAA", boolean),
  render("graphics.contactShading", boolean),
  render("graphics.atmosphere", boolean),
  render("graphics.sunShafts", boolean),
  render("graphics.mapProfiles", boolean),
  render("graphics.ambienceShowcase", boolean),
  render("graphics.lightingProfile", choice("map", "auto", "balanced", "daylight", "indoor", "ambience")),
  render("graphics.directContribution", number(0, 2)),
  render("graphics.ambientContribution", number(0, 2)),
  render("graphics.dynamicShadows", boolean),
  render("graphics.shadowQuality", choice("low", "medium", "high")),
  render("graphics.shadowDistance", number(256, 4096)),
  render("graphics.shadowStrength", number(0, 0.4)),
  render("graphics.skyMode", choice("map", "procedural", "pack")),
  render("graphics.skyPackId", skyId),
  render("graphics.skyRotation", number(-180, 180)),
  render("graphics.lightingSource", choice("map", "pack")),
  render("viewmodel.inspect", choice("tricks", "quiet")),
  render("viewmodel.landSettle", boolean),
  render("viewmodel.speedFov", boolean),
  render("viewmodel.smoothStairs", boolean),
];

export const REQUESTED_BY_KEY = new Map(REQUESTED_KEYS.map((entry) => [entry.key, entry]));

/** The value at a dotted `path` of `root`. */
export function readPath(root: unknown, path: string): unknown {
  let at = root;
  for (const part of path.split(".")) {
    if (!at || typeof at !== "object") return undefined;
    at = (at as Record<string, unknown>)[part];
  }
  return at;
}

/** Sets the value at a dotted `path` of `root`; the objects on the way must exist. */
export function writePath(root: object, path: string, value: unknown): void {
  const parts = path.split(".");
  const last = parts.pop()!;
  let at = root as Record<string, unknown>;
  for (const part of parts) at = at[part] as Record<string, unknown>;
  at[last] = value;
}

export function followsRule(rule: KeyRule, value: unknown): boolean {
  switch (rule.kind) {
    case "boolean":
      return typeof value === "boolean";
    case "color":
      return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
    case "choice":
      return rule.values.includes(value as string | number);
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) return false;
      if (rule.whole && !Number.isInteger(value)) return false;
      return value >= rule.min && value <= rule.max;
    case "skyId":
      return value === null || (typeof value === "string" && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(value));
  }
}

/** The requested keys in `input` that pass their rules. */
export function requestedPatch(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    const entry = REQUESTED_BY_KEY.get(key);
    if (entry && followsRule(entry.rule, value)) out[key] = value;
  }
  return out;
}

/** The website's default for a requested key (what the C++ default should be). */
export const requestedDefault = (entry: RequestedKey): unknown => readPath(DEFAULT_PREFS, entry.path);
