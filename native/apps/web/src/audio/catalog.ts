// Every sound the game plays: id -> bus, mix level and voice rules. The files themselves (variants, durations) come
// from src/assets/audio/manifest.json (written by tools/audio/process.ts); ids missing there are silently skipped.
//
// Movement, menus, start, finish and records come in two sets, New (FELT, v0.1.0) and Old. Jumps and landings have their
// own switch (Settings → Audio → Jumps and landings, Old by default); the rest follow Menus and runs (New by default).
// Everything else is the same in both.

import type { BusId } from "./engine";

export type SfxId =
  // gameplay
  | "jump"
  | "land_soft"
  | "land_hard"
  | "step_concrete"
  | "step_metal"
  | "step_wood"
  | "step_grass"
  | "step_tile"
  | "step_water"
  | "wind"
  | "wind_high"
  | "teleport"
  | "boost"
  | "water_enter"
  | "water_exit"
  | "swim"
  // run feedback
  | "restart"
  | "announcer_perfect"
  | "announcer_godlike"
  | "announcer_holyshit"
  | "start_beep"
  | "speed_up"
  | "split"
  | "split_ahead"
  | "split_behind"
  | "finish"
  | "finish_pb"
  | "finish_wr"
  | "medal_pass_bronze"
  | "medal_pass_silver"
  | "medal_pass_gold"
  | "medal_bronze"
  | "medal_silver"
  | "medal_gold"
  | "medal_swell"
  | "medal_diamond"
  | "medal_crown"
  | "medal_pop"
  | "place_up"
  | "rank_up"
  | "achievement"
  | "achievement_rare"
  | "unlock"
  | "level_up"
  // UI
  | "ui_hover"
  | "ui_click"
  | "ui_confirm"
  | "ui_back"
  | "ui_toggle"
  | "ui_error"
  | "ui_card"
  | "ui_press"
  | "ui_land"
  | "ui_switch"
  | "ui_open"
  | "ui_close"
  | "ui_like"
  | "map_open"
  | "countdown_tick"
  | "countdown_go"
  // notifications (notify/)
  | "toast_pop"
  | "count_tick"
  | "stamp"
  | "bunny_boing"
  | "shine"
  // rooms
  | "chat"
  | "supporter_gift"
  | "player_join"
  | "vote_open"
  | "vote_tick"
  | "map_change"
  // viewmodel
  | "carrot_swing"
  | "carrot_stab"
  | "carrot_draw"
  // weapons (physics v4): knife / bullet impacts by surface, map-given guns
  | "impact_metal"
  | "impact_wood"
  | "impact_concrete"
  | "impact_dirt"
  | "impact_tile"
  | "shot_pistol"
  | "shot_sniper"
  | "gun_draw"
  | "gun_thumper_fire"
  | "gun_cottontail_fire"
  | "gun_jackrabbit_fire"
  | "gun_broadfork_fire"
  | "gun_hedgerow_fire"
  | "gun_seeddrill_fire"
  | "gun_furrow_fire"
  | "gun_beanpole_fire"
  | "gun_beanpole_bolt"
  | "gun_case_metal"
  | "gun_case_shell"
  | "gun_pump"
  | "gun_shell_in"
  | "gun_mag_out"
  | "gun_mag_in"
  | "gun_slide"
  | "gun_bolt"
  | "gun_pod_out"
  | "gun_pod_in"
  | "gun_dry"
  | "gun_pickup"
  | "gun_mode"
  | "gun_cottontail_silenced"
  | "gun_silencer_twist"
  | "gun_silencer_seat"
  | "gun_silencer_crack"
  | "gun_silencer_off"
  // key sounds (audio/keysounds.ts)
  | "key_thock"
  | "key_click"
  | "key_wood"
  | "key_blip"
  // perfect jump sounds (audio/keysounds.ts PerfectSounds)
  | "perfect_ping"
  | "perfect_marimba"
  | "perfect_chime"
  | "perfect_pop";

export interface SfxDef {
  bus: BusId;
  /** Mix level (files are peak-normalised, so this is the only level control). */
  gain: number;
  /** Simultaneous voices of this id; the oldest is stolen beyond it. */
  max: number;
  /** Random pitch spread (± fraction of playback rate). */
  jitter: number;
  /** Minimum seconds between two starts (debounce), 0 = none. */
  gap?: number;
  /** Another sound started with this one (same gain / rate scaling), e.g. the landing under the confirm chime. */
  layer?: SfxId;
}

const d = (bus: BusId, gain: number, max: number, jitter = 0, gap = 0): SfxDef => ({ bus, gain, max, jitter, gap });

/**
 * The New sounds' levels (files: sfx/felt, tools/audio/felt.ts), set against the ones they replace on K-weighted
 * loudness: about level with them, the start 6 dB under, splits / confirm / switch / error 3 to 4 dB under, panels
 * opening 3 dB over. The restart sits at -24 dB (the old one played at about -33).
 */
export const FELT: Partial<Record<SfxId, SfxDef>> = {
  jump: d("sfx", 0.363, 2, 0.05, 0.05),
  land_soft: d("sfx", 0.621, 2, 0.05, 0.05),
  land_hard: d("sfx", 0.912, 2, 0.05, 0.1),
  start_beep: d("sfx", 0.658, 1, 0, 0.1),
  restart: d("sfx", 0.355, 1, 0.04, 0.15),
  // Each 100 u/s in a run (hud.ts), off by default: no louder than the jump of a chained hop.
  speed_up: d("sfx", 0.2, 1, 0, 0.1),
  split: d("sfx", 0.72, 2, 0),
  split_ahead: d("sfx", 0.586, 2, 0),
  split_behind: d("sfx", 0.626, 2, 0),
  finish: d("sfx", 0.502, 1, 0),
  finish_pb: d("sfx", 0.99, 1, 0),
  finish_wr: d("sfx", 0.963, 1, 0),
  level_up: d("ui", 0.628, 1, 0, 1),
  // What a run earned (hud/earned.ts), told apart by ear: places in wood, a title as three hops and a landing (cut to its
  // picture: 170, 200 and 250 ms), a badge pinned on, a box opened. Until v0.1.0 a badge and an item shared the last one.
  place_up: d("ui", 0.575, 1, 0, 0.5),
  rank_up: d("ui", 0.954, 1, 0, 1),
  achievement: d("ui", 0.957, 1, 0, 0.8),
  achievement_rare: d("ui", 0.932, 1, 0, 0.8),
  unlock: d("ui", 0.93, 1, 0, 0.8),
  count_tick: d("ui", 0.316, 2, 0.01, 0.05),
  stamp: d("ui", 0.293, 1, 0.04, 0.1),
  toast_pop: d("ui", 0.317, 1, 0.04, 0.15),
  ui_hover: d("menus", 0.639, 2, 0.005, 0.035),
  ui_press: d("menus", 0.592, 2, 0.03, 0.03),
  ui_confirm: d("menus", 0.489, 1, 0, 0.05),
  ui_back: d("menus", 0.624, 1, 0.02, 0.05),
  ui_switch: d("menus", 0.45, 2, 0.01, 0.03),
  ui_open: d("menus", 0.587, 1, 0.03, 0.12),
  ui_error: d("ui", 0.854, 1, 0, 0.3), // (an alert, in game too: a run that couldn't be sent)
  // The map's name on the loading screen, level with the other menu sounds (until v0.1.2 it was 0.945, 14 dB over Old's).
  map_open: d("menus", 0.53, 1, 0, 0.5),
};

export type SoundSet = "new" | "old";
export const SOUND_SETS: [SoundSet, string][] = [
  ["new", "New"],
  ["old", "Old"],
];

/** Which of the two switches picks an id's set: `moves` (your jumps and landings) or `rest` (menus, start, finish, records). */
export type SetPart = "moves" | "rest";
const MOVES: readonly SfxId[] = ["jump", "land_soft", "land_hard"];
export const setPart = (id: string): SetPart => ((MOVES as readonly string[]).includes(id) ? "moves" : "rest");

/** What a set plays for an id it has no file for: another sound of that set at a level and pitch. */
export interface StandIn {
  id: SfxId;
  gain: number;
  rate: number;
}
const as = (id: SfxId, gain = 1, rate = 1): StandIn => ({ id, gain, rate });
export const STAND_INS: Record<SoundSet, Partial<Record<SfxId, StandIn>>> = {
  new: {
    ui_close: as("ui_open", 1, 0.85),
    ui_click: as("ui_press"),
    // A map card: the press knocked on the way down, this one answers a little higher.
    ui_card: as("ui_press", 0.7, 1.25),
    // The camera settling into first person on arrival.
    ui_land: as("ui_press", 0.8, 0.7),
  },
  // Exactly what played before there were two sets.
  old: {
    restart: as("teleport", 0.18, 1.25),
    split_ahead: as("split", 1, 1.1225),
    split_behind: as("split", 1, 0.8909),
    map_open: as("ui_land", 0.55),
    // (New with the New sounds, off by default: the counter's tick.)
    speed_up: as("count_tick", 1.6),
    // An item and a rare badge played the achievement's sound, as they still do here; places gained are new.
    unlock: as("achievement"),
    achievement_rare: as("achievement"),
    place_up: as("level_up", 0.5, 1.12),
  },
};

export const SFX: Record<SfxId, SfxDef> = {
  jump: d("sfx", 0.3, 2, 0.06, 0.05),
  land_soft: d("sfx", 0.45, 2, 0.06, 0.05),
  land_hard: d("sfx", 0.85, 2, 0.05, 0.1),
  step_concrete: d("sfx", 0.4, 3, 0.07),
  step_metal: d("sfx", 0.4, 3, 0.07),
  step_wood: d("sfx", 0.42, 3, 0.07),
  step_grass: d("sfx", 0.42, 3, 0.07),
  step_tile: d("sfx", 0.4, 3, 0.07),
  step_water: d("sfx", 0.45, 3, 0.07),
  wind: d("ambience", 0.9, 1),
  wind_high: d("ambience", 0.6, 1),
  teleport: d("sfx", 0.55, 2, 0.04, 0.15),
  boost: d("sfx", 0.7, 2, 0.04, 0.2),
  water_enter: d("sfx", 0.7, 2, 0.05, 0.3),
  water_exit: d("sfx", 0.5, 1, 0.05, 0.4),
  swim: d("sfx", 0.45, 2, 0.08),
  announcer_perfect: d("sfx", 0.85, 1),
  announcer_godlike: d("sfx", 0.85, 1),
  announcer_holyshit: d("sfx", 0.85, 1),
  start_beep: d("sfx", 0.5, 1, 0, 0.1),
  split: d("sfx", 0.55, 2, 0),
  restart: FELT.restart!,
  speed_up: FELT.speed_up!,
  split_ahead: FELT.split_ahead!,
  split_behind: FELT.split_behind!,
  finish: d("sfx", 0.7, 1, 0),
  finish_pb: d("sfx", 0.8, 1, 0),
  finish_wr: d("sfx", 0.85, 1, 0),
  // The medal on the result (hud/medal.ts; tools/audio/medals.ts), the same in both sets: each a step louder than the one
  // before, Diamond level with the record's sting. Fetched once a run starts that can earn one (LAZY_SFX).
  medal_pass_bronze: d("sfx", 0.277, 1, 0),
  medal_pass_silver: d("sfx", 0.303, 1, 0),
  medal_pass_gold: d("sfx", 0.307, 1, 0),
  medal_bronze: d("sfx", 0.933, 1, 0),
  medal_silver: d("sfx", 1, 1, 0),
  medal_gold: d("sfx", 0.977, 1, 0),
  medal_swell: d("sfx", 0.361, 1, 0),
  medal_diamond: d("sfx", 0.98, 1, 0),
  medal_crown: d("sfx", 0.592, 1, 0),
  medal_pop: d("sfx", 0.107, 2, 0),
  place_up: FELT.place_up!,
  achievement_rare: FELT.achievement_rare!,
  unlock: FELT.unlock!,
  rank_up: d("ui", 0.75, 1, 0, 1),
  achievement: d("ui", 0.75, 1, 0, 1),
  level_up: d("ui", 0.75, 1, 0, 1),
  // UI "Foley" kit (tools/audio/foley.ts): slices of the game's own sounds, so the menus sound like the bunny moving.
  // Levels below are matched on the loudest 20 ms RMS (file level + gain): -17 to -26 dB, the old ui_* range.
  // ui_hover: tile footstep tap, pitched per row by audio/ui.ts (+2.5% a row), so almost no random jitter.
  ui_hover: d("menus", 0.6, 2, 0.005, 0.035),
  ui_click: d("menus", 0.4, 2, 0.02, 0.03),
  // The two-tone chime with the soft landing 8 dB under it: you "land" on Play.
  ui_confirm: { ...d("menus", 0.45, 1, 0, 0.05), layer: "ui_land" },
  // The same landing at 0.85 rate (baked), no chime.
  ui_back: d("menus", 0.44, 1, 0.02, 0.05),
  // Generated switch flick; still the sniper zoom click in game (viewmodel/weapons.ts). Menus use ui_switch.
  ui_toggle: d("ui", 0.4, 2, 0.02, 0.03),
  // Empty-gun click.
  ui_error: d("ui", 0.7, 1, 0.02, 0.3),
  ui_card: d("menus", 0.4, 2, 0.02, 0.05),
  // Jump "hup" attack, on pointerdown.
  ui_press: d("menus", 0.43, 2, 0.03, 0.03),
  ui_land: d("menus", 0.28, 1, 0.02, 0.05),
  // Gun fire-mode click; toggleSound() pitches it up for on, down for off.
  ui_switch: d("menus", 0.65, 2, 0.01, 0.03),
  // 180 ms band-passed wind puff for screens opening; ui_close is it reversed.
  ui_open: d("menus", 0.17, 1, 0.03, 0.12),
  ui_close: d("menus", 0.17, 1, 0.03, 0.12),
  // A heart on a run (ui/like.ts; tools/audio/like.ts), the same in both sets: under the other menu sounds.
  ui_like: d("menus", 0.13, 3, 0, 0.04),
  map_open: FELT.map_open!,
  countdown_tick: d("ui", 0.5, 1, 0),
  countdown_go: d("ui", 0.6, 1, 0),
  // Notification accents: quiet (around footstep level, under chat / clicks and well under the fanfares they sit with).
  toast_pop: d("ui", 0.22, 1, 0.04, 0.15),
  // Pitched per step by the caller (+6% a tick, notify/timing.ts TickPacer), so barely any random jitter on top.
  count_tick: d("ui", 0.14, 2, 0.01, 0.05),
  stamp: d("ui", 0.35, 1, 0.04, 0.1),
  bunny_boing: d("ui", 0.14, 1, 0.05, 0.3),
  shine: d("ui", 0.18, 1, 0.03, 0.5),
  chat: d("ui", 0.35, 2, 0, 0.12),
  supporter_gift: d("ui", 0.6, 2, 0, 0),
  player_join: d("ui", 0.4, 1, 0, 0.5),
  vote_open: d("ui", 0.55, 1, 0, 1),
  vote_tick: d("ui", 0.3, 2, 0.03, 0.08),
  map_change: d("ui", 0.6, 1, 0, 1),
  carrot_swing: d("sfx", 0.45, 2, 0.06, 0.04),
  carrot_stab: d("sfx", 0.55, 2, 0.05, 0.04),
  carrot_draw: d("sfx", 0.4, 1, 0.03, 0.1),
  // Played at the hit point (positional). The stab plays them louder and lower, bullets a little higher.
  impact_metal: d("sfx", 0.5, 3, 0.06),
  impact_wood: d("sfx", 0.55, 3, 0.06),
  impact_concrete: d("sfx", 0.5, 3, 0.06),
  impact_dirt: d("sfx", 0.55, 3, 0.06),
  impact_tile: d("sfx", 0.45, 3, 0.06),
  shot_pistol: d("sfx", 0.55, 3, 0.04),
  shot_sniper: d("sfx", 0.7, 2, 0.03),
  gun_draw: d("sfx", 0.25, 1, 0.03, 0.1),
  // Our guns (viewmodel/guns/sounds.ts; files from tools/audio/gun-sfx.ts): fire under the impacts' peak level so a spray
  // doesn't dominate the mix. Gains are matched to the sounds they replaced on the loudest 100 ms (K-weighted), the Furrow
  // and Beanpole to the Seed Drill / Jackrabbit shots they used to borrow. Variations are level-matched in the files.
  // Automatic fire stays clean because the shots are short (tails tightened to ~0.15-0.3 s; the Seed Drill's 0.15 s).
  gun_thumper_fire: d("sfx", 0.5, 4, 0.04),
  gun_cottontail_fire: d("sfx", 0.6, 3, 0.04),
  gun_jackrabbit_fire: d("sfx", 0.5, 3, 0.03),
  gun_broadfork_fire: d("sfx", 0.58, 2, 0.03),
  gun_hedgerow_fire: d("sfx", 0.75, 3, 0.03),
  gun_seeddrill_fire: d("sfx", 0.45, 4, 0.04),
  gun_furrow_fire: d("sfx", 0.6, 4, 0.03),
  gun_beanpole_fire: d("sfx", 0.55, 2, 0.03),
  // The pump (back ~0.12 s, home ~0.40 s) and the Beanpole's bolt (lift, back, home, lock) are fitted to their clips'
  // beats (guns/anim.ts pumpClip / BOLT); gun_slide and gun_bolt (the charging handle) hit 0.1 s in (anim.ts SLIDE_HIT).
  gun_pump: d("sfx", 0.62, 1, 0.03, 0.1),
  gun_beanpole_bolt: d("sfx", 0.7, 1, 0.02, 0.1),
  gun_shell_in: d("sfx", 0.42, 2, 0.05, 0.05),
  gun_mag_out: d("sfx", 0.3, 1, 0.03, 0.1),
  gun_mag_in: d("sfx", 0.55, 1, 0.03, 0.1),
  gun_slide: d("sfx", 0.45, 1, 0.03, 0.08),
  gun_bolt: d("sfx", 0.6, 1, 0.03, 0.08),
  gun_pod_out: d("sfx", 0.5, 1, 0.03, 0.1),
  gun_pod_in: d("sfx", 0.65, 1, 0.03, 0.1),
  gun_dry: d("sfx", 0.6, 2, 0.04, 0.06),
  gun_pickup: d("sfx", 0.55, 1, 0.03, 0.2),
  gun_mode: d("sfx", 0.45, 1, 0.02, 0.05),
  // Spent cases hitting the floor (no cue plays them yet): brass for the pistols / rifles, a plastic hull for the shotguns.
  gun_case_metal: d("sfx", 0.16, 4, 0.08, 0.03),
  gun_case_shell: d("sfx", 0.35, 3, 0.06, 0.03),
  gun_cottontail_silenced: d("sfx", 0.45, 3, 0.04),
  gun_silencer_twist: d("sfx", 0.32, 2, 0.07, 0.05),
  gun_silencer_seat: d("sfx", 0.42, 1, 0.03, 0.08),
  gun_silencer_crack: d("sfx", 0.42, 1, 0.03, 0.08),
  gun_silencer_off: d("sfx", 0.38, 1, 0.03, 0.08),
  // Key sounds (tools/audio/key-sounds.ts): played by audio/keysounds.ts on its own voices and level straight into the
  // master (the bus here is nominal). Gains put each set's loudest 20 ms (K-weighted) at -20 dB, about the menus' click,
  // at 100% key sound volume; no jitter: the left / right pitch is the cue.
  key_thock: d("sfx", 0.64, 1),
  key_click: d("sfx", 0.74, 1),
  key_wood: d("sfx", 0.49, 1),
  key_blip: d("sfx", 0.39, 1),
  // Perfect jump sounds (tools/audio/key-sounds.ts --perf): played like the key sounds, on their own level. 3 dB over the
  // key sounds (-17 dB at 100%), so the confirmation sits above them and the footsteps; the streak steps the pitch.
  perfect_ping: d("sfx", 0.3, 1),
  perfect_marimba: d("sfx", 0.39, 1),
  perfect_chime: d("sfx", 0.38, 1),
  perfect_pop: d("sfx", 0.46, 1),
};

export const SFX_IDS = Object.keys(SFX) as SfxId[];

/** Not fetched with the rest but when something is about to need them (engine.need): the medals, 0.25 MB. */
export const LAZY_SFX: readonly SfxId[] = SFX_IDS.filter((id) => id.startsWith("medal_") && id !== "medal_pop");

/** Level and voice rules of a sound in a set. */
export const soundDef = (id: SfxId, set: SoundSet): SfxDef => (set === "new" ? FELT[id] : undefined) ?? SFX[id];
/** Only one set plays these: their files load with that set. */
export const inSets = (id: SfxId): boolean => !!FELT[id] || !!STAND_INS.new[id];

/** Walkable surface classes (footsteps). */
export type Surface = "concrete" | "metal" | "wood" | "grass" | "tile" | "water";
export const SURFACES: Surface[] = ["concrete", "metal", "wood", "grass", "tile", "water"];
export const STEP_SFX: Record<Surface, SfxId> = {
  concrete: "step_concrete",
  metal: "step_metal",
  wood: "step_wood",
  grass: "step_grass",
  tile: "step_tile",
  water: "step_water",
};
