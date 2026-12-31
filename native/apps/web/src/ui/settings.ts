import { videoGrade, VIDEO_LIMITS, type VideoGrade } from "../video-settings";
import { verticalFov } from "../fov";
import { autoScale } from "../graphics/auto-scale";
import { sanitizeMapLooks, type MapLook } from "../map-look";
import { DEFAULT_MENU_MAPS, sanitizeMenuMaps, type MenuMapsPrefs } from "../menu-maps";
import { ANGLE_SPEED_KEY_RANGE, YAW_SPEED_RANGE } from "../turn-binds";
import { HOLD_AFTER_DEFAULT, HOLD_AFTER_RANGE } from "../restart-hold";
import type { LightingProfileId } from "../graphics/profiles";
import { graphicsPreset as lookPreset, MODEL_LIGHTING_MODES, type GraphicsPreset as LookPreset, type ModelLighting } from "../graphics/presets";
import { DEFAULT_MOUSE_DPI, DEFAULT_STYLE_SENS } from "../mouse-settings";
import type { StyleId } from "../styles";
import { isStraferMode, type TasOptions } from "../tas/modes";
import { M_YAW, M_YAW_RANGE } from "../sens-convert";
import { sanitizeAliases, sanitizeCmdBinds } from "../console/bind-store";
// Client preferences (localStorage, applied live). Landfix is recorded on every command; movement constants
// remain fixed per style (styles.ts) and recorded in replay headers.

import { DEFAULT_BINDS } from "../binds";
import { CLASSIC, DEFAULT_KEYS, HUD_ELEMENTS, HUD_SCALE, moveRetiredPlaces, type HudLayout, type KeysPrefs } from "../hud/layout";
import { VIEWMODEL_BOB, VIEWMODEL_BOB_V3, VIEWMODEL_POS, VIEWMODEL_POS_V1, VIEWMODEL_POS_V2, VIEWMODEL_REV } from "../viewmodel/defaults";
import { DEFAULT_SSJ, type SsjPrefs } from "../ssj/stats";
import { DEFAULT_JHUD, type JhudPrefs } from "../ssj/jhud";
import { DEFAULT_LOGS, type LogsPrefs } from "../ssj/logs";
import { DEFAULT_TRIGGER_PREFS, normalizeTriggerPrefs, type TriggerPrefs } from "../triggers/volumes";
import { DEFAULT_PAINT, type PaintPrefs } from "../paint/prefs";
import { DEFAULT_LANDING_PREFS, normalizeLandingPrefs, type LandingPrefs } from "../landing/prefs";
import type { GhostRouteMode, GhostRouteSource } from "../ghost-route-data";
import type { AutoRestartAction, AutoRestartWhen } from "../auto-restart";
import { COLOR_BLIND_MODES, type ColorBlindMode } from "../palette";
import type { SoundSet } from "../audio/catalog";
import type { KeySoundKeys, KeySoundSet } from "../audio/keysound-policy";
import type { PerfectSoundSet, StreakLength } from "../audio/perfect-policy";

// (Before the prefs store below: parsePrefs runs when the module loads and checks saved values against these.)
/** Snow and rain (graphics.precipitation): how many of the particles draw. */
export type PrecipitationLevel = "off" | "light" | "full";
export const PRECIPITATION_LEVELS: readonly PrecipitationLevel[] = ["off", "light", "full"];
/** The density a level draws at (WorldView.setPrecipitation). */
export const PRECIPITATION_DENSITY: Record<PrecipitationLevel, number> = { off: 0, light: 0.5, full: 1 };

// (Also before the store: parsePrefs reads the preset table to give old saved settings their preset's snow and rain.)
/** Graphics presets (Settings → Graphics → Quality): the settings that cost the most GPU time on slow machines. */
export type GraphicsPreset = "lowest" | "low" | "medium" | "high";
type PresetKeys = "potato" | "antialias" | "anisotropy" | "resolutionScale" | "waterReflections";
export const GRAPHICS_PRESETS: Record<GraphicsPreset, Pick<Prefs["graphics"], PresetKeys>> = {
  lowest: { potato: true, antialias: false, anisotropy: 1, resolutionScale: 0.5, waterReflections: false },
  low: { potato: true, antialias: false, anisotropy: 1, resolutionScale: 1, waterReflections: false },
  medium: { potato: false, antialias: false, anisotropy: 4, resolutionScale: 1, waterReflections: false },
  high: { potato: false, antialias: true, anisotropy: 8, resolutionScale: 1, waterReflections: true },
};
export const PRESET_ORDER: GraphicsPreset[] = ["lowest", "low", "medium", "high"];

/**
 * What each Quality preset sets snow and rain to. Not one of the keys a preset is recognised by (graphicsPreset), so
 * changing it by hand keeps the preset lit, and settings saved before it existed still match their preset.
 */
export const PRESET_PRECIPITATION: Record<GraphicsPreset, PrecipitationLevel> = { lowest: "off", low: "off", medium: "light", high: "full" };
/** What each Quality preset sets Frost on players to: with snow, off on Lowest and Low. Not part of matching them either. */
export const PRESET_FROST: Record<GraphicsPreset, boolean> = { lowest: false, low: false, medium: true, high: true };
/**
 * What each Quality preset sets Pixel density to (graphics.maxPixelRatio): one game pixel per CSS pixel on Medium and
 * below, the screen's own up to 2 on High. Integrated GPUs on a laptop scaled 125-150% drew 1.56-2.25x the pixels on
 * Medium before (v0.0.45). Not part of matching them either, like snow: saved settings from before it still match.
 */
export const PRESET_MAX_PIXEL_RATIO: Record<GraphicsPreset, number> = { lowest: 1, low: 1, medium: 1, high: 2 };
/**
 * What each Quality preset sets Loadout previews to: Still on Lowest and Low (a software or weak GPU drew the Loadout's
 * moving 3D view every frame). Not part of matching them either.
 */
export const PRESET_LOADOUT_PREVIEWS: Record<GraphicsPreset, LoadoutPreviews> = { lowest: "still", low: "still", medium: "live", high: "live" };
/**
 * What each Quality preset sets HDR antialiasing to (graphics.hdrMsaa): 2x on Medium (v0.0.45), 4x on High. Lowest and
 * Low leave it as it is (null). Not part of matching them either, like Pixel density. It only applies with Antialiasing
 * on (the HDR scene target is antialiased only on an antialiased canvas, graphics/source-hdr.ts).
 */
export const PRESET_HDR_MSAA: Record<GraphicsPreset, number | null> = { lowest: null, low: null, medium: 2, high: 4 };
/** Pixel density's choices (Settings → Graphics, r_pixeldensity). */
export const MAX_PIXEL_RATIOS = [1, 1.5, 2] as const;
/** HDR antialiasing's choices (graphics.hdrMsaa: MSAA samples of the HDR scene target; 0 none). */
export const HDR_MSAA_LEVELS = [4, 2, 0] as const;

export type Action =
  | "forward"
  | "back"
  | "left"
  | "right"
  | "jump"
  // Hold jump (toggle) (input.ts setJumpToggle): press once and jump stays held, press again to let go. Unbound by default.
  | "jumpToggle"
  // Crouch jump: jump and duck held together (CS:S's `alias +cj "+duck; +jump"`). Unbound by default.
  | "crouchJump"
  | "duck"
  | "use"
  | "restart"
  | "restartBonus"
  | "restartMain"
  // Start point (start-point.ts): where R / B / M put you in that track's start zone.
  | "setStart"
  | "clearStart"
  | "cycleStyle"
  // Leave for the main menu from the game (leave-confirm.ts: asks once during a timed run). Unbound by default.
  | "mainMenu"
  | "hudEditor"
  // The console (console/): Source-style commands, binds and cvars. ` by default; works in menus too.
  | "console"
  // Opens the chat (rooms: net/mp.ts; solo: solo-chat.ts). Y and U by default, like CS:S say / say_team.
  | "chat"
  | "thirdPerson"
  // Freecam (freecam.ts): the camera flies, the body gets no input, the run keeps counting. Unbound by default.
  | "freecam"
  | "attack"
  | "attack2"
  | "inspect"
  | "viewmodel"
  | "flashlight"
  | "keysOverlay"
  | "hideUi"
  | "mute"
  | "nextTrack"
  | "paint"
  | "paintOnce"
  | "clearPaint"
  | "measurePoint"
  | "clearMeasure"
  | "lastLj"
  // Practice (practice-mode/): practice mode's toggle, then the tools (any solo attempt; a teleport or noclip makes it practice).
  | "practice"
  | "noclip"
  | "cpSave"
  | "cpTeleport"
  | "cpPrev"
  | "cpNext"
  // The TAS style's tools (tas/): in every other style their keys do nothing.
  | "tasRewind"
  | "tasPause"
  | "tasBack"
  | "tasStep"
  | "tasSlower"
  | "tasFaster"
  | "tasStrafer"
  | "turnLeft"
  | "turnRight"
  | "turnFast"
  // Weapons (binds.ts WEAPON_ACTIONS): slot requests, drop and reload for the guns some maps hand out (physics v5).
  | "slot1"
  | "slot2"
  | "slot3"
  | "lastWeapon"
  | "nextWeapon"
  | "prevWeapon"
  | "drop"
  | "reload"
  // Weapon commands (weapon-commands.ts, physics v7): !usp, !glock and the !guns menu.
  | "giveUsp"
  | "giveGlock"
  | "gunMenu";
export type MenuBackground = "live" | "still" | "off";
/** The Loadout's 3D view (ui/loadout-stage.ts): moving all the time, or drawn only when what it shows changes. */
export type LoadoutPreviews = "live" | "still";
export const LOADOUT_PREVIEWS: readonly LoadoutPreviews[] = ["live", "still"];
/** Shape of the 3D view while playing: the screen's own, or a fixed aspect ratio (Settings → Graphics → Aspect ratio). */
export type AspectRatio = "native" | "4:3" | "5:4" | "16:10" | "16:9";
/** A fixed aspect ratio fills the screen stretched (CS's "4:3 stretched") or sits between black bars. */
export type AspectFit = "stretch" | "bars";
export type HiddenKeeps = "speedKeys" | "nothing";
/** Leaderboard place beside the split (board-place.ts): off, the place ("#4"), or the place and top % ("#4 · top 3%"). */
export type PlaceReadout = "off" | "place" | "top";
export type CrosshairStyle = "cross" | "cross-dot" | "dot" | "t" | "circle" | "none";
export type ViewmodelHand = "right" | "left";

/**
 * Voice chat (voice/). `enabled`: hear the room and talk with `key` held (Source's +voicerecord; console voice_enable);
 * `volume`: everyone's voice (voice_scale); `key`: the push to talk key's code (X by default: in rooms it talks, so the
 * checkpoint teleport bound to the same key works in solo play only); `device`: the microphone's deviceId ("" = the
 * system default).
 */
export interface VoicePrefs {
  enabled: boolean;
  volume: number;
  key: string;
  device: string;
}

/** Music: always (menu track in menus, the playlist in game), only in menus (home + pause), or off. */
export type MusicMode = "always" | "menus" | "off";

/** See AudioPrefs.rev. 1 (0.0.25): Wind defaults to off. */
export const AUDIO_REV = 2;

/** Sound options (apps/web/src/audio). Bus levels multiply the master `volume`. */
export type AnnouncerLine = "off" | "perfect" | "godlike" | "holyshit";
export interface AnnouncerPrefs {
  enabled: boolean; finish: boolean; movement: boolean; local: boolean; server: boolean;
  volume: number; pb: AnnouncerLine; wr: AnnouncerLine; speed: AnnouncerLine; highSpeed: AnnouncerLine; streak: AnnouncerLine; lj: AnnouncerLine;
  speedThreshold: number; highSpeedThreshold: number; streakThreshold: number; ljThreshold: number;
}
export interface AudioPrefs {
  announcer: AnnouncerPrefs;
  perfHud: boolean;
  perfectIndicator: boolean;
  /**
   * Perfect jump sound (Settings → Audio → Perfect jump sound, snd_perfecttick): EZ Scroll and Legit Scroll play
   * `perfectSound` on a perfect jump. Off by default. (The name is the old quiet tick's, which it replaced: 0.0.42.)
   */
  perfectTick: boolean;
  perfectSound: PerfectSoundPrefs;
  music: number;
  sfx: number;
  /** Chat, votes, level ups and what a run earned. */
  ui: number;
  /** The menus' own sounds: hover, clicks, panels, the map's name on the loading screen (0.1.2; part of `ui` before). */
  menus: number;
  ambience: number;
  /** What the map plays (audio/map-sounds.ts). */
  map: number;
  /** Global mute (the mute key / speaker buttons). */
  muted: boolean;
  /** Per-bus mutes. */
  mute: { music: boolean; sfx: boolean; ui: boolean; menus: boolean; ambience: boolean; map: boolean };
  musicMode: MusicMode;
  shuffle: boolean;
  /** Menus, the start, splits, finishes and records: the New set (0.1.0) or the Old one (audio/catalog.ts FELT). */
  sounds: SoundSet;
  /** Jumps and landings: the same choice, Old by default since 0.1.2. */
  moves: SoundSet;
  /** Use the original CS:S footstep / landing / water / knife sounds when the hosted CS:S content has them. */
  classic: boolean;
  footsteps: boolean;
  /** Wind that rises with speed (off by default since 0.0.25). */
  wind: boolean;
  /** A sound as a run reaches a stage or a checkpoint (session.ts onSplit, audio/replay.ts). */
  splits: boolean;
  /** A soft note on each 100 u/s a run reaches, from 400 to 1,100 (hud.ts); off by default. */
  speedNotes: boolean;
  /**
   * Revision of the audio defaults these values were saved under (AUDIO_REV): migrateAudio moves players from before it
   * to the new defaults once (0.0.25: Wind off, 0.1.2: menus on their own level), and keeps every choice made after.
   */
  rev: number;
  /** Other players in rooms (positional). */
  others: boolean;
  /** Race ghosts (positional, quiet). */
  ghosts: boolean;
  /** Silence everything while the tab is in the background. */
  muteInBackground: boolean;
  /** Silence the game while another window is in front, its tab still showing (a second screen). Off by default. */
  muteUnfocused: boolean;
  /** A short sound as a key goes down (audio/keysounds.ts); off by default. */
  keySounds: KeySoundPrefs;
  /**
   * World record music (audio/wr-music.ts, snd_wrmusic): a short tune in place of the world record sting on your own
   * verified world record, at the sting's level. On by default; with music or Effects off or silent the sting plays as before.
   */
  wrMusic: boolean;
}

/**
 * Key sounds: `set` (keysound-policy.ts KEY_SOUND_SETS), `volume` (their own level, under the master volume only),
 * `keys`: the style's strafe keys, or every movement key including jump and duck.
 */
/**
 * The perfect jump sound: `set` (perfect-policy.ts), its own `volume`, the pitch rising with a `streak`, and how far it
 * rises before it holds (`length`: STREAK_TOP).
 */
export interface PerfectSoundPrefs {
  set: PerfectSoundSet;
  volume: number;
  streak: boolean;
  length: StreakLength;
}

export interface KeySoundPrefs {
  enabled: boolean;
  set: KeySoundSet;
  volume: number;
  keys: KeySoundKeys;
}

export interface Prefs {
  paint: PaintPrefs;
  /** CS:S `sensitivity` (degrees per count = sensitivity * m_yaw). */
  sensitivity: number;
  /** A style's own sensitivity, 0 = `sensitivity` (mouse-settings.ts styleSensitivity). */
  styleSens: Record<StyleId, number>;
  /**
   * CS:S `m_yaw`: degrees per count at sensitivity 1 (default 0.022, M_YAW_RANGE). Lets a sensitivity from another
   * game be used as is (Valorant's 0.07, say). Everything that turns mouse counts into degrees reads it (input.ts k, the
   * replay viewer's free look, cm/360); the server gets the CS:S-equivalent sensitivity (mouse-settings.ts).
   */
  mYaw: number;
  /** CS:S `m_pitch`, as a size (M_YAW_RANGE): Invert mouse Y is its sign, as a negative m_pitch is in CS:S. */
  mPitch: number;
  verticalSensitivityEnabled: boolean;
  verticalSensitivity: number;
  /** Mouse DPI, only used to show cm/360. */
  dpi: number;
  /** The player explicitly supplied DPI; never publish the calculator default as measured DPI. */
  dpiConfirmed: boolean;
  /** Keep your DPI off your profile (Settings → Mouse & view → Show DPI on profile). */
  dpiHidden: boolean;
  invertY: boolean;
  /** Pointer lock with unadjustedMovement (raw input) where the browser supports it. */
  rawInput: boolean;
  /** Null binds (null-binds.ts): with A + D or W + S held, the key pressed last wins. Off by default. */
  nullBinds: boolean;
  /** Release W on jump (w-release.ts): a jump taken holding W lets go of forward until you land or press W again. Off
   * by default. */
  wRelease: boolean;
  /** CS:S `cl_yawspeed`: +left / +right, degrees per second (turn-binds.ts YAW_SPEED_RANGE). Fixed per recording. */
  yawSpeed: number;
  /** CS:S `cl_anglespeedkey`: the turn speed's multiplier while Fast turn is held (ANGLE_SPEED_KEY_RANGE). */
  angleSpeedKey: number;
  /** Drop lone impossible mouse reports (browser pointer-lock jumps) and the first event after locking (mouse-filter.ts). */
  spikeFilter: boolean;
  /** Timestamped input (timed-input.ts): each tick takes the mouse motion and movement keys made before it, not the
   * frame's. On by default. */
  timedInput: boolean;
  /** Input diagnostics overlay: event rate, deltas, dropped spikes, frame times (input-debug.ts; also ?inputdebug=1). */
  inputStats: boolean;
  /** CS:S `fov_desired`: horizontal FOV at 4:3; wider screens get more (Hor+). */
  fov: number;
  crosshair: {
    style: CrosshairStyle;
    color: string;
    /** Arm length, CSS px. */
    size: number;
    thickness: number;
    gap: number;
    outline: boolean;
    alpha: number;
  };
  hud: {
    speedColors: boolean;
    /** Each jump's speed gain floats off the speed readout ("+14"). */
    gainTicks: boolean;
    /** A soft edge glow that grows with speed from 600 u/s (off by default; never on potato). */
    edgeGlow: boolean;
    /** The leaderboard place your time would take, beside the split (off by default). */
    place: PlaceReadout;
    strafeTrainer: TrainerPrefs;
    /** Overall HUD size multiplier (on top of each element's own scale). */
    scale: number;
    /** Per-element visibility, position (9-grid anchor + viewport-fraction offset) and scale. */
    layout: HudLayout;
    /** Keys overlay look (its size is layout.keys.s). */
    keys: KeysPrefs;
    /** Hide UI in game (ui/hide-ui.ts; the Hide UI key flips it): playing and spectating show just the game. */
    hidden: boolean;
    /** What a hidden UI keeps, in game and in replays: the speed and keys overlay, or nothing. */
    hiddenKeeps: HiddenKeeps;
    /** Jump stats (!ssj, ssj/): the chat line, which jumps it reports and its fields. The HUD element is layout.jumpStats. */
    ssj: SsjPrefs;
    /** JHUD (!jhud, ssj/jhud.ts): what it shows and its colours. The HUD element is layout.jhud. */
    jhud: JhudPrefs;
    /** Gain logs (!logs, ssj/logs.ts): a chat line every 6 jumps. */
    logs: LogsPrefs;
    /** slowTicks: the strafe offsets line also shows each strafe's slow ticks, below slowBelow % of the best gain. */
    movement: { fjtChat: boolean; lj: boolean; ljChat: boolean; slowTicks: boolean; slowBelow: number };
    /** CS:S `cl_showpos` (hud/showpos.ts): 0 off, 1 eye position and view angles, 2 feet origin. */
    showPos: number;
    /** Ping (Settings → HUD, `net_graph`): the FPS counter also shows your ping in servers. */
    netGraph: boolean;
    /** Chat: the room's "joined" / "left" lines (and their sound), and how many seconds a line stays up. */
    chat: { joins: boolean; secs: number };
  };
  /** Master volume (0..1). The per-bus levels and the rest of the sound options are in `audio`. */
  volume: number;
  audio: AudioPrefs;
  /** Voice chat in rooms (voice/): push to talk, everyone in the room hears everyone. */
  voice: VoicePrefs;
  /** Master switch for race ghosts (see `ghost` for sources and look). */
  showGhost: boolean;
  ghost: {
    /** Sources raced at once (each per track): your PB, the server WR, a loaded replay / leaderboard run. */
    pb: boolean;
    wr: boolean;
    custom: boolean;
    opacity: number;
    /** Fading path of the last few seconds. */
    trail: boolean;
    /** Persistent jump-to-jump/recorded path and white takeoff markers for one selected race ghost. */
    route: boolean;
    /** With route: hide the route ghost itself (model, trail, tag, sounds) and keep its route. Other ghosts stay. */
    routeOnly: boolean;
    routeSource: GhostRouteSource;
    /** The ghost the HUD's split and speed difference compare with. Auto: PB, else WR, else custom. */
    compare: GhostRouteSource;
    routeMode: GhostRouteMode;
    /** Fade a ghost out when the camera is inside / right next to it. */
    nearFade: boolean;
    /** Name / time / live delta tag above each ghost. */
    tag: boolean;
  };
  /** Floating name tags over other players (rooms) and ghosts (player/tag.ts). */
  tags: {
    /** Off (default): a tag only shows while its player / ghost is in line of sight (CS:S style: no names through walls). */
    throughWalls: boolean;
    /** Name tags over other players in rooms (ghosts have their own: ghost.tag). */
    players: boolean;
  };
  showZones: boolean;
  /**
   * Colour-blind palette (palette.ts): the colours that mean something (gain / loss, ahead / behind, the strafe trainer's
   * zones, zones and default trigger colours) swapped for ones that stay apart. Off is the original look.
   */
  colorBlind: ColorBlindMode;
  showPlayerGlow: boolean;
  /**
   * Other players on a server are drawn (0.0.36 setting; !hide toggles it too). Off hides their models, tags, guns and
   * shots, for you only (net/players.ts).
   */
  showPlayers: boolean;
  /**
   * Other players' hop effects (player/hop-fx.ts, v0.0.42): the bursts at their feet on servers, on ghosts and in
   * replays. Off draws none (nothing is spawned). Your own in third person and the Loadout always show.
   */
  showHopFx: boolean;
  /** The menu says when somebody takes a world record of yours (social/lost-records.ts, v0.1.0). */
  lostRecords: boolean;
  /** A supporter's own glow on their first-person hands and knife (0.0.21; the glow panel's "In first person"). */
  firstPersonGlow: boolean;
  /** The Robe's sleeves on your first-person arms while you wear it (v0.0.42; viewmodel/robe-sleeves.ts). */
  firstPersonRobe: boolean;
  /** Trigger and clip overlays (!showtriggers, !showclips, the !triggers menu; triggers/). Drawn only, never part of a run. */
  triggers: TriggerPrefs;
  /**
   * Landing spot (landing/; !landing): while you're in the air, where you'd land with no further input. Drawn only,
   * never part of a run. Off by default.
   */
  landing: LandingPrefs;
  /**
   * Brightness and Fullbright for one map, keyed by map name (map-look.ts): set from !bright, !fb and the pause menu's
   * On screen tab. graphics.brightness / graphics.fullbright are what every other map uses.
   */
  mapLooks: Record<string, MapLook>;
  /** The maps behind the main menu: Automatic, or your own (menu-maps.ts). */
  menuMaps: MenuMapsPrefs;
  graphics: {
    /** Rendering look (graphics/presets.ts), separate from the Quality presets below. */
    preset: LookPreset;
    /** Reflective water in the Source look (re-renders the scene for water in view, like CS:S). */
    waterReflections: boolean;
    /** The map's own fog (env_fog_controller), as CS:S draws it. Never in Potato mode. */
    mapFog: boolean;
    /** The map's overlays, decals, glows and light beams (map-dressing.ts), as CS:S draws them. Never in Potato mode. */
    mapDetails: boolean;
    /**
     * The map's falling snow and rain (func_precipitation, map-effects/precipitation.ts): off, light (half the
     * particles) or full. Set by the Quality presets (PRESET_PRECIPITATION) but not part of matching them. Never in
     * Potato mode.
     */
    precipitation: PrecipitationLevel;
    /**
     * Frost on the bunnies and ghosts standing in the map's falling snow (model-light.ts). Set by the Quality presets
     * (PRESET_FROST) but not part of matching them. Only while snow draws: never in Potato mode or with snow off.
     */
    frost: boolean;
    /** The map's light on hands, weapons and bunnies (model-light.ts). Potato and Fullbright behave as "off". */
    modelLighting: ModelLighting;
    /** Props lit by the map (as CS:S lights them) or, off, by the plain shading they had before 0.0.41. */
    propLighting: boolean;
    bloom: boolean;
    mapProfiles: boolean;
    ambienceShowcase: boolean;
    lightingProfile: LightingProfileId; skyMode: "map" | "procedural" | "pack"; skyPackId: string | null; skyRotation: number; skyExposure: number; lightingSource: "map" | "pack"; directContribution: number; ambientContribution: number; clouds: boolean; cloudQuality: "low" | "medium" | "high"; cloudCoverage: number; cloudDensity: number;
    contactShading: boolean;
    atmosphere: boolean;
    sunShafts: boolean;
    materialResponse: boolean;
    volumetric: boolean;
    spatialAA: boolean;
    localLights: boolean;
    localQuality: "low" | "medium" | "high";
    localBudget: number;
    localStrength: number;
    dynamicGI: boolean;
    tracedGI: boolean;
    giQuality: "low" | "medium";
    giStrength: number;
    giRange: number;
    dynamicShadows: boolean;
    shadowQuality: "low" | "medium" | "high";
    shadowDistance: number;
    shadowStrength: number;
    /**
     * Render resolution as a fraction of the screen's (its pixel ratio capped at maxPixelRatio, 1x in Potato mode): 0.25
     * to 2, above 1 supersamples.
     */
    resolutionScale: number;
    /**
     * Pixel density: the most device pixels per CSS pixel the game draws (1, 1.5 or 2; the screen's own when it is
     * lower). The Quality preset sets it (PRESET_MAX_PIXEL_RATIO). The HUD and menus are DOM and keep the screen's.
     */
    maxPixelRatio: number;
    /** MSAA on the game's canvas. From the next page load (a WebGL context can't change it). */
    antialias: boolean;
    /**
     * With antialias on: the MSAA samples of the Source look's HDR scene target (maps with HDR lighting; 4, 2 or 0).
     * The canvas's own MSAA is the browser's. 4 is what it always was; on those maps 4x costs about half the GPU frame.
     */
    hdrMsaa: number;
    /** The 3D view's aspect ratio while playing (`gameView`). */
    aspect: AspectRatio;
    aspectFit: AspectFit;
    /** Upscale a lowered resolution with sharp pixels instead of smoothing (CSS image-rendering: pixelated). */
    pixelated: boolean;
    anisotropy: number;
    /** Local display adjustment: 1 is neutral; no simulation or replay changes. */
    brightness: number;
    gamma: number;
    vibrance: number;
    /** Remove baked map lighting while keeping textures and fog. */
    fullbright: boolean;
    /** Main-menu background: a live 3D map flythrough, a still frame of it, or a plain gradient. */
    menuBackground: MenuBackground;
    /**
     * The Loadout's 3D view (your hands and knife, your bunny, the guns): live, moving all the time, or still, drawn only
     * when what it shows changes (a hover, a pick, a drag, an inspect). Set by the Quality presets
     * (PRESET_LOADOUT_PREVIEWS) but not part of matching them. The tiles' pictures are the same either way.
     */
    loadoutPreviews: LoadoutPreviews;
    /**
     * Go fullscreen when clicking into the game (play-lock.ts). In Chromium it also takes the keyboard (Keyboard Lock),
     * so Ctrl+W can't close the tab mid-run and Esc pauses without leaving fullscreen.
     */
    fullscreen: boolean;
    /**
     * Potato graphics (potato.ts): flat colours instead of textures, plain water and sky, no 3D skybox or sprite
     * trails, no HiDPI. Live.
     */
    potato: boolean;
    /** Session-only camera light; always starts off on a fresh page/map. */
    flashlight: boolean;
    /**
     * FPS limit while playing (frame-loop.ts; 0 = none). Applies with or without `uncapped`: below the display's refresh
     * rate it skips frames. 1000 by default, as Aimperion: past ~1000 the loop redraws an unchanged view and the churn
     * costs latency.
     */
    fpsLimit: number;
    /** Exceed monitor FPS: an uncapped frame loop while playing instead of requestAnimationFrame (frame-loop.ts). */
    uncapped: boolean;
    /**
     * Low-latency canvas: a desynchronized WebGL context, so frames past the refresh rate reach the screen (Chromium on
     * Windows and ChromeOS). From the next page load (a context can't change it).
     */
    lowLatency: boolean;
    /** FPS limit in menus and while paused (0 = the same as playing). */
    menuFps: number;
  };
  /**
   * First-person viewmodel (apps/web/src/viewmodel/): the bunny's gloved hands with the carrot blade, CS:S knife style.
   * Cosmetic only (mouse swings never reach the simulation).
   */
  viewmodel: {
    show: boolean;
    /** CS:S `viewmodel_fov` (horizontal at 4:3, Hor+ like fov_desired; CS:S 54). */
    fov: number;
    /** Bob amount (cl_bob style walk bob, landing dip, breathing): 0 = off, 1 = CS:S (default VIEWMODEL_BOB, half). */
    bob: number;
    /** Sway amount (viewmodel lag on mouse movement, strafe tilt): 0 = off, 1 = CS:S. */
    sway: number;
    /** cl_righthand. */
    hand: ViewmodelHand;
    /**
     * CS:GO viewmodel_offset_x / _y / _z, Source units in view space: x right, y forward, z up (0 = the CS:S pose).
     * x mirrors with the hand (positive is always outward, away from the screen centre).
     */
    x: number;
    y: number;
    z: number;
    /** The inspect key starts the knife's own tricks ("tricks") or a restrained blade check first ("quiet"; yours only). */
    inspect: "tricks" | "quiet";
    /** In first person, a very short settle of the camera's height after a genuinely hard fall (off by default). */
    landSettle: boolean;
    /** In first person, a tiny FOV ease at bhop speeds, with hysteresis (off by default). */
    speedFov: boolean;
    /** cl_smoothstairs: in first person the eye glides over steps you walk instead of jumping (CS:S; on by default). */
    smoothStairs: boolean;
    /**
     * Revision of the defaults these values were saved under (VIEWMODEL_REV): migrateViewmodel moves players who never
     * changed them to the current defaults once (v0.0.6: lower and smaller; v0.0.29: wider, hands and sleeves in view;
     * v0.0.38: Bob at half of CS:S), and leaves custom ones alone.
     */
    rev: number;
  };
  binds: Record<Action, string[]>;
  /**
   * Keys bound to a command line instead of one action (console/bind-store.ts): `bind q "+moveleft; +left"`,
   * `bind k "say gg"`, an alias. Key code -> command text. A key is here or in `binds`, never both.
   */
  cmdBinds: Record<string, string>;
  /** Source aliases (`alias +mleft "+moveleft; +left"`), name (lower case) -> command text. */
  aliases: Record<string, string>;
  /**
   * Practice mode (practice-mode/): a checkpoint teleport keeps the speed you saved it with (bhoptimer does), or stops you.
   * keepCheckpoints (0.0.44): checkpoints are kept on this device per map, style and track and come back on your next
   * visit (practice-mode/cp-store.ts). showKeys: the save, load and noclip keys under the HUD's Practice line
   * (on for new players; setups saved before v0.1.0 start with it off, parsePrefs).
   */
  /** noSlide: practice mode only, a landing without a jump stops dead (practice-mode/rules.ts noSlideLanding). */
  practice: { keepVelocity: boolean; keepCheckpoints: boolean; noSlide: boolean; showKeys: boolean };
  /** Physics 27+: the 1.5-unit jump lift, recorded per tick so it can change during a run. */
  landfix: boolean;
  /** Restart keys (R / B / M) need a short hold (restart-hold.ts HOLD_MS) so a stray press can't end a run (restart-guard.ts). */
  holdRestart: boolean;
  /** With holdRestart off: minutes into a timed run from which the restart keys need the hold anyway; 0 = never (restart-hold.ts). */
  holdRestartAfter: number;
  /** Auto restart (auto-restart.ts): once a run passes your PB / the WR / the custom ghost, restart it or play a sound. Off by default. */
  autoRestart: { when: AutoRestartWhen; action: AutoRestartAction };
  /** The TAS style's tools (tas/modes.ts): the strafer, the ground start, the edge jump. Nothing reads them in another style. */
  tas: TasOptions;
  /**
   * How `binds` name mouse buttons: MOUSE_NAMES = Source's (Mouse2 right, Mouse3 middle; binds.ts mouseCode). Absent in
   * prefs saved before 0.0.12, whose Mouse2 / Mouse3 were the DOM's middle / right (migrateMouseNames).
   */
  mouseNames: number;
  /** One-time addition of the F4 bonus alias to untouched legacy defaults. */
  bonusBindRevision: number;
}

export const ACTIONS: { id: Action; label: string }[] = [
  { id: "forward", label: "Forward" },
  { id: "back", label: "Back" },
  { id: "left", label: "Strafe left" },
  { id: "right", label: "Strafe right" },
  { id: "jump", label: "Jump" },
  { id: "jumpToggle", label: "Hold jump (toggle)" },
  { id: "crouchJump", label: "Crouch jump" },
  { id: "duck", label: "Duck" },
  { id: "use", label: "Use (doors, buttons)" },
  { id: "restart", label: "Restart run" },
  { id: "restartBonus", label: "Bonus (next track)" },
  { id: "restartMain", label: "Main track" },
  { id: "setStart", label: "Set start point" },
  { id: "clearStart", label: "Clear start point" },
  { id: "cycleStyle", label: "Switch style" },
  { id: "mainMenu", label: "Main menu" },
  { id: "hudEditor", label: "Edit HUD layout" },
  { id: "console", label: "Console" },
  { id: "chat", label: "Chat" },
  { id: "thirdPerson", label: "Third person (practice)" },
  { id: "freecam", label: "Freecam" },
  { id: "attack", label: "Slash (carrot)" },
  { id: "attack2", label: "Stab (carrot)" },
  { id: "inspect", label: "Inspect carrot" },
  { id: "viewmodel", label: "Show / hide viewmodel" },
  { id: "flashlight", label: "Flashlight" },
  { id: "keysOverlay", label: "Show / hide keys overlay" },
  { id: "hideUi", label: "Hide UI" },
  { id: "mute", label: "Mute sound" },
  { id: "nextTrack", label: "Next music track" },
  { id: "paint", label: "Paint (hold)" },
  { id: "paintOnce", label: "Place paint mark" },
  { id: "clearPaint", label: "Clear paint" },
  { id: "measurePoint", label: "Set measurement point" },
  { id: "clearMeasure", label: "Clear measurement" },
  { id: "lastLj", label: "Last jump / share" },
  { id: "practice", label: "Practice mode" },
  { id: "noclip", label: "Noclip" },
  { id: "cpSave", label: "Save checkpoint" },
  { id: "cpTeleport", label: "Teleport to checkpoint" },
  { id: "cpPrev", label: "Previous checkpoint" },
  { id: "cpNext", label: "Next checkpoint" },
  { id: "tasRewind", label: "Rewind (hold)" },
  { id: "tasPause", label: "Pause" },
  { id: "tasBack", label: "One tick back" },
  { id: "tasStep", label: "One tick on" },
  { id: "tasSlower", label: "Slower" },
  { id: "tasFaster", label: "Faster" },
  { id: "tasStrafer", label: "Change strafer" },
  { id: "turnLeft", label: "Turn left (+left)" },
  { id: "turnRight", label: "Turn right (+right)" },
  { id: "turnFast", label: "Fast turn (+speed)" },
  { id: "slot1", label: "Primary weapon" },
  { id: "slot2", label: "Pistol" },
  { id: "slot3", label: "Knife" },
  { id: "lastWeapon", label: "Last weapon" },
  { id: "nextWeapon", label: "Next weapon" },
  { id: "prevWeapon", label: "Previous weapon" },
  { id: "drop", label: "Drop weapon" },
  { id: "reload", label: "Reload" },
  { id: "giveUsp", label: "Get the USP (!usp)" },
  { id: "giveGlock", label: "Get the Glock (!glock)" },
  { id: "gunMenu", label: "Guns menu (!guns)" },
];

/** Default viewmodel framing (viewmodel/defaults.ts, a leaf module: no import cycle through the settings sections). */
export { VIEWMODEL_BOB, VIEWMODEL_POS, VIEWMODEL_REV };

/** Prefs.mouseNames: mouse binds use Source's button names (binds.ts mouseCode; 0.0.12). */
export const MOUSE_NAMES = 2;

/**
 * Strafe trainer looks: the original thin gauge, a thick bar with coloured zones, a thin zoned line with a marker, a track
 * filled from the edge opposite the turn, a filled blue-white-red half dial whose needle stands up at 100%, and the
 * same dial drawn as a thin zoned arc.
 */
export type TrainerStyle = "classic" | "detailed" | "minimal" | "bar" | "gauge" | "arc";
export interface TrainerPrefs {
  color: string;
  hints: boolean;
  style: TrainerStyle;
  /** 100% in the middle and the marker moves the way you turn; off: 0% at the left end, 200% at the right. The Bar look always goes by the turn; the Gauge and Arc never mirror. */
  follow: boolean;
  /** Ticks averaged into the reading (1 = none). */
  smoothing: number;
  /** ± % around 100 that counts as on pace (green); amber reaches three times as far. The Bar look's bands: hud/strafe-trainer.ts barBand. */
  zone: number;
  /** Gauge thickness, a multiple of the style's own (the Gauge look: its needle's width). */
  height: number;
  /** The trainer fades while the pace is under this % (0 = never). */
  dimBelow: number;
  /** The trainer hides while horizontal speed is over this (u/s, 0 = never); it's back once you slow down. */
  hideAbove: number;
  /** The number under the trainer. Picking the Gauge look turns it off, leaving it turns it back on (settings-panel.ts). */
  showPace: boolean;
  /** A tick on each jump, pitched by that jump's zone. */
  sound: boolean;
}
export const DEFAULT_TRAINER: TrainerPrefs = { color: "#ffffff", hints: false, style: "classic", follow: false, smoothing: 8, zone: 10, height: 1, dimBelow: 0, hideAbove: 0, showPace: true, sound: false };
export type TrainerPreset = "beginner" | "standard" | "strict";
/** What a preset sets; colour, height, dimming and sound stay the player's. */
const TRAINER_PRESETS: Record<TrainerPreset, Pick<TrainerPrefs, "style" | "follow" | "smoothing" | "zone" | "hints" | "showPace">> = {
  beginner: { style: "detailed", follow: true, smoothing: 12, zone: 20, hints: true, showPace: true },
  standard: { style: "classic", follow: false, smoothing: 8, zone: 10, hints: false, showPace: true },
  strict: { style: "minimal", follow: true, smoothing: 3, zone: 5, hints: false, showPace: true },
};
/** Looks that keep themselves through a preset (its tolerance and smoothing still apply) and have no Follow the turn. */
const OWN_LOOKS: ReadonlySet<TrainerStyle> = new Set(["bar", "gauge", "arc"]);
/**
 * The Bar, Gauge and Arc looks stay through a preset: its presets are about the tolerance and smoothing, which they use
 * like the others. The Gauge keeps the player's Percentage too (off unless they turned it on).
 */
export function applyTrainerPreset(t: TrainerPrefs, preset: TrainerPreset): void {
  const own = OWN_LOOKS.has(t.style);
  Object.assign(t, TRAINER_PRESETS[preset], { style: own ? t.style : TRAINER_PRESETS[preset].style, showPace: t.style === "gauge" ? t.showPace : TRAINER_PRESETS[preset].showPace });
}
/** A look picked in Settings: the Gauge starts without its number, and leaving it brings the number back. */
export function pickTrainerStyle(t: TrainerPrefs, style: TrainerStyle): void {
  if (style !== t.style && (style === "gauge" || t.style === "gauge")) t.showPace = style !== "gauge";
  t.style = style;
}
/** The preset `t` matches, if any. Those looks have no use for a preset's look or Follow the turn (nor the Gauge for its Percentage). */
export function trainerPreset(t: TrainerPrefs): TrainerPreset | null {
  const ignored = (f: string) => (OWN_LOOKS.has(t.style) && (f === "style" || f === "follow")) || (t.style === "gauge" && f === "showPace");
  return (Object.keys(TRAINER_PRESETS) as TrainerPreset[]).find((k) => Object.entries(TRAINER_PRESETS[k]).every(([f, v]) => ignored(f) || t[f as keyof TrainerPrefs] === v)) ?? null;
}

/** Bounds of hud.chat.secs, how long a chat line stays up (Settings → HUD → Chat, hud_saytext_time). */
export const CHAT_SECS = [3, 60] as const;

/** The Interface volume's default, which menus played at too before 0.1.2 (migrateAudio). */
const UI_LEVEL = 0.6;

export const DEFAULT_PREFS: Prefs = {
  paint: { ...DEFAULT_PAINT },
  sensitivity: 2,
  styleSens: { ...DEFAULT_STYLE_SENS },
  mYaw: M_YAW,
  mPitch: M_YAW,
  verticalSensitivityEnabled: false,
  verticalSensitivity: 2,
  dpi: DEFAULT_MOUSE_DPI,
  dpiConfirmed: false,
  dpiHidden: false,
  invertY: false,
  rawInput: true,
  nullBinds: false,
  wRelease: false,
  yawSpeed: 210,
  angleSpeedKey: 2,
  spikeFilter: true,
  timedInput: true,
  inputStats: false,
  fov: 90,
  crosshair: { style: "cross", color: "#4dff6a", size: 6, thickness: 2, gap: 4, outline: true, alpha: 1 },
  hud: { speedColors: true, gainTicks: true, edgeGlow: false, place: "off", strafeTrainer: DEFAULT_TRAINER, scale: 1, layout: CLASSIC, keys: DEFAULT_KEYS, hidden: false, hiddenKeeps: "speedKeys", ssj: DEFAULT_SSJ, jhud: DEFAULT_JHUD, logs: DEFAULT_LOGS, movement: { fjtChat: false, lj: false, ljChat: true, slowTicks: false, slowBelow: 75 }, showPos: 0, netGraph: false, chat: { joins: true, secs: 12 } },
  volume: 0.8,
  audio: {
    announcer: { enabled: false, finish: true, movement: true, local: true, server: true, volume: 0.8, pb: "perfect", wr: "godlike", speed: "godlike", highSpeed: "holyshit", streak: "perfect", lj: "perfect", speedThreshold: 1500, highSpeedThreshold: 2500, streakThreshold: 3, ljThreshold: 250 },
    perfHud: true, perfectIndicator: true, perfectTick: false,
    perfectSound: { set: "ping", volume: 0.6, streak: true, length: "long" },
    music: 0.5,
    sfx: 0.8,
    ui: UI_LEVEL,
    menus: 0.4,
    ambience: 0.7,
    map: 0.5,
    muted: false,
    mute: { music: false, sfx: false, ui: false, menus: false, ambience: false, map: false },
    musicMode: "always",
    shuffle: true,
    sounds: "new",
    moves: "old",
    classic: false,
    footsteps: true,
    wind: false,
    splits: true,
    speedNotes: false,
    rev: AUDIO_REV,
    others: true,
    ghosts: false,
    muteInBackground: true,
    muteUnfocused: false,
    keySounds: { enabled: false, set: "thock", volume: 0.6, keys: "strafe" },
    wrMusic: true,
  },
  showGhost: true,
  ghost: { pb: true, wr: true, custom: true, opacity: 0.55, trail: true, route: false, routeOnly: false, routeSource: "auto", compare: "auto", routeMode: "jumps", nearFade: true, tag: true },
  tags: { throughWalls: false, players: true },
  showZones: true,
  colorBlind: "off",
  triggers: DEFAULT_TRIGGER_PREFS,
  landing: DEFAULT_LANDING_PREFS,
  voice: { enabled: true, volume: 0.8, key: "KeyX", device: "" },
  showPlayerGlow: true,
  showPlayers: true,
  showHopFx: true,
  lostRecords: true,
  firstPersonGlow: true,
  firstPersonRobe: true,
  mapLooks: {},
  menuMaps: { ...DEFAULT_MENU_MAPS, maps: [] },
  graphics: { preset: "source", waterReflections: true, mapFog: true, mapDetails: true, precipitation: "full", frost: true, modelLighting: "subtle", propLighting: true, bloom: true, mapProfiles: false, ambienceShowcase: false, lightingProfile: "map", skyMode: "map", skyPackId: null, skyRotation: 0, skyExposure: 0, lightingSource: "map", directContribution: 1, ambientContribution: 1, clouds: false, cloudQuality: "low", cloudCoverage: .45, cloudDensity: 1, contactShading: false, atmosphere: false, sunShafts: false, materialResponse: true, volumetric: false, spatialAA: true, localLights: false, localQuality: "medium", localBudget: 1, localStrength: .2, dynamicGI: false, tracedGI: false, giQuality: "low", giStrength: .25, giRange: 256, dynamicShadows: false, shadowQuality: "medium", shadowDistance: 1024, shadowStrength: .18, resolutionScale: 1, maxPixelRatio: 2, antialias: true, hdrMsaa: 4, aspect: "native", aspectFit: "stretch", pixelated: false, anisotropy: 8, brightness: 1, gamma: 1, vibrance: 1, fullbright: false, menuBackground: "live", loadoutPreviews: "live", fullscreen: true, potato: false, flashlight: false, fpsLimit: 1000, uncapped: false, lowLatency: false, menuFps: 0 },
  viewmodel: { show: true, ...VIEWMODEL_POS, bob: VIEWMODEL_BOB, sway: 1, hand: "right", inspect: "tricks", landSettle: false, speedFov: false, smoothStairs: true, rev: VIEWMODEL_REV },
  binds: DEFAULT_BINDS,
  cmdBinds: {},
  aliases: {},
  practice: { keepVelocity: true, keepCheckpoints: true, noSlide: false, showKeys: true },
  landfix: true,
  holdRestart: false,
  holdRestartAfter: HOLD_AFTER_DEFAULT,
  autoRestart: { when: "off", action: "restart" },
  tas: { strafer: "max", ground: true, edge: false },
  mouseNames: MOUSE_NAMES,
  bonusBindRevision: 1,
};

/** The key prefs are stored under (one JSON object, the shape of Prefs). */
export const PREFS_KEY = "bunnyhop:settings";
const KEY = PREFS_KEY;

function merge<T>(base: T, over: unknown): T {
  // A null default (graphics.skyPackId) is an optional id: a saved string or null survives a reload.
  if (base === null) return (over === null || typeof over === "string" ? over : base) as T;
  if (typeof base !== "object" || Array.isArray(base)) {
    if (Array.isArray(base)) return (Array.isArray(over) && over.every((x) => typeof x === "string") ? over : base) as T;
    return (typeof over === typeof base ? over : base) as T;
  }
  const out: Record<string, unknown> = {};
  const o = (typeof over === "object" && over !== null ? over : {}) as Record<string, unknown>;
  for (const k of Object.keys(base)) out[k] = merge((base as Record<string, unknown>)[k], o[k]);
  return out as T;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/** `partial`: a settings import (settings-io.ts), where a missing value means "leave mine", not "the old default". */
function migrate(raw: Record<string, unknown>, partial = false): Record<string, unknown> {
  if (typeof raw.verticalSensitivity !== "number" || !Number.isFinite(raw.verticalSensitivity)) delete raw.verticalSensitivity;
  else raw.verticalSensitivity = Math.max(0.01, Math.min(100, raw.verticalSensitivity));
  // m_yaw / m_pitch: within M_YAW_RANGE (a broken one falls back to 0.022). m_pitch is a size; a negative one (pasted
  // from a CS:S config) means Invert mouse Y.
  for (const key of ["mYaw", "mPitch"] as const) {
    const v = raw[key];
    if (typeof v !== "number" || !Number.isFinite(v) || v === 0) delete raw[key];
    else {
      if (key === "mPitch" && v < 0) raw.invertY = true;
      raw[key] = Math.max(M_YAW_RANGE[0], Math.min(M_YAW_RANGE[1], Math.abs(v)));
    }
  }
  // Turn speeds: within what a replay may record (turn-binds.ts); a broken one falls back to the default.
  for (const [key, [lo, hi]] of [["yawSpeed", YAW_SPEED_RANGE], ["angleSpeedKey", ANGLE_SPEED_KEY_RANGE]] as const) {
    const v = raw[key];
    if (typeof v !== "number" || !Number.isFinite(v)) delete raw[key];
    else raw[key] = Math.max(lo, Math.min(hi, v));
  }
  const tas = raw.tas as Record<string, unknown> | undefined;
  if (tas && typeof tas === "object" && !isStraferMode(tas.strafer)) delete tas.strafer;
  if (raw.holdRestartAfter !== undefined) {
    const v = raw.holdRestartAfter;
    if (typeof v !== "number" || !Number.isFinite(v)) delete raw.holdRestartAfter;
    else raw.holdRestartAfter = Math.max(HOLD_AFTER_RANGE[0], Math.min(HOLD_AFTER_RANGE[1], Math.round(v)));
  }
  const graphics = raw.graphics;
  if (graphics && typeof graphics === "object" && !Array.isArray(graphics)) {
    const g = graphics as Record<string, unknown>;
    const normalized = videoGrade(g);
    // Partial imports keep settings they do not mention; saved values cannot escape the display controls' bounds.
    for (const key of Object.keys(VIDEO_LIMITS) as (keyof VideoGrade)[]) {
      if (typeof g[key] !== "number") continue;
      if (Number.isFinite(g[key])) g[key] = normalized[key];
      else delete g[key];
    }
    // One Sky picker since 0.0.29 (Sky background + the sky packs' own picker before): "Selected sky pack" with no pack
    // picked drew the map's sky, and now says so.
    if (g.skyMode === "pack" && typeof g.skyPackId !== "string") g.skyMode = "map";
    // Pixel density: one of its choices. Absent (saved before v0.0.45) or broken, the default fills it in: 2, what the
    // game drew before, so nobody's resolution changes here (gfx-auto.ts moves untouched auto-picked presets once).
    if ("maxPixelRatio" in g && !MAX_PIXEL_RATIOS.includes(g.maxPixelRatio as 1)) delete g.maxPixelRatio;
    if ("hdrMsaa" in g && !HDR_MSAA_LEVELS.includes(g.hdrMsaa as 4)) delete g.hdrMsaa;
  }
  migrateAntialias(raw);
  migrateModels(raw);
  migrateMouseNames(raw);
  migrateBonusBind(raw);
  migrateBinds(raw);
  migrateViewmodel(raw, partial);
  migrateAudio(raw);
  normalizeTriggerPrefs(raw.triggers);
  normalizeLandingPrefs(raw.landing);
  return migrateHud(raw);
}

/**
 * Viewmodel prefs saved under older defaults. The whole prefs object is saved on any change, defaults included, so a
 * stored value equal to the default it was saved under is one the player never changed, and it moves to the current
 * default once; anything they changed stays. Either way the prefs are marked current, so choosing an old value again
 * later (the CS:S framing preset is rev 2's, Bob 100% is CS:S) sticks.
 *   framing  no `rev` (before v0.0.6): framing 1; rev 2 (v0.0.6-v0.0.28): framing 2. FOV and all three offsets equal to
 *            it move to VIEWMODEL_POS together; any change of theirs keeps all four. In stored prefs an absent one counts
 *            as equal (very old saves lack them); in a partial import (`partial`) all four must be there, since an absent
 *            value there means "keep mine".
 *   bob      revs 1-3 (before v0.0.38): a stored Bob of exactly the old default (CS:S, 1) moves to VIEWMODEL_BOB. An
 *            absent Bob is left absent: stored prefs get the new default from DEFAULT_PREFS, an import keeps yours.
 */
function migrateViewmodel(raw: Record<string, unknown>, partial: boolean): void {
  const v = raw?.viewmodel as Record<string, unknown> | undefined;
  if (!v || typeof v !== "object" || Array.isArray(v)) return;
  const rev = typeof v.rev === "number" ? v.rev : 1;
  if (rev >= VIEWMODEL_REV) return;
  if (rev < 3) {
    const old = (rev <= 1 ? VIEWMODEL_POS_V1 : VIEWMODEL_POS_V2) as Record<string, number>;
    if (Object.keys(old).every((k) => (v[k] === undefined && !partial) || v[k] === old[k])) Object.assign(v, VIEWMODEL_POS);
  }
  if (v.bob === VIEWMODEL_BOB_V3) v.bob = VIEWMODEL_BOB;
  v.rev = VIEWMODEL_REV;
}

/**
 * Audio prefs saved before AUDIO_REV 1 (0.0.25) had Wind on by default, and the whole store is saved on any change, so
 * a stored `wind: true` can't tell a choice from the old default: it turns off once, like for new players. Off stays off.
 * Marked current either way, so turning Wind back on afterwards sticks.
 *
 * Before AUDIO_REV 2 (0.1.2) menus played on the Interface volume. A player who set it, muted it, or picked the Old
 * sounds keeps their menus exactly as loud as they were; everyone else gets the new, lower default. (Jumps and landings
 * become Old for everyone: the default was New and is saved with any change, so a stored "new" isn't a choice.)
 */
function migrateAudio(raw: Record<string, unknown>): void {
  const a = raw?.audio as Record<string, unknown> | undefined;
  if (!a || typeof a !== "object" || Array.isArray(a)) return;
  const rev = typeof a.rev === "number" ? a.rev : 0;
  if (rev >= AUDIO_REV) return;
  if (rev < 1 && a.wind === true) a.wind = false;
  if (typeof a.ui === "number" && a.menus === undefined && (a.ui !== UI_LEVEL || a.sounds === "old")) a.menus = a.ui;
  const mute = a.mute as Record<string, unknown> | undefined;
  if (mute && typeof mute === "object" && mute.ui === true) mute.menus ??= true;
  a.rev = AUDIO_REV;
}

/**
 * Before 0.0.22 Potato mode also turned antialiasing off (there was no setting for it): a player who had Potato on keeps
 * it off.
 */
function migrateAntialias(raw: Record<string, unknown>): void {
  const g = raw?.graphics as Record<string, unknown> | undefined;
  if (g && typeof g === "object" && g.potato === true && g.antialias === undefined) g.antialias = false;
}

/** Brings stored / imported prefs of any earlier shape up to the current one (in place; settings-io.ts imports). */
export const migratePrefs = (raw: Record<string, unknown>, o: { partial?: boolean } = {}): Record<string, unknown> => migrate(raw, !!o.partial);

/**
 * Binds saved before 0.0.12 named mouse buttons `Mouse${MouseEvent.button + 1}`: Mouse2 was the middle button, Mouse3
 * right-click. A Mouse3 the player bound (right-click) becomes Mouse2 and a bound middle button Mouse3, so their binds
 * stay on the same buttons. The one exception is the default stab / silencer bind (attack2 = Mouse2, which was meant to
 * be right-click like in CS:S): it stays Mouse2, now right-click, unless the player gave right-click to something else.
 */
function migrateMouseNames(raw: Record<string, unknown>): void {
  if (!raw || typeof raw !== "object" || raw.mouseNames === MOUSE_NAMES) return;
  // No saved binds: the defaults (already Source's names) fill them in.
  const b = raw.binds as Record<string, unknown> | undefined;
  if (!b || typeof b !== "object") return;
  const lists = Object.entries(b).filter((e): e is [string, string[]] => Array.isArray(e[1]));
  const rightBound = lists.some(([, v]) => v.includes("Mouse3"));
  for (const [a, v] of lists)
    b[a] = v.map((c) => (c === "Mouse3" ? "Mouse2" : c === "Mouse2" ? (a === "attack2" && !rightBound ? "Mouse2" : "Mouse3") : c));
  raw.mouseNames = MOUSE_NAMES;
}

/** Add F4 once only to the old default; customized binds and keys in use remain untouched. */
function migrateBonusBind(raw: Record<string, unknown>): void {
  if (raw.bonusBindRevision === 1) return;
  const b = raw.binds as Record<string, unknown> | undefined;
  // Without saved bindings, merge supplies both the new default and its revision.
  if (!b || typeof b !== "object" || Array.isArray(b)) return;
  const bonus = b.restartBonus;
  const used = Object.values(b).some((v) => Array.isArray(v) && v.includes("F4"));
  if (Array.isArray(bonus) && bonus.length === 1 && bonus[0] === "KeyB" && !used) b.restartBonus = ["KeyB", "F4"];
  raw.bonusBindRevision = 1;
}

/** Bind actions that no longer exist (dropped from saved binds before new defaults are handed out). */
const REMOVED_ACTIONS = ["zoneEditor"];

/**
 * Actions added after a player saved their binds (e.g. the viewmodel's slash / stab / inspect / toggle) get their
 * default keys, minus any key the player already uses for something else (their binds keep priority).
 */
function migrateBinds(raw: Record<string, unknown>): void {
  const b = raw?.binds as Record<string, unknown> | undefined;
  if (!b || typeof b !== "object") return;
  // Removed actions free their keys first (0.0.10: the zone editor's Z, now a dev tool, goes to practice noclip).
  for (const a of REMOVED_ACTIONS) delete b[a];
  const used = new Set<string>();
  for (const v of Object.values(b)) if (Array.isArray(v)) for (const c of v) if (typeof c === "string") used.add(c);
  // Keys bound to a command line (cmdBinds) are taken too.
  if (raw.cmdBinds && typeof raw.cmdBinds === "object") for (const c of Object.keys(raw.cmdBinds as object)) used.add(c);
  for (const [a, codes] of Object.entries(DEFAULT_BINDS)) if (!(a in b)) b[a] = codes.filter((c) => !used.has(c));
}

/** Whether `action` has its default keys (in either order: the two slots do the same). */
export function bindIsDefault(binds: Record<Action, string[]>, action: Action): boolean {
  const cur = binds[action] ?? [];
  const def = DEFAULT_BINDS[action] ?? [];
  return cur.length === def.length && def.every((c) => cur.includes(c));
}

/**
 * Settings → Keys, a row's reset: `action` gets its default keys back. Like binding a key by hand, a default key leaves
 * any other action that had it. Returns those actions.
 */
/**
 * Settings -> Keys: put `code` in `action`'s slot `slot` (null clears that slot). The key leaves every other action, and
 * this action's other slots keep their places: a copy of the key elsewhere in it is blanked, not spliced out, so
 * writing slot 2 can't shift slot 3 into it.
 */
export function assignBindSlot(binds: Record<Action, string[]>, action: Action, slot: number, code: string | null): void {
  if (code) for (const a of Object.keys(binds) as Action[]) if (a !== action) binds[a] = binds[a].filter((x) => x !== code);
  const list: (string | undefined)[] = [...binds[action]];
  if (code) {
    for (let i = 0; i < list.length; i++) if (i !== slot && list[i] === code) list[i] = undefined;
    list[slot] = code;
  } else list.splice(slot, 1);
  binds[action] = list.filter((x): x is string => !!x);
}

export function resetBind(binds: Record<Action, string[]>, action: Action): Action[] {
  const def = DEFAULT_BINDS[action] ?? [];
  const took: Action[] = [];
  for (const a of Object.keys(binds) as Action[]) {
    if (a === action || !binds[a].some((c) => def.includes(c))) continue;
    binds[a] = binds[a].filter((c) => !def.includes(c));
    took.push(a);
  }
  binds[action] = [...def];
  return took;
}

/**
 * The player-model choice is gone (v0.0.38: the bunny everywhere; the CS:S models and the classic runner were removed).
 * Stored prefs and imports from any older version drop `models` (player / ghost / team / skins), so every saved choice
 * (bunny, runner, css, ct, t) loads as the bunny and an old export's model settings aren't reported as unknown.
 */
function migrateModels(raw: Record<string, unknown>): void {
  if (raw && typeof raw === "object" && "models" in raw) delete raw.models;
}

/** Pre-layout prefs stored HUD visibility as hud.speed / hud.timer / ... booleans. */
function migrateHud(raw: Record<string, unknown>): Record<string, unknown> {
  const hud = raw?.hud as Record<string, unknown> | undefined;
  // HUD scale: within its slider (50-175%; it was 70-160%, so an older stored value always fits). A broken one
  // falls back to the default.
  if (hud && typeof hud === "object" && "scale" in hud) {
    if (typeof hud.scale === "number" && Number.isFinite(hud.scale)) hud.scale = Math.max(HUD_SCALE.min, Math.min(HUD_SCALE.max, hud.scale));
    else delete hud.scale;
  }
  if (hud && typeof hud === "object" && hud.layout && typeof hud.layout === "object") moveRetiredPlaces(hud.layout as Record<string, never>);
  if (!hud || typeof hud !== "object" || hud.layout) return raw;
  const old: Record<string, string> = { speed: "speed", timer: "timer", split: "split", stats: "stats", keys: "keys", mapLine: "map", fps: "fps" };
  const layout = clone(CLASSIC) as Record<string, { on: boolean }>;
  for (const [k, id] of Object.entries(old)) if (typeof hud[k] === "boolean" && HUD_ELEMENTS.some((e) => e.id === id)) layout[id].on = hud[k] as boolean;
  hud.layout = layout;
  return raw;
}

/** Saved prefs (the PREFS_KEY JSON, or null: none saved) over the defaults, migrated. Throws on malformed JSON. */
export function parsePrefs(raw: string | null): Prefs {
  if (!raw) return clone(DEFAULT_PREFS);
  const m = migrate(JSON.parse(raw));
  const p = merge(DEFAULT_PREFS, m);
  // (merge keeps only the defaults' keys; the per-map looks are keyed by map name.)
  p.mapLooks = sanitizeMapLooks(m.mapLooks);
  p.menuMaps = sanitizeMenuMaps(m.menuMaps);
  // (Keyed by key code / alias name, so not in the defaults' keys either.)
  p.cmdBinds = sanitizeCmdBinds(m.cmdBinds);
  p.aliases = sanitizeAliases(m.aliases);
  for (const code of Object.keys(p.cmdBinds)) for (const a of Object.keys(p.binds) as Action[]) p.binds[a] = p.binds[a].filter((c) => c !== code);
  if (!COLOR_BLIND_MODES.some(([m]) => m === p.colorBlind)) p.colorBlind = DEFAULT_PREFS.colorBlind;
  p.graphics.preset = lookPreset(p.graphics.preset);
  if (!MODEL_LIGHTING_MODES.includes(p.graphics.modelLighting)) p.graphics.modelLighting = DEFAULT_PREFS.graphics.modelLighting;
  // Saved before snow and rain existed (or broken): what the Quality preset they match sets (Lowest and Low off, Medium
  // light), so a machine auto-tuned to Lowest doesn't start drawing it; custom settings get High's.
  // (merge has already filled a missing one with the default, so the saved object is asked.)
  const savedPrecip = (m.graphics as Record<string, unknown> | undefined)?.precipitation;
  if (!PRECIPITATION_LEVELS.includes(savedPrecip as PrecipitationLevel)) p.graphics.precipitation = PRESET_PRECIPITATION[graphicsPreset(p.graphics) ?? "high"];
  // Frost the same way: saved before it existed (or broken), what the preset they match sets.
  if (typeof (m.graphics as Record<string, unknown> | undefined)?.frost !== "boolean") p.graphics.frost = PRESET_FROST[graphicsPreset(p.graphics) ?? "high"];
  // Loadout previews too (a Low PC from before it existed starts on Still).
  if (!LOADOUT_PREVIEWS.includes((m.graphics as Record<string, unknown> | undefined)?.loadoutPreviews as LoadoutPreviews)) p.graphics.loadoutPreviews = PRESET_LOADOUT_PREVIEWS[graphicsPreset(p.graphics) ?? "high"];
  // The practice keys are for new players: a setup saved before they existed keeps its screen as it was.
  if (typeof (m.practice as Record<string, unknown> | undefined)?.showKeys !== "boolean") p.practice.showKeys = false;
  return p;
}

function load(): Prefs {
  try {
    const p = parsePrefs(localStorage.getItem(KEY));
    p.graphics.flashlight = false;
    return p;
  } catch {
    return clone(DEFAULT_PREFS);
  }
}

/** The stored text, or null (none, or storage is blocked). */
function stored(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

type Listener = (p: Prefs) => void;

export class PrefStore {
  private p = load();
  private listeners = new Set<Listener>();
  /** The stored text these prefs were last read from or written as: any other text there is another tab's. */
  private raw = stored();

  get(): Prefs {
    return this.defaults ?? this.p;
  }

  private defaults: Prefs | null = null;
  /** What `read` returns with every pref at its default (a slider's default notch, without a table of defaults). */
  atDefaults<T>(read: () => T): T {
    const prev = this.defaults;
    this.defaults = DEFAULT_PREFS;
    try {
      return read();
    } catch {
      return NaN as T;
    } finally {
      this.defaults = prev;
    }
  }

  update(fn: (p: Prefs) => void): void {
    // The whole object is saved, so a change another tab made since is taken in first: it would be written over.
    this.adopt(stored());
    fn(this.p);
    try {
      const raw = JSON.stringify(this.p);
      localStorage.setItem(KEY, raw);
      this.raw = raw;
    } catch {
      /* private mode / quota: still applied for this session */
    }
    for (const l of this.listeners) l(this.p);
  }

  /** While the listeners hear about a change another tab made (and saved: settings-sync.ts leaves it to that tab). */
  fromOtherTab = false;
  private replaced = new Set<() => void>();
  /** Calls fn after every value may have changed at once because another tab saved its settings (open screens redraw). */
  onReplaced(fn: () => void): () => void {
    this.replaced.add(fn);
    return () => this.replaced.delete(fn);
  }

  /** Another tab saved `raw`: use it here too (the `storage` event below; update() for one that is still on its way). */
  takeFromOtherTab(raw: string | null): void {
    if (!this.adopt(raw)) return;
    this.fromOtherTab = true;
    try {
      for (const l of this.listeners) l(this.p);
      for (const f of this.replaced) f();
    } finally {
      this.fromOtherTab = false;
    }
  }

  /** False when there is nothing new, or nothing usable (storage cleared, a broken copy): what is here stays. */
  private adopt(raw: string | null): boolean {
    if (raw === null || raw === this.raw) return false;
    this.raw = raw;
    let next: Prefs;
    try {
      next = parsePrefs(raw);
    } catch {
      return false;
    }
    next.graphics.flashlight = this.p.graphics.flashlight; // (this tab's, this session's)
    Object.assign(this.p, next);
    return true;
  }

  reset(section?: keyof Prefs): void {
    this.update((p) => {
      if (section) (p as unknown as Record<string, unknown>)[section] = clone(DEFAULT_PREFS[section]);
      else Object.assign(p, clone(DEFAULT_PREFS));
    });
  }

  /** Calls fn now and on every change. Returns an unsubscribe function. */
  watch(fn: Listener): () => void {
    this.listeners.add(fn);
    fn(this.p);
    return () => this.listeners.delete(fn);
  }
}

export const prefs = new PrefStore();
// Two tabs open: a change in one shows in the other (the event only fires in the tabs that didn't write).
if (typeof window !== "undefined") window.addEventListener?.("storage", (e) => e.key === KEY && prefs.takeFromOtherTab(e.newValue));

/**
 * The keyboard layout's character for each key code (navigator.keyboard.getLayoutMap(): Chromium), or null where the
 * browser has none. Binds stay positional (by code); only their names follow the layout, so an AZERTY player's
 * forward key (KeyW) reads "Z". Read at load and whenever the window comes back (the OS layout may have changed).
 */
let layout: ReadonlyMap<string, string> | null = null;
/** Letter and symbol keys (not digits: their keycaps print the digit on every layout). */
const LAYOUT_CODE = /^(Key[A-Z]|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Comma|Period|Slash|IntlBackslash)$/;
/** Sets the layout keyLabel names keys by (tests; the browser's own otherwise). */
export function setKeyLayout(m: ReadonlyMap<string, string> | null): void {
  layout = m;
}
function readKeyLayout(): void {
  try {
    const kb = (navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<ReadonlyMap<string, string>> } }).keyboard;
    kb?.getLayoutMap?.().then(setKeyLayout, () => {});
  } catch {
    /* not allowed here (a cross-origin frame): QWERTY names */
  }
}
if (typeof window !== "undefined" && typeof navigator !== "undefined") {
  readKeyLayout();
  window.addEventListener?.("focus", readKeyLayout);
}

/** Human label for a bind code ("KeyW" -> "W", "MouseWheel" -> "Wheel"), by the keyboard's layout where known. */
export function keyLabel(code: string): string {
  const ch = layout && LAYOUT_CODE.test(code) ? layout.get(code) : undefined;
  // In capitals, as keycaps print letters; a character with no single capital stays itself (ß would read "SS").
  if (ch && ch.length === 1 && ch.trim()) return ch.toUpperCase().length === 1 ? ch.toUpperCase() : ch;
  const special: Record<string, string> = {
    Space: "Space",
    ControlLeft: "L-Ctrl",
    ControlRight: "R-Ctrl",
    ShiftLeft: "L-Shift",
    ShiftRight: "R-Shift",
    AltLeft: "L-Alt",
    AltRight: "R-Alt",
    MetaLeft: "L-Meta",
    MetaRight: "R-Meta",
    MouseWheel: "Wheel ↕",
    MWheelUp: "Wheel ↑",
    MWheelDown: "Wheel ↓",
    ArrowUp: "↑",
    ArrowDown: "↓",
    ArrowLeft: "←",
    ArrowRight: "→",
    // Without the layout (Firefox, Safari): what a US keycap says.
    Backquote: "`",
    Minus: "-",
    Equal: "=",
    BracketLeft: "[",
    BracketRight: "]",
    Backslash: "\\",
    Semicolon: ";",
    Quote: "'",
    Comma: ",",
    Period: ".",
    Slash: "/",
    CapsLock: "Caps",
    Tab: "Tab",
  };
  if (special[code]) return special[code];
  if (/^Mouse[1-9]\d*$/.test(code)) return `Mouse ${code.slice(5)}`;
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Numpad")) return "Num " + code.slice(6);
  return code;
}

/** The first key bound to `action`, for people ("Y"), or null while it has none. */
export function bindLabel(action: Action): string | null {
  const c = prefs.get().binds[action]?.[0];
  return c ? keyLabel(c) : null;
}

/**
 * The game's render pixel ratio: the screen's, capped at Pixel density (maxPixelRatio, 1x in Potato mode), times the
 * resolution scale, and on a phone what it set itself (touch/phone-picture.ts).
 */
export function gamePixelRatio(g: Prefs["graphics"]): number {
  return Math.min(devicePixelRatio, g.potato ? 1 : g.maxPixelRatio) * g.resolutionScale * autoScale.value;
}

/** The preset these graphics settings match, or null (custom). */
export function graphicsPreset(g: Prefs["graphics"]): GraphicsPreset | null {
  return PRESET_ORDER.find((k) => (Object.keys(GRAPHICS_PRESETS[k]) as PresetKeys[]).every((f) => g[f] === GRAPHICS_PRESETS[k][f])) ?? null;
}

/**
 * What a graphics setting a Quality preset picks counts as its default: the matched preset's value, so a PC the first
 * visit put on Low doesn't show ten changed settings. High's while they match none.
 */
export function graphicsDefault<K extends keyof Prefs["graphics"]>(g: Prefs["graphics"], key: K): Prefs["graphics"][K] {
  const as = clone(DEFAULT_PREFS.graphics);
  applyGraphicsPreset(as, graphicsPreset(g) ?? "high");
  return as[key];
}

export function applyGraphicsPreset(g: Prefs["graphics"], preset: GraphicsPreset): void {
  Object.assign(g, GRAPHICS_PRESETS[preset]);
  g.precipitation = PRESET_PRECIPITATION[preset];
  g.frost = PRESET_FROST[preset];
  g.maxPixelRatio = PRESET_MAX_PIXEL_RATIO[preset];
  g.loadoutPreviews = PRESET_LOADOUT_PREVIEWS[preset];
  const hdrMsaa = PRESET_HDR_MSAA[preset];
  if (hdrMsaa !== null) g.hdrMsaa = hdrMsaa;
}

const ASPECTS: Record<Exclude<AspectRatio, "native">, number> = { "4:3": 4 / 3, "5:4": 5 / 4, "16:10": 16 / 10, "16:9": 16 / 9 };

/**
 * The game view on a `vw`×`vh` (CSS px) window: the canvas's CSS box (centred), its drawing buffer in device pixels and
 * the camera's aspect ratio. Native: the whole window. A fixed aspect ratio stretched: the whole window, drawn at that
 * ratio (the buffer is as tall as the window and as wide as the ratio makes it, so 4:3 on a 16:9 screen also draws a
 * quarter fewer pixels) and stretched to fill it, like CS's 4:3 stretched. With black bars: the largest box of that
 * ratio, centred.
 */
export function gameView(g: Prefs["graphics"], vw: number, vh: number): { cssW: number; cssH: number; bufW: number; bufH: number; aspect: number } {
  const pr = gamePixelRatio(g);
  const a = g.aspect === "native" ? 0 : ASPECTS[g.aspect] ?? 0;
  if (!a || vw <= 0 || vh <= 0) return { cssW: vw, cssH: vh, bufW: Math.max(1, Math.round(vw * pr)), bufH: Math.max(1, Math.round(vh * pr)), aspect: vw / Math.max(1, vh) };
  if (g.aspectFit === "stretch") return { cssW: vw, cssH: vh, bufW: Math.max(1, Math.round(vh * a * pr)), bufH: Math.max(1, Math.round(vh * pr)), aspect: a };
  const cssW = Math.min(vw, vh * a);
  const cssH = cssW / a;
  return { cssW, cssH, bufW: Math.max(1, Math.round(cssW * pr)), bufH: Math.max(1, Math.round(cssH * pr)), aspect: a };
}

export { verticalFov };

/** Horizontal FOV actually seen at a given aspect ratio. */
export function horizontalFovAt(fovDesired: number, aspect: number): number {
  const v = (verticalFov(fovDesired) * Math.PI) / 360;
  return (2 * Math.atan(Math.tan(v) * aspect) * 180) / Math.PI;
}
