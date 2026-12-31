// Before anything reads localStorage: a stand-in where the browser blocks it. Then the watch over this module's own start.
import { saveItem, storageBlocked } from "./storage-guard";
import { setStartErrorScreen } from "./start";
// The Wavedash build's fetch / socket / image / page-load patches, before any other module of the game runs (platform/boot.ts).
import { appLocation } from "./platform/navigation";
import "./platform/boot";
import { voice } from "./voice/client";
import { myProfile } from "./ui/account-state";
import { advanceKnifePool, getHeldLoadout, getOutfit, onHeldLoadout, poolPicks } from "./player/cosmetics";
import { PlayerShadowProxy } from "./graphics/player-shadow";
import "./texture-packs/settings";
import "./sky-packs/settings";
import { GraphicsPipeline } from "./graphics/pipeline";
import { drawHiddenPrograms, warmPrograms } from "./graphics/warm-programs";
import { warmPlayerLines } from "./player/bunny/prebuild";
import { stalls } from "./stall-log";
// First: the feedback form's client error log (ring buffer of uncaught errors / rejections / console.error).
import { noteError, openFeedback, setGameInfo } from "./feedback/state";
import { GlLoss } from "./gl-loss";
import { glLossNotice } from "./ui/gl-loss-notice";
import { gpuInfo, gpuLabel, useGameContext } from "./gpu-info";
import { softwareGpuText } from "./gpu-help";
import { WebGLUnavailable } from "./start-error";
import * as THREE from "three";
import { clientPresence, nativeClient, watchClientSettings, type ClientRoom } from "./client-bridge";
import { FrameBenchmark } from "./benchmark";
import { roomActions, roomUrl } from "./net/presence";
import { mapImages } from "./ui/thumbs";
import { coreWasm } from "./wasm-bytes";
import { Attract } from "./attract";
import { exitHeld } from "./exit-game";
import { initPageCache } from "./page-cache";
import { Arrival } from "./arrival";
import { backdropLive, backdropRendered } from "./ui/backdrop";
import { takeLocalPop } from "./ui/nav";
import { loadFlags } from "./ui/country-flag";
import { stopMenuWork } from "./ui/menu-work";
import { attackReport, restartPoint, Core, DEFAULT_SETTINGS, EVENT_ANGLES_CHANGED, EVENT_ATTACK, EVENT_JUMPED, EVENT_TELEPORTED, traceRay, weaponReport, type PlayerState, type RestartPoint } from "./core";
import { PHONE_STYLE, TOUCH_PLAY } from "./touch/mode";
import { readMedals } from "./map-medals";
import { lightModels, notePhoneLoss, startLightModels } from "./graphics/light-models";
import { settled } from "./touch/settle";
import { hiddenDraws } from "./graphics/hidden-draws";
import { smallPrograms } from "./graphics/small-programs";
import { installTouchLock } from "./touch/lock";
import { closeOnTop, PhoneBack } from "./touch/back";
import { hapticLand } from "./touch/haptics";
import { TouchControls } from "./touch/controls";
import { hasRawUpdate, IN_FORWARD, Input, isTextField, type UserCmd } from "./input";
import { ExperimentWeapons, LiveInputCapture, InputExperimentCapture, experimentRejection, localInputExperimentAllowed, pumpInputExperiment } from "./input-experiment";
import type { SampledInput, SamplerSource } from "./input-sampler";
import { InputDebug, summary as inputSummary } from "./input-debug";
import { initInputCheck, openInputCheck } from "./input-check/screen";
import { setLivePlay } from "./live-play";
import { takeStart } from "./phone/start";
import { dropDaily, takeDailyNote } from "./phone/no-daily";
import { allowLeave, attemptInProgress, fullscreenOnTap, initPlayLock, modalOpen, resumePlay, setPlayAttempt, setPanelClose, setRunGuard, showStartPrompt } from "./play-lock";
import { benchWhileHome, isBenchMenuPage, setBenchLeave, takeBenchParam } from "./bench/runner";
import { webBenchRunner, type WebBenchRunner } from "./bench/web-runner";
import { describeHere } from "./bench/env";
import { initConsole, runBoundCommand, setConsoleHooks } from "./console/view";
import { jumpHoldRefusal } from "./jump-toggle";
import { pushedFov } from "./hud/push";
import { ShowPos, type ShowPosState } from "./hud/showpos";
import { buildWorld, type WorldView } from "./render";
import { setMapVolumes, volumesOf } from "./player/map-volumes";
import { debugHookOptIn, RunSession } from "./session";
import { fetchMapIndex, goToMainMenu, initMenu, menuBack, openMap, revealGame, showError, showHome, showLoading, showOpening, showReady } from "./menu";
import { bindLabel, gameView, graphicsPreset, keyLabel, PRECIPITATION_DENSITY, prefs, verticalFov } from "./ui/settings";
import { applyPalette } from "./palette";
import { setUiHidden, uiHidden } from "./ui/hide-ui";
import { isSegmented, isStyleId, styleDef, styleLabel, styleSettings, styleSpeed, type StyleId } from "./styles";
import { registerTimescaleCommand, runTicks, Timescale, timescaleBlocked, type TimescaleContext } from "./practice-mode/timescale";
import { TasTools } from "./tas/tools";
import { registerTasCommands } from "./tas/commands";
import { STRAFER_MODES, STRAFER_NAMES } from "./tas/modes";
import { turnBindsAllowed } from "./turn-binds";
import { nullBindsAllowed } from "./null-binds";
import { wReleaseAllowed, type WReleaseContext } from "./w-release";
import { resolveGauntlet, startGauntletMode } from "./gauntlet/mode";
import { readQueue, settleQueue } from "./map-queue";
import { startNextMapMode } from "./next-map-mode";
import { startQueueMode } from "./queue-mode";
import { GAUNTLET_STYLE } from "./gauntlet/state";
import { startDailyMode } from "./daily/mode";
import { dailyNow, dailyStyle, isDay } from "./daily/state";
import { onStyleChange, selectedStyle, setSelectedStyle } from "./ui/style-picker";
import { afterPaint, fmtBytes } from "./ui/dom";
import { countJump, hasFinishedAMap, recordMapPlayed } from "./ui/stats";
import { startFirstPlay } from "./first-play";
import { STUCK_LINE, StuckHint } from "./ui/stuck-hint";
import { OS_ACCEL_LINE, sayOsAccelOnce } from "./lock-path";
import { STANDING_JUMP_LINE, StandingJumpHint } from "./standing-jump-hint";
import { tutorialProgress } from "./tutorial/flag";
import { api, ApiError, lastKnownMe } from "./api";
import { goToLobby, lobbyIdFromParam } from "./net/lobby";
import type { Multiplayer } from "./net/mp";
import { decodeReplay, sha256Hex, INSPECT_HOLD, INSPECT_RELEASE, YAW_SET_PUSHER, YAW_SET_SPAWN, YAW_SET_TELEPORT } from "./replay";
import { clearEyeZ, hullTop, type TraceFn } from "./viewer/cameras";
import { StairCamera } from "./viewer/stair-smooth";
import { ReplayViewer } from "./viewer/viewer";
import { watchFromUrl } from "./gauntlet/watch";
import { preloadedViewerRequest, onViewerRequest, openReplayViewer, takePending, viewerTargetFromUrl, type ViewerRequest } from "./viewer/request";
import { ThirdPerson } from "./viewer/thirdperson";
import { Freecam, freecamSample, freecamUnavailable } from "./freecam";
import { gripsAhead, Viewmodel } from "./viewmodel/viewmodel";
import { knifeById } from "./viewmodel/knives/index";
import { carrot } from "./viewmodel/knives/carrot";
import type { KnifeDef } from "./viewmodel/knives/types";
import { gloveStyle, type GloveStyleId } from "./loadout";
import { WeaponPresenter } from "./viewmodel/weapons";
import { GunPresenter } from "./viewmodel/guns/presenter";
import { EyeFeel } from "./viewmodel/eye-feel";
import { HitEffects } from "./effects";
import { scheduleImpactSurfaces } from "./audio/impacts";
import { isTasAction, isWeaponAction, type BindAction } from "./binds";
import "./viewmodel/settings"; // Settings -> Viewmodel
import "./ui/account-settings"; // Settings -> Account (name, sign-in, replay the intro)
import { initCustomCss } from "./custom-css";
import "./custom-css/section"; // Settings -> Custom CSS
import { initAudio, keySounds, PlayerAudio, runSounds, setListenerFromCamera, startMapSounds } from "./audio";
import { AutoRestart } from "./auto-restart";
import { buildSurfaces } from "./audio/surfaces";
import { registerAudioSettings } from "./audio/settings-section";
import { TUTORIAL_MAP } from "./tutorial/data";
import { fetchBytes, withTimeout } from "./content/fetch";
import { keepsContent } from "./content/client-cache";
import { bspUrl, indexSha, mapParam } from "./content/map-url";
import { initOffline } from "./offline/shell";
import { mapKept, startKeeping } from "./offline/maps";
import { MapFile } from "./content/map-file";
import { BIG_MAP_NOTICE, bigForDevice } from "./low-memory";
import { collisionLostActions, contentLoading, loadErrorActions, playingWithoutCollision, playingWithoutTextures } from "./content/load-screen";
import { mapContentStatus, prefetchMapContent, type ContentPrefetch } from "./content";
import { RestartGuard, type GuardedAction } from "./restart-guard";
import { CONFIRM_MS, LeaveHold } from "./leave-confirm";
import { SoloChat } from "./solo-chat";
import { chatGame } from "./chat-game";
import { copyRunStart, setCopyStartHandler } from "./copy-start-request";
import { dropKeylessEvents } from "./browser-keys";
import { listenForErrors, reportFault } from "./client-errors";
import { NAME_LOCAL_KEY } from "./ui/account-name";
import { initChunkRecovery, initUpdateCheck, setUpdateBusy } from "./update";
import { app, appLimit, IN_APP } from "./platform/app";
import { initAppSignIn } from "./platform/app-signin";
import { WAVEDASH } from "./platform/env";
import { initPlatform } from "./platform/hooks";
import { initMouseProfileSync } from "./mouse-profile";
import { initPresence } from "./presence";
import { initSocial, setPlaying as setSocialPlaying, setWatching as setSocialWatching } from "./social/state";
import { initDock } from "./social/dock";
import { registerSocialCommands } from "./social/commands";
import { setSharedRenderer } from "./shared-gl";
import { Practice } from "./practice-mode/controller";
import { practiceMenuView } from "./practice-mode/menu-view";
import { isPracticeTool, practiceUnavailable, thirdPersonBlocked, thirdPersonLine } from "./practice-mode/rules";
import { guardNeeded, type GuardAction, type RunState } from "./run-guard";
import { giveWeapon, initWeaponCommands, menuOwnsKey, openGunPicker, registerWeaponChatCommands, weaponsAfterRestart, weaponsAfterTick, weaponsBeforeTick } from "./weapon-commands";
import { startPlaytime } from "./playtime";
import { mapTime } from "./map-time";
import { deviceIdSettled } from "./device";
import { holdChase, setCosmeticsStill } from "./viewmodel/finishes/shader";
import { hopLayerOf, hopLayerWanted, hopQuality, prewarmHopLayer, type HopWarmSteps } from "./player/hop-layer";
import { hopFxOf } from "./player/hop-fx";
import { setCosmeticsTier, tierOf } from "./viewmodel/finishes/detail";
import { lookTierOf, setPlayerLookTier } from "./player/look-tier";
import { PotatoHint } from "./potato-hint";
import { phonePicture, startPhonePicture } from "./touch/phone-picture";
import { CanvasVideoGrade } from "./video-grade";
import { mapLook, setLookMapNow } from "./map-look";
import { initLookMenu, registerLookCommands } from "./look-menu";
import { initTriggerOverlay, triggerOverlayFrame } from "./triggers";
import { hideLanding, initLanding, landingFrame } from "./landing";
import { FrameLoop, GpuFence } from "./frame-loop";
import { GpuQueue } from "./gpu-queue";
import { gpuLatency } from "./gpu-latency";
import { autoTuneGraphics, easeGraphics } from "./gfx-auto";
import { toast, whisper } from "./notify";
import { clearPaint, initPaint, paintFrame, paintVisible, registerPaint, requestPaint } from "./paint";
import { registerMovementStats } from "./movement-stats";
import { openLastJump } from "./movement-stats/share";
import { clearMeasure, initMeasure, measureFrame, measureVisible, registerMeasure, requestMeasure } from "./measure";

setStartErrorScreen(showError); // whatever throws from here on is said (start.ts)
dropKeylessEvents(window); // (before anything below listens for keys)
const canvas = document.getElementById("game") as HTMLCanvasElement;
const canvasVideoGrade = new CanvasVideoGrade();
// Sounds + music: preloads now, starts on the first click / key press (autoplay rules). Never touches the sim.
// The player's own stylesheet (custom-css/): first, so the menus come up styled.
initCustomCss();
initAudio();
registerAudioSettings();
registerPaint();
registerMovementStats();
registerMeasure();
// Before anything loads lazily: a tab older than the deploy reloads (or says so) instead of failing on a missing chunk.
initChunkRecovery();
// Uncaught errors go to the server, cleaned (client-errors.ts). The room's `mp` may not exist yet: then no names.
listenForErrors({
  screen: () => (document.body.classList.contains("viewer-open") ? "replay" : document.body.dataset.screen || "game"),
  names: () => {
    const mine = [lastKnownMe()?.name ?? "", localStorage.getItem(NAME_LOCAL_KEY) ?? ""];
    try {
      return [...mine, ...(mp?.names() ?? [])];
    } catch {
      return mine;
    }
  },
});
const params = appLocation().searchParams;
// A phone has no Daily Challenge for now (phone/no-daily.ts): its links open the map alone, and a line says so below.
if (TOUCH_PLAY) dropDaily(params);
// A link with an empty ?map= names no map: the rest of the page reads it as absent (mapParam).
if (params.has("map") && !mapParam(params)) {
  params.delete("map");
  const clean = appLocation();
  clean.searchParams.delete("map");
  history.replaceState(history.state, "", clean.pathname + clean.search + clean.hash);
}

// The maps you came from, still whole in the browser's back/forward cache, are let go before this page loads its own.
initPageCache({ busy: exitHeld });

// A software renderer (no GPU) seen for the first time: Lowest graphics before the context is made (gfx-auto.ts).
// A phone has its own first settings, and keeps its picture to its speed (touch/phone-picture.ts).
if (TOUCH_PLAY) startPhonePicture();
const gfxAuto = TOUCH_PLAY ? { software: false, tuned: false } : autoTuneGraphics();
// Antialiasing (Settings → Graphics) applies from the next page load: a context can't change it. So does the low-latency
// canvas: a desynchronized context, so frames past the refresh rate reach the screen (frame-loop.ts). Its context is made here (three.js has no option for it) with three's own attributes, alpha
// off as three renders it anyway.
const renderer = makeRenderer();
// A stalled frame says how many shader programs it made (stall-log.ts).
stalls.programs = () => renderer.info.programs?.length ?? 0;
// The canvas's MSAA samples (0 = off), for run diagnostics (session.graphics): fixed when the context is made
// (antialiasing applies on reload), read now while the canvas's own framebuffer is bound.
const canvasSamples = (() => {
  const gl = renderer.getContext();
  try {
    return Number(gl.getParameter(gl.SAMPLES)) || 0;
  } catch {
    return 0;
  }
})();
const graphicsPipeline = new GraphicsPipeline(renderer);
function makeRenderer(): THREE.WebGLRenderer {
  try {
    return new THREE.WebGLRenderer({ canvas, antialias: prefs.get().graphics.antialias, powerPreference: "high-performance", context: lowLatencyContext() });
  } catch (e) {
    throw new WebGLUnavailable(String((e as Error)?.message ?? e)); // start.ts says it in words
  }
}
function lowLatencyContext(): WebGL2RenderingContext | undefined {
  if (!prefs.get().graphics.lowLatency) return undefined;
  const attrs = { alpha: false, depth: true, stencil: false, antialias: prefs.get().graphics.antialias, premultipliedAlpha: true, preserveDrawingBuffer: true, powerPreference: "high-performance", desynchronized: true } as WebGLContextAttributes;
  return canvas.getContext("webgl2", attrs) ?? undefined;
}
const gpuFence = new GpuFence(renderer.getContext());
const gpuQueue = new GpuQueue(renderer.getContext());
gpuLatency.use(renderer.getContext());
useGameContext(renderer.getContext());
gpuInfo(); // read while there is a context: a report sent after a loss still names the card
if (TOUCH_PLAY) (hiddenDraws.on = false), startLightModels(gpuInfo()?.renderer ?? "");
if (TOUCH_PLAY) {
  // A phone's driver takes 0.3 to 10 s over a program. So: smaller ones, and nothing in a frame waits for one (the
  // renderer leaves out what isn't ready yet: patches/three).
  smallPrograms.on = true;
  Object.assign(renderer.debug, { skipUnready: true });
  gripsAhead.knives = () => poolPicks().flatMap((l) => knifeById(l.knife) ?? []);
}
/** The canvas's sizes so far, for the report of a lost picture. */
const sized = { n: 0, at: 0 };
// The graphics driver restarting mid-game (gl-loss.ts): paused, and said, until there is a picture again.
const lossNotice = glLossNotice();
/** A phone's own settings go down a step with each loss, once nothing is being drawn or everything is drawn anew. */
let ease: (() => void) | null = null;
let wasLight = false;
const glLoss = new GlLoss(canvas, { ...lossNotice, lost: () => {
  if (!TOUCH_PLAY) return;
  const again = (wasLight = lightModels.on);
  ease = () => ((ease = null), phonePicture.lost(again) || easeGraphics(again));
  notePhoneLoss();
}, stuck: () => (ease?.(), lossNotice.stuck()), restored: () => (ease?.(), lossNotice.restored()), note: (text) => (noteError(text), text.includes("lost") && reportFault(`WebGL context lost on ${gpuLabel(gpuInfo()?.renderer ?? "")}${wasLight ? " light" : ""} after ${stalls.latestAges()}, ${canvas.width}x${canvas.height} sized ${sized.n} times, last ${((performance.now() - sized.at) / 1000).toFixed(1)}s ago`)), pause: () => void (document.pointerLockElement && document.exitPointerLock()) });
// Unlock cards draw their little 3D models with it (notify/item3d.ts): no second context.
setSharedRenderer(renderer);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fb3d9);
// Every render of the world (game, replay viewer, export) culls it for that render's camera first (cull.ts).
scene.onBeforeRender = (_r, _s, cam) => world?.cull(cam);
const camera = new THREE.PerspectiveCamera(verticalFov(90), 1, 2, 60000);
camera.rotation.order = "YXZ";
const maxAniso = renderer.capabilities.getMaxAnisotropy();

/**
 * The canvas's CSS height (canvas.clientHeight) for the Landing Spot marker's size, read once after it may have changed
 * instead of every frame (a layout read). It changes with resize() (the window, the aspect setting) and without it:
 * body.in-game switches #game from 100vh to --game-h with black bars (style.css), so a ResizeObserver also clears it.
 */
let viewHeightCache = -1;
const viewHeight = () => (viewHeightCache >= 0 ? viewHeightCache : (viewHeightCache = canvas.clientHeight));
if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => (viewHeightCache = -1)).observe(canvas);

/** Drawing-buffer pixels per CSS pixel of the game view (run diagnostics, session.graphics). */
let renderPixelRatio = 1;
function resize() {
  // Source is Hor+: vertical FOV stays fixed (fov_desired is horizontal at 4:3). A fixed aspect ratio (Settings →
  // Graphics) draws at that ratio, stretched over the window or between black bars (style.css body.game-bars).
  viewHeightCache = -1;
  const p = prefs.get();
  const v = gameView(p.graphics, innerWidth, innerHeight);
  // (Setting a canvas's size makes its buffers anew, the same size too: on a phone every bar that slides away asks.)
  if (!TOUCH_PLAY || canvas.width !== v.bufW || canvas.height !== v.bufH) {
    renderer.setPixelRatio(1);
    renderer.setSize(v.bufW, v.bufH, false);
    sized.n++;
    sized.at = performance.now();
  }
  renderPixelRatio = v.bufH / Math.max(1, v.cssH);
  canvas.style.setProperty("--game-w", `${v.cssW}px`);
  canvas.style.setProperty("--game-h", `${v.cssH}px`);
  document.body.classList.toggle("game-bars", v.cssW < innerWidth - 0.5 || v.cssH < innerHeight - 0.5);
  document.body.classList.toggle("game-pixelated", p.graphics.pixelated);
  graphicsPipeline.setSize(v.bufW, v.bufH);
  camera.aspect = v.aspect;
  camera.fov = verticalFov(p.fov);
  camera.updateProjectionMatrix();
}
if (TOUCH_PLAY) {
  // A phone being turned: once, at its new size. (The page's own box too: iOS can change it after the last resize.)
  const turned = settled(resize);
  addEventListener("resize", turned);
  new ResizeObserver(turned).observe(document.body);
} else addEventListener("resize", resize);

function applyAnisotropy(root: THREE.Object3D, n: number) {
  const v = Math.max(1, Math.min(n, maxAniso));
  root.traverse((o) => {
    const mats = (o as THREE.Mesh).material;
    if (!mats) return;
    for (const m of Array.isArray(mats) ? mats : [mats]) {
      const t = (m as THREE.MeshBasicMaterial).map;
      if (t && t.anisotropy !== v) {
        t.anisotropy = v;
        t.needsUpdate = true;
      }
    }
  });
}

// Phones have no pointer lock: the touch controls stand in for it (before anything asks for it).
if (TOUCH_PLAY) installTouchLock();
const input = new Input(canvas);
const touch = TOUCH_PLAY ? new TouchControls(input) : null;
// Input diagnostics overlay (Settings → Mouse & view → Show input stats, or ?inputdebug=1 for this page load).
const inputDebug = new InputDebug(input);
const inputDebugParam = params.get("inputdebug") === "1";
if (import.meta.env.DEV || inputDebugParam) Object.assign(window, { __inputStats: () => inputSummary(input), __stalls: () => stalls.summary() });
let inputExperiment = false;
let experimentFailure = false;
// Per-report delivery where the browser has it (strafes.io's order): pointerrawupdate, else pointermove + coalesced.
let experimentSource: SamplerSource = hasRawUpdate() ? "pointerrawupdate" : "pointermove";
/** The sampler's holdback: what timed input has learned this session (timed-input.ts), at least 2 ms. */
const experimentHoldback = () => Math.min(20, Math.max(2, Math.ceil(input.timedStats.holdbackMs * 2) / 2));
let experimentBadge: HTMLElement | null = null;
const experimentCapture = new InputExperimentCapture();
const liveCapture = new LiveInputCapture();
const experimentWeapons = new ExperimentWeapons(input);
input.onSamplerDelivery = (d) => experimentCapture.record("delivery", d);
input.onSamplerReset = (r) => experimentCapture.record("reset", r);
let run: RunSession | null = null;
// Up here because the pause menu asks for both while the game is still starting (test/boot-order.test.ts). `mp`: the
// room (net/mp.ts), null in solo play and until its code is here.
let mp: Multiplayer | null = null;
const timescale = new Timescale();
let world: WorldView | null = null;
/** The map this page plays or replays (set once it's known): its own Brightness / Fullbright apply (map-look.ts). */
let lookMap: string | null = null;

// Client preferences, applied live (none of these touch the simulation).
prefs.watch((p) => {
  canvasVideoGrade.set({ ...p.graphics, brightness: mapLook(p, lookMap).brightness });
  if (run) run.applySensitivity(); // (the style being played may have its own)
  else input.settings.sensitivity = p.sensitivity;
  input.settings.verticalSensitivityEnabled = p.verticalSensitivityEnabled;
  input.settings.verticalSensitivity = p.verticalSensitivity;
  input.settings.m_yaw = p.mYaw;
  input.settings.m_pitch = p.invertY ? -p.mPitch : p.mPitch; // (a negative m_pitch inverts, as in CS:S)
  input.rawInput = p.rawInput && !touch;
  input.rawUpdates = p.graphics.uncapped; // from the next lock (frame-loop.ts)
  input.filter.enabled = p.spikeFilter;
  input.timed = p.timedInput;
  run?.turnSpeedChanged(); // turn binds: now when never submitted, else from the next restart (session.ts)
  inputDebug.setEnabled(p.inputStats || inputDebugParam);
  input.updateBinds(p.binds, { binds: p.cmdBinds, aliases: p.aliases }); // only when they changed (pending key edges stay)
  graphicsPipeline.setOptions(p.graphics);
  resize();
  if (applyPalette(p.colorBlind)) run?.view.recolor(); // colour-blind palette (palette.ts): CSS variables, then the zones
  setCosmeticsStill(p.graphics.potato); // animated finishes and hats hold still in Potato mode
  hopQuality.count = p.graphics.potato ? 0.5 : 1; // hop effects: half the particles in Potato mode (player/hop-layer.ts)
  setCosmeticsTier(tierOf(p.graphics)); // glove + knife hardware detail per look (viewmodel/finishes/detail.ts)
  setPlayerLookTier(lookTierOf(p.graphics)); // garment detail on the bunnies and the sleeves (player/look-tier.ts)
  document.body.classList.toggle("potato", p.graphics.potato); // and the HUD drops its blurs (hud.css)
  if (world) {
    world.setPotato(p.graphics.potato);
    world.setFlashlight(p.graphics.flashlight);
    world.setFullbright(mapLook(p, lookMap).fullbright);
    world.setFog(p.graphics.mapFog);
    world.setPropLighting(p.graphics.propLighting);
    world.setDetails(p.graphics.mapDetails);
    world.setPrecipitation(PRECIPITATION_DENSITY[p.graphics.precipitation]);
    world.setFrost(p.graphics.frost);
    world.setModelLighting(p.graphics.modelLighting);
    applyAnisotropy(world.root, p.graphics.anisotropy);
  }
});

let viewer: ReplayViewer | null = null;
// Pointer lock + fullscreen / keyboard lock + Esc pause / resume + the Ctrl+W leave guard (play-lock.ts).
initPlayLock(input);
if (touch) fullscreenOnTap();
const phoneBack = touch ? new PhoneBack({ closePanel: () => touch.closePanel(), menuBack, playing: () => input.locked, pause: () => document.exitPointerLock() }) : null;
if (touch) setPanelClose(() => touch.closePanel());
if (IN_APP) (globalThis as { bunnyhopBack?: () => boolean }).bunnyhopBack = () => closeOnTop();
document.addEventListener("pointerlockchange", () => input.locked && phoneBack?.arm());
// The console (console/): ` anywhere on the page; the game hooks come once a map runs (setConsoleHooks below).
initConsole();
setConsoleHooks({
  openMap: (name) => openMap(name),
  menu: () => (run ? (goToMainMenu(), true) : false),
  maps: () => fetchMapIndex().then((m) => m.map((x) => x.name)),
  inputCheck: () => openInputCheck(),
});
// Settings → Mouse & view → Input check: its report carries this page load's input numbers (input-check/screen.ts).
initInputCheck(input);
initMenu({
  resume: () => void resumePlay(),
  restart: () => run && !viewer?.active && restart(),
  watching: () => !!viewer?.active,
  locked: () => input.locked,
});
// A newer deploy while this tab is open: a quiet "new version ready · Reload" in menus, never mid-run (update.ts). Not in
// the Wavedash build: it is updated by publishing a new build there, which a reload of this one never reaches.
if (!WAVEDASH) initUpdateCheck();
// Settings kept with the account; the Wavedash build's SDK, stats and outside links (platform/hooks.ts).
initPlatform();
initAppSignIn();
initOffline();
app.ready();
if (gfxAuto.software) {
  const t = softwareGpuText(gfxAuto.tuned);
  toast(t.text, { key: "software-gl", ms: 16_000, action: { label: "How", run: () => toast(t.how, { key: "software-gl-how", ms: 14_000 }) } });
}
// Said once nothing covers it (the first visit's name dialog comes up over the home screen).
if (storageBlocked()) {
  const say = () => {
    if (modalOpen()) return void setTimeout(say, 1000);
    toast("Your browser blocks site data for bunnyhop.lol, so your settings and times won't be saved. Allow cookies and site data for it to keep them.", { key: "storage-blocked", ms: 16_000 });
  };
  setTimeout(say, 1500);
}
initMouseProfileSync();
void myProfile(); // Hydrate account-owned cosmetics even when a map or replay opens directly.
initPresence(); // the Discord server's Online count (anonymous, every 10 min)
// Friends (social/): the live list and socket, the dock bottom right of the menus, and the chat commands.
initSocial();
initDock();
registerSocialCommands();
// This browser's device id in all its stores (cookie, localStorage, IndexedDB; device.ts), before the first API call.
void deviceIdSettled();
// Map picked from the main menu is a pushState; going Back returns to the menu. (Unless the menu went Back itself from
// a profile it opened: then the screen under it is still there, ui/nav.ts claimNextPop.)
addEventListener("popstate", () => takeLocalPop() || phoneBack?.take() || location.reload());

// Downloads time out and retry (content/fetch.ts): a stalled request shows an error with Retry instead of loading forever.
const wasmBytesP = coreWasm(); // (a failure is reported by the map load that awaits it)

/**
 * Downloads a BSP with progress against the map index's (uncompressed) size: the edge compresses map downloads, so
 * Content-Length is missing or the compressed size (research/COMPRESSION.md). Timeouts and retries (`onRetry`: attempt
 * about to start, why the last one failed).
 */
async function downloadMap(name: string, onProgress: (got: number, total: number | null) => void, onRetry?: (attempt: number, why: string) => void, buildSha: string | null = null, onSha?: (sha: string) => void): Promise<Uint8Array> {
  // The index is usually loaded already (menu, map browser); a direct ?map= link fetches it alongside the BSP.
  let indexSize: number | null = null;
  const entry = fetchMapIndex().then((maps) => {
    const map = maps.find((m) => m.name === name);
    indexSize = map?.size ?? null;
    return map;
  }, () => undefined);
  // The index (usually loaded already) names the file's sha: download it by hash (/api/bsp/<sha>.bsp: no lookups on the
  // server, cached for good, resumable). Without it within 1.5 s, by name as before.
  const identity = await withTimeout(entry, 1500, undefined);
  // `buildSha`: a particular build of the map (a gauntlet's split replays on the build it was run on).
  const sha = buildSha ?? indexSha(identity);
  if (buildSha && identity?.sha256 !== buildSha) indexSize = null;
  if (sha) onSha?.(sha);
  try {
    return await fetchBytes(bspUrl(name, sha), {
      // (On a phone only the map that is opened is kept, not the menu's background.)
      cacheSha256: nativeClient() || (onSha && keepsContent()) ? sha ?? undefined : undefined,
      attempts: 4,
      // A connection that stops sending is dropped after 8 s and the download continues where it stopped.
      resume: !!sha,
      sha256: sha ?? undefined,
      idleTimeoutMs: 8_000,
      accept: (r) => ((r.headers.get("content-type") ?? "").includes("text/html") ? "HTTP 404" : null),
      expectedSize: () => indexSize,
      onProgress,
      onRetry: (attempt, e) => onRetry?.(attempt, e.message),
    });
  } catch (e) {
    const why = (e as Error)?.message ?? String(e);
    // The error screen says it in words (mapLoadError); the raw cause goes under it.
    throw Object.assign(new Error(/^HTTP 404/.test(why) ? `404 ${name}.bsp` : why), { download: /^HTTP 404/.test(why) ? "missing" : "network" });
  }
}

/** A link's answer from the server, with the loading screen up when it doesn't come at once. */
async function opening<T>(title: string, answer: Promise<T>): Promise<T> {
  const t = setTimeout(() => showOpening(title), 400);
  try {
    return await answer;
  } finally {
    clearTimeout(t);
  }
}

// Replay viewer URLs (/replay/<runId>, ?replay=run:<id> | pb | pending | <url>; viewer/request.ts): the replay's
// header names the map to load; the viewer opens once the map is ready.
let viewerStart: ViewerRequest | null = null;
let replayMap: string | null = null;
const urlViewer = viewerTargetFromUrl();
if (urlViewer) {
  const tg = urlViewer.target;
  try {
    let bytes: Uint8Array | null = null;
    let name = "";
    if (tg === "pending") bytes = takePending();
    else if ("url" in tg) {
      const r = await fetch(tg.url);
      if (r.ok) bytes = new Uint8Array(await r.arrayBuffer());
    } else if ("runId" in tg) {
      bytes = await opening("Opening replay", api.replay(tg.runId));
      name = tg.name ?? "";
    }
    if (bytes) {
      replayMap = (await decodeReplay(bytes)).header.map;
      viewerStart = preloadedViewerRequest(bytes, name, tg !== "pending" && "runId" in tg ? tg.runId : undefined);
      // /h2h/<a>/<b>: run A's replay names the map; the viewer loads run B next to it.
      if (urlViewer.h2h) viewerStart.h2h = urlViewer.h2h;
    } else if ("pb" in (tg as object)) {
      viewerStart = { target: { pb: { map: params.get("map") ?? "", style: urlViewer.style, track: urlViewer.track } } };
    } else viewerStart = { target: { bytes: new Uint8Array(0), name: "" } };
  } catch (e) {
    console.warn("replay link:", e);
    if (!params.get("map")) {
      // No map to fall back on: say why, with the way back to the main menu.
      history.replaceState(null, "", "/");
      showError("That replay didn't load", "It may have been removed, or the leaderboards are offline.", [], { cause: e instanceof Error && e.message !== "API unavailable" ? e.message : undefined });
      throw e;
    }
    // Opened later so the viewer can say why it failed.
    viewerStart = "runId" in (tg as object) ? { target: tg as { runId: string }, ...(urlViewer.h2h ? { h2h: urlViewer.h2h } : {}) } : null;
  }
}

// Watching a whole gauntlet attempt (/g/<slug>/watch/<attemptId>[?i=<n>], gauntlet/watch.ts): split n's replay on the
// map build it was run on; the viewer's gauntlet layer goes on to the next split.
let replayBuild: string | null = null;
const urlWatch = urlViewer ? null : watchFromUrl();
if (urlWatch) {
  try {
    const plan = await opening("Opening gauntlet run", api.gauntletWatch(urlWatch.attemptId));
    const split = plan.splits[Math.min(urlWatch.idx, plan.splits.length - 1)];
    if (!split || plan.gauntlet.slug !== urlWatch.slug) throw new Error("This attempt has no runs to watch.");
    const bytes = await opening("Opening gauntlet run", api.replay(split.runId));
    replayMap = (await decodeReplay(bytes)).header.map;
    replayBuild = /^[0-9a-f]{64}$/.test(split.mapSha256) ? split.mapSha256 : null;
    viewerStart = { ...preloadedViewerRequest(bytes, plan.gauntlet.title, split.runId), gauntlet: { plan, idx: split.idx } };
  } catch (e) {
    console.warn("gauntlet watch link:", e);
    history.replaceState(null, "", `/g/${encodeURIComponent(urlWatch.slug)}`);
    showError("That gauntlet run didn't load", "It may still be in progress, or the leaderboards are offline.", [], { cause: e instanceof Error && e.message !== "API unavailable" ? e.message : undefined });
    throw e;
  }
}

// Private lobby invites (?lobby=<code>, net/lobby.ts): straight into the lobby, on the map it is playing.
const lobbyId = params.get("server") ? null : lobbyIdFromParam(params.get("lobby"));
if (lobbyId) {
  try {
    await opening("Joining lobby", goToLobby(lobbyId));
    await new Promise(() => {}); // navigating
  } catch (e) {
    history.replaceState(null, "", "/");
    const closed = e instanceof ApiError && e.status === 404;
    showError(closed ? "This lobby has closed" : "Couldn't reach this lobby", closed ? "Lobbies close after 15 minutes with nobody in them. Ask your friend for a new invite." : "Try the link again in a moment.", [], { cause: closed ? undefined : String((e as Error)?.message ?? e) });
    throw e;
  }
}

// A room link with no map (?server=<id>; the desktop client's Discord Join): into the room on the map it is playing.
const bareServer = params.get("server") && !params.get("map") && !replayMap ? params.get("server")! : null;
if (bareServer) {
  try {
    const room = (await opening("Joining server", api.servers())).find((r) => r.id === bareServer);
    const map = room?.online ? (room.changing ?? room.map) : null;
    if (!room || !map) throw new ApiError(404, "not_found", "no such server");
    location.replace(roomUrl(room.id, map, { daily: room.daily?.day }));
    await new Promise(() => {}); // navigating
  } catch (e) {
    history.replaceState(null, "", "/");
    const gone = e instanceof ApiError && e.status === 404;
    showError(gone ? "This server isn't running" : "Couldn't reach this server", gone ? "Pick another one in Play online." : "Try again in a moment.", [], { cause: gone ? undefined : String((e as Error)?.message ?? e) });
    throw e;
  }
}

// A gauntlet attempt (?gauntlet=<id>, gauntlet/mode.ts): a page on another map than the attempt's current one goes there
// (a reload or a crash resumes the attempt), a finished attempt to its result.
const gauntletStart = await (params.has("gauntlet") ? opening("Opening gauntlet", resolveGauntlet(params)) : null);
// Playing a set in order (map-queue.ts): it goes on only on the map it's waiting for, played solo. Any other page ends it.
const queued = settleQueue(gauntletStart || params.get("server") || params.get("replay") ? null : params.get("map"));

// Main menu: the featured map plays in the background (attract.ts) until the chosen map is built.
let attract: Attract | null = params.get("map") || replayMap ? null : Attract.start(renderer, wasmBytesP, (name) => downloadMap(name, () => {}), (s, c, t) => graphicsPipeline.render(s, c, t), (s) => graphicsPipeline.compileNext(s));
// Settings → Graphics → Run benchmark (bench/): on the main-menu page the web runner plays its scenes through this
// renderer and pipeline, in place of the menu background, while the home screen is up (benchWhileHome below: no run,
// room or replay exists then). A map page, or this page once a map is picked, sends the player to a fresh menu page
// first (bench/view.ts), with ?benchmark=1 to open the benchmark's start screen on arrival.
let benchMenu: WebBenchRunner | null = null;
if (isBenchMenuPage(params, !!replayMap)) {
  let benchUncapped = false;
  watchClientSettings((s) => void (benchUncapped = s.browserUncapped === true));
  benchMenu = webBenchRunner({
    renderer, pipeline: graphicsPipeline, gpuFence, wasm: wasmBytesP, canvasSamples,
    download: (name, sha, progress) =>
      downloadMap(name, (got, total) => progress(`Downloading map ${total ? `${fmtBytes(got)} / ${fmtBytes(total)}` : fmtBytes(got)}`), (attempt, why) => progress(`${why}: retrying (${attempt}/4)…`), sha),
    browserUncapped: () => benchUncapped,
    takeCanvas: () => {
      attract?.stop();
      attract = null;
      resize();
    },
    giveBack: () => {
      if (!attract && !params.get("map")) attract = Attract.start(renderer, wasmBytesP, (name) => downloadMap(name, () => {}), (s, c, t) => graphicsPipeline.render(s, c, t), (s) => graphicsPipeline.compileNext(s));
    },
    anisotropy: (root) => applyAnisotropy(root, prefs.get().graphics.anisotropy),
    describe: describeHere,
  });
  const bench = takeBenchParam(appLocation());
  if (bench) {
    const url = appLocation();
    url.searchParams.delete("benchmark");
    url.searchParams.delete("keep");
    history.replaceState(history.state, "", url.pathname + url.search + url.hash);
    // (Its start screen, not the run: a link alone never downloads the maps or loads the GPU.)
    setTimeout(() => void import("./bench/view").then((m) => m.openBenchmark({ keepFpsLimit: bench.keepFpsLimit })), 300);
  }
}
// /?apply=moderator (the static /about and /changelog pages' "apply in Feedback"): the form on a moderator application.
if (params.get("apply") === "moderator" && api.available()) {
  history.replaceState(null, "", appLocation().pathname + appLocation().search.replace(/([?&])apply=moderator(&|$)/, (_m, a: string, b: string) => (b ? a : "")) + appLocation().hash);
  openFeedback({ category: "application" });
}
// The static privacy page can open intake directly, including when the API is offline.
if (params.get("privacy") === "data") {
  void import("./ui/privacy").then((m) => {
    m.openPrivacyDialog();
    const url = appLocation();
    url.searchParams.delete("privacy");
    history.replaceState(null, "", url.pathname + url.search + url.hash);
  });
}
// The home screen's records and live rooms show flags: their stylesheet loads alongside the screen's data.
if (!params.get("map") && !replayMap) void loadFlags();
const mapName = params.get("map") || replayMap || (await benchWhileHome(benchMenu, showHome));
// Run style: ?style=<id> (e.g. links from a leaderboard) else the last one picked (map browser / pause menu / F3).
const styleParam = params.get("style");
// The Daily Challenge's entry (?daily=<day>, daily/mode.ts): the day's style (Normal unless the link names the day's
// own, ?style=), and only for this session.
// (Read from the address as it is now: picking the daily on the home screen sets it without a page load.)
// (Not on a phone, where a daily picked in a menu is dropped as one in a link is: phone/no-daily.ts.)
const dailyParam = TOUCH_PLAY && dropDaily() ? null : appLocation().searchParams.get("daily");
// The Daily room's Join and its own map change carry the day too (?server=<id>&daily=<day>, net/daily-room.ts): the
// page plays the day's style there as well. Its links may not name the style, so it is read from GET /daily (the same
// answer daily/mode.ts asks for next, so no extra request), else the link's.
const dailyRoom = !gauntletStart && !!params.get("server") && isDay(dailyParam);
const dailyEntry = !gauntletStart && (!params.get("server") || dailyRoom) && isDay(dailyParam) ? dailyParam : null;
if (isStyleId(styleParam) && !gauntletStart && !dailyEntry) setSelectedStyle(styleParam);
const dayStyle = dailyRoom ? await withTimeout(dailyNow().then((v) => (v.enabled ? v.today.style : null), () => null), 1500, null) : null;
// (Gauntlets are Normal only, a daily is its day's style: this session runs it without changing the style you picked
// for other maps.)
// A phone plays Mobile there too, so its run goes to the Mobile board and not to the day's or the gauntlet's.
const style = TOUCH_PLAY ? PHONE_STYLE : gauntletStart ? (GAUNTLET_STYLE as StyleId) : dailyEntry ? dailyStyle(dayStyle ?? appLocation().searchParams.get("style")) : selectedStyle();
saveItem("bunnyhop:last-map", mapName); // (a full storage must not stop the map)
lookMap = mapName;
setLookMapNow(mapName);
canvasVideoGrade.set({ ...prefs.get().graphics, brightness: mapLook(prefs.get(), lookMap).brightness });
// A new map: the knife pool moves on to its next knife (player/cosmetics.ts), before anything builds the viewmodel.
if (!replayMap) advanceKnifePool("map");
setSocialPlaying(mapName, style); // friends see the map (and the room, once joined: social/state.ts)
document.title = `${mapName} · bunnyhop.lol`;
const loading = showLoading(mapName);
// A new player's first map visits, summed up for where non-finishers stop (first-play.ts; not replays).
const loadStart = performance.now();
const firstPlay = viewerStart || replayMap ? null : startFirstPlay({ map: mapName, tutorial: mapName === TUTORIAL_MAP, room: !!params.get("server"), tick: DEFAULT_SETTINGS.tickInterval, lessons: mapName === TUTORIAL_MAP ? () => Object.keys(tutorialProgress().lessons).length : undefined }, hasFinishedAMap());
// Never finished a map: after a while stuck here, one line points to the tutorial and other maps (ui/stuck-hint.ts).
const stuckHint = !touch && !hasFinishedAMap() && mapName !== TUTORIAL_MAP && !params.get("server") && !viewerStart && !replayMap ? new StuckHint() : null;
// A new player hopping in place holding W (standing-jump-hint.ts): one line, until their first finish. The same gate as
// the Stuck line (never finished a map, solo, not the tutorial).
const standingJumpHint = stuckHint ? StandingJumpHint.start() : null;
// A lock that asked for raw input came back with the OS's acceleration: said once in this browser (lock-path.ts).
input.onOsAccel = () => void (sayOsAccelOnce() && session.hud.toast(OS_ACCEL_LINE, 9000));
await loading.stage("Downloading map", 0);
// A phone builds your bunny and your hands in the worker while the map downloads: on the page they were two tasks of 1.5 s
// each on a slow one, after the download.
const dressing = TOUCH_PLAY ? import("./player/bunny/prebuild").then((pre) => {
  const l = getHeldLoadout(), hands: [KnifeDef, GloveStyleId][] = [[carrot, "knit"], [knifeById(l.knife) ?? carrot, gloveStyle(l.glove).style]];
  return { body: pre.prebuildBunny(getOutfit(), l), hands: pre.prebuildViewmodels(hands) };
}).catch(() => null) : null;
// A big map on a low-memory device (low-memory.ts): said before it downloads.
void withTimeout(fetchMapIndex(), 1500, []).then((maps) => {
  const size = maps.find((m) => m.name === mapName)?.size;
  if (size && bigForDevice(size)) loading.notice(BIG_MAP_NOTICE);
});
// Map detail (the server's zones for this build) doesn't wait for the map: asked now, used in "Preparing run".
const mapDetail = api.available() ? api.mapDetail(mapName, style).catch(() => null) : null;
// (It brings the medal times of the style you start in; one picked later reads its own.)
onStyleChange((id) => readMedals(mapName, id));

let core: Core;
/** The map's BSP: its bytes for the load, then a Blob for the page's later readers (content/map-file.ts). */
let mapFile: MapFile | undefined;
/** sha256 of the BSP, hashed once: the content manifest, texture packs and the run's map build all use it. */
let mapSha256 = "";
let wasmBytes: Uint8Array<ArrayBuffer>;
let content: ReturnType<typeof contentLoading> | null = null;
/** Prop models whose collision didn't download: the load stops there, unless the player chose to go on unranked. */
let propsLost = 0;
let worldPrograms: Promise<void> = Promise.resolve();
/** The world's objects as its programs were warmed (the scene's warm-up skips them; anything added later it doesn't). */
const worldWarmed = new Set<THREE.Object3D>();
let sharedPlayerPrograms: Promise<void> | null = null;
/** The map's hosted content, fetched from the index's sha while the BSP downloads (used only if the BSP has that sha). */
let contentEarly: ContentPrefetch | null = null;
try {
  let lastPaint = 0;
  const cached = attract?.takeBsp(mapName);
  const bsp = cached ?? await downloadMap(
    mapName,
    (got, total) => {
      const now = performance.now();
      if (now - lastPaint < 50) return;
      lastPaint = now;
      void loading.stage("Downloading map", total ? (got / total) * 0.7 : null, total ? `${fmtBytes(got)} / ${fmtBytes(total)}` : fmtBytes(got));
    },
    (attempt, why) => void loading.stage("Downloading map", null, /resuming/.test(why) ? `${why}…` : `${why}: retrying (${attempt}/4)…`),
    mapName === replayMap ? replayBuild : null,
    (sha) => (startKeeping(mapName, sha), (contentEarly = prefetchMapContent(sha, playingWithoutTextures()))),
  );
  if (cached && TOUCH_PLAY) startKeeping(mapName, await sha256Hex(bsp as Uint8Array<ArrayBuffer>), bsp);
  mapFile = new MapFile(bsp);
  await loading.stage("Starting engine", 0.72, fmtBytes(bsp.length));
  const bspSha = sha256Hex(bsp as Uint8Array<ArrayBuffer>);
  wasmBytes = await wasmBytesP;
  core = await Core.create(wasmBytes);
  await loading.stage("Parsing BSP", 0.76);
  await afterPaint();
  core.loadMap(bsp);
  core.setSettings(styleSettings(style));
  await loading.stage("Building world", 0.82, "textures, lightmaps, geometry");
  await afterPaint();
  content = contentLoading(loading, 0.82, 0.92);
  mapSha256 = await bspSha;
  world = await buildWorld(core, renderer, { bsp, mapSha256, content: { ...content.options, early: contentEarly } });
  await dressing?.then((d) => d?.body);
  propsLost = mapContentStatus()?.collisionLost ?? 0;
  if (propsLost && !playingWithoutCollision())
    throw Object.assign(new Error(`${propsLost} prop model${propsLost === 1 ? "" : "s"} without collision`), { download: "collision" });
  setMapVolumes(volumesOf(bsp)); // water + ladders for the bunnies' swim / climb (player/map-volumes.ts)
  content.done();
  attract?.stop();
  attract = null;
  resize();
  world.setPotato(prefs.get().graphics.potato);
  world.setFlashlight(prefs.get().graphics.flashlight);
  world.setFullbright(mapLook(prefs.get(), lookMap).fullbright);
  world.setFog(prefs.get().graphics.mapFog);
  world.setPropLighting(prefs.get().graphics.propLighting);
  world.setDetails(prefs.get().graphics.mapDetails);
  world.setPrecipitation(PRECIPITATION_DENSITY[prefs.get().graphics.precipitation]);
  world.setFrost(prefs.get().graphics.frost);
  world.setModelLighting(prefs.get().graphics.modelLighting);
  applyAnisotropy(world.root, prefs.get().graphics.anisotropy);
  scene.add(world.root);
  // Every program the map draws with, culled parts included, for the screen and the look's render targets (water
  // captures, the HDR scene target): started now, compiling in parallel while the run is set up (awaited before Ready).
  world.root.traverse((o) => void worldWarmed.add(o));
  worldPrograms = warmPrograms(renderer, world.root, camera, scene).catch(() => {});
  // (Not a phone that compiles off the page: its programs come one by one, what its own run shows first.)
  const parallel = renderer.extensions.has("KHR_parallel_shader_compile");
  if (params.get("server") && !(parallel && touch)) {
    sharedPlayerPrograms = import("./player/bunny/prewarm-shared")
      .then(pre => pre.prewarmSharedPlayers(renderer, scene))
      .catch(e => console.warn("shared player warm-up:", e));
    if (parallel) sharedPlayerPrograms = Promise.race([sharedPlayerPrograms, new Promise<void>((r) => setTimeout(r, 5000))]);
  }
} catch (e) {
  console.error(e);
  content?.done();
  attract?.stop();
  resize();
  // A map that isn't there gets the way back to the maps (Retry can't help); a download that broke off gets Retry.
  const why = (e as { download?: string })?.download;
  const cause = String((e as Error)?.message ?? e);
  if (firstPlay) {
    firstPlay.outcome = why === "missing" ? "missing" : why === "network" || why === "collision" ? "network" : "build";
    firstPlay.send();
  }
  if (why === "missing") showError("That map didn't load", "It isn't on the server.", [], { cause, back: "maps" });
  else if (why === "network") showError("That map didn't load", "The download stopped. Check your connection and try again.", loadErrorActions(false), { cause });
  else if (why === "collision") showError("Part of this map didn't load", "Some of its objects would let you fall through them, so runs wouldn't count. Check your connection and try again.", collisionLostActions(), { cause });
  else showError("That map didn't load", "Something went wrong while building it.", loadErrorActions(!!mapFile), { cause });
  throw e;
}
const w = world!;
recordMapPlayed(mapName);
// Footstep surfaces + water from the render mesh (audio only).
buildSurfaces(core);
// Knife / bullet hit surfaces (any orientation; built when idle) and the hit effects (marks, puffs, tracers).
scheduleImpactSurfaces(core);
const hitEffects = new HitEffects();
scene.add(hitEffects.root);
const playerAudio = new PlayerAudio();
// What the map itself plays. Reads files in the background; a map without an allow list gets nothing here.
const mapSounds = startMapSounds(core, mapFile!.bytes);
if (import.meta.env.DEV) Object.assign(window, { __mapSounds: mapSounds });

const eyeTrace: TraceFn = (a, b, r) => traceRay(core, a, b, r);
let prev: PlayerState = core.state();
let curr: PlayerState = prev;

/** The view the core sets: a spawn / restart (YAW_SET_SPAWN) or a teleport's angles (YAW_SET_TELEPORT); v8 counted yaw. */
function applyTeleportAngles(s: PlayerState, kind = YAW_SET_SPAWN) {
  if (kind === YAW_SET_TELEPORT) input.rebasePhysicsView(s.teleportAngles[1],s.teleportAngles[0],kind);
  else input.restartSamplerView(s.teleportAngles[1],s.teleportAngles[0],kind);
}
applyTeleportAngles(curr);
// Dev hook for automated visual checks (pointer lock can't engage in automation).
if (import.meta.env.DEV) Object.assign(window, { bunnyhop: { input, core, camera, scene, renderer, graphicsPipeline, world: w, gpuQueue } });
// Dev hook: voice chat's surfaces without a room (voice/mock.ts).
if (import.meta.env.DEV)
  Object.assign(window, {
    __voicemock: {
      show: (s: unknown) => import("./voice/mock").then((m) => m.mockVoice(s as never)),
      board: (on: boolean) => import("./voice/mock").then((m) => m.mockBoard(on)),
      tags: (specs: unknown) => import("./voice/mock").then((m) => m.mockTags(specs as never)),
    },
  });

/** R / B / M / style switches: reset onto `track` (default: current) at its start-zone restart point. */
function restart(track?: number, at?: RestartPoint | null, canonical = false) {
  setFreecam(false); // R / B / M, a style switch, spectating: back in your eyes, keys released
  input.setJumpToggle(false); // Hold jump (toggle) ends with the attempt (style and map changes restart too)
  touch?.restarted();
  liveCapture.stop(); // a core/world reset ends this independently reproducible segment
  if (liveCapture.status.stopping) liveCapture.fail("Restart during command application requires a new capture");
  const view = run!.resetCore(track, at ?? null, canonical);
  firstPlay?.restarted();
  if (input.locked) stuckHint?.restarted(); // (not the reset while the map loads)
  // Knife pool swap "restart": the next knife comes up with the new attempt.
  advanceKnifePool("restart");
  playerAudio.reset();
  prev = curr = core.state();
  input.restartSamplerView(curr.teleportAngles[1],view?.pitch ?? curr.teleportAngles[0],YAW_SET_SPAWN);
  // A new attempt is a practice run only if it starts in third person (or practice mode is on: session.ts).
  run!.practice = thirdPerson.active;
  practice?.onRestart();
  tasTools?.restarted();
  thirdPerson.snap();
  eyeFeel.reset();
  stairs.reset();
  viewmodel?.draw();
  weapons?.reset(curr);
  guns?.reset(weaponReport(core));
  // A restart keeps the guns you gave yourself (!usp, !glock): asked for again in the next commands (weapon-commands.ts).
  weaponsAfterRestart();
}
// Live third person (CS:S `thirdperson`): camera only, never changes the commands fed to the sim.
const thirdPerson = new ThirdPerson(scene, core);
const playerShadow = new PlayerShadowProxy(scene, thirdPerson.shadowRoot);
// Freecam (freecam.ts; !freecam, the unbound freecam bind): the camera flies, the body gets neutral input and the run
// keeps counting. Not in the tutorial, the zone editor, the replay viewer or the input experiment.
const freecam = new Freecam();
const freecamContext = () => ({ tutorial: !!tutorial, editor: !!session.editor?.active, viewer: !!viewer?.active, experiment: inputExperiment });
function setFreecam(on: boolean): void {
  if (on === freecam.active) return;
  if (on) {
    const why = freecamUnavailable(freecamContext());
    if (why) return void session.hud.toast(why, 2500);
    freecam.begin(input, camera);
  } else freecam.end();
  thirdPerson.setBody(on);
  document.body.classList.toggle("freecam", on);
  if (!on) session.freecam = null;
}
/** !freecam or the bind: your own freecam, or the free look while spectating in a room. */
function toggleFreecam(): void {
  if (mp?.isSpectating) return mp.freeLook();
  setFreecam(!freecam.active);
}
if (import.meta.env.DEV) Object.assign(window, { __freecam: { toggle: () => toggleFreecam(), state: () => ({ active: freecam.active, speed: freecam.speed, pos: [...freecam.cam.pos] }) } });
/** The HUD line while it's on: speed and the way back (the bind's key, else the command). */
function freecamLine(): string {
  const code = prefs.get().binds.freecam?.[0];
  return `Freecam · ${freecam.speed} u/s · ${code ? keyLabel(code) : "!freecam"} to go back`;
}
// First-person viewmodel (viewmodel/): bunny hands + carrot blade, CS:S knife style. Cosmetic only: mouse swings are
// non-movement binds (input.ts gives movement binds priority) and never reach the commands fed to the sim.
let viewmodel: Viewmodel | null = null;
// Weapons (viewmodel/weapons.ts): the simulated knife's swings and the map-given guns, presentation only.
let weapons: WeaponPresenter | null = null;
// Gun models (viewmodel/guns/): the map-given guns' viewmodel, sounds, impacts and the bunny's gun, from the core's
// weapon reports (research/WEAPONS.md). Presentation only.
let guns: GunPresenter | null = null;
// Optional in-eye camera feel (Settings -> Viewmodel: hard landing settle, speed FOV; both off by default; render only).
const eyeFeel = new EyeFeel();
// cl_smoothstairs (Settings -> Viewmodel; viewer/stair-smooth.ts): the eye glides over steps instead of jumping a step per
// tick, as in CS:S. Render only: fed each tick's state after the step, read when the camera is placed.
const stairs = new StairCamera();
// Practice mode (practice-mode/): noclip, checkpoints, +left / +right. Solo and in rooms, not on the tutorial.
let practice: Practice | null = null;
// The TAS style's clock (tas/tools.ts): pause, step, rewind, speed. It does nothing in any other style.
let tasTools: TasTools | null = null;
/** The zone editor (Z) is a dev tool: the dev server, or ?debug=1 / the debug opt-in. Players have no key for it. */
const zoneEditorAllowed = import.meta.env.DEV || debugHookOptIn();

// Timer, zones, replays, PB ghost, HUD, zone editor and replay watching (see session.ts).
await loading.stage("Preparing run", 0.94, "zones, PB ghost");
await afterPaint();
let mapLoaded!: () => void;
await dressing?.then((d) => d?.hands);
run = await RunSession.create({
  core, scene, canvas, input, map: mapName, bsp: mapFile!, mapSha256, mapDetail, wasmBytes, style, renderer,
  physicsStart: new Promise<void>((done) => (mapLoaded = done)),
  mainTrackOnly: !!gauntletStart,
  zoneWarning: (await withTimeout(fetchMapIndex(), 1500, [])).find((m) => m.name === mapName)?.zoneWarning ?? null,
  practiceSpawns: !practiceUnavailable({ inRoom: !!params.get("server"), tutorial: mapName === TUTORIAL_MAP, gauntlet: !!gauntletStart }),
  propsMissing: propsLost > 0,
  onResync: () => { prev = curr = core.state(); stairs.reset(); input.resetSampler(performance.now(), "session-resync"); },
  restart,
  tick,
});
const session = run;
session.applySensitivity(); // (settings may have changed while it was made: the style's own goes back in)
// Everything that parses the map during its load has it now: from here on only a Blob of it is kept (content/map-file.ts).
mapFile!.release();
// The renderer's per-map choices (lighting profiles, the Ambience showcase) from the first frame, not after the ready screen.
graphicsPipeline.setMap(mapName, session.mapSha256);
// Leave guard: a timed attempt counts as in progress (play-lock.ts; it also guards whenever you're playing).
setPlayAttempt(() => session.timer.status === "running");
setUpdateBusy(() => session.timer.status === "running");
viewmodel = new Viewmodel();
const vm = viewmodel;
// Knife pool (player/cosmetics.ts): every knife it swaps to is built and compiled ahead in idle time (first person in
// the prebuild worker, your bunny too), so a swap on restart never stalls a frame. Again whenever the pool changes.
{
  let warmed = "";
  const warmPool = () => {
    const picks = poolPicks();
    const key = picks.map((l) => `${l.knife}|${l.finish}|${l.glove}`).join(",");
    if (key === warmed) return;
    warmed = key;
    const go = () => {
      if (!picks.length) return;
      void vm.warmLoadouts(picks, renderer, vm.camera, vm.scene);
      void import("./player/bunny/prebuild").then((pre) => picks.forEach((l) => void pre.prebuildBunny(getOutfit(), l)));
    };
    if ("requestIdleCallback" in window) requestIdleCallback(go, { timeout: 3000 });
    else setTimeout(go, 500);
  };
  warmPool();
  onHeldLoadout(warmPool);
}
// Dev hook (as `bunnyhop` above): the viewmodel, for in-game knife / finish captures (research/knife-finishes/).
if (import.meta.env.DEV) Object.assign((window as unknown as { bunnyhop: object }).bunnyhop, { vm });
vm.onAttack = (kind) => {
  session.recordCosmetic(kind); // replay cosmetic trailer (ghosts / replays show the swing)
  mp?.onAttack(kind); // other players see it
  thirdPerson.attack(kind);
};
// Inspect tricks (viewmodel/inspects/: tap F, re-press to chain, hold to loop): the replay's inspect trailer, rooms
// (sample flags) and the third-person model replay them. Signals are combo.ts SIG_START / SIG_NEXT (= INSPECT_START /
// INSPECT_NEXT); the held level is sent every sample and recorded as edges.
let inspectHeld = false;
vm.inspects.onSignal = (sig) => {
  session.recordInspect(sig);
  mp?.onInspect(sig);
  thirdPerson.inspect(sig);
};
if (import.meta.env.DEV) Object.assign(window, { __viewmodel: vm });
const gunView = (guns = new GunPresenter({ core, scene, onGun: (id) => thirdPerson.setGun(id), onSilencer: (on) => thirdPerson.setGunSilencer(on) }));
const arms = (weapons = new WeaponPresenter({
  core,
  vm,
  effects: hitEffects,
  physics: () => session.settings.physics,
  guns: gunView,
}));
if (import.meta.env.DEV) Object.assign(window, { __weapons: arms, __hitEffects: hitEffects, __guns: gunView });
restart(0);
// !showtriggers / !showclips (triggers/): drawn from the core's own trigger and clip data, after the session has set the
// map's physics version (which brushes block depends on it).
initTriggerOverlay(core, w.root);
// Landing spot (landing/): a read-only core query from the interpolated state below; never steps the core.
initLanding(w.root);
const landingPosition = [0, 0, 0];
const landingVelocity = [0, 0, 0];
practice = new Practice({
  map: mapName, core, session, input,
  inRoom: !!params.get("server"),
  tutorial: mapName === TUTORIAL_MAP,
  gauntlet: !!gauntletStart,
  restart: () => restart(),
  resync: (view, kind = YAW_SET_SPAWN) => {
    prev = curr = core.state();
    if (view) {
      input.setYaw(view.yaw, kind);
      input.pitch = view.pitch;
    }
    input.resetSampler(performance.now(), "practice-resync");
    thirdPerson.snap();
    stairs.reset();
    playerAudio.reset();
    arms.reset(curr);
    gunView.reset(weaponReport(core));
    tasTools?.loaded();
  },
  // Practice keys where practice doesn't work: the tutorial's own keys (X shows the demo); the dev zone editor's Z
  // while practice mode is off.
  fallthrough: (code) => !!tutorial?.onKey(code) || (zoneEditorAllowed && code === "KeyZ" && session.onKey(code)),
  menu: practiceMenuView(),
  // (The menu is drawn again right after a style pick, before a frame has run at the new style's speed.)
  timescaleMenu: () => timescaleBlocked(timescaleContext()) ? null : { get value() { return timescale.frame(timescaleContext()); }, set: (v) => void timescale.set(v, timescaleContext()) },
});
const practiceMode = practice;
if (import.meta.env.DEV) Object.assign(window, { __practice: practice });
const tas = tasTools = new TasTools({
  tick: (at, real) => {
    session.tickReal = real;
    tick(at);
    session.tickReal = undefined;
  },
  range: () => (practiceMode.noclipping ? null : session.tasRange()),
  rewind: (n) => session.tasRewind(n),
  rewound: () => {
    session.tasRewound();
    input.resetSampler(performance.now(), "tas-rewind");
    playerAudio.reset();
    arms.reset(curr);
    gunView.reset(weaponReport(core));
  },
  show: (a, b, view) => {
    prev = a;
    curr = b;
    stairs.reset();
    if (!view) return;
    input.setYaw(view.yaw, YAW_SET_TELEPORT);
    input.pitch = view.pitch;
  },
  held: (a) => input.actionHeld(a),
  others: (rate, ahead) => {
    if (!mp) return;
    session.tickReal = tickMs;
    const gun = weaponReport(core);
    const position = curr.position.map((x, i) => x + curr.velocity[i] * session.settings.tickInterval * ahead) as typeof curr.position;
    mp.afterTick({ ...curr, position }, { yaw: input.yaw, pitch: input.pitch, forwardmove: 0, sidemove: 0, buttons: 0 }, 0, gun ? gun.active : null, gun?.silencer ?? false, rate);
    session.tickReal = undefined;
  },
  finished: () => session.timer.status === "finished" && !!session.lastRun,
  watchLast: () => session.watchLast(),
  say: (line) => session.hud.toast(line, 2500, "tas"),
}, DEFAULT_SETTINGS.tickInterval * 1000);
if (import.meta.env.DEV) Object.assign(window, { __tas: tas });
// Gauntlet mode: the tag on this map's runs, the HUD line, pings, the next map's prefetch and the split flow.
if (gauntletStart) startGauntletMode(gauntletStart, session);
// The Daily Challenge: the day's line in the HUD on the day's map, and the day place under a counted run's result.
else if (mapName !== TUTORIAL_MAP && !viewerStart && !replayMap) startDailyMode({ session, map: mapName, entry: dailyParam, inRoom: !!params.get("server"), dailyRoom });
// A set played in order: the next map after a finish (queue-mode.ts).
startQueueMode({ session, map: mapName, arrived: queued, gauntlet: !!gauntletStart });
// The result's Enter: the next map (next-map-mode.ts).
if (mapName !== TUTORIAL_MAP && !viewerStart && !replayMap) startNextMapMode({ session, map: mapName, gauntlet: !!gauntletStart, bound: (code) => input.isBound(code) });
// On a phone the result has two buttons under the thumbs: Again and the next map (phone/finish.ts).
if (touch && !viewerStart && !replayMap) void import("./phone/finish").then((m) => m.startPhoneFinish({ session, map: mapName, restart: () => restart() }));
// Tutorial mode on the tutorial map: lessons, strafe guide, demos (tutorial/mode.ts, loaded on demand).
const tutorial = mapName === TUTORIAL_MAP ? await (await import("./tutorial/mode")).startTutorialMode({ session, core, input, scene, bsp: mapFile!, wasmBytes, renderer, camera, touch, restart }) : null;
if (import.meta.env.DEV && tutorial) Object.assign(window, { __tutorial: tutorial });
// The rest of the scene (your own bunny, zones, floor guns) joins the world's programs (warmed at build, so skipped
// here), so no part of the map, its water or its HDR target compiles a program inside a frame. A slow driver gets 10 s;
// the rest finishes in the background.
// Then the whole map is drawn once through the look's offscreen passes (water captures, HDR target), so the GPU's
// first draws into them happen here too, not when a part of the map is first seen; Ready waits for the GPU to finish.
await loading.stage("Compiling shaders", 0.97);
// The menu's boards and the room scoreboard show flags: their stylesheet loads now that the map is downloaded.
void loadFlags();
try {
  graphicsPipeline.compilePasses(scene);
} catch (e) {
  console.warn("compile passes:", e);
}
// Hop effects: the scene's layer is made, compiled and drawn once off screen here, not in the frame of the first hop
// effect anyone does (1–5 s stalls on Windows from v0.0.42). Only when one can show: Settings → Hop effects, or your
// own equipped effect (third person). Turned on later, it warms then (below, after Ready).
const hopWarmSteps: HopWarmSteps = {
  warm: (mesh) => warmPrograms(renderer, mesh, camera, scene),
  draw: (mesh) => drawHiddenPrograms(renderer, mesh, camera, scene, true),
};
const hopWanted = () => !lightModels.on && hopLayerWanted(prefs.get().showHopFx, hopFxOf(getHeldLoadout().hop));
const hopWarmStart = performance.now();
const hopWarm = prewarmHopLayer(scene, hopWanted(), hopWarmSteps)
  ?.then(() => console.info(`hop layer ready in ${Math.round(performance.now() - hopWarmStart)} ms`))
  .catch((e) => console.warn("hop layer warm-up:", e));
// (Its own warm-up compiles it: the scene's below leaves it out.)
const hopLayerMesh = hopLayerOf(scene)?.mesh;
if (hopLayerMesh) worldWarmed.add(hopLayerMesh);
// Phones compile one program after the other, slowly: what every run shows comes first (your hands, a ghost), your own
// body in third person only once it is on (it is left out of its first frames then), and Ready waits longer, as a program
// that isn't done by then is a hole in the picture.
const phoneWarm: Promise<unknown>[] = [];
if (touch) {
  if (!thirdPerson.active) thirdPerson.shadowRoot.traverse((o) => void worldWarmed.add(o));
  phoneWarm.push(warmPrograms(renderer, vm.scene, vm.camera, vm.scene).catch(() => {}));
  if (prefs.get().showGhost) phoneWarm.push(session.ghosts.keepPrograms().catch(() => {}));
}
await Promise.race([
  // (The gun viewmodel is its own scene, drawn over this one: warmed here on a map with floor guns. So is the knife
  // viewmodel, every map: its program linked in the first frame after Ready. And the tutorial's demo ghosts, and in a
  // room Wireframe's lines on other players.)
  Promise.all([worldPrograms, ...phoneWarm, warmPrograms(renderer, scene, camera, scene, true, worldWarmed).catch(() => {}), gunView.warm(renderer).catch(() => {}), touch ? null : warmPrograms(renderer, vm.scene, vm.camera, vm.scene).catch(() => {}), hopWarm, tutorial?.prepared, params.get("server") ? warmPlayerLines(renderer, camera, scene).catch(() => {}) : null])
    .then(() => graphicsPipeline.warmDraw(scene, camera))
    .catch((e) => console.warn("warm draw:", e)),
  new Promise((r) => setTimeout(r, touch ? 30_000 : 10_000)),
]);
if (sharedPlayerPrograms) await sharedPlayerPrograms;
await loading.stage("Ready", 1);
mapLoaded();
if (TOUCH_PLAY && !playingWithoutTextures() && !propsLost) void mapKept();
// The stall log's times count from here (stall-log.ts).
stalls.origin = performance.now();
// Hop effects turned on (or one equipped) mid-map: the layer warms then, in the background.
const warmHopsLate = () => {
  if (hopWanted()) void prewarmHopLayer(scene, true, hopWarmSteps)?.catch((e) => console.warn("hop layer warm-up:", e));
};
prefs.watch(warmHopsLate);
lightModels.watch(() => hopLayerOf(scene)?.mesh.removeFromParent());
onHeldLoadout(warmHopsLate);
/** Runs started on a phone after which it stops saying how to play, finished or not. */
const PHONE_LINE_RUNS = 2;
// A new player's first look (until their first finish on a real map, and always in the tutorial): the world and one
// "Click to start" line, not the pause menu with its empty leaderboard. Esc opens the menu. Returning players get the
// menu as before (style, board and replays before a run). Not in rooms or when opening a replay; not on phones.
const firstLook =
  (mapName === TUTORIAL_MAP || (!hasFinishedAMap() && !(touch && mapTime.attempts() >= PHONE_LINE_RUNS))) && !params.get("server") && !viewerStart && (!!touch || !matchMedia("(pointer: coarse)").matches);
// Arriving: the camera swoops down into first person as the loading screen lifts (arrival.ts; camera only, before the
// run). Not into a replay or a room (their own cameras: spectating, races), not with reduced motion or potato mode.
const arrival = new Arrival();
/** Frames drawn since the map loaded: the loading screen lifts off after the first few (heavy maps draw slowly at first). */
let arriveFrames = 0;
function drawn(now: number): void {
  if (arriveFrames < 0 || ++arriveFrames < 3) return;
  arriveFrames = -1;
  arrival.go(now);
  revealGame();
}
if (!viewerStart && !params.get("server") && !matchMedia("(prefers-reduced-motion: reduce)").matches && !prefs.get().graphics.potato && !document.body.classList.contains("potato"))
  arrival.start(core, [curr.position[0], curr.position[1], curr.position[2] + curr.viewOffsetZ], input.yaw);
if (firstPlay) {
  firstPlay.loadMs = performance.now() - loadStart;
  firstPlay.setZones(session.zones?.zones ?? []);
}
await showReady({ menu: !firstLook });
// A map picked with a tap in the phone menus starts as it shows: the tap was the "play" (phone/start.ts). A first look
// keeps its "Tap to start" line.
// A room does too, on joining it and on each map it changes to: it has nothing to read first, and no key to press.
if (touch && !viewerStart && (params.get("server") || (!firstLook && takeStart(mapName)))) void resumePlay();
// (A Daily link opened as a plain one, phone/no-daily.ts: said once, here or on the front screen, whichever shows first.)
const noDaily = touch ? takeDailyNote() : null;
if (noDaily) session.hud.toast(noDaily, 6000, "no-daily");
// Checkpoints kept from the last visit came back (practice-mode/cp-store.ts): said once, now that the game shows (a
// page opened on a replay says it on the first checkpoint key instead).
if (!viewerStart) practiceMode.announceKept();
// Before their first finish, what the map wants. Holding jump from a standstill hops before the ground speeds you up,
// and W alone can't go past 30 u/s in the air: the first thing a newcomer does, so the line says to run first.
if (firstLook) showStartPrompt(mapName === TUTORIAL_MAP ? undefined : styleDef(session.runStyle)?.autohop ? touch ? "Swipe side to side to go faster." : "Get to the end zone. Run first, then hold jump to keep hopping." : "Get to the end zone.");

// Replay viewer: its own physics-only sim instance; the live run below is paused, never stepped or restored by it.
viewer = new ReplayViewer({
  renderer, graphicsPipeline, scene, camera, world: w, map: mapName, bsp: mapFile!, wasmBytes, mapSha256: session.mapSha256,
  style: () => session.selectedStyle,
  resize,
  practiceFrom: (replay, tick) => practice?.fromReplay(replay, tick) ?? "Practice isn't available here.",
  onWorldUpdate: (sim, origins) => triggerOverlayFrame(origins, sim, uiHidden()),
  onPlayerFrame: (sim, s) =>
    landingFrame({ core: sim, position: s.pos, velocity: s.vel, crouched: s.crouched, grounded: s.grounded, suppressed: uiHidden(), practicing: false, replay: true, camera, viewHeight: viewHeight(), now: performance.now() }),
  onOpen: () => {
    setFreecam(false);
    hideLanding();
    stopMenuWork();
    paintVisible(false);
    measureVisible(false);
    setSocialWatching(mapName);
    playerShadow.setEnabled(false);
    input.resetSampler(performance.now(), "viewer-open");
    hitEffects.clear();
    gunView.impacts.clear();
    gunView.floor.root.visible = false; // the viewer shows the replay's own floor guns
    session.ghosts.setHidden(true);
    thirdPerson.setHidden(true);
  },
  onClose: () => {
    hideLanding();
    paintVisible(true);
    setSocialWatching(false);
    input.resetSampler(performance.now(), "viewer-close");
    gunView.floor.root.visible = true;
    session.ghosts.setHidden(false);
    thirdPerson.setHidden(false);
    resize();
    void showReady();
  },
});
const replayViewer = viewer;
inputDebug.setFrameSource(() => (replayViewer.active ? replayViewer.frameStats : null));
if (import.meta.env.DEV || inputDebugParam) Object.assign(window, { __viewerFrames: () => replayViewer.frameSummary() });
onViewerRequest((r) => void replayViewer.open(r));
Object.assign(window, { openReplayViewer });
if (import.meta.env.DEV) Object.assign(window, { __viewer: replayViewer });
if (viewerStart) void replayViewer.open(viewerStart);

// Multiplayer (?server=<id>): the room relays everyone's locally simulated movement (net/mp.ts, loaded on demand).
// Solo play never loads it; the hooks below are all no-ops when mp is null.
const serverId = params.get("server");
// The game behind the chat commands (chat-game.ts): your keys for !help, practice mode, styles, !wr / !pb.
const game = chatGame({ map: mapName, session, practice: practiceMode, freecam: () => toggleFreecam(), guardAsks: (a) => guardAsks(a) });
// ?spectate=<player id> (the friends list's Spectate, social/spectate.ts): watch them on arrival. Read once and dropped
// from the address, so a reload or Leave server doesn't carry it.
const spectateId = serverId ? params.get("spectate") : null;
if (params.has("spectate")) {
  const url = appLocation();
  url.searchParams.delete("spectate");
  history.replaceState(history.state, "", url.pathname + url.search + url.hash);
}
// Phones: the chat with its commands, the players, spectating and the microphone, by touch (phone/chat/index.ts).
const phoneChat = touch && !tutorial ? await import("./phone/chat") : null;
if (serverId) mp = (await import("./net/mp")).startMultiplayer({ serverId, map: mapName, scene, core, input, session, restart, impacts: gunView.impacts, game, renderer, spectate: spectateId, spectateGuard: () => (guardAsks("spectate") ? guardRun().runSeconds : null) });
// Chat in solo play (solo-chat.ts): the chat key (Y) types the same commands as in rooms (!r, !setstart, !help; chat-commands.ts).
// Not on the tutorial map, whose lessons own the restart keys.
const soloChat = mp || tutorial ? null : new SoloChat({ input, session, restart: (t) => restart(t), enabled: () => !replayViewer.active, game });
if (touch && phoneChat) {
  if (mp) phoneChat.startPhoneChat({ touch, input, chat: mp.chat, where: "room", open: () => mp!.onAction("chat"), room: mp.phone });
  else if (soloChat) phoneChat.startPhoneChat({ touch, input, chat: soloChat.chat, where: "solo", open: () => soloChat.open(), room: null });
}
session.multiplayer = mp !== null;
// Copy start on this map's leaderboard rows (copy-start-request.ts): the answer is a toast over the menu, like Race's.
if (!tutorial)
  setCopyStartHandler({
    map: mapName,
    copy: (runId, who) => {
      const say = (text: string) => session.hud.toast(text, 3000, "start-point");
      if (mp?.isSpectating) return say("You're spectating. !r to play.");
      void copyRunStart(runId, who, (replay, name) => session.copyStartPoint(replay, name), say);
    },
  });
// The console in this map: it pauses like a menu and goes back in when closed; chat commands and bound actions run
// here (console/view.ts). Settings it changes go through prefs like the Settings page.
// (The input check and the benchmark refuse to open over live play: live-play.ts.)
setLivePlay(() => input.locked && !replayViewer.active);
setConsoleHooks({
  // `retry`: the page again (a room's URL rejoins it). Deliberate: no "Leave site?" prompt.
  retry: () => (allowLeave(), location.reload(), true),
  playing: () => input.locked && !replayViewer.active,
  pause: () => void (input.pointerLocked && document.exitPointerLock()),
  resume: () => void (!replayViewer.active && resumePlay()),
  chat: (line, reply) => {
    if (mp) mp.consoleLine(line, reply);
    else if (soloChat) soloChat.consoleLine(line, reply);
    else reply("No chat commands on this map.");
    return true;
  },
  action: (a) => (input.onAction?.(a, "console"), true),
  notice: (t) => whisper(t),
});
// Run benchmark from this map: what going to the main menu for it would end (bench/view.ts asks first).
setBenchLeave(() => ({ room: !!mp, run: attemptInProgress() }));
// A command bind's once-commands (`say gg`, `slot1`, `toggle cl_showpos 0 1`; console/bind-run.ts) run in the console.
input.onCommand = (c) => runBoundCommand(c);
const desktopClient = nativeClient();
// Desktop client (client-bridge.ts). With its "Uncap the whole browser" on, rAF is unthrottled, so it waits on the GPU
// like the uncapped loop (frame-loop.ts gateRaf).
let browserUncapped = false;
watchClientSettings((s) => {
  browserUncapped = s.browserUncapped === true;
});
// A run's stats card shows its frame cap (session.ts runPlay): the limit, and whether frames waited for the display.
session.frameCap = () => {
  const g = prefs.get().graphics;
  return { limit: g.fpsLimit, vsync: !(g.uncapped || browserUncapped) };
};
session.uncappedFrames = () => frameLoop.uncappedActive;
// The run's diagnostics carry the graphics it was played with (staff: slow frames by setting; canvasSamples above).
session.graphics = () => {
  const g = prefs.get().graphics;
  // hdrMsaa: the HDR scene target's samples, where an HDR map's antialiasing cost is (none without canvas antialiasing).
  return { look: g.preset, quality: graphicsPreset(g) ?? "custom", msaa: canvasSamples, hdrMsaa: canvasSamples ? g.hdrMsaa : 0, pixelRatio: Math.round(renderPixelRatio * 100) / 100, water: g.waterReflections };
};
// F10 → Benchmark: frame times over 30 s of play (benchmark.ts).
const benchmark = desktopClient?.onBenchmark
  ? new FrameBenchmark({
      say: (text) => session.hud.toast(text, 3500),
      done: (result) => desktopClient.benchmarkResult?.(result),
      describe: () => {
        const g = prefs.get().graphics;
        const c = renderer.domElement;
        return {
          map: mapName,
          graphics: { potato: g.potato, resolutionScale: g.resolutionScale, antialias: g.antialias, uncapped: g.uncapped, lowLatency: g.lowLatency, fpsLimit: g.fpsLimit, browserUncapped, width: c.width, height: c.height },
        };
      },
    })
  : null;
if (benchmark) desktopClient!.onBenchmark!((r) => benchmark.start(r.seconds));
// The room for Discord Join, read twice a second (the summary builds strings).
let presenceRoom: ClientRoom | null = null;
let presenceRoomAt = -1e9;
// Time played (playtime.ts): while the game runs (pointer locked: not in a menu or paused) and you're not watching a
// replay or spectating. Practice, the tutorial and rooms count.
// The same seconds are this map's time played on this device (map-time.ts).
startPlaytime(() => input.locked && !replayViewer.active && !(mp?.isSpectating ?? false), (s) => mapName !== TUTORIAL_MAP && mapTime.played(mapName, s));
// Weapon commands (weapon-commands.ts): !usp / !glock / !knife / !gun / !guns in chat, their binds below.
initWeaponCommands({ input: experimentWeapons.input, session, canGive: () => !replayViewer.active && !(mp?.isSpectating ?? false) && !practiceMode.noclipping && !session.flightOn && !session.flying && !freecam.active });
registerWeaponChatCommands();
// This map's Brightness / Fullbright (look-menu.ts, map-look.ts): !bright, !fb.
initLookMenu(input);
registerLookCommands();
initPaint(w.root, camera, () => !replayViewer.active && !(mp?.isSpectating ?? false), w.skyFaces, session.mapSha256 ? { map: mapName, sha: session.mapSha256 } : null);
initMeasure(w.root, scene, camera, () => !replayViewer.active && !(mp?.isSpectating ?? false), w.skyFaces, () => session.settings.gravity);

// This facility exists ONLY on a loopback Vite dev server. No production query/storage enablement.
if (localInputExperimentAllowed(import.meta.env.DEV, location.hostname)) {
  const badge = experimentBadge = document.createElement("div");
  badge.style.cssText = "position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:99999;background:#39180b;color:#fff;padding:8px;font:13px monospace;pointer-events:none";
  badge.hidden = true;
  document.body.append(badge);
  const context = () => ({ multiplayer: !!mp, tutorial: !!tutorial, practice: session.practicing || practiceMode.noclipping, editor: !!session.editor?.active, queue: !!readQueue(), gauntlet: !!gauntletStart || !!session.modeLock, nullBinds: prefs.get().nullBinds, wRelease: prefs.get().wRelease, thirdPerson: thirdPerson.active, debug: session.debug, autoRestart: prefs.get().autoRestart.when !== "off", tickInterval: session.settings.tickInterval });
  const enable = (source: SamplerSource = experimentSource) => {
    const rejected = experimentRejection(context());
    if (rejected) throw new Error(rejected);
    if (inputExperiment) throw new Error("Input experiment already enabled");
    input.enableSampler({ source, origin: performance.now(), holdbackMs: experimentHoldback() });
    experimentSource = source;
    session.markExperimentalInput();
    inputExperiment = true; experimentFailure = false;
    badge.hidden = false;
    badge.textContent = "EXPERIMENTAL INPUT · PERMANENTLY UNRANKED · local diagnostics only";
    restart(); // never mix a partially ranked attempt with the experiment
  };
  Object.assign(window, { __inputExperiment: {
    enable,
    disable: () => {
      liveCapture.stop(); input.disableSampler(); inputExperiment = false; experimentFailure = false;
      badge.textContent = "INPUT EXPERIMENT OFF · SESSION STILL UNRANKED · reload to rank";
      restart();
    },
    startLiveCapture: async () => {
      if (!inputExperiment || experimentFailure) throw new Error("Enable a healthy local experiment first");
      const rejected = experimentRejection(context());
      if (rejected) throw new Error(rejected);
      // Hash before the synchronous restart/attach/enable section; no uncaptured simulation after restart.
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", wasmBytes)), b => b.toString(16).padStart(2, "0")).join("");
      if (!inputExperiment || experimentFailure || experimentRejection(context())) throw new Error("Experiment context changed");
      liveCapture.stop(); input.disableSampler(); restart();
      liveCapture.start(input, { explicitRestart:true, wasmSha256:hash, initial:core.state(), header:{
        map:mapName, mapSha256:session.mapSha256, settings:session.settings, style:session.runStyle,
        prespeedCap:session.timer.options.prespeedCap, timerRules:session.timer.rules,
        startTick:0, endTick:0, track:session.timer.track, spawn:restartPoint(core),
        zones:session.zones?.zones ?? [], clientBuild:session.clientBuild, player:"local-unranked", recordedAt:Date.now(),
      } }, () => core.state());
      input.enableSampler({ source:experimentSource, origin:performance.now(), holdbackMs:experimentHoldback() });
      return liveCapture.status;
    },
    stopLiveCapture: () => liveCapture.stop(),
    discardLiveCapture: () => liveCapture.clear(),
    exportLiveCapture: () => {
      const blob = new Blob([liveCapture.export()], { type:"application/json" });
      const url = URL.createObjectURL(blob), a = document.createElement("a");
      a.href = url; a.download = "input-live-evidence.json"; a.click(); URL.revokeObjectURL(url);
    },
    startCapture: () => {
      if (!inputExperiment) throw new Error("Enable the experiment first");
      input.resetSampler(performance.now(), "capture-start");
      experimentCapture.start({ map: mapName, mapSha256: session.mapSha256, clientBuild: session.clientBuild,
        settings: session.settings, source: experimentSource, mouse: { ...input.settings },
        filterEnabled: input.filter.enabled, state: core.state(), track: session.timer.track, style: session.runStyle,
        view: { yaw: input.yaw, pitch: input.pitch } });
    },
    stopCapture: () => experimentCapture.stop(),
    status: () => ({ enabled: inputExperiment, failed: experimentFailure, permanentlyUnranked: session.experimentalInput, capture: experimentCapture.state, liveCapture:liveCapture.status, sampler: input.samplerState }),
    export: () => {
      const blob = new Blob([experimentCapture.export()], { type: "application/json" });
      const url = URL.createObjectURL(blob), a = document.createElement("a");
      a.href = url; a.download = "input-experiment.json"; a.click(); URL.revokeObjectURL(url);
    },
  } });
}


// Feedback form (feedback/): what "Attach game info" says about the live run. Read only when a report is sent.
const r1 = (n: number) => Math.round(n * 10) / 10;
setGameInfo(() => {
  const t = session.timer;
  const v = curr.velocity;
  return {
    inGame: true,
    map: mapName,
    mapSha256: session.mapSha256,
    clientBuild: session.clientBuild,
    style: session.runStyle,
    track: t.track,
    timer: { status: t.status, ticks: t.ticks(), inStart: t.inStart },
    position: curr.position.map(r1),
    velocity: v.map(r1),
    speed: Math.round(Math.hypot(v[0], v[1])),
    grounded: curr.grounded,
    crouched: curr.crouched,
    view: [r1(input.pitch), r1(input.yaw)],
    tick: curr.tick,
    practice: session.unranked,
    thirdPerson: thirdPerson.active,
    watchingReplay: replayViewer.active,
    spectating: mp?.isSpectating ?? false,
    input: inputSummary(input), // mouse / frame-time stats (input-debug.ts): flicks and freezes come with numbers
    // Frames over 250 ms on this page and what had just happened (stall-log.ts).
    stalls: stalls.summary() ?? undefined,
    // The replay viewer's frame times this visit (viewer.ts frameSummary), once a replay has shown (else left out).
    replayFrames: replayViewer.frameSummary() ?? undefined,
  };
});

/**
 * Hold jump (toggle): on, every command holds jump until it's pressed again (input.ts setJumpToggle). Not in freecam
 * (the body gets no input), and not where holding jump does nothing: styles without autohop jump once per press.
 */
function toggleJumpHold(): void {
  if (input.jumpToggled) return input.setJumpToggle(false);
  const why = jumpHoldRefusal({ freecam: freecam.active, autohop: session.settings.autohop, styleName: styleLabel(session.runStyle) });
  if (why) return session.hud.toast(why, 3000);
  input.setJumpToggle(true);
}
input.onJumpToggle = (on) => session.hud.setJumpHeld(on);
// Key sounds (audio/keysounds.ts): from the keydown itself. Not while the keys don't move you (spectating, a replay,
// freecam); the replay viewer and spectating play the watched player's own presses instead.
input.onMovePress = (bits) => {
  if (replayViewer.active || mp?.isSpectating || freecam.active) return;
  keySounds.press(bits, session.timer.options.strafeKeys ?? "ad");
};
/** Bound actions that do nothing while freecam is on (main.ts onAction). */
const FREECAM_BLOCKED = new Set<string>(["attack", "attack2", "inspect", "setStart", "clearStart", "thirdPerson", "practice", "noclip", "cpSave", "cpTeleport", "cpPrev", "cpNext", "giveUsp", "giveGlock", "gunMenu", "turnLeft", "turnRight", "turnFast"]);
/** R / M / B. With Settings → Keys → Hold to restart on, or a timed run past Hold after, they fire after a short hold (restart-guard.ts). */
const restartAction = (a: GuardedAction) => {
  if (a === "restart") restart();
  else if (a === "restartMain") restart(0);
  else session.restartBonus();
};
/** The run the long run guard looks at (run-guard.ts): seconds on a running clock, and whether it's already practice. */
const guardRun = (): RunState => ({ runSeconds: session.timer.status === "running" ? session.timer.time() : 0, practicing: session.practicing });
/** Whether `a` asks first now (run-guard.ts guardNeeded), for keys, typed commands, the pause menu and spectating. */
const guardAsks = (a: GuardAction): boolean => {
  const p = prefs.get();
  return guardNeeded(a, guardRun(), { always: p.holdRestart, afterMin: p.holdRestartAfter });
};
// The pause menu's run-ending rows ask in a dialog past the same threshold (menu.ts askEndRun).
setRunGuard((a) => (guardAsks(a) ? guardRun().runSeconds : null));
/**
 * R / M / B, and past "Protect runs longer than" the style, practice, noclip and checkpoint teleport keys: they fire
 * after a short hold (restart-guard.ts). The practice keys only ask when they would actually make the run practice.
 */
const restartGuard = new RestartGuard({
  input,
  needs: (a) => guardAsks(a) && (a === "practice" || isPracticeTool(a) ? practiceMode.wouldTaint(a, false) : true),
  // A completed hold runs the action itself (runAction), not input.onAction from the top: the branches before the
  // guard (tutorial, room, freecam ...) already saw this press. Freecam is the one that can change during the hold.
  fire: (a, code) => {
    if (freecam.active && FREECAM_BLOCKED.has(a)) return;
    runAction(a, code);
  },
});
/** Settings -> Keys -> Auto restart: checked once per frame, after the ticks. */
const autoRestart = new AutoRestart();
/** Main menu bind (unbound by default): during a timed run it's held to leave, on the restart ring (leave-confirm.ts). */
const leaveHold = new LeaveHold({
  held: () => input.actionHeld("mainMenu"),
  ring: restartGuard.ring,
  leave: () => goToMainMenu(),
  key: () => {
    const c = prefs.get().binds.mainMenu?.find((b) => !b.startsWith("MWheel") && b !== "MouseWheel") ?? prefs.get().binds.mainMenu?.[0];
    return c ? keyLabel(c) : "the key";
  },
  ask: (text) => session.hud.toast(text, CONFIRM_MS, "leave"),
});
// A numbered menu on screen (a room vote, !cp, the guns menu) owns the digit keys, as in CS:S: no bind fires with them
// (no weapon slot), except a digit the player bound to a move, jump or turn, which keeps moving them (menuDigit). The
// menus read the keys from their own listeners.
// voice: in a room that relays voice, the push to talk key (X) talks instead of its solo bind (voice/client.ts).
input.ownsKey = (code) => menuOwnsKey(code, input) || voice.ownsKey(code);
input.onAction = (a, code) => {
  if (replayViewer.active) return;
  // The zone editor keeps its keys (digits and -) while it's open, whatever they're bound to (slots, !usp, !glock).
  if (session.editor?.active && (code.startsWith("Digit") || code === "Minus") && session.onKey(code)) return;
  // The chat bind (Settings -> Keys): the room's chat, or solo play's command chat. None on the tutorial map.
  if (a === "chat") return void (mp ? mp.onAction(a) : soloChat?.open());
  if (a === "paint" || a === "paintOnce") return void requestPaint();
  if (a === "clearPaint") return clearPaint();
  if (a === "lastLj") return openLastJump();
  if (a === "measurePoint") return requestMeasure();
  if (a === "clearMeasure") return clearMeasure();
  if (a === "mainMenu") return leaveHold.press(performance.now(), session.timer.started);
  if (a === "freecam") return toggleFreecam();
  if (a === "jumpToggle") return toggleJumpHold();
  if (a === "console") return; // (console/view.ts takes its key before the game sees it)
  // Freecam: the body takes no input, so nothing that would act through it (weapons, the carrot, practice tools, start
  // points, third person). Restarts and style switches still work and end it.
  if (freecam.active && (isWeaponAction(a) || FREECAM_BLOCKED.has(a))) return;
  if (isWeaponAction(a)) {
    // Weapon keys (1 / 2 / 3 / Q / G): a slot request in the next command. The zone editor keeps its digit keys, and
    // the tutorial map (no guns) its own keys: G is the strafe guide there.
    if (tutorial?.onKey(code)) return;
    if (session.editor?.active) session.onKey(code);
    else if (a === "drop") input.requestDrop();
    else if (a === "reload") input.requestReload();
    else if (a === "nextWeapon" || a === "prevWeapon") {
      // Cycle through the held slots (primary, secondary, knife), like CS:S invnext / invprev.
      const order = [1, 2, 3].filter((s) => arms.holdsSlot(s));
      const at = order.indexOf(arms.activeSlot());
      if (order.length > 1) input.requestSlot(order[(at + (a === "nextWeapon" ? 1 : order.length - 1)) % order.length]);
    } else {
      const slot = arms.slotFor(a);
      if (slot) input.requestSlot(slot);
    }
    return;
  }
  if (a === "flashlight") {
    prefs.update((p) => (p.graphics.flashlight = !p.graphics.flashlight));
    whisper(prefs.get().graphics.flashlight ? "Flashlight on" : "Flashlight off", { key: "toggle" });
    return;
  }
  if (a === "hideUi") {
    // Hide UI in game (ui/hide-ui.ts), playing or spectating: saved, so you can play with it hidden. The frame loop
    // applies it. Not on the tutorial map: its coach is the point there.
    if (tutorial) return whisper("The UI stays on in the tutorial.");
    prefs.update((p) => (p.hud.hidden = !p.hud.hidden));
    return;
  }
  if (tutorial?.onAction(a)) return;
  // The TAS keys (binds.ts) act in the TAS style only; elsewhere they are what they were before it (V: the last run).
  if (isTasAction(a)) return void (tasPlaying() ? tasAction(a) : input.onKey?.(code));
  if (a === "mute" || a === "nextTrack") return; // audio/index.ts handles these everywhere (menus, viewer too)
  if (mp?.onAction(a)) return;
  // Long run guard (run-guard.ts): a key that would end or taint a long timed run is held first.
  if (restartGuard.press(a, code)) return;
  runAction(a, code);
};
/** Your own TAS run, not one you watch. */
const tasPlaying = () => session.tasRun && !mp?.isSpectating && !freecam.active;
function tasAction(a: string): void {
  if (a === "tasStrafer") {
    const next = STRAFER_MODES[(STRAFER_MODES.indexOf(prefs.get().tas.strafer) + 1) % STRAFER_MODES.length];
    prefs.update((p) => (p.tas.strafer = next));
    whisper(`Strafer: ${STRAFER_NAMES[next]}`, { key: "toggle" });
  } else tas.key(a);
}
/** A bound action past the long run guard: run now, or when its hold completes (restartGuard fire). */
function runAction(a: BindAction, code: string): void {
  if (practiceMode.onAction(a, code)) return;
  if (a === "turnLeft" || a === "turnRight" || a === "turnFast") {
    if (!session.practicing && !turnBindsAllowed(session.runStyle)) session.hud.toast("Turn binds are disabled in Legit Scroll. They're available in practice and other styles.", 3500);
    return; // held turning is sampled with each simulation tick
  }
  if (a === "thirdPerson") {
    // Off during a ranked run (from its first tick until it finishes or restarts), so a stray T can't turn the run
    // into practice. Before the start, after a finish and on practice attempts it works as always.
    const t = session.timer;
    // (In a gauntlet every run should count: a third-person attempt never would.)
    if (session.modeLock && !thirdPerson.active) {
      session.hud.toast("No third person during a gauntlet.", 2500);
      return;
    }
    if (thirdPersonBlocked({ turningOn: !thirdPerson.active, runStarted: t.started, unranked: session.unranked })) {
      session.hud.toast("No third person during a timed run.", 2500);
      return;
    }
    const on = thirdPerson.toggle();
    // An attempt is practice while third person is on; turned off before the run starts, the attempt is clean again.
    if (on) session.practice = true;
    else if (!t.started) session.practice = false;
    // A command bind (binds.ts) can hold it too: then the key just pressed is the one that goes back.
    const back = bindLabel("thirdPerson") ?? (code ? keyLabel(code) : null);
    if (on) session.hud.toast(thirdPersonLine({ key: back, counts: !session.practicing }), 4000);
    else whisper("First person", { key: "toggle" });
    return;
  }
  if (a === "attack" || a === "attack2") {
    // With a gun out, Mouse2 is the sniper's zoom (the sim ignores attack2 for guns; the shots come from the sim).
    if (arms.gunActive) {
      if (a === "attack2") arms.secondary();
    } else vm.press(a === "attack2");
    return;
  }
  if (a === "inspect") {
    if (arms.knifeOut) vm.inspect();
    else gunView.inspect();
    return;
  }
  if (a === "viewmodel") {
    const on = !prefs.get().viewmodel.show;
    prefs.update((p) => (p.viewmodel.show = on));
    whisper(on ? "Viewmodel on" : "Viewmodel hidden", { key: "toggle" });
    return;
  }
  if (a === "keysOverlay") {
    const on = !prefs.get().hud.layout.keys.on;
    prefs.update((p) => (p.hud.layout.keys.on = on));
    whisper(on ? "Keys overlay on" : "Keys overlay hidden", { key: "toggle" });
    return;
  }
  if (a === "giveUsp") return void giveWeapon("usp");
  if (a === "giveGlock") return void giveWeapon("glock");
  if (a === "gunMenu") return void openGunPicker();
  if (a === "setStart") return session.setStartPoint();
  if (a === "clearStart") return session.clearStartPoint();
  if (a === "restart" || a === "restartMain" || a === "restartBonus") restartAction(a);
  else if (a === "cycleStyle") session.cycleStyle();
}
input.onKey = (code) => {
  if (tutorial?.onKey(code)) return;
  // V: the run you just finished in the replay viewer.
  if (code === "KeyV" && session.lastRun && !session.editor?.active) {
    session.watchLast();
    return;
  }
  // Z toggles the zone editor only where it's allowed (dev); other keys (editor digits) pass through.
  if (code !== "KeyZ" || zoneEditorAllowed) session.onKey(code);
};

const tickMs = DEFAULT_SETTINGS.tickInterval * 1000;
// Slow frames for a while: Potato mode suggested once, in a menu (potato-hint.ts).
const potatoHint = new PotatoHint();
let phoneAt = "";
let accumulator = 0;
let last = performance.now();
function timescaleContext(): TimescaleContext {
  return {
    // Rooms allow it since 0.0.46 (net/slow-clock.ts stretches what the others see), never while spectating or racing.
    practiceMode: session.practiceMode, spectating: !!mp?.isSpectating, racing: !!mp?.racing, tutorial: mapName === TUTORIAL_MAP,
    gauntlet: !!gauntletStart || !!session.modeLock, segmented: isSegmented(session.runStyle), experiment: inputExperiment, speed: styleSpeed(session.runStyle),
  };
}
registerTimescaleCommand(timescale, timescaleContext, () => (session.tasRun ? tas : null));
registerTasCommands();

let lastCmd = { forward: 0, side: 0 };
/** cl_showpos in game (the replay viewer has its own): one state object reused every frame. */
const showPos = new ShowPos();
document.body.append(showPos.el);
const showPosAt: [number, number, number] = [0, 0, 0];
const showPosState: ShowPosState = { pos: showPosAt, viewZ: 0, vel: [0, 0, 0], pitch: 0, yaw: 0 };
/** Hide UI in game is in effect (prefs.hud.hidden while the game has the mouse). */
let gameHidden = false;
/** Say how to get the UI back the next time it hides: the first time on this page, and after the key turns it on. */
let hideHint = true;
let hidePref = prefs.get().hud.hidden;
prefs.watch((p) => {
  if (p.hud.hidden && !hidePref) hideHint = true; // turned on (the key, Settings, the pause menu)
  hidePref = p.hud.hidden;
});
/** Vertical speed of the hardest landing since the last frame (viewmodel landing dip). */
let landVz = 0;
/** The style's bind policy for the next command: turn binds and null binds. */
function bindPolicy(): { turnBinds: boolean; nullBinds: boolean } {
  // command() switches to the start zone's track style; use that policy even on its first tick (the tutorial's final course is Normal).
  const inputStyle = session.timer.inStart ? session.styleFor(session.timer.track) : session.runStyle;
  // (Practice attempts are never submitted: turn binds and null binds work in every style there.)
  const free = session.practicing;
  return { turnBinds: free || turnBindsAllowed(inputStyle), nullBinds: prefs.get().nullBinds && (free || nullBindsAllowed(inputStyle)) };
}
/**
 * Release W on jump for the next command (w-release.ts): the pre-tick player state when the setting is on and the style
 * allows it (practice: every style), else undefined (off). Never while flying in practice noclip (W flies there).
 */
function wReleasePolicy(): WReleaseContext | undefined {
  if (!prefs.get().wRelease || practiceMode.noclipping || session.flightOn) return undefined;
  const inputStyle = session.timer.inStart ? session.styleFor(session.timer.track) : session.runStyle;
  if (!session.practicing && !wReleaseAllowed(inputStyle)) return undefined;
  const s = core.state();
  return { grounded: s.grounded, onLadder: s.onLadder, autohop: session.settings.autohop };
}
/** One tick; `at`: its boundary on the frame clock (timed input takes the input stamped up to it), none for a debug tick. */
function tick(at?: number) {
  if (inputExperiment) throw new Error("Manual/debug ticks are unsupported while experimental input is enabled");
  touch?.beforeTick(curr, practiceMode.noclipping || session.flightOn);
  weaponsBeforeTick(); // a gun kept over a restart goes into this command, like a typed !usp
  // Freecam: the body's command is neutral (no keys, buttons, turn binds or Release W; the view as the sim left it).
  const sample = freecam.active ? freecamSample(input, { tickInterval: session.settings.tickInterval, at }) : input.sample({ ...bindPolicy(), wRelease: wReleasePolicy(), tickInterval: session.settings.tickInterval, at });
  applyTick(sample);
}
function applyTick(sample: UserCmd, diagnostic?: SampledInput, generatedGive = 0) {
  if (practiceMode.noclipping) {
    // Practice noclip: the flight replaces command -> step -> afterStep; the map keeps running (practice-mode/).
    const r = practiceMode.noclipStep(sample);
    prev = curr;
    curr = r.state;
    stairs.reset();
    playerAudio.tick(session.settings.tickInterval, curr, r.events);
    // Rooms: the others see you fly (with the practice tag; net/mp.ts sends it), not a frozen player.
    const held = mp ? weaponReport(core) : null;
    mp?.afterTick(curr, sample, r.events, held ? held.active : null, held?.silencer ?? false);
    lastCmd = { forward: sample.forwardmove, side: sample.sidemove };
    return;
  }
  // Exact (f32/i16) values; recorded into the replay. Typing in chat (rooms or solo) holds movement and buttons.
  const epoch = input.samplerState?.lastReset;
  const pre = diagnostic && liveCapture.status.running ? core.state() : undefined;
  const filtered = mp ? mp.filterInput(sample) : soloChat ? soloChat.filterInput(sample) : sample;
  const cmd = session.command(filtered);
  // command() can restart into a different track style. Discard this pre-restart sample.
  if (diagnostic && input.samplerState?.lastReset !== epoch) return;
  if (diagnostic) experimentCapture.record("command", { sample: diagnostic, applied: cmd, generatedGive });
  const events = core.step(cmd.forwardmove, cmd.sidemove, cmd.yaw, cmd.pitch, cmd.buttons);
  prev = curr;
  curr = session.afterStep(cmd, events);
  // No slide (practice mode only): a landing without a jump stops dead, set outside the sim like a teleport's speed.
  practiceMode.afterTick(prev, curr, events);
  firstPlay?.tick(events, curr.position, curr.velocity, input.locked, session.timer.status, () => session.timer.time(), prev.position);
  if (stuckHint?.tick(events, input.locked, session.timer.status === "finished", session.settings.tickInterval)) session.hud.toast(STUCK_LINE, 8000);
  if (standingJumpHint?.tick(events, (input.held & IN_FORWARD) !== 0, Math.hypot(curr.velocity[0], curr.velocity[1]), session.timer.status === "finished")) session.hud.toast(STANDING_JUMP_LINE, 8000);
  if (diagnostic && pre) liveCapture.applied({ sample:diagnostic, applied:cmd, generatedGive,
    chatSuppressed:filtered !== sample, pre, post:curr, events,
    startTick:session.timer.status === "idle" ? 0 : session.timer.startTick,
    endTick:session.timer.status === "finished" ? session.timer.endTick : 0 });
  // Guns first (their state decides whether the knife presenter plays a gun shot itself), then the knife / slots.
  const weaponNow = weaponReport(core);
  weaponsAfterTick(weaponNow);
  const attackNow = events & EVENT_ATTACK ? attackReport(core) : null;
  gunView.tick(weaponNow, attackNow);
  if (attackNow && attackNow.weapon >= 2) mp?.onShot(); // other players see the shot (the knife's swings: vm.onAttack)
  // Your third-person bunny's kick / reload gestures; others see the reload too (protocol.ts SF_STAB with a gun).
  if (thirdPerson.weaponTick(weaponNow, attackNow, session.settings.tickInterval)) mp?.onGunReload();
  arms.tick(curr, events); // weapon switches + EVENT_ATTACK: the swing / shot, its impact
  touch?.weapon(weaponNow, arms.scoped);
  session.hud.setAmmo(gunView.ammo());
  tutorial?.tick(cmd, prev, curr, events);
  playerAudio.tick(session.settings.tickInterval, curr, events);
  mp?.afterTick(curr, cmd, events, weaponNow ? weaponNow.active : null, weaponNow?.silencer ?? false);
  lastCmd = { forward: cmd.forwardmove, side: cmd.sidemove };
  if (!prev.grounded && curr.grounded) {
    landVz = Math.min(landVz, prev.velocity[2]);
    if (touch) hapticLand(prev.velocity[2], performance.now());
  }
  if (events & EVENT_JUMPED && !session.practicing) countJump(); // (practice doesn't count towards your stats)
  // Stair smoothing: this tick as drawn (a teleport is a cut; the brushes only read when the feet moved on the ground).
  stairs.tick(curr, (events & EVENT_TELEPORTED) !== 0, () => core.brushOrigins(), session.settings.tickInterval);
  if (events & EVENT_TELEPORTED) {
    prev = curr; // don't interpolate across teleports
    applyTeleportAngles(curr, YAW_SET_TELEPORT);
    thirdPerson.snap();
  } else if (events & EVENT_ANGLES_CHANGED) {
    // Standing on a rotating platform turns the view with it (Source FIXANGLE_RELATIVE). The next command
    // carries the turned view, so replays need nothing extra.
    // Commit the platform turn relative to the simulated view, not pending camera preview motion.
    // With the sampler or timed input the camera runs ahead of the commands: turn the view the sim used.
    const committed = inputExperiment || input.timed;
    // v28+ Auto-strafe moves with last tick's yaw (session.viewLags): turn the live mouse view, not the command's.
    input.rebasePhysicsView((committed && !session.viewLags ? cmd.yaw : committed ? filtered.yaw : input.yaw) + curr.angleChange[1],
      Math.max(-89,Math.min(89,(committed ? cmd.pitch : input.pitch)+curr.angleChange[0])),YAW_SET_PUSHER);
  }
  if (diagnostic && session.timer.status === "finished") liveCapture.stop();
}

function frame(now: number) {
  if (desktopClient) {
    const replay = replayViewer.active ? replayViewer.replay : null;
    const presenceMap = replay?.header.map ?? mapName;
    if (mp && now - presenceRoomAt > 500) {
      presenceRoomAt = now;
      const r = roomActions()?.summary();
      presenceRoom = r ? { id: r.id, lobby: r.lobby, players: r.players, max: r.max } : null;
    }
    clientPresence({
      kind: replayViewer.active ? "replay" : session.timer.status === "finished" ? "results" : input.locked ? "playing" : "paused",
      mapId: presenceMap, mapName: presenceMap,
      mapImage: mapImages(presenceMap)?.thumbnail ?? null,
      style: replay?.header.style ?? session.runStyle,
      mode: replayViewer.active ? "replay" : session.unranked ? "practice" : mp ? "multiplayer" : "solo",
      room: mp && !replayViewer.active ? presenceRoom : null,
    });
  }
  input.frame(now);
  // No WebGL context (gl-loss.ts): nothing can be drawn, so nothing runs, whatever holds the mouse. As while the viewer
  // is open, the run stays paused where it is and its heartbeats say so.
  if (glLoss.lost) {
    session.frameHeld();
    input.simulationStopped();
    playerAudio.frame(0, true, false);
    last = now;
    accumulator = 0;
    return;
  }
  inputDebug.frame(now);
  restartGuard.frame(now, replayViewer.active);
  leaveHold.frame(now, replayViewer.active || !input.locked || isTextField(document.activeElement));
  // Hide UI in game: only while the game has the mouse, so the pause menu and Settings open as usual over the HUD.
  const hide = prefs.get().hud.hidden && input.locked && !replayViewer.active && !tutorial && !session.editor?.active;
  if (hide !== gameHidden) {
    gameHidden = hide;
    setUiHidden("game", hide, hideHint);
    if (hide) hideHint = false;
  }
  if (replayViewer.active) {
    // The viewer renders with its own sim; the live run stays paused underneath (and its heartbeats say so).
    session.frameHeld();
    input.simulationStopped();
    playerAudio.frame(0, true, false);
    showPos.update(0, null); // (the viewer shows the replay's own cl_showpos)
    replayViewer.frame(now);
    stairs.reset(); // (back in your eyes, the live stair smoothing starts over)
    // The whole-browser uncap gates rAF on the GPU fence (frame-loop.ts gateRaf): without a mark the GPU queue fills.
    if (browserUncapped) gpuFence.mark();
    drawn(now);
    setListenerFromCamera(camera);
    mapSounds?.frame(replayViewer.simCore ?? core, replayViewer.playing);
    last = now;
    accumulator = 0;
    return;
  }
  const frameDt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  if (!phonePicture.auto) potatoHint.frame(frameDt * 1000, input.locked);
  else {
    phonePicture.frame(frameDt * 1000, input.locked);
    // A phone's picture changes size where nothing is going on: a try that starts over, a pause.
    const at = input.locked ? session.timer.status : "paused";
    if (at !== phoneAt && (at === "idle" || at === "paused") && phonePicture.moment()) resize();
    phoneAt = at;
  }
  if (inputExperiment) {
    accumulator = 0;
    const rejected = experimentRejection({ multiplayer: !!mp, tutorial: !!tutorial, practice: session.practicing || practiceMode.noclipping, editor: !!session.editor?.active, queue: !!readQueue(), gauntlet: !!gauntletStart || !!session.modeLock, nullBinds: prefs.get().nullBinds, wRelease: prefs.get().wRelease, thirdPerson: thirdPerson.active, debug: session.debug, autoRestart: prefs.get().autoRestart.when !== "off", tickInterval: session.settings.tickInterval });
    if (rejected && !experimentFailure) {
      liveCapture.fail(rejected);
      experimentFailure = true;
      if (experimentBadge) experimentBadge.textContent = "INPUT EXPERIMENT STOPPED · UNSUPPORTED STATE · SESSION UNRANKED";
      input.resetSampler(performance.now(), "unsupported-state");
      session.hud.toast(`${rejected}. Disable the experiment to continue (session stays unranked).`, 10000);
    }
    if (input.locked && document.visibilityState === "visible" && !experimentFailure) {
      try {
        pumpInputExperiment(input, (sample) => {
          const prepared = experimentWeapons.beforeCommand(sample.command, weaponsBeforeTick);
          applyTick(prepared.command, sample, prepared.generatedGive);
        }, bindPolicy());
      } catch (error) {
        experimentFailure = true;
        if (experimentBadge) experimentBadge.textContent = "INPUT EXPERIMENT FAULT · SIM STOPPED · SESSION UNRANKED";
        liveCapture.fail(String(error));
        experimentCapture.record("fault", { message: String(error) });
        input.resetSampler(performance.now(), "integration-fault");
        session.hud.toast(`Input experiment stopped: ${String(error)}. Disable to continue.`, 10000);
      }
    }
    last = now;
  } else {
    // The game's speed (practice-mode/timescale.ts): the style's own unless practice mode chose another, every frame.
    const scale = timescale.frame(timescaleContext());
    session.timescale = scale;
    const elapsed = now - last;
    last = now;
    if (input.locked && tasPlaying()) {
      // TAS: its own clock runs the ticks, or stops them, or takes them back (tas/tools.ts).
      session.timescale = tas.scale;
      accumulator = tas.advance(accumulator, elapsed, now);
      if (tas.stopped) input.simulationStopped();
    } else if (input.locked) {
      // Each tick's boundary: where it fell between the last frame and this one (timed input, timed-input.ts).
      accumulator = runTicks(accumulator, elapsed, now, scale, tickMs, (at) => {
        session.practiceTicked(scale);
        tick(at);
      });
    } else {
      tas.idle();
      accumulator = session.tasRun && tas.paused ? tickMs : 0;
      input.simulationStopped();
    }
    session.hud.setTas(session.tasRun && !mp?.isSpectating ? { state: tas.state, speed: tas.speed, strafer: prefs.get().tas.strafer } : null);
  }
  // Auto restart (Settings -> Keys): a timed run past its target restarts like R, or beeps once (auto-restart.ts).
  const auto = prefs.get().autoRestart;
  if (auto.when !== "off" && session.timer.status === "running" && !session.tasRun) { // (a TAS run goes back instead)
    const due = autoRestart.check(auto.when, auto.action, session.autoRestartRun(auto.when, !!tutorial));
    if (due === "restart") restartAction("restart");
    else if (due === "sound") runSounds.pastTarget();
  }
  const alpha = inputExperiment ? 1 : accumulator / tickMs;
  const lerp = (a: number, b: number) => a + (b - a) * alpha;
  // The camera's yaw: a held turn bind's last tick step eased over the frames (input.ts viewYaw; render only).
  const viewYaw = input.viewYaw(alpha);
  const x = lerp(prev.position[0], curr.position[0]);
  const y = lerp(prev.position[1], curr.position[1]);
  const z = lerp(prev.position[2] + prev.viewOffsetZ, curr.position[2] + curr.viewOffsetZ);
  // cl_showpos (hud/showpos.ts): the interpolated feet and eye as drawn, the view angles, the tick's velocity.
  const showPosMode = prefs.get().hud.showPos;
  if (showPosMode) {
    showPosAt[0] = x;
    showPosAt[1] = y;
    showPosAt[2] = lerp(prev.position[2], curr.position[2]);
    showPosState.viewZ = lerp(prev.viewOffsetZ, curr.viewOffsetZ);
    showPosState.vel = curr.velocity;
    showPosState.pitch = input.pitch;
    showPosState.yaw = viewYaw;
  }
  showPos.update(showPosMode, showPosState);
  session.camera(camera);
  // Brush transforms at the newest tick: the stair smoothing's ride check below, then the world's update.
  const origins = core.brushOrigins();
  if (!thirdPerson.frame(camera, prev, curr, alpha, viewYaw, input.pitch, lastCmd, frameDt, (curr.tick + alpha) * session.settings.tickInterval, graphicsPipeline.drawsShadowProxies())) {
    // Source (x, y, z) -> three (x, z, -y). Under a ceiling the eye stays below it, as in CS:S (clearEyeZ); flying in
    // practice noclip it has nothing to stay below.
    const top = lerp(prev.position[2] + hullTop(prev.crouched), curr.position[2] + hullTop(curr.crouched));
    const vf = prefs.get().viewmodel;
    // Stair smoothing (stair-smooth.ts): only between two ground ticks, so bhops draw exactly as without it; only in your
    // own walking eyes (not flying, freecam, spectating or the arrival swoop).
    const inEye = vf.smoothStairs && !practiceMode.noclipping && !session.flying && !freecam.active && !mp?.isSpectating && !arrival.active;
    const eyeZ = z + stairs.frame(curr, origins, alpha, inEye, session.settings.tickInterval);
    camera.position.set(x, practiceMode.noclipping || session.flying ? eyeZ : clearEyeZ(eyeTrace, x, y, top, eyeZ), -y);
    eyeFeel.update(frameDt, landVz, Math.hypot(curr.velocity[0], curr.velocity[1]), vf.landSettle && !session.flying, vf.speedFov);
    // (Only ever down from the eye: it can't lift the camera into a ceiling.)
    camera.position.y += eyeFeel.z;
    camera.rotation.y = ((viewYaw - 90) * Math.PI) / 180;
    camera.rotation.x = (-input.pitch * Math.PI) / 180;
    camera.rotation.z = 0;
  } else stairs.frame(curr, origins, alpha, false, session.settings.tickInterval); // (third person: the chase cam's own)
  // Freecam: the camera flies on from wherever the view above put it (your eyes, or the chase cam).
  if (freecam.active) {
    if (freecamUnavailable(freecamContext())) setFreecam(false);
    else freecam.place(camera, frameDt, input.freeIntent());
  }
  session.freecam = freecam.active ? freecamLine() : null;
  playerShadow.update(curr.position, curr.crouched, !thirdPerson.active && !freecam.active && !mp?.isSpectating); // (it ignores the position)
  // Other players; takes the camera while spectating. Those behind the camera aren't posed unless the look draws
  // shadow passes (net/players.ts).
  mp?.frame(camera, frameDt, graphicsPipeline.drawsShadowProxies());

  const p = prefs.get();
  // Zone boxes go with the rest of the UI when it's hidden (ui/hide-ui.ts).
  session.view.root.visible = (p.showZones && !uiHidden()) || !!session.editor?.active;
  w.update(origins, (curr.tick + alpha) * session.settings.tickInterval, core.effectStates(), core.propAnims());
  paintVisible(!(mp?.isSpectating ?? false));
  paintFrame(now, input.pointerLocked && !isTextField(document.activeElement) && input.actionHeld("paint"));
  measureFrame(now, !(mp?.isSpectating ?? false) && !uiHidden());
  triggerOverlayFrame(origins, core, uiHidden());
  for (let k = 0; k < 3; k++) {
    landingPosition[k] = lerp(prev.position[k], curr.position[k]);
    landingVelocity[k] = lerp(prev.velocity[k], curr.velocity[k]);
  }
  landingFrame({
    core,
    position: landingPosition,
    velocity: landingVelocity,
    crouched: curr.crouched,
    grounded: curr.grounded,
    suppressed: uiHidden() || practiceMode.noclipping || session.flying || curr.onLadder || !!mp?.isSpectating,
    practicing: session.practicing,
    camera,
    viewHeight: viewHeight(),
    now,
  });
  arms.frame(frameDt, origins);
  // Sniper zoom (client FOV only), first person only.
  const fov = pushedFov(verticalFov(thirdPerson.active || freecam.active ? p.fov : arms.fov(p.fov + eyeFeel.fov)), now);
  if (camera.fov !== fov) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
  // The arrival swoop (camera only; over as soon as play starts).
  if (arrival.active) {
    if (input.locked || thirdPerson.active || freecam.active || mp?.isSpectating) arrival.stop();
    else arrival.apply(camera, now, viewYaw, input.pitch);
  }
  session.frame(alpha, prev, curr, now);
  tutorial?.frame(camera, frameDt);
  // Viewmodel: animate always (swings stay in step), draw only in first person on your own player.
  // (Hidden with a gun out: no knife that shoots.)
  const inEyeWeapons = p.viewmodel.show && !thirdPerson.active && !freecam.active && !mp?.isSpectating;
  // (inEye: after a switch to a gun the knife lowers out of view while the gun comes up; viewmodel.ts holster.)
  vm.setVisible(inEyeWeapons && arms.knifeOut, true, inEyeWeapons);
  const vmInput = {
    velocity: [lerp(prev.velocity[0], curr.velocity[0]), lerp(prev.velocity[1], curr.velocity[1]), lerp(prev.velocity[2], curr.velocity[2])],
    grounded: curr.grounded,
    viewOffsetZ: lerp(prev.viewOffsetZ, curr.viewOffsetZ),
    sidemove: lastCmd.side,
    yaw: viewYaw,
    pitch: input.pitch,
    landed: landVz,
  };
  vm.update(
    frameDt,
    vmInput,
    // (Freecam: held clicks and F fly nothing, so no swings or inspects go into the replay's cosmetic trailer either.)
    { primary: !freecam.active && arms.knifeOut && input.actionHeld("attack"), secondary: !freecam.active && arms.knifeOut && input.actionHeld("attack2"), inspect: !freecam.active && arms.knifeOut && input.actionHeld("inspect") },
  );
  landVz = 0;
  // The gun viewmodel rides the knife viewmodel's bob / sway (which keeps animating while hidden); hidden while scoped.
  gunView.setVisible(inEyeWeapons && !arms.scoped);
  gunView.frame(frameDt, vm.feelMatrix, origins, vmInput);
  world?.lightEye([vm.scene, gunView.vm.scene], camera, graphicsPipeline.getSourceExposure());
  if (vm.inspects.holding !== inspectHeld) {
    inspectHeld = vm.inspects.holding;
    session.recordInspect(inspectHeld ? INSPECT_HOLD : INSPECT_RELEASE);
  }
  mp?.setInspectHeld(inspectHeld);
  thirdPerson.setInspectHeld(inspectHeld);
  // A full menu screen over the paused game: drawn once into its blurred still, then skipped (ui/backdrop.ts).
  const gameShown = backdropLive();
  holdChase(gameShown && !input.locked); // (RGB's light and Cubes' wave stop with the paused game)
  if (gameShown) {
    graphicsPipeline.render(scene, camera,(curr.tick+alpha)*session.settings.tickInterval);
    vm.render(renderer, camera);
    gunView.render(renderer, camera);
    backdropRendered(renderer.domElement);
    if (frameLoop.uncappedActive || browserUncapped) gpuFence.mark();
    else if (input.locked && !replayViewer.active) gpuQueue.mark();
    if (input.locked && !replayViewer.active) gpuLatency.frame();
    drawn(now);
  }
  setListenerFromCamera(camera);
  mapSounds?.frame(core);
  // Wind from 3D speed (falls rush too).
  playerAudio.frame(Math.hypot(lerp(prev.velocity[0], curr.velocity[0]), lerp(prev.velocity[1], curr.velocity[1]), lerp(prev.velocity[2], curr.velocity[2])), curr.grounded, input.locked);
}
// Frames: requestAnimationFrame, or the uncapped loop while playing with Exceed monitor FPS; both keep the FPS limit
// (frame-loop.ts). The loop schedules the next frame before this one runs, so an exception further down (HUD,
// viewmodel, multiplayer) costs one frame, not the whole game.
const frameLoop = new FrameLoop({
  frame: benchmark
    ? (now) => {
        const t0 = performance.now();
        frame(now);
        benchmark.frame(now, performance.now() - t0, input.locked && !replayViewer.active);
      }
    : frame,
  uncapped: () => input.locked && prefs.get().graphics.uncapped && !replayViewer.active,
  limit: () => {
    const g = prefs.get().graphics;
    // A replay plays like the game: the menu limit would show its motion at an uneven cadence (60 on 144 Hz).
    return appLimit(!input.locked && !replayViewer.active && g.menuFps > 0 ? g.menuFps : g.fpsLimit);
  },
  gpuIdle: () => gpuFence.idle(),
  gateRaf: () => browserUncapped,
  skip: (now) => (input.locked && !replayViewer.active && !browserUncapped ? gpuQueue.skip(now) : (gpuQueue.clear(), false)),
});
frameLoop.start();
