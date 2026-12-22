// Which website settings rows the native client shows. Every row of the website's settings screen is listed here by
// section / group / label ("*" for any group), with one of:
//
//   needs        the host keys or capabilities it writes (prefs-bridge.ts hostCan). The row shows once the host has
//                them all; "a|b" is either. An empty list is a row that only touches the menu (DPI, account buttons).
//   unavailable  the native renderer has its own version: the row shows, switched off, with this note.
//   excluded     never in the native client, and why.
//
// settings-coverage.browser.test.ts fails when the website gains a row this table doesn't place.

import { ACTIONS } from "../../web/src/ui/settings";
import { KINDS } from "../../web/src/triggers/volumes";

export type Gate = { needs: readonly string[]; unavailable?: string } | { excluded: string };

const needs = (...keys: string[]): Gate => ({ needs: keys });
const menuOnly: Gate = { needs: [] };
const excluded = (reason: string): Gate => ({ excluded: reason });
const ownVersion = (note: string, ...keys: string[]): Gate => ({ needs: keys, unavailable: note });

const RAW_INPUT = "The desktop client always reads raw mouse motion; there's no browser pointer lock to adjust.";
const SPIKES = "It drops browser pointer-lock jumps, which the desktop client never gets.";
const INPUT_CHECK = "The desktop client reads the mouse itself; this check measures the browser's input path.";
const BENCHMARK =
  "The website's benchmark plays its scenes in the browser's renderer. The desktop client has no benchmark runner yet.";
const DETECT_SETTINGS =
  "It picks a preset from the browser's graphics chip report, as the website's first visit does. The desktop " +
  "client doesn't pass its graphics chip to the menu or pick a preset on first launch.";
const BROWSER_FRAMES =
  "A browser frame-loop option. The desktop client paces frames with FPS limit and Display → VSync.";
const NEARBY_LIGHTS =
  "The map's lamps as real lights. The desktop client's Enhanced and Cinematic looks don't draw them yet.";
const NO_SLIDE =
  "It stops a practice landing outside the simulation. The desktop client's practice mode has no such stop yet.";
const BOUNCE = "Bounced light. The desktop client's Enhanced and Cinematic looks don't draw it yet.";
const STYLE_SENSITIVITY =
  "A sensitivity of a style's own (web mouse-settings.ts styleSensitivity). The desktop client turns with one " +
  "sensitivity in every style.";
const SOUND_SETS =
  "The website's New and Old sound sets. The desktop client has the Old set's files only, and always plays those.";
const LOST_RECORDS =
  "The line in the website's home and pause menu about a record you lost. The desktop menus don't have it yet.";
const MENU_MAPS =
  "The maps behind the website's menu. The desktop client shows its own choice of maps there and can't change it yet.";
const CLOUDS = "Volumetric clouds. The desktop client's Enhanced and Cinematic looks don't draw them yet.";

/**
 * The website's Keys screen lists Chat among the chat keys once its settings have the chat bind (binds.ts chat); until the
 * vendored copy has it, the desktop client's own Chat row stands in. Both write the host's `chat` bind.
 */
export const WEBSITE_CHAT_BIND = ACTIONS.some((action) => (action.id as string) === "chat");
const WEBSITE_CHAT_ROWS: Record<string, Gate> = WEBSITE_CHAT_BIND
  ? { "keys/Chat and command keys/Chat": needs("bind:chat") }
  : {};
const DESKTOP_CHAT_ROWS: Record<string, Gate> = WEBSITE_CHAT_BIND
  ? {}
  : { "keys/Desktop client/Chat": needs("bind:chat") };

const ROWS: Record<string, Gate> = {
  ...WEBSITE_CHAT_ROWS,
  "mouse/Mouse/Sensitivity": needs("sensitivity"),
  "mouse/Mouse/Own sensitivity for this style": excluded(STYLE_SENSITIVITY),
  "mouse/Mouse/Style sensitivity": excluded(STYLE_SENSITIVITY),
  "mouse/Mouse input/m_yaw": needs("mYaw"),
  "mouse/Mouse input/m_pitch": needs("mPitch"),
  "mouse/From another game/Game": menuOnly,
  "mouse/From another game/Sensitivity there": menuOnly,
  "mouse/Mouse/Mouse DPI": menuOnly,
  "mouse/Mouse/Show DPI on profile": menuOnly,
  "mouse/Mouse input/Separate vertical sensitivity": needs("separateVertical"),
  "mouse/Mouse input/Vertical sensitivity": needs("verticalSensitivity"),
  "mouse/Mouse/Invert mouse Y": needs("invertY"),
  "mouse/Mouse/Raw input": excluded(RAW_INPUT),
  "mouse/Mouse/Input check": excluded(INPUT_CHECK),
  "mouse/View/Field of view": needs("fov"),
  "mouse/Mouse input/Spike filter": excluded(SPIKES),
  "mouse/Mouse input/Timestamped input": needs("timedInput"),
  "mouse/Mouse input/Show input stats": needs("mouseDiagnostics"),

  "crosshair/Style/Style": needs("crosshairStyle", "crosshair"),
  "crosshair/Look/Colour": needs("crosshairColor"),
  "crosshair/Look/Size": needs("crosshairSize"),
  "crosshair/Look/Thickness": needs("crosshairThickness"),
  "crosshair/Look/Gap": needs("crosshairGap"),
  "crosshair/Look/Opacity": needs("crosshairAlpha"),
  "crosshair/Look/Outline": needs("crosshairOutline"),

  "crosshair/Share/Crosshair code": needs(
    "crosshairStyle",
    "crosshair",
    "crosshairColor",
    "crosshairSize",
    "crosshairThickness",
    "crosshairGap",
    "crosshairAlpha",
    "crosshairOutline",
  ),

  "hud/Show on screen/Show on screen": excluded(
    "A picture of the website's layout. The desktop client's HUD has its own places: the switches below turn " +
      "elements on and off, and Edit layout moves them over the game.",
  ),
  "hud/Show on screen/Leaderboard place": needs("hudPlace"),
  "hud/Show on screen/Spectator list": needs("hud:spectators"),
  "hud/Show on screen/Practice reminder": needs("hud:practice"),
  "hud/Show on screen/Ping": needs("hudNetGraph"),
  "hud/Chat/Join and leave messages": needs("hudChatJoins"),
  "hud/Chat/Chat lines stay": needs("hudChatSecs"),
  "hud/Menu/Lost records": excluded(LOST_RECORDS),
  "hud/Hide UI/Hide UI": needs("hud"),
  "hud/Hide UI/Keep on screen": needs("hudHiddenKeeps"),
  "hud/Colours/Colour blind": needs("colorBlind"),
  "hud/Layout/Edit layout": needs("hudLayoutWeb", "bind:hudEditor"),
  "hud/Layout/Preset": excluded("The website's presets fit its HUD; the desktop client's are under Layout preset."),
  "hud/Layout/HUD scale": needs("hudScale"),
  "hud/Keys overlay/Style": needs("keysStyle"),
  "hud/Keys overlay/Size": needs("hudLayout|hudLayoutWeb"),
  "hud/Keys overlay/Opacity": needs("hudKeysOpacity"),
  "hud/Keys overlay/Pressed keys": needs("hudKeysPressed"),
  "hud/Keys overlay/Released keys": needs("hudKeysIdle"),
  "hud/Keys overlay/Keys shown": needs("hudKeysRowsWasd", "hudKeysRowsActions", "hudKeysRowsMouse"),
  "stats/Strafe trainer/Show strafe trainer": needs("strafeTrainer", "hudLayoutWeb"),
  "stats/Strafe trainer/Preset": needs(
    "strafeTrainer",
    "hudStrafeTrainerStyle",
    "hudStrafeTrainerFollow",
    "strafeTrainerSmoothing",
    "hudStrafeTrainerZone",
    "strafeTrainerHints",
    "hudStrafeTrainerShowPace",
  ),
  "stats/Strafe trainer/Style": needs("hudStrafeTrainerStyle"),
  "stats/Trainer fine tuning/Follow the turn": needs("hudStrafeTrainerFollow"),
  "stats/Trainer fine tuning/Smoothing": needs("strafeTrainerSmoothing"),
  "stats/Trainer fine tuning/On pace within": needs("hudStrafeTrainerZone"),
  "stats/Trainer fine tuning/Gauge thickness": needs("hudStrafeTrainerHeight"),
  "stats/Trainer fine tuning/Dim below": needs("hudStrafeTrainerDimBelow"),
  "stats/Trainer fine tuning/Hide above": needs("hudStrafeTrainerHideAbove"),
  "stats/Strafe trainer/Trainer colour": needs("hudStrafeTrainerColor"),
  "stats/Strafe trainer/Percentage": needs("hudStrafeTrainerShowPace"),
  "stats/Trainer fine tuning/Turn hints": needs("strafeTrainerHints"),
  "stats/Strafe trainer/Jump sound": needs("hudStrafeTrainerSound"),
  "stats/Jump stats/In chat": needs("hudSsjChat"),
  "stats/Jump stats/Least gain to show": needs("hudSsjMinGain"),
  // Gain logs: the game counts the windows, the menu shows and relays them (gain-logs-native.ts).
  "stats/Gain logs/Gain logs in servers": menuOnly,
  "stats/Gain logs/All my gain logs": menuOnly,
  "stats/Gain logs/Gain logs from": menuOnly,
  "stats/Jump stats/On the HUD": needs("jumpStats"),
  "stats/Jump stats/Which jumps": needs("jumpStatsMode", "jumpStatsInterval"),
  "stats/Jump stats/Speed": needs("hudSsjFieldsSpeed"),
  "stats/Jump stats/Difference": needs("hudSsjFieldsDiff"),
  "stats/Jump stats/Gain": needs("hudSsjFieldsGain"),
  "stats/Jump stats/Sync": needs("hudSsjFieldsSync"),
  "stats/Jump stats/Strafes": needs("hudSsjFieldsStrafes"),
  "stats/Jump stats/Efficiency": needs("hudSsjFieldsEff"),
  "stats/Jump stats/Height": needs("hudSsjFieldsHeight"),
  "stats/Jump stats/Time": needs("hudSsjFieldsTime"),
  "stats/Strafe timing/Strafe offsets": needs("hud:strafeOffsets"),
  "stats/Strafe timing/First jump tick HUD": needs("hud:firstJump"),
  "stats/Strafe timing/First jump tick chat": needs("hudMovementFjtChat"),
  // Slow ticks per strafe (web v0.0.40): the host's strafe offsets readout doesn't count them yet.
  "stats/Strafe timing/Slow ticks": needs("hudMovementSlowTicks"),
  "stats/Strafe timing/Slow below": needs("hudMovementSlowBelow"),
  "stats/Longjump stats/Enable longjump stats": needs("hudMovementLj", "hud:longJump"),
  "stats/Longjump stats/Longjump HUD": needs("hud:longJump"),
  "stats/Longjump stats/Longjump chat": needs("hudMovementLjChat"),
  "stats/Longjump stats/Jump result": needs("hudMovementLj", "bind:lastLj"),
  "hud/More elements/Bonus / track": needs("hud:track"),
  "hud/More elements/Stage / CP": needs("hud:stage"),
  "hud/More elements/Ghost keys": needs("hud:ghostKeys"),
  "hud/More elements/Voice list": needs("hud:voice"),
  "hud/More elements/Speed graph": needs("speedGraph", "hud:graph"),
  "hud/More elements/Map / style line": needs("hudLayout|hudLayoutWeb", "hud:map"),
  "hud/Show on screen/Personal best": needs("hud:pb"),
  "hud/Show on screen/World record": needs("hud:wr"),
  "hud/More elements/Ammo": needs("hudLayout|hudLayoutWeb", "hud:ammo"),
  "stats/Jump stats/Start Pre": needs("hud:startPre"),
  "hud/Colours/Speed colours": needs("speedColors"),
  "hud/More elements/Gain ticks": needs("gainTicks"),
  "hud/More elements/Edge glow": needs("hudEdgeGlow"),
  "hud/More elements/Position readout": needs("showPos"),
  "practice/Landing spot/Landing spot": needs("landing"),
  "practice/Landing spot/Path": needs("landing"),
  "practice/Landing spot/Colour": needs("landing"),
  "practice/Zones, triggers and clips/Start and end zones": needs("zonesVisible"),
  "practice/Zones, triggers and clips/Triggers": needs("triggersVisible"),
  "practice/Zones, triggers and clips/Clips": needs("clipsVisible"),
  "practice/Zones, triggers and clips/Style": needs("triggersStyle"),
  "practice/Zones, triggers and clips/Line thickness": needs("triggersThickness"),
  "practice/Zones, triggers and clips/Fill opacity": needs("triggersOpacity", "triggersStyle"),
  ...Object.fromEntries(
    KINDS.map((kind) => {
      const key = `triggersColors${kind.id[0].toUpperCase()}${kind.id.slice(1)}`;
      return [`practice/Trigger and clip colours/${kind.label}`, needs(key)];
    }),
  ),
  "hud/Share layout/Layout code": needs("hudLayoutWeb"),

  // Bind rows: one per action, in whichever group the website puts it.
  ...Object.fromEntries(ACTIONS.map((action) => [`keys/*/${action.label}`, needs(`bind:${action.id}`)])),
  "keys/Chat and command keys/Chat message": needs("bind:chat"),
  "keys/Tools/Console and configs": needs("bind:console"),
  "keys/Movement options/Null binds": needs("nullBinds"),
  "keys/Movement options/Release W on jump": needs("wRelease"),
  "keys/Movement options/Landfix": needs("landfix"),
  "stats/JHUD/JHUD": needs("hud:jhud"),
  "stats/JHUD/Sync": needs("hudJhudSync"),
  "stats/JHUD/JSS": needs("hudJhudJss"),
  "stats/JHUD/Strafe analyzer": needs("hudJhudAnalyzer"),
  "stats/JHUD colours and limits/Speed colours until jump": needs("hudJhudSpeedColors"),
  "stats/JHUD colours and limits/Stop after jump": needs("hudJhudCutoff"),
  "stats/JHUD colours and limits/Hide above": needs("hudJhudHideAbove"),
  "stats/JHUD colours and limits/Under 60%": needs("hudJhudColorsReallyBad"),
  "stats/JHUD colours and limits/60-70%": needs("hudJhudColorsBad"),
  "stats/JHUD colours and limits/70-80%": needs("hudJhudColorsMeh"),
  "stats/JHUD colours and limits/80-90%": needs("hudJhudColorsGood"),
  "stats/JHUD colours and limits/90% and up": needs("hudJhudColorsReallyGood"),
  "ghost/Compare/Compare with": needs("ghostCompare"),
  "ghost/Compare/Speed difference": needs("hud:ghostSpeed"),
  "audio/Volume/Map sounds": needs("mapVolume"),
  "audio/Mute channels/Map sounds": needs("muteMap"),
  "keys/Movement options/Turn speed": needs("yawSpeed"),
  "keys/Movement options/Fast turn speed": needs("angleSpeedKey"),
  "practice/Checkpoints/Teleport keeps speed": needs("practiceKeepVelocity"),
  "practice/Checkpoints/Keep checkpoints": needs("practiceKeepCheckpoints"),
  "practice/Checkpoints/Practice keys on screen": needs("practiceShowKeys"),
  "practice/Checkpoints/No slide": excluded(NO_SLIDE),
  "keys/Restarting/Hold to restart": needs("holdRestart"),
  "keys/Restarting/Protect runs longer than": needs("holdRestartAfter"),
  "keys/Chat and command keys/Push to talk": needs("bind:voiceRecord"),
  "keys/Restarting/Auto restart": needs("autoRestartWhen"),
  "keys/Restarting/When it passes": needs("autoRestartWhen", "autoRestartAction"),
  "keys/Tools/Pause / menu": menuOnly,

  "practice/Surface paint/Colour": needs("paint"),
  "practice/Surface paint/Size": needs("paint"),
  "practice/Surface paint/Marks": menuOnly,
  "practice/Distance measurement/Measurement": needs("bind:measurePoint"),

  "ghost/Race/Show ghosts": needs("showGhost"),
  "ghost/Race/Your PB": needs("ghostPb"),
  "ghost/Race/World record": needs("ghostWr"),
  "ghost/Race/Custom ghost": needs("ghostCustom"),
  "ghost/Ghost look/Ghost tags": needs("ghostTag"),
  "ghost/Players/Player glow": needs("showPlayerGlow"),
  "viewmodel/Loadout/First-person glow": needs("firstPersonGlow"),
  "viewmodel/Loadout/Robe sleeves in first person": needs("firstPersonRobe"),
  "ghost/Players/Hop effects": needs("showHopFx"),
  "ghost/Players/Show other players": needs("showPlayers"),
  "ghost/Players/Player tags": needs("tagsPlayers"),
  "ghost/Players/Names through walls": needs("tagsThroughWalls"),
  "ghost/Ghost look/Opacity": needs("ghostOpacity"),
  "ghost/Ghost look/Trail": needs("ghostTrail"),
  "ghost/Route guide/Ghost route": needs("ghostRoute"),
  "ghost/Route guide/Route ghost": needs("ghostRoute", "ghostRouteSource"),
  "ghost/Route guide/Route only": needs("ghostRoute", "ghostRouteOnly"),
  "ghost/Route guide/Route path": needs("ghostRoute", "ghostRouteMode"),
  "ghost/Ghost look/Fade when close": needs("ghostNearFade"),
  "ghost/Race/Replay file": excluded("Race a replay file from Replays or the pause menu's Load replay file."),

  "graphics/Quality/Preset": needs(
    "graphicsPotato",
    "graphicsAntialias",
    "graphicsAnisotropy",
    "graphicsResolutionScale",
    "graphicsWaterReflections",
  ),
  "graphics/Quality/Detect best settings": excluded(DETECT_SETTINGS),
  "graphics/Quality/Look": needs("sourceLook"),
  "graphics/Quality/Potato mode": needs("graphicsPotato"),
  "graphics/Quality/Antialiasing": needs("graphicsAntialias"),
  "graphics/Sharpness/HDR antialiasing": needs("graphicsHdrMsaa"),
  "graphics/Map and weather/Water reflections": needs("graphicsWaterReflections"),
  "graphics/Sharpness/Anisotropic filtering": needs("graphicsAnisotropy"),
  "graphics/Colour & visibility/Brightness": needs("graphicsBrightness"),
  "graphics/Colour & visibility/Gamma": needs("graphicsGamma"),
  "graphics/Colour & visibility/Vibrance": needs("graphicsVibrance"),
  "graphics/Colour & visibility/Fullbright": needs("graphicsFullbright"),
  "graphics/Map and weather/Model lighting": needs("graphicsModelLighting"),
  "graphics/Map and weather/Prop lighting": needs("graphicsPropLighting"),
  "graphics/Map and weather/Map fog": needs("graphicsMapFog"),
  "graphics/Map and weather/Map details": needs("graphicsMapDetails"),
  "graphics/Map and weather/Snow and rain": needs("graphicsPrecipitation"),
  "graphics/Map and weather/Frost on players": excluded(
    "Frost (web model-light.ts) builds up on each player over time in falling snow; the desktop client doesn't draw it yet.",
  ),
  "graphics/Colour & visibility/Flashlight": needs("graphicsFlashlight"),
  "graphics/Display/Fullscreen when playing": excluded("Display → Window mode: windowed, borderless or fullscreen."),
  "graphics/Display/Resolution": needs("graphicsResolutionScale"),
  "graphics/Display/Pixel density": excluded(
    "The browser's CSS pixel ratio. The desktop client draws at the window's own pixels; Resolution scales them.",
  ),
  "graphics/Display/Aspect ratio": needs("graphicsAspect"),
  "graphics/Display/Fit": needs("graphicsAspect", "graphicsAspectFit"),
  "graphics/Sharpness/Sharp pixels": needs("graphicsPixelated"),
  "graphics/Menus/Main menu maps": excluded(MENU_MAPS),
  "graphics/Menus/Menu background": needs("graphicsMenuBackground"),
  "graphics/Menus/Loadout previews": excluded(
    "The desktop client draws Loadout previews in the game and redraws them only when something changes.",
  ),
  "graphics/Frame rate/FPS limit": needs("fpsLimit"),
  "graphics/Frame rate/Exceed monitor FPS": excluded(BROWSER_FRAMES),
  "graphics/Frame rate/Low-latency canvas": excluded("A browser canvas mode. The desktop client draws to its window."),
  "graphics/Frame rate/FPS limit in menus": needs("graphicsMenuFps"),
  "graphics/Benchmark/Benchmark": excluded(BENCHMARK),
  "graphics/Effects/Bloom": needs("graphicsBloom"),
  "graphics/Effects/Map visual profiles": needs("graphicsMapProfiles"),
  "graphics/Effects/Material detail": needs("graphicsMaterialResponse"),
  "graphics/Effects/Edge smoothing": needs("graphicsSpatialAA"),
  "graphics/Effects/Contact shading": needs("graphicsContactShading"),
  "graphics/Effects/Atmospheric haze": needs("graphicsAtmosphere"),
  "graphics/Effects/Sun shafts": needs("graphicsSunShafts"),
  "graphics/Effects/Volumetric light": excluded(
    "Light scattering through the sun's shadows. The desktop client's Enhanced and Cinematic looks don't draw it yet.",
  ),
  "graphics/Lighting/Lighting profile": needs("graphicsLightingProfile", "graphicsAmbienceShowcase", "graphicsPreset"),
  "graphics/Lighting/Sun strength": needs("graphicsDirectContribution"),
  "graphics/Lighting/Ambient strength": needs("graphicsAmbientContribution"),
  "graphics/Lighting/Sun shadows": needs("graphicsDynamicShadows", "graphicsShadowQuality"),
  "graphics/Lighting/Shadow strength": needs("graphicsShadowStrength"),
  "graphics/Lighting/Shadow range": needs("graphicsShadowDistance"),
  "graphics/Lighting/Nearby light shadows": excluded(NEARBY_LIGHTS),
  "graphics/Lighting/Nearby lights": excluded(NEARBY_LIGHTS),
  "graphics/Lighting/Nearby light strength": excluded(NEARBY_LIGHTS),
  "graphics/Lighting/*": excluded(BOUNCE),
  "graphics/Clouds/*": excluded(CLOUDS),
  "graphics/Sky/Sky": needs("graphicsSkyMode", "graphicsSkyPackId"),
  "graphics/Sky/Sky rotation": needs("graphicsSkyRotation"),
  "graphics/Sky/Sky brightness": needs("graphicsSkyExposure"),
  "graphics/Sky/Sky lighting": needs("graphicsLightingSource"),
  "graphics/Sky packs/*": needs("graphicsSkyPackId"),

  "viewmodel/Viewmodel/Show viewmodel": needs("viewmodel"),
  "viewmodel/Viewmodel/Viewmodel FOV": needs("viewmodelFov"),
  "viewmodel/Viewmodel/Hand": needs("viewmodelLeftHand"),
  "viewmodel/Viewmodel/Position preset": needs("viewmodelFov", "viewmodelX", "viewmodelY", "viewmodelZ"),
  "viewmodel/Loadout/Equipped": menuOnly,
  "viewmodel/Loadout/Inspect": needs("viewmodelInspect"),
  "viewmodel/Position/Offset X": needs("viewmodelX"),
  "viewmodel/Position/Offset Y": needs("viewmodelY"),
  "viewmodel/Position/Offset Z": needs("viewmodelZ"),
  "viewmodel/Position/Reset to default": needs("viewmodelFov", "viewmodelX", "viewmodelY", "viewmodelZ"),
  "viewmodel/Viewmodel/Bob": needs("viewmodelBob"),
  "viewmodel/Viewmodel/Sway": needs("viewmodelSway"),
  "viewmodel/Movement feel/Hard landing settle": needs("viewmodelLandSettle"),
  "viewmodel/Movement feel/Speed FOV": needs("viewmodelSpeedFov"),
  "viewmodel/Movement feel/Smooth stairs": needs("viewmodelSmoothStairs"),

  "audio/Volume/Master volume": needs("volume"),
  "audio/Volume/Mute all": needs("muted"),
  "audio/Volume/Music": needs("musicVolume"),
  "audio/Volume/Effects": needs("sfxVolume"),
  "audio/Volume/Wind & water": needs("ambienceVolume"),
  "audio/Volume/Interface": needs("uiVolume"),
  "audio/Music/Play music": needs("audioMusicMode"),
  "audio/Music/Shuffle": needs("audioShuffle"),
  "audio/Music/Next track": menuOnly,
  "audio/Music/World record music": excluded(
    "The world record tunes play on the website only. The desktop client plays its world record sound.",
  ),
  "audio/Sounds/Game sounds": excluded(SOUND_SETS),
  "audio/Sounds/Speed notes": excluded(SOUND_SETS),
  "audio/Sounds/Footsteps": needs("footsteps"),
  "audio/Sounds/Wind": needs("wind"),
  "audio/Sounds/Other players": needs("othersAudio"),
  "audio/Sounds/Classic CS:S sounds": needs("classicSounds"),
  "stats/Scroll feedback/Perf% HUD": needs("audioPerfHud"),
  "stats/Scroll feedback/Perfect hop indicator": needs("perfectIndicator"),
  "audio/Key and jump sounds/Key sounds": needs("audioKeySoundsEnabled"),
  "audio/Key and jump sounds/Key sound": needs("audioKeySoundsSet"),
  "audio/Key and jump sounds/Key sound volume": needs("audioKeySoundsVolume"),
  "audio/Key and jump sounds/Plays on": needs("audioKeySoundsKeys"),
  "audio/Key and jump sounds/Perfect jump sound": needs("perfectTick"),
  "audio/Key and jump sounds/Perfect sound": needs("audioPerfectSoundSet"),
  "audio/Key and jump sounds/Perfect sound volume": needs("audioPerfectSoundVolume"),
  "audio/Key and jump sounds/Rise with a streak": needs("audioPerfectSoundStreak"),
  "audio/Key and jump sounds/Streak rise": needs("audioPerfectSoundLength"),
  "audio/Announcer/*": needs("announcer"),
  "audio/Mute channels/Music": needs("muteMusic"),
  "audio/Mute channels/Effects": needs("muteSfx"),
  "audio/Mute channels/Wind & water": needs("muteAmbience"),
  "audio/Mute channels/Interface": needs("muteUi"),
  "audio/Sounds/Ghost sounds": needs("ghostAudio"),
  "audio/Volume/Mute in background": needs("muteInBackground"),
  "audio/Volume/Mute when another window is in front": needs("audioMuteUnfocused"),
  "audio/Test/Play a sound": menuOnly,

  "css/Custom CSS/Use your CSS": menuOnly,
  "css/Custom CSS/Your CSS": menuOnly,

  "account/Account/Name and sign-in": menuOnly,
  "account/Account/Profile flag": menuOnly,
  "account/Account/Privacy & data": menuOnly,
  "account/Account/First-visit intro": menuOnly,
  "account/Account/Desktop app link": excluded("A link to download the desktop app."),
  "account/Account/Show the tutorial": menuOnly,
};

/** Rows only the native client has (its own sections and the groups it adds under the website's Advanced lines). */
export const NATIVE_GATES: Readonly<Record<string, Gate>> = {
  "display/Window/Window mode": needs("windowMode"),
  "display/Window/Always on top": needs("alwaysOnTop"),
  "display/Window/Remember window size and position": needs("rememberWindowBounds"),
  "display/Window/Minimize fullscreen when switching apps": needs("minimizeOnFocusLoss"),
  "display/Window/Window controls": menuOnly,
  "display/Window/Shortcuts": menuOnly,
  "display/Fullscreen/Monitor": needs("fullscreenMode"),
  "display/Fullscreen/Resolution": needs("fullscreenMode"),
  "display/Fullscreen/Refresh rate": needs("fullscreenMode"),
  "display/Fullscreen/Scaling": needs("fullscreenScaling"),
  "display/Frame pacing/VSync": needs("vsync"),
  "display/Frame pacing/GPU frame limit": needs("limitQueuedFrames"),
  "display/Frame pacing/Low latency mode": needs("lowLatencyMode"),
  "display/Frame pacing/Reflex flash indicator": needs("reflexFlash"),
  "display/Local replays/Capture device personal bests": needs("capturePbScreenshots"),
  "discord/Rich Presence/Show on Discord": needs("discordRichPresence"),
  "discord/Rich Presence/Show the map": needs("discordShowMap"),
  "discord/Rich Presence/Privacy mode": needs("privacyMode"),
  "discord/Join/Let friends join": needs("discordJoin"),
  "discord/Join/Include private lobbies": needs("discordJoinLobbies"),
  "data/Game data folder/Folder": menuOnly,
  "data/Game data folder/Default folder": menuOnly,
  "data/Game data folder/Move game data": menuOnly,
  "data/Game data folder/Waiting to move": menuOnly,
  "data/Game data folder/Folder not found": menuOnly,
  "data/Game data folder/Log file": menuOnly,
  "updates/Native client/Version": menuOnly,
  "updates/Native client/Updates": menuOnly,
  "updates/Native client/Ranked": menuOnly,
  "updates/Native client/What's new": menuOnly,
  "updates/Native client/Check automatically": menuOnly,
  "mouse/Native input/Mouse backend": needs("inputBackend"),
  "mouse/Mouse diagnostics/Last sample": needs("mouseDiagnostics"),
  "graphics/Native renderer/Water": needs("waterQuality"),
  "graphics/Native renderer/World effects": needs("effectsVisible"),
  "stats/More jump stats/Gain colours": needs("jumpStatsColors"),
  "stats/More jump stats/Every N jumps": needs("jumpStatsInterval"),
  "audio/Sound packs/Effects pack": needs("sfxPack"),
  "audio/Sound packs/Music pack": needs("musicPack"),
  "audio/Sound packs/Weapon sounds": needs("weaponSounds"),
  ...DESKTOP_CHAT_ROWS,
  "keys/Desktop client/Command chat": needs("bind:commandChat"),
  "keys/Desktop client/Scoreboard": needs("bind:scoreboard"),
  "keys/Desktop client/Next player (spectating)": needs("bind:spectatorNext"),
  "keys/Desktop client/Previous player (spectating)": needs("bind:spectatorPrevious"),
  "keys/Desktop client/Spectate": needs("bind:spectatorMode"),
  "keys/Desktop client/Freecam": needs("bind:freecam"),
  "keys/Desktop client/Show triggers": needs("bind:showTriggers"),
  "keys/Desktop client/Show player clips": needs("bind:showClips"),
  "voice/Voice chat/Voice chat": needs("voiceEnabled"),
  "voice/Voice chat/Push to talk": needs("bind:voiceRecord"),
  "voice/Voice chat/Voice volume": needs("voiceVolume"),
  "css/Custom CSS/CSS file": menuOnly,
  "hud/Show on screen/Speed": needs("hudLayoutWeb"),
  "hud/Show on screen/Timer": needs("hudLayoutWeb"),
  "hud/Show on screen/Run stats": needs("hudLayoutWeb"),
  "hud/Show on screen/Split vs PB": needs("hudLayoutWeb"),
  "hud/Show on screen/Sync bar": needs("hudLayoutWeb"),
  "hud/Show on screen/Keys overlay": needs("keysOverlay"),
  "hud/Show on screen/Strafe trainer": needs("strafeTrainer"),
  "hud/Show on screen/FPS counter": needs("hudLayoutWeb"),
  "hud/Show on screen/Chat": needs("hudLayoutWeb"),
  "hud/Layout/Layout preset": needs("hudLayoutWeb"),
  "practice/Paint keys/Paint (hold)": needs("bind:paint"),
  "practice/Paint keys/Place paint mark": needs("bind:paintOnce"),
  "practice/Paint keys/Clear paint": needs("bind:clearPaint"),
  "practice/Paint keys/Change keys": menuOnly,
};

/** Rows whose label carries a number that changes ("Own brightness or Fullbright on 3 maps, this one too"). */
const LABEL_PATTERNS: readonly [RegExp, Gate][] = [
  [/^graphics\/Colour & visibility\/Own brightness or Fullbright on \d+ maps?(, this one too)?$/, needs("mapLooks")],
];

/** The gate of a row, or null when the table doesn't place it. */
export function gateFor(section: string, group: string, label: string): Gate | null {
  const listed = ROWS[`${section}/${group}/${label}`] ?? ROWS[`${section}/*/${label}`] ?? ROWS[`${section}/${group}/*`];
  if (listed) return listed;
  const key = `${section}/${group}/${label}`;
  return LABEL_PATTERNS.find(([pattern]) => pattern.test(key))?.[1] ?? null;
}

/** Every listed website row and its gate (for the coverage test). */
export const WEB_ROWS: Readonly<Record<string, Gate>> = ROWS;
