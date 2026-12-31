import { appLocation } from "./platform/navigation";
import { me, accountGeneration } from "./ui/account-state";
import { keepRunOffer } from "./ui/keep-run";
import { medalResult } from "./map-medals";
import type { MedalResult } from "./medals";
// Run session: glues timer, zones, replay recording, PB + ghost, HUD and zone editor onto the
// fixed-tick loop in main.ts (replays open in the replay viewer: viewer/viewer.ts). main.ts calls:
//   command(sample) -> step -> afterStep(cmd, events)   every tick
//   resetCore(track, at)                                restart (R / B / M / style switch / zone edits): settings for the
//                                                       track's style, core.reset(), start-zone restart point, onReset()
//   frame(alpha, prev, curr) / camera(camera)           every rendered frame
//   frameHeld()                                         instead, while the replay viewer runs over the live game

import * as THREE from "three";
import { clientResultSettled, saveClientRun, type ClientRunSummary } from "./client-bridge";
import { EVENT_FLIGHT, EVENT_FLIGHT_LANDED, EVENT_JUMPED, EVENT_TELEPORTED, IN_FLIGHT, IN_NO_LANDFIX, applyRestartPoint, restartPoint, withRestoredState, type Core, type PlayerState, type RestartPoint, type Settings } from "./core";
import { collectingOn, type Collecting } from "./collectibles";
import { GhostManager } from "./ghost";
import { formatDelta, Hud, type SubmissionView } from "./hud";
import type { UserCmd, Input } from "./input";
import { renderMenu, type MenuActions } from "./menu";
import { mountOnlinePanel, submitAndTrack } from "./online";
import { download, getPB, loadPBReplay, pbMs, savePBReplay, setPB, rejectPB, setPBContext, syncPBs, pbAccount, rememberPBSplits, type PersonalBest } from "./pb";
import { keyLabel, prefs } from "./ui/settings";
import { RunMouseSettings, mouseFromPrefs, styleSensitivity, type MouseSettings } from "./mouse-settings";
import { DEFAULT_TURN_SPEED, sameTurnSpeed, TURN_HOLD_BITS, turnSpeedOf, type TurnSpeed } from "./turn-binds";
import { decodeReplay, encodeReplay, grownLength, ReplayRecorder, replayFileName, replayStyle, sha256Hex, type Replay } from "./replay";
import { PAST_RANKED_LINE, pastRanked, RANKED_MAX_HOURS, RANKED_MAX_TICKS, RECORDING_CAP_HOURS, RECORDING_CAP_TICKS, TOO_SHORT_LINE, tooShort } from "./run-limits";
import { isAssisted, isFunStyle, isSegmented, nextStyle, StyleFilter, strafeKeys, styleDef, styleDeviceProblem, styleForTrack, styleLabel, stylePrespeedCap, styleSettings, styleSpeed, styleStartReentryCap, trackStyleProblem, type StyleDef, type StyleId } from "./styles";
import { onStyleChange, setSelectedStyle } from "./ui/style-picker";
import { afterStep, beforeStep, checkpointMatches, FRAME_STRIDE, frameFlags, makeTimer, quantize, simulate, type SimResult } from "./sim";
import { blocksPrehops, EVENT_RESPAWNED, formatTime, RunTimer, type Split, type TickCmd } from "./timer";
import { noteStall } from "./stall-log";
import { ZoneEditor, ZoneView } from "./zone-editor";
import { zoneWarningToast } from "./zone-warning";
import { loadZones, nextTrack, parseZoneSet, touching, trackName, trackOf, tracksOf, zonesEqual, type Zone, type ZoneSet, zoneSetToJson } from "./zones";
import { landingBonusRestart, restartPositionIn } from "./flight-landing";
import { api, type MapDetail } from "./api";
import { placeBoard, worldRecord } from "./shared-reads";
import { formatPlace, placeBoardFrom, placeFor, type PlaceBoard } from "./board-place";
import type { AutoRestartRun, AutoRestartWhen } from "./auto-restart";
import { currentRace } from "./net/presence";
import { openReplayViewer } from "./viewer/request";
import { mapTier } from "./ui/maps";
import { announce, announcerPolicy, perfectSounds, runSounds } from "./audio";
import { restartTarget, withRestartNames } from "./restart";
import { copiedMessage, runStartPoint } from "./copy-start";
import { checkStartPoint, clearPracticeSpawns, clearStartPoint, loadStartPoint, resolveStartPoint, savedMessage, saveStartPoint, type StartPoint } from "./start-point";
import { getGhostCosmetics, getHeldLoadout, getOutfit, knownOutfitUnlocks } from "./player/cosmetics";
import { cosmetic } from "./progression";
import { HOP_TRAIL_DEFAULT, type CosmeticLoadout } from "./loadout";
import { withTimeout } from "./content/fetch";
import { pitchPlay, reportRun, RunWatch, type RunGraphics, type RunPlay } from "./selfcheck";
import { MapPhysics } from "./map-physics";
import type { MapFile } from "./content/map-file";
import { bigForDevice } from "./low-memory";
import { RunClock } from "./run-clock";
import { AttemptCounter, type AttemptClaim } from "./attempts";
import { mapTime, type MapTimes } from "./map-time";
import { holdReload, runEnded } from "./update";
import { TUTORIAL_MAP } from "./tutorial/data";
import { practiceReason } from "./practice";
import { HudPace } from "./hud/pace";
import { ghostPose } from "./player/tick-stepper";
import { TOUCH_PLAY } from "./touch/mode";
import { timescaleLabel } from "./practice-mode/timescale";
import { finishRoute, PracticeAttempt, practiceFlipLine, practiceSpawnLine, practiceSpawnToast, practiceStartLine, submitSegmentedProblem, type PracticeUse } from "./practice-mode/attempt";
import { loadTimer, type TimerSnapshot } from "./practice-mode/checkpoints";
import { toolStrafed } from "./tas/modes";
import { tasRunFor, type TasRun } from "./tas/run";
import { asSegmented, seedRecording, SegmentLog, type SegmentMark } from "./practice-mode/segments";
import { practiceReplays, withFinalCheckpoint, type PracticeReplayMeta } from "./practice-mode/replays";
import { gainLogs, LiveSsj, ssjChat } from "./ssj";
import { GAIN_LOG_STYLES, type GainLogReport } from "./net/protocol";
import { LiveMovementStats } from "./movement-stats";
import { neutralCommand } from "./freecam";
import { h } from "./ui/dom";

export interface SessionInit {
  core: Core;
  scene: THREE.Scene;
  canvas: HTMLCanvasElement;
  input: Input;
  map: string;
  /** The map's BSP (its bytes until main.ts releases them after create(); a Blob after). */
  bsp: MapFile;
  /** sha256 (hex) of `bsp`: the map build runs and replays name. */
  mapSha256: string;
  /** GET /maps/:name, started at load (null: the API is off or the request failed). */
  mapDetail?: Promise<MapDetail | null> | null;
  wasmBytes: Uint8Array;
  /** The map's worker core starts after this (map-physics.ts; main.ts: the loading screen's end). */
  physicsStart?: Promise<unknown>;
  /** Selected (main-track) style; its canonical settings drive the sim (styles.ts). */
  style: StyleId;
  /** main.ts: re-read core state into its prev/curr interpolation (after seeks / mode switches). */
  onResync: () => void;
  /**
   * main.ts: session.resetCore(track, at) + resync (R / B / M keys, style switches). track defaults to the current
   * track; `at` overrides the start-zone restart point.
   */
  restart: (track?: number, at?: RestartPoint | null) => void;
  /** main.ts: runs one fixed tick (command -> step -> afterStep), used by the debug hook. */
  tick: () => void;
  /** No "This map has a bonus track" (a gauntlet: main tracks only). */
  mainTrackOnly?: boolean;
  /** The map's "zones unconfirmed" label (maps/index.json `zoneWarning`), said once on load. */
  zoneWarning?: string | null;
  /** Props are missing their collision on this load (content/index.ts collisionLost): nothing here is ranked. */
  propsMissing?: boolean;
  /** Practice spawns work (start-point.ts): solo, not the tutorial or a gauntlet (practice-mode/rules.ts practiceUnavailable). */
  practiceSpawns?: boolean;
  /** Compiles ghosts' programs ahead of their first frame (ghost.ts GhostHost.renderer). */
  renderer?: THREE.WebGLRenderer;
}

/**
 * The colourway for the replay's loadout trailer. A role-held one (the owner's Founder) only when the account is known
 * to own it: the API refuses a trailer with a role-held item the account lacks (runs.ts assertLoadoutRoles), and a
 * colourway left in this browser by another account mustn't cost a run. Without it the viewer asks the account.
 */
function recordedOutfit(): { outfit?: string } {
  const id = getOutfit();
  return cosmetic(id)?.unlock.kind === "role" && !knownOutfitUnlocks().has(id) ? {} : { outfit: id };
}

/**
 * The hop effect's colours for the trailer: the trail worn now (absent for Gold). Never a role-held trail: like the
 * colourway, the API refuses one the account doesn't hold, and this browser can't tell (the burst shows in Gold then).
 */
function recordedHop(l: CosmeticLoadout): CosmeticLoadout {
  if (!l.hop) return l;
  const { hopTrail: _, ...rest } = l;
  const id = getGhostCosmetics().trailId;
  return id === HOP_TRAIL_DEFAULT || cosmetic(id)?.unlock.kind === "role" ? rest : { ...rest, hopTrail: id };
}

export class RunSession {
  /** Selected style: picked in the menus / F3. Every track runs in it except the tutorial's final course (styles.ts styleForTrack). */
  selectedStyle: StyleId;
  /** Style of the current attempt: physics settings, key filter and replay header (styleForTrack(selected, track, map)). */
  runStyle: StyleId;
  private runDef: StyleDef | null;
  /** Live run key filter (tracks the ladder exemption until landing); reset with every core.reset(). */
  private styleFilter = new StyleFilter(null);
  /** Canonical settings of runStyle (what the core runs with). */
  settings: Settings;
  /** The map's own spawn (core.reset() without a restart point): position + yaw. */
  private spawn: RestartPoint | null = null;
  private infoKey = "";
  readonly hud = new Hud();
  /** Jump stats (!ssj): fed every tick; a reported jump goes to the HUD element and, if on, the chat. */
  private ssj = new LiveSsj((r) => {
    this.hud.setJumpStats(r);
    ssjChat(r);
  }, (speed) => this.hud.setStartPre(speed), (r) => this.hud.setJhud(r));
  private movementStats = new LiveMovementStats(r => this.hud.setMovementStats(r));
  /** A room's spectators get this player's jump stats as the trackers report them (net/mp.ts, net/spectate-input.ts). */
  set jumpStatsRelay(fn: LiveSsj["relay"]) {
    this.ssj.relay = fn;
  }
  /** A room that relays gain logs gets this player's (net/mp.ts): Normal style and no practice only (GAIN_LOG_STYLES). */
  gainLogRelay: ((r: GainLogReport) => void) | null = null;
  /** A six-jump gain log (ssj/logs.ts): your own line, and the room's copy when it's one the room passes on. */
  private gainLog(r: GainLogReport): void {
    const practice = this.practicing;
    const toRoom = !practice && GAIN_LOG_STYLES.has(this.runStyle);
    gainLogs.own(r, { practice, assisted: isAssisted(this.runStyle) ? styleLabel(this.runStyle) : undefined }, toRoom);
    if (toRoom) this.gainLogRelay?.(r);
  }
  readonly view = new ZoneView();
  zones: ZoneSet | null = null;
  timer: RunTimer;
  recorder = new ReplayRecorder();
  /**
   * The recording's history (practice-mode/segments.ts): every tick of every attempt, every branch, so a checkpoint load
   * rebuilds the recording (Segmented runs, practice replays).
   */
  private segLog = new SegmentLog();
  editor: ZoneEditor | null = null;
  /** Race ghosts (PB / WR / custom, per track; ghost.ts). Only the current track's ghosts are shown. */
  ghosts!: GhostManager;
  /** The last finish with a replay. `practice`: a practice attempt's (never uploaded; practice-mode/replays.ts). */
  lastRun: { replay: Replay; bytes: Uint8Array; practice?: true } | null = null;
  mapSha256 = "";
  clientBuild = "";
  /** Practice attempt (live third person was used): not submitted online, not saved as a PB. */
  practice = false;
  /**
   * The map has ranked boards (GET /maps/:name says so; assumed while the API can't be asked). Weapon commands give any
   * gun where it doesn't (weapon-commands.ts).
   */
  rankedMap = true;
  /**
   * A weapon command gave a gun ranked runs don't allow (weapon-rules.ts) in this attempt: it stays practice until the
   * next reset, also if what made it practice (third person) is turned off again.
   */
  freeGun = false;
  /**
   * Tutorial lesson attempt (tutorial/mode.ts sets it while you're in lessons 1-3): not submitted, not saved as a PB.
   * Its own flag, not `practice`, so the end card doesn't blame third person. Cleared on every reset, so the final
   * course (restarted onto its start pad when you arrive) is a normal run.
   */
  lessonPractice = false;
  /**
   * Practice (practice-mode/attempt.ts): practice mode, and whether this attempt is practice (practice mode, a checkpoint
   * teleport, noclip). Only onReset makes an attempt clean again, together with a core reset and a fresh recording.
   */
  private prac = new PracticeAttempt();
  /** Noclip is on (practice-mode/controller.ts): the HUD's Practice line says so. */
  practiceNoclip = false;
  /**
   * Infinite's noclip is on (practice-mode/controller.ts): every command carries IN_FLIGHT and the core flies it
   * (crates/core game/flight.rs). Recorded like any command, so the attempt stays a real run (timer.ts flightTick keeps
   * the flight out of the timed part). Off on every reset.
   */
  flightOn = false;
  /** The core flew the last tick (EVENT_FLIGHT). Can stay on a little after flightOn goes off: a landing inside a wall
   * keeps flying until there's room. */
  flying = false;
  private flightStuckSaid = false;
  /** A practice attempt (a tool, not practice mode) back in a start zone says it's still practice, once (afterStep). */
  private practiceStartHint: "off" | "armed" | "said" = "off";
  /** This recording passed the leaderboard's limit while the timer ran, and the HUD said so (run-limits.ts). */
  private pastRankedSaid = false;
  /** This recording reached RECORDING_CAP_TICKS: what was recorded is kept, nothing more is (capRecording). */
  private recordingCapped = false;
  /** The pause menu's Practice item (main.ts sets it where practice mode is available). */
  practiceMenu: (() => MenuActions["practice"]) | null = null;
  /** The timescale the frame loop runs at now (practice-mode/timescale.ts; main.ts sets it every frame). */
  timescale = 1;
  /** TAS (tas/tools.ts): the real ms the tick being run took, for the room's clock (net/slow-clock.ts); else undefined. */
  tickReal: number | undefined;
  /** This attempt ran scripted commands (the debug hook's script / run): never submitted or saved as a PB. Per attempt. */
  private scripted = false;
  /** Sticky for this RunSession, including restarts and disabling the local sampler. */
  private experimentalInputUsed = false;
  get experimentalInput(): boolean { return this.experimentalInputUsed; }
  markExperimentalInput(): void {
    this.experimentalInputUsed = true;
    this.clock.stop();
    this.newRecording();
    this.lastRun = null;
  }
  /** Submission status of the last finished run, as the end card gets it (the tutorial's final-course board listens). */
  onSubmission: ((s: SubmissionView) => void) | null = null;
  /**
   * Why the style and track can't change (gauntlet/mode.ts: gauntlets are Normal on the main track), or null. Style
   * switches and B say this instead; the pause menu shows no bonus tracks.
   */
  modeLock: string | null = null;
  /** Set from the actual multiplayer controller, independent of URL parameters. */
  multiplayer = false;
  /**
   * Freecam is on (main.ts, freecam.ts): the HUD line under the crosshair ("Freecam · 500 u/s · !freecam to go back"),
   * and command() feeds the sim only neutral commands. The attempt's ranked state is untouched: a freecam stretch is a
   * player letting go of everything.
   */
  freecam: string | null = null;
  private clientResult = 0;
  /**
   * The debug hook (window.__bunnyhop: scripted commands, zone overrides) was opted into outside the dev server: every
   * run of this session is practice (not submitted, not saved as a PB), whatever the hook was used for.
   */
  debug = false;
  private script: TickCmd[] = [];
  private liveFrames = new Float32Array(FRAME_STRIDE * 4096);
  private liveFrameEvents = new Uint8Array(4096);
  private player = localStorage.getItem("bunnyhop:name") || "player";
  /** Frames + tab switches of the timed attempt, and the worker re-simulating submitted runs (selfcheck.ts). */
  private watch = new RunWatch();
  /** Run-session heartbeats while the timer runs (run-clock.ts); the tokens go with the submission. */
  private clock = new RunClock();
  /** Attempts / restarts per board in this tab (attempts.ts): sent with the heartbeats, context for staff. */
  private attempts = new AttemptCounter();
  /** The timed attempt's claim (attempts.ts), for its stats card (runPlay). */
  private runAttempt: AttemptClaim | null = null;
  /** The FPS limit setting and whether frames wait for the display (main.ts sets it): for the run's stats card. */
  frameCap: () => { limit: number; vsync: boolean } | null = () => null;
  /** The graphics settings in effect (main.ts sets it): the run's diagnostics, for staff. */
  graphics: () => RunGraphics | null = () => null;
  /** Frames come from the uncapped loop (main.ts sets it): the HUD is then drawn once per display frame, not per frame. */
  uncappedFrames: () => boolean = () => false;
  /** The map's off-thread physics core: the self-check of submitted runs and the race ghosts (map-physics.ts). */
  private physics!: MapPhysics;

  private constructor(private o: SessionInit) {
    this.ssj.gainLog = (r) => this.gainLog(r);
    this.selectedStyle = this.runStyle = o.style;
    this.applySensitivity();
    this.runDef = styleDef(o.style);
    this.settings = styleSettings(o.style);
    this.styleFilter = new StyleFilter(this.runDef, this.settings.physics);
    this.tas = tasRunFor(o.style, o.core, this.settings.physics);
    this.timer = makeTimer([], this.settings, stylePrespeedCap(o.style), this.runDef, undefined, o.map);
    o.scene.add(this.view.root);
  }

  static async create(o: SessionInit): Promise<RunSession> {
    const s = new RunSession(o);
    s.mapSha256 = o.mapSha256;
    s.clientBuild = `bunnyhop-web/${(await sha256Hex(o.wasmBytes as Uint8Array<ArrayBuffer>)).slice(0, 12)}`;
    s.setZones(await loadZones(o.map, o.core.entities(), o.bsp.bytes, await s.pinnedZones()));
    setPBContext(o.map, s.mapSha256, s.zones ? await sha256Hex(new TextEncoder().encode(zoneSetToJson(s.zones))) : "no-zones");
    // (The zone editor is a dev tool: the dev server or ?debug=1, main.ts.)
    if (!s.zones) s.hud.toast(`No zones yet for ${o.map}${import.meta.env.DEV || debugHookOptIn() ? " · press Z to make some" : ""}`, 8000);
    else if (o.propsMissing) s.hud.toast("Part of this map didn't load, so runs here don't count. Reload to try again.", 8000);
    else if (o.zoneWarning) s.hud.toast(zoneWarningToast(o.zoneWarning), 8000);
    else {
      const bonuses = tracksOf(s.zones.zones).filter((t) => t > 0).length;
      // (Not on the tutorial: its lessons do the talking.)
      if (bonuses && o.map !== TUTORIAL_MAP && !o.mainTrackOnly) s.hud.toast(bonuses > 1 ? `This map has ${bonuses} bonus tracks.` : "This map has a bonus track.", 5000);
    }
    o.core.setSettings(s.settings);
    o.core.reset();
    o.core.follower = s.items = collectingOn(o.core, o.map);
    const sp = o.core.state();
    s.spawn = { position: [...sp.position], yaw: sp.teleportAngles[1] };
    await withTimeout(me().then(() => syncPBs()), 2000, undefined);
    // Race ghosts are re-simulated on the map's worker core; PB replay downloads are limited to the active track.
    s.physics = new MapPhysics({ wasmBytes: o.wasmBytes, bsp: o.bsp, start: o.physicsStart, checkOnlyIfRunning: bigForDevice(o.bsp.size) });
    s.ghosts = new GhostManager({
      scene: o.scene, core: o.core, map: o.map, style: s.selectedStyle, mapSha256: s.mapSha256, settings: s.settings, physics: s.physics,
      toast: (m, ms) => s.hud.toast(m, ms),
      onPBInputs: (track, inputs) => s.hud.setGhostInputs(track, inputs),
      renderer: o.renderer,
    });
    // Summary hydration and ghost recovery are independent: map startup never waits for remote replay bodies.
    window.addEventListener("bunnyhop:pbs", () => s.ensurePBGhost());
    window.addEventListener("bunnyhop:account", () => {
      s.pbGhostRequest = null;
      s.pbGhostLoaded = null;
      s.ghosts.remove("pb");
    });
    prefs.watch(() => s.ensurePBGhost());
    s.ensurePBGhost();
    // --- /ghost
    // Style picked elsewhere (map browser / pause menu pickers write the shared selection).
    onStyleChange((id) => id !== s.selectedStyle && void s.setStyle(id));
    s.updateInfo();
    await s.refreshMenu();
    void mountOnlinePanel(o.map, s.selectedStyle, (m, ms) => s.hud.toast(m, ms));
    s.installDebugHook();
    // tiers: HUD map line + end-of-run card (the tutorial has no tier: show none rather than "T?")
    if (o.map !== TUTORIAL_MAP) void mapTier(o.map).then((t) => s.hud.setTier(t));
    return s;
  }

  private pbGhostRequest: PersonalBest | null = null;
  private pbGhostLoaded: PersonalBest | null = null;
  /** Called on hydration, track/style reset and preference changes; never from the frame loop. */
  private ensurePBGhost(): void {
    if (!this.ghosts || !prefs.get().ghost.pb) return;
    const track = this.timer.track;
    const style = this.styleFor(track);
    const pb = getPB(this.o.map, style, track);
    if (!pb) {
      this.pbGhostRequest = null;
      this.pbGhostLoaded = null;
      this.ghosts.remove("pb", track);
      return;
    }
    if (pb === this.pbGhostLoaded || pb === this.pbGhostRequest) return;
    this.pbGhostRequest = pb;
    this.pbGhostLoaded = null;
    this.ghosts.remove("pb", track);
    const epoch = accountGeneration();
    const current = () => this.pbGhostRequest === pb && accountGeneration() === epoch && this.timer.track === track && this.styleFor(track) === style && getPB(this.o.map, style, track) === pb;
    void loadPBReplay(this.o.map, style, track).then(async (bytes) => {
      if (!bytes || !current()) return;
      const splits = await this.ghosts.loadSyncedPB(bytes, track, current);
      if (splits && current()) { this.pbGhostLoaded = pb; rememberPBSplits(pb, splits); }
    }).catch((e) => console.warn("PB ghost:", e)).finally(() => {
      if (this.pbGhostRequest === pb) this.pbGhostRequest = null;
    });
  }

  /**
   * Zones the server pinned for this exact map build (GET /maps/:name), so ranked runs are timed with the zones the
   * verifier uses. Null when the API is off/unreachable, the map is unranked, or the server has a different build.
   */
  private async pinnedZones(): Promise<unknown | null> {
    if (!api.available()) return null;
    try {
      // A stalled API mustn't hold the loading screen: after 10 s, load as if it were offline.
      const d = await withTimeout(this.o.mapDetail ?? api.mapDetail(this.o.map), 10_000, null);
      if (d && !d.ranked) this.rankedMap = false;
      return d && d.sha256 === this.mapSha256 ? d.zones : null;
    } catch {
      return null;
    }
  }

  // -------------------------------------------------------------------------------------------
  // Zones

  setZones(set: ZoneSet | null): void {
    if (this.editor?.active) this.editor.toggle();
    this.zones = set;
    this.timer.zones = set?.zones ?? [];
    this.view.set(set?.zones ?? []);
    const base = set ?? { map: this.o.map, zones: [], source: "none" };
    this.editor = new ZoneEditor(
      base,
      this.view,
      () => this.o.core.state().position,
      (s) => {
        setPBContext(this.o.map, this.mapSha256, "editing");
        void sha256Hex(new TextEncoder().encode(zoneSetToJson(s))).then((hash) => {
          if (this.zones === s) setPBContext(this.o.map, this.mapSha256, hash);
        });
        this.zones = s;
        this.timer.zones = s.zones;
        this.view.set(s.zones);
        // Stage zones never time a run (zones.ts isSplitZone): a Contributor's edit doesn't restart it.
        if (this.editor?.mode !== "stages") this.o.restart();
      },
      (m) => this.hud.toast(m, 5000),
    );
  }

  // -------------------------------------------------------------------------------------------
  // Tick path

  /**
   * Command for the next tick: scripted (debug hook), else quantised live input. The
   * style's key filter (styles.ts) is applied from the pre-tick state, exactly as simulate() does on re-simulation.
   */
  command(sample: UserCmd): UserCmd {
    let c: TickCmd;
    let nextYaw = NaN;
    let look = this.experimentalInput || !sample.look ? undefined : sample.look;
    {
      // Standing in a start zone whose track runs in another style (the tutorial's final course while W-Only is
      // selected, or back on the main track after it): restart right here in that track's style. Not while flying
      // through one (Infinite).
      if (this.timer.inStart && !this.flying && this.styleFor(this.timer.track) !== this.runStyle) {
        const active = this.o.input.samplerState !== null;
        const restarted = this.switchTrackStyle(active ? sample.yaw : this.o.input.yaw);
        if (active && restarted) return sample; // applyTick discards it; do not run beforeStep on the new world.
      }
      if (this.script.length) {
        c = this.script.shift()!;
        this.scripted = true;
        nextYaw = this.script[0]?.yaw ?? NaN;
        // v28+ Auto-strafe: the live command after the script moves with the last scripted yaw (a still mouse here, as on
        // replay), not with a view from before the script.
        if (this.styleFilter.lead) {
          if (!this.script.length) nextYaw = c.yaw;
          this.styleFilter.leadView = { yaw: c.yaw, turn: c.buttons & TURN_HOLD_BITS, look: undefined };
        }
      } else {
        // Freecam: whatever the caller built, the body gets no keys or buttons (freecam.ts R1; main.ts already sends
        // the neutral command, this keeps any other path from feeding keys).
        if (this.freecam !== null) sample = neutralCommand(sample);
        c = quantize(sample.forwardmove, sample.sidemove, sample.yaw, sample.pitch, sample.buttons);
        // Landfix is a per-command choice, so mid-run changes replay exactly. Scripted inputs keep their own bits.
        c = { ...c, buttons: (prefs.get().landfix ? c.buttons & ~IN_NO_LANDFIX : c.buttons | IN_NO_LANDFIX) >>> 0 };
        // Infinite flight: the bit rides in the recorded command (before the style filter, which keeps it).
        if (this.flightOn) c = { ...c, buttons: (c.buttons | IN_FLIGHT) >>> 0 };
        // v28+ Auto-strafe (styles.ts): the sim moves with last tick's mouse yaw, and this tick's becomes the next
        // command's, so the key computed from the two leads the view by a tick. The camera keeps the live mouse.
        // The turn-bind bits and the counted-yaw sample that explain a yaw travel with it (StyleFilter.lagView).
        if (this.styleFilter.lead) ({ cmd: c, look, nextYaw } = this.styleFilter.lagView(c, look));
        // TAS: the strafer's push goes into the command, which is then recorded and replayed like any other. (Freecam: the
        // body gets nothing.)
        if (this.tas && this.freecam === null) ({ cmd: c, look } = this.tas.command(prefs.get().tas, c, look, this.o.core.state()));
      }
      c = this.styleFilter.apply(c, this.o.core.state(), this.timer.started, nextYaw);
      this.timer.leadYaw = this.styleFilter.lead ? nextYaw : NaN;
      beforeStep(this.o.core, this.timer, c);
    }
    // v8: the live view state rides along to the recorder (a scripted command has none: that replay is written as v7).
    return { forwardmove: c.forward, sidemove: c.side, yaw: c.yaw, pitch: c.pitch, buttons: c.buttons, ...(this.scripted || !look ? {} : { look }), ...(sample.nullBinds && !this.scripted ? { nullBinds: true } : {}), ...(sample.timed && !this.scripted ? { timed: true } : {}), ...(sample.timedPresses && !this.scripted ? { timedPresses: true } : {}), ...(sample.wRelease && !this.scripted ? { wRelease: true } : {}) };
  }

  // -------------------------------------------------------------------------------------------
  // Styles, tracks and restarts

  /** Style a run on `track` uses: the selected style (styles.ts styleForTrack). */
  styleFor(track: number): StyleId {
    // A phone plays Mobile everywhere, the tutorial's final course too: the lessons before it taught the swipe that
    // style strafes with. That course's board is Normal only, so a phone's finish there stays on the phone (practice.ts).
    if (TOUCH_PLAY) return this.selectedStyle;
    return styleForTrack(this.selectedStyle, track, this.o.map);
  }

  /** Track of the latest restart: the attempt's track until the timer picks one (it resets to 0 on a restart). */
  private restartTrack = 0;

  /**
   * The track this attempt is on: the timer's once it has seen the player in a start or running, else the last
   * restart's (a style switch right after B, before a tick, stays on that bonus).
   */
  currentTrack(): number {
    return this.timer.status === "idle" && !this.timer.inStart ? this.restartTrack : this.timer.track;
  }

  /** Bonus tracks of the current zone set (1..N), empty on maps without a bonus. */
  bonusTracks(): number[] {
    return this.zones ? tracksOf(this.zones.zones).filter((t) => t > 0) : [];
  }

  /** The sensitivity of the style being played (Own sensitivity for this style): settings changed, or a restart into another style. */
  applySensitivity(): void {
    this.o.input.settings.sensitivity = styleSensitivity(prefs.get(), this.runStyle);
  }
  /** The mouse this run is played with, for its stats card. */
  private mouseNow(): MouseSettings {
    const { mYaw, dpi, dpiConfirmed, dpiHidden } = prefs.get();
    return mouseFromPrefs({ sensitivity: this.o.input.settings.sensitivity, mYaw, dpi, dpiConfirmed, dpiHidden });
  }

  /** The TAS style's strafer and way back (tas/run.ts): only while the run style is TAS, null in every other. */
  private tas: TasRun | null = null;

  private setRunStyle(style: StyleId): void {
    if (style === this.runStyle) return;
    this.runStyle = style;
    this.runDef = styleDef(style);
    this.settings = styleSettings(style);
    this.styleFilter = new StyleFilter(this.runDef, this.settings.physics);
    this.tas?.end();
    this.tas = tasRunFor(style, this.o.core, this.settings.physics);
    this.applySensitivity();
    this.timer.options = { ...this.timer.options, prespeedCap: stylePrespeedCap(style), blockPrehops: blocksPrehops(style, this.o.map, this.timer.rules), strafeKeys: strafeKeys(this.runDef), startReentryCap: styleStartReentryCap(style) };
  }

  /** The sim's view runs a tick behind the mouse (v28+ Auto-strafe, StyleFilter.lead): the command's yaw is not the live one. */
  get viewLags(): boolean {
    return this.styleFilter.lead || !!this.tas?.strafer.lags(prefs.get().tas.strafer);
  }

  /** HUD map line: "map · W-Only · 100 tick", or "map · Bonus 1 · Normal" on a bonus track. */
  private updateInfo(track = this.currentTrack()): void {
    const label = track > 0 ? `${trackName(track)} · ${styleLabel(this.runStyle)}` : styleLabel(this.runStyle);
    const key = `${label}`;
    if (key === this.infoKey) return;
    this.infoKey = key;
    this.hud.setInfo(this.o.map, label, Math.round(1 / this.settings.tickInterval));
  }

  /**
   * Restarts the core onto `track` (default: the current track) in that track's style: canonical settings,
   * core.reset(), then the start-zone restart point (`at`, else the player's start point for the track, else
   * restartTarget(track)), then onReset(). main.ts's restart() calls this and resyncs its interpolation state.
   * Returns the start point's view pitch when one was used (the core only takes the yaw).
   */
  resetCore(track = this.currentTrack(), at: RestartPoint | null = null, canonical = false): { pitch: number } | null {
    this.restartTrack = track;
    this.setRunStyle(this.styleFor(track));
    const core = this.o.core;
    // The player's start point for this track (start-point.ts), if it's still valid here; else the usual target.
    const sp = at || canonical ? null : this.startPointFor(track);
    core.setSettings(this.settings);
    core.reset();
    const p = at ?? sp?.point ?? this.restartTarget(track);
    if (p) applyRestartPoint(core, p);
    this.onReset();
    // A practice spawn (outside the start zone, or reached with a practice tool): this attempt is practice from the first tick.
    if (sp?.practice) {
      this.prac.use("spawn");
      if (this.onPracticeSpawn) this.hud.toast(practiceSpawnToast(clearStartKey()), 6000, "start-point", "bad");
    }
    this.ensurePBGhost();
    this.updateInfo(track);
    return sp ? { pitch: sp.pitch } : null;
  }

  /**
   * The saved start point for `track` as a restart point (start-point.ts resolveStartPoint: checked like the verifier
   * will check the replay), with its pitch. One that no longer passes (the zones or the map changed) is dropped.
   * Leaves the core probed: reset it next.
   */
  private startPointFor(track: number): { point: RestartPoint; pitch: number; practice: boolean } | null {
    const map = this.o.map;
    const saved = loadStartPoint(map, track);
    if (!saved) return null;
    // A practice spawn stays saved where practice doesn't work (servers, the tutorial, a gauntlet), unused.
    if (saved.practice && !this.o.practiceSpawns) return null;
    const point = resolveStartPoint(this.o.core, this.settings, map, track, saved, this.zones?.zones ?? []);
    if (point) return { point, pitch: saved.pitch, practice: !!saved.practice };
    clearStartPoint(map, track);
    this.hud.toast(`Your ${saved.practice ? "spawn" : "start point"} isn't valid here any more, so it was cleared`, 4000, "start-point");
    return null;
  }

  /**
   * Set start point / spawn (bind, !setstart, !setspawn): saves where you stand for that start zone's track, or says
   * why not: a toast, or `reply` (chat commands answer in the chat). Where practice works, any other spot you stand
   * still on is saved as a practice spawn for the current track (start-point.ts); a practice attempt that used noclip
   * or a checkpoint saves one even in the zone.
   */
  setStartPoint(reply?: (text: string) => void): void {
    const say = (text: string, ms: number) => (reply ? reply(text) : this.hud.toast(text, ms, "start-point"));
    const { core, input, map } = this.o;
    const zones = this.zones?.zones ?? [];
    const check = (snap: boolean) => checkStartPoint(core.state(), { yaw: input.yaw, pitch: input.pitch }, zones, {
      track: this.timer.track,
      offZone: !!this.o.practiceSpawns && !this.debug,
      tool: this.prac.unwalked,
      snap,
    });
    // Try the restart there now (on a snapshot: play carries on untouched), so a spot the restart can't use is refused
    // here rather than dropped at the next restart. Rare: where the core's floor and the movement's disagree.
    const usable = (track: number, point: StartPoint) => withRestoredState(core, () => resolveStartPoint(core, styleSettings(this.styleFor(track)), map, track, point, zones) !== null);
    let r = check(true);
    // Moved into the zone but the restart can't stand there (a wall, a drop): it's the spot as if it hadn't moved.
    if (r.ok && r.snapped && usable(r.track, r.point) === false) r = check(false);
    if (!r.ok) return say(r.reason, 2500);
    if (usable(r.track, r.point) === false) return say("Can't restart on this exact spot. Try a step away.", 3000);
    saveStartPoint(map, r.track, r.point);
    const text = savedMessage(r.track, r.practice, !!r.snapped);
    if (!r.practice) return say(text, 2000);
    // Not one that counts: a warning on screen, also when chat asked (chat closes when the command is sent).
    this.hud.toast(text, 8000, "start-point", "bad");
    reply?.(text);
  }

  /** !practice off must stay off on later restarts and visits, including other tracks. */
  clearPracticeSpawns(): boolean {
    return clearPracticeSpawns(this.o.map);
  }

  /** Clear start point (bind or !clearstart): the current track goes back to the default start. `reply`: as above. */
  clearStartPoint(reply?: (text: string) => void): void {
    const track = this.timer.track;
    const had = clearStartPoint(this.o.map, track);
    // Standing on a practice spawn this attempt can't count anyway: back to the real start straight away.
    const back = had && this.onPracticeSpawn;
    if (back) this.o.restart(track);
    const text = back ? "Start point cleared. You're back at the real one." : had ? "Start point cleared" : "No start point to clear";
    if (reply) reply(text);
    else this.hud.toast(text, 2000, "start-point");
  }

  /**
   * Copy start (copy-start.ts): `replay`'s starting point saved as your start point for its track, checked and stored
   * exactly like !setstart's (a spot you could have stood on and saved). Not mid-run, you're put there straight away,
   * as you'd be standing there after !setstart; mid-run the run goes on and the next restart uses it. `who` names the
   * run in the answer ("hopper", "#3 · hopper"). `reply`: as setStartPoint.
   */
  copyStartPoint(replay: Replay, who: string, reply?: (text: string) => void): boolean {
    const say = (text: string, ms: number) => (reply ? reply(text) : this.hud.toast(text, ms, "start-point"));
    const { core, map } = this.o;
    const zones = this.zones?.zones;
    if (!zones) return say("This map's zones aren't loaded yet.", 2500), false;
    const r = withRestoredState(core, () => {
      const s = runStartPoint(core, replay, zones, map);
      if (!s.ok) return s;
      // The same check as a spot you saved yourself (setStartPoint's `usable`): in the track's start zone here, a
      // restart there settles where it should and the verifier accepts it.
      return resolveStartPoint(core, styleSettings(this.styleFor(s.track)), map, s.track, s.point, zones) ? s : { ok: false as const, reason: "That run's start isn't a spot a restart can use any more." };
    });
    if (!r) return say("Copying a start needs a newer game build. Reload the page.", 3000), false;
    if (!r.ok) return say(r.reason, 3000), false;
    saveStartPoint(map, r.track, r.point);
    const go = this.timer.status !== "running" && (r.track === this.timer.track || !this.modeLock);
    if (go) this.o.restart(r.track);
    say(copiedMessage(who, r.track, go), 3000);
    return true;
  }

  /** This attempt began on a practice spawn and that's all that makes it practice (practice mode says so itself). */
  get onPracticeSpawn(): boolean {
    return this.prac.tool === "spawn" && this.o.map !== TUTORIAL_MAP;
  }

  /** Where R / B put the player for `track` (restart.ts restartTarget: null = the map's own spawn). */
  restartTarget(track: number): RestartPoint | null {
    return restartTarget(this.o.map, this.zones?.zones ?? [], this.spawn, track);
  }

  /** In a start zone of a track with another style: restart where the player stands (clamped into the zone). */
  private switchTrackStyle(yaw = this.o.input.yaw): boolean {
    const s = this.o.core.state();
    const z = touching(s.position, s.crouched, this.zones?.zones ?? [], "start", this.timer.track);
    if (!z) return false;
    this.restartInStart(z, s.position, yaw);
    return true;
  }

  /** Restarts in start zone `z`, in its track's style, at `position` (clamped into the zone), with a fresh recording. */
  private restartInStart(z: Zone, position: readonly number[], yaw: number): void {
    const track = trackOf(z);
    const at = withRestartNames({ position: restartPositionIn(z, position), yaw }, this.o.map, track);
    this.o.restart(track, at);
    this.hud.toast(`${track > 0 ? trackName(track) : "Main track"}, ${styleLabel(this.runStyle)}`, 2000);
  }

  /** B / F4: the next track (main -> bonus 1 -> ... -> last bonus -> main). `reply`: as setStartPoint. */
  restartBonus(reply?: (text: string) => void): void {
    if (this.modeLock) return reply ? reply(this.modeLock) : this.hud.toast(this.modeLock, 2500, "mode-lock");
    const b = this.bonusTracks();
    if (!b.length) {
      if (reply) reply("No bonus on this map");
      else this.hud.toast("No bonus on this map", 2000);
      return;
    }
    this.o.restart(nextTrack(this.timer.track, b));
  }

  /** Changes the selected style (pause menu, map browser, F3) and restarts the current track in it. */
  async setStyle(id: StyleId): Promise<void> {
    if (this.modeLock && id !== this.selectedStyle) {
      this.hud.toast(this.modeLock, 2500, "mode-lock");
      return;
    }
    // A phone runs in Mobile and a computer in anything else (styles.ts playableStyles); every board stays open to both.
    const device = styleDeviceProblem(id, TOUCH_PLAY);
    if (device) return void this.hud.toast(device, 4000, "style-device");
    this.selectedStyle = id;
    setSelectedStyle(id);
    this.ghosts.setStyle(id);
    this.o.restart(this.currentTrack());
    const d = styleDef(id)!;
    this.hud.toast(d.name, 2000); // (the rule lives in the style picker)
    await this.refreshMenu();
  }

  /** F3: next style. */
  cycleStyle(): void {
    void this.setStyle(nextStyle(this.selectedStyle));
  }

  private runMouse = new RunMouseSettings();

  afterStep(u: UserCmd, events: number): PlayerState {
    this.runMouse.feed(this.mouseNow(), this.timer.status === "running");
    const cmd: TickCmd = { forward: u.forwardmove, side: u.sidemove, yaw: u.yaw, pitch: u.pitch, buttons: u.buttons };
    // Jump stats read the timer as it was before the tick (in a start zone; run time at the jump).
    const t = this.timer;
    const ssjAt = { inStart: t.inStart, time: t.status === "running" ? t.ticks() * t.tickInterval : null };
    const measured = t.measuredJumps, perfect = t.perfectJumps;
    const { state, update } = afterStep(this.o.core, this.timer, cmd, events);
    this.afterFlight(events);
    // An Infinite flight landed with the timer armed in, or running, a bonus: that tick may have started the bonus run
    // in Infinite, which can't verify. Restart that bonus at its start point as a Normal attempt instead, before the
    // tick is recorded (flight-landing.ts).
    const bonus = events & EVENT_FLIGHT_LANDED ? landingBonusRestart(this.timer, this.runStyle, (track) => this.styleFor(track)) : null;
    if (bonus !== null) {
      this.o.restart(bonus);
      this.hud.toast(`${trackName(bonus)}, ${styleLabel(this.runStyle)}`, 2000);
      return this.o.core.state();
    }
    const flying = this.flying;
    if (update.started || update.restarted) announcerPolicy.resetAttempt();
    const measuredHop = t.measuredJumps > measured ? t.perfectJumps > perfect : null;
    const scroll = this.runStyle === "scroll" || this.runStyle === "legit";
    const jumpBroken = flying || state.onLadder || !!(events & (EVENT_TELEPORTED | EVENT_RESPAWNED)) || t.status !== "running";
    const broken = this.unranked || jumpBroken;
    const cue = announcerPolicy.tick(prefs.get().audio.announcer, Math.sqrt(state.velocity[0] ** 2 + state.velocity[1] ** 2), scroll ? measuredHop : null, state.grounded, t.tickInterval, broken);
    if (cue && !broken) announce(cue);
    // Perfect jump sound, on the tick that judged the jump; practice too (its jumps are timed all the same).
    perfectSounds.tick(scroll, measuredHop, state.grounded, t.tickInterval, jumpBroken);
    if (update.started) this.runMouse.feed(this.mouseNow(), false);
    this.ssj.feed(cmd, state, events, flying ? { inStart: false, time: null, noclip: true } : ssjAt);
    if (flying) this.movementStats.reset(state);
    else this.movementStats.feed(cmd, state, events, t, { map: this.o.map, style: this.runStyle, track: t.track, practice: this.unranked });
    // v28+ Auto-strafe: the trainer judges the turn the key came from, to the live mouse (StyleFilter.leadView).
    const turnYaw = this.styleFilter.lead ? this.styleFilter.leadView?.yaw ?? NaN : undefined;
    this.hud.tick(cmd, state, events, flying ? { settings: this.settings, noclip: true } : { settings: this.settings, ...(turnYaw !== undefined ? { turnYaw } : {}) }); // HUD: keys overlay / speed graph / jump stats see exactly the simulated command
    // (Past RECORDING_CAP_TICKS nothing more is recorded: capRecording kept what was.)
    const recording = !this.experimentalInput && !this.recordingCapped;
    if (recording) {
      this.recorder.push(cmd.forward, cmd.side, cmd.yaw, cmd.pitch, cmd.buttons, u.look ?? null);
      if (u.nullBinds) this.recorder.nullBinds = true; // header.nullBinds: the anticheat expects instant key switches
      if (u.timed) this.recorder.timedInput = true; // header.timedInput: per-tick input isn't frame-sampled
      if (u.timedPresses) this.recorder.timedPresses = true; // header.timedPresses: nor are jump, duck, the wheel, turn binds
      if (u.wRelease) this.recorder.wRelease = true; // header.wRelease: forward let go on jumps by the setting
      this.recorder.maybeCheckpoint(state.tick, state.position, state.velocity);
    }
    // The live frames are the PB ghost's (and the Segmented history's, which fills at 4 h): a run past the leaderboard's
    // limit is never a PB, so they stop there (24 bytes a tick on a run of many hours).
    if (state.tick <= RANKED_MAX_TICKS) this.pushFrame(state, cmd, events);
    if (recording) {
      // The tick goes into the history too, so a checkpoint load can rebuild the recording (segments.ts).
      const o = state.tick * FRAME_STRIDE;
      this.segLog.push({ forward: cmd.forward, side: cmd.side, yaw: cmd.yaw, pitch: cmd.pitch, buttons: cmd.buttons, look: u.look ?? null, frame: this.liveFrames, frameAt: o, frameEvents: this.liveFrameEvents[state.tick] });
      if (state.tick % this.recorder.checkpointInterval === 0) this.segLog.checkpoint(state.position, state.velocity);
      if (!this.prac.replayLoss) this.tas?.keep(this.live);
      this.watchLength();
    }
    // A practice attempt (practice mode, third person, a lesson, scripted commands, the debug hook) is never submitted,
    // so it never beats either: a run that turns into practice drops its session.
    if (update.restarted || update.stopped || this.unranked) this.clock.stop();
    if (update.stopped) {
      announcerPolicy.resetAttempt();
      this.view.reset();
      this.hud.toast("Run stopped: anti-skip zone. Return to start.", 4000);
    }
    // Back in a start zone after a checkpoint teleport or noclip: the timer resets there as if for a new run, but the
    // attempt stays practice until a restart (attempt.ts). Said once per attempt, when the timer goes back to the start
    // after being out of it (not right after a teleport into the zone).
    if (this.prac.tool && this.prac.tool !== "spawn" && !this.prac.mode && this.practiceStartHint !== "said") {
      const atStart = t.inStart && t.status === "idle";
      if (!atStart) this.practiceStartHint = "armed";
      else if (this.practiceStartHint === "armed") {
        this.practiceStartHint = "said";
        this.hud.toast(practiceStartLine(restartKey(), this.prac.tool, NO_RESTART_KEY), 4000, "practice");
      }
    }
    if (update.started) {
      // The map's attempts on this device (map-time.ts): every timer start but practice's.
      if (!this.prac.practice && this.o.map !== TUTORIAL_MAP) mapTime.attempt(this.o.map);
      this.ensurePBGhost();
      this.watch.start((now, windowMs) => this.o.input.filter.stats.pollHz(now, windowMs));
      // Run session (run-clock.ts): heartbeats over the commands recorded from the timer's start tick (the replay's
      // header.startTick: the recorder and the sim count ticks from the same reset). Not for practice (above).
      // Segmented runs rewind on purpose, which is what the heartbeats exist to catch (run-clock.ts): none for them.
      if (!this.unranked) this.runAttempt = this.attempts.start(this.o.map, this.timer.track, this.runStyle);
      if (!this.unranked && !isSegmented(this.runStyle)) {
        this.clock.start({
          map: this.o.map, track: this.timer.track, style: this.runStyle, startTick: this.timer.startTick,
          length: () => this.recorder.length, fold: (h, from, to) => this.recorder.fold(h, from, to),
          attempt: this.runAttempt ?? undefined,
        });
      }
      this.ghosts.onRunStart();
      runSounds.start();
      if (this.medalOf(0)) runSounds.needMedals();
      this.loadWorldRecord();
      this.view.startRun(this.timer.track); // the start zone's curtain drops
    }
    if (update.split) this.onSplit(update.split);
    if (update.finished) {
      // Finish sting right away (the replay encode below is async): bigger for a PB.
      // (A finish under the minimum length is never a PB or a record: finishTooShort.)
      const pb = getPB(this.o.map, this.runStyle, this.timer.track);
      const counts = !this.unranked && !tooShort(this.timer.endTick - this.timer.startTick);
      const medal = counts ? this.medalOf(this.timer.timeMs()) : null;
      runSounds.finish(medal && medal.now !== medal.before ? "medal" : counts && (!pb || this.timer.timeMs() < pbMs(pb)) ? "pb" : "normal", !!medal);
      this.view.finish(this.timer.track, counts && this.hud.beatsRecord(this.timer.time())); // the end zone flares
      noteStall("run-finish");
      void this.finish(state);
    }
    return state;
  }

  /** After a step: whether the core flew it (Infinite noclip), and one line when a landing is stuck in a wall. */
  private afterFlight(events: number): void {
    this.flying = (events & EVENT_FLIGHT) !== 0;
    if (this.flying) this.prac.flew(); // (a start point set after a flight is a practice spawn)
    if (!this.flying || this.flightOn) this.flightStuckSaid = false;
    else if (!this.flightStuckSaid) {
      this.flightStuckSaid = true;
      this.hud.toast("You're inside a wall. Fly out of it to land.", 4000, "practice", "bad");
    }
  }

  /**
   * Stage/checkpoint reached: its delta to the PB's split pops at the crosshair (hud.split); a toast only when the HUD
   * can't show it (split element off, UI hidden).
   */
  private onSplit(sp: Split): void {
    const t = this.timer;
    const pb = getPB(this.o.map, this.runStyle, t.track);
    const pbTicks = pb?.splits?.find((s) => s[0] === sp.index)?.[1];
    const delta = pbTicks !== undefined ? (sp.ticks - pbTicks) * t.tickInterval : null;
    runSounds.split(delta); // pitch up when ahead of the PB
    if (this.hud.split(delta)) return;
    const label = sp.kind === "stage" ? `Stage ${sp.index}` : `Checkpoint ${sp.index}`;
    this.hud.toast(`${label}: ${formatTime(sp.ticks * t.tickInterval)}${delta !== null ? ` (${formatDelta(delta)})` : ""}`, 2500, "split"); // each split replaces the last
  }

  // --- the world record of the board being run, for the provisional WR at the finish (hud/result.ts). Read once per
  // map / style / track per session (a one-row board read), when a run on it first starts, or at a restart onto it
  // while the HUD's World record element is on.
  /**
   * What a finish in `ms` does for your medal here (map-medals.ts), from what the page already read: the result shows it
   * at once and the verdict only confirms it. Null: this run can't earn one.
   */
  private medalOf(ms: number): MedalResult | null {
    return this.unranked ? null : medalResult(this.o.map, this.runStyle, this.timer.track, ms);
  }

  private wrKey = "";
  /** That world record (seconds; null: none known yet), for auto restart. */
  private wrTime: number | null = null;

  private loadWorldRecord(track = this.timer.track): void {
    const key = `${this.o.map}|${this.runStyle}|${track}`;
    if (key === this.wrKey) return;
    this.wrKey = key;
    this.wrTime = null;
    this.hud.setWorldRecord(null);
    if (this.o.map === TUTORIAL_MAP || !api.available()) return;
    // (Shared with the WR ghost's read of the same board, shared-reads.ts.)
    void worldRecord(this.o.map, this.runStyle, track)
      .then((top) => {
        if (this.wrKey !== key) return;
        this.wrTime = top?.time ?? null;
        this.hud.setWorldRecord(this.wrTime);
      })
      .catch(() => {});
  }

  // --- auto restart (Settings -> Keys -> Auto restart; auto-restart.ts decides, main.ts restarts like the R key)

  /** Counts resets: auto restart acts once per attempt. */
  private attempt = 0;

  /**
   * Which run this is, for a "do it again" confirmation (run-guard.ts AskAgain, !s, spectating): the attempt (a core
   * reset makes a new one) and the timer's start tick (a start zone starts a new run without one). A start tick alone
   * repeats after a restart, so a confirmation could carry over to the next run.
   */
  get runKey(): string {
    return `${this.attempt}:${this.timer.startTick}`;
  }

  /** This attempt as auto restart sees it. `blocked`: main.ts's own reasons (the tutorial owns the restart keys). */
  autoRestartRun(when: AutoRestartWhen, blocked: boolean): AutoRestartRun {
    const t = this.timer;
    const board = { map: this.o.map, style: this.runStyle, track: t.track };
    return {
      attempt: this.attempt,
      status: t.status,
      time: t.ticks() * t.tickInterval,
      target: this.autoRestartTarget(when),
      unranked: this.unranked,
      // A !race duel on this board: restarting there would throw the race away (net/race.ts).
      blocked: blocked || currentRace(board) !== null,
    };
  }

  private autoRestartTarget(when: AutoRestartWhen): number | null {
    const t = this.timer;
    if (when === "pb") return getPB(this.o.map, this.runStyle, t.track)?.time ?? null;
    // (Read for this run's board when it started: loadWorldRecord.)
    if (when === "wr") return this.wrTime;
    if (when === "ghost") {
      // The custom ghost you're racing on this track, while it's shown.
      const p = prefs.get();
      return p.showGhost && p.ghost.custom ? (this.ghosts.get("custom", t.track)?.time ?? null) : null;
    }
    return null;
  }

  /**
   * Cosmetic event (a carrot swing, viewmodel/events.ts kinds) at the current tick: stored in the replay's cosmetic
   * trailer so replays and ghosts show it in third person. Never touches the recorded commands.
   */
  recordCosmetic(kind: number): void {
    if (this.experimentalInput) return;
    this.recorder.event(kind);
    this.segLog.event(kind);
  }

  /**
   * Starts a new recording. Its turn binds turn at the Settings speeds from its first command to its last: the replay
   * records one cl_yawspeed / cl_anglespeedkey (header.turnSpeed) and the anticheat checks every turn against it.
   */
  private newRecording(): void {
    this.recorder.clear();
    this.pastRankedSaid = this.recordingCapped = false;
    this.applyTurnSpeed();
  }

  /** The Settings turn speeds the live one last answered to (applyTurnSpeed, or a load that put another one back). */
  private turnSpeedSeen: TurnSpeed | null = null;
  private turnSpeedPref(): TurnSpeed {
    return turnSpeedOf(prefs.get().yawSpeed, prefs.get().angleSpeedKey);
  }

  /**
   * Settings changed, maybe the turn speeds (main.ts calls this on every change): new ones apply now to an attempt that
   * is never submitted, else from the next restart. A practice recording that already holds turns at the old speed can't
   * name both in its header, so it never goes to Segmented (attempt.ts submitSegmentedProblem) until a load of a
   * checkpoint from before the change.
   */
  turnSpeedChanged(): void {
    const t = this.turnSpeedPref();
    if (!this.unranked || (this.turnSpeedSeen && sameTurnSpeed(t, this.turnSpeedSeen))) return;
    if (this.recorder.turnSpeed && !sameTurnSpeed(t, this.recorder.turnSpeed) && this.recorder.pressed(TURN_HOLD_BITS)) this.segLog.tainted = true;
    this.applyTurnSpeed();
  }
  private applyTurnSpeed(): void {
    const t = this.turnSpeedPref();
    this.turnSpeedSeen = t;
    this.o.input.turnSpeed = { ...t };
    this.recorder.turnSpeed = { ...t };
  }
  /**
   * A checkpoint load rebuilt the recording with the turn speeds it was saved with (SegmentLog.load): the binds turn at
   * those again, or the ticks to come would turn at a speed the replay's header doesn't say, which is what forged input
   * looks like. A changed setting waits for the next restart or the next change.
   */
  private turnSpeedLoaded(): void {
    const t = this.recorder.turnSpeed ?? DEFAULT_TURN_SPEED;
    const pref = this.turnSpeedPref();
    if (!sameTurnSpeed(t, this.o.input.turnSpeed) && !sameTurnSpeed(t, pref)) this.hud.toast("Turn speed is back to what it was at this checkpoint. Restart to use your new one.", 4000, "turn-speed");
    this.o.input.turnSpeed = { ...t };
    this.turnSpeedSeen = pref;
  }

  /** Inspect event (replay.ts INSPECT_* kinds) at the current tick: the replay's inspect trailer, for third person. */
  recordInspect(kind: number): void {
    if (this.experimentalInput) return;
    this.recorder.inspectEvent(kind);
    this.segLog.event(kind, true);
  }

  onReset(): void {
    if (this.timer.status !== "idle") this.hud.restarted(); // the digits roll back (a restart with time on the clock)
    this.clientResult++;
    this.attempt++;
    this.lessonPractice = this.scripted = this.freeGun = false;
    this.flightOn = this.flying = this.flightStuckSaid = false; // (the core reset ended any flight)
    // A fresh recording from a core reset: the only way back from a practice attempt (attempt.ts).
    if (this.prac.reset()) this.attempts.practiceExit(this.o.map);
    this.practiceStartHint = "off";
    this.hud.resetTicks(); // HUD
    this.attempts.reset(this.o.map, this.timer.track, this.runStyle);
    this.timer.reset();
    announcerPolicy.resetAttempt();
    this.clock.stop();
    this.styleFilter.reset();
    this.newRecording();
    this.ghosts.onReset();
    // The HUD's world record follows the board you restart onto (a style switch, B / M); only read when it's shown.
    if (prefs.get().hud.layout.wr.on) this.loadWorldRecord(this.currentTrack());
    const s = this.o.core.state();
    this.ssj.reset(s);
    this.movementStats.reset(s);
    this.pushFrame(s, { forward: 0, side: 0, yaw: s.teleportAngles[1], pitch: s.teleportAngles[0], buttons: 0 });
    // A new path in the history (its checkpoints from earlier attempts stay loadable); a full one starts over, and so
    // does one no checkpoint holds a path in.
    if (this.segLog.full || !this.segLog.holding) this.segLog.clear();
    this.segLog.begin(this.liveFrames.subarray(s.tick * FRAME_STRIDE, (s.tick + 1) * FRAME_STRIDE), this.liveFrameEvents[s.tick]);
    this.tas?.restarted(this.live);
    this.rewoundFrom = null;
  }

  private pushFrame(s: PlayerState, c: TickCmd, events = 0): void {
    this.putFrame(s.tick, [s.position[0], s.position[1], s.position[2], frameFlags(s), c.yaw, c.pitch], events & (EVENT_JUMPED | EVENT_TELEPORTED));
  }

  /** Writes the live frame of `tick` (FRAME_STRIDE values) and its jump / teleport events. */
  private putFrame(tick: number, frame: ArrayLike<number>, events: number): void {
    const o = tick * FRAME_STRIDE;
    if (o + FRAME_STRIDE > this.liveFrames.length) {
      const b = new Float32Array(Math.max(grownLength(this.liveFrames.length / FRAME_STRIDE) * FRAME_STRIDE, o + FRAME_STRIDE));
      b.set(this.liveFrames);
      this.liveFrames = b;
      const eventBuffer = new Uint8Array(b.length / FRAME_STRIDE);
      eventBuffer.set(this.liveFrameEvents);
      this.liveFrameEvents = eventBuffer;
    }
    this.liveFrames.set(frame, o);
    this.liveFrameEvents[tick] = events;
  }

  /**
   * The recording as a replay, ending with a checkpoint of the state now. `live`: the attempt goes on (a practice replay
   * kept mid-attempt), so that checkpoint goes in the copy only and the recording a real run submits later is untouched.
   */
  private buildReplay(endTick: number, live = false): Replay {
    if (this.experimentalInput) throw new Error("Experimental input uses local diagnostic export only; replay protocol is unverified");
    const s = this.o.core.state();
    if (!live) this.recorder.addCheckpoint(s.tick, s.position, s.velocity);
    const replay = this.recorder.build({
      map: this.o.map,
      mapSha256: this.mapSha256,
      settings: this.settings,
      style: this.runStyle,
      prespeedCap: this.timer.options.prespeedCap,
      timerRules: this.timer.rules,
      startTick: this.timer.status === "idle" ? 0 : this.timer.startTick,
      endTick,
      track: this.timer.track,
      spawn: restartPoint(this.o.core),
      zones: this.zones?.zones ?? [],
      clientBuild: this.clientBuild,
      player: this.player,
      recordedAt: Date.now(),
    });
    // Cosmetic trailer: the knife / finish / gloves, the hop effect and the colourway this run was played with (replays
    // and ghosts show them); the knife and finish are the ones held, the knife pool's pick when a pool is active (it only moves on at a
    // map load or a restart, so it's the one held through the run).
    replay.loadout = { ...recordedHop(getHeldLoadout()), ...recordedOutfit() };
    return live ? withFinalCheckpoint(replay, s) : replay;
  }

  private async finish(state: PlayerState): Promise<void> {
    this.segmentedOffer = null; // (a practice finish offers its own)
    if (this.experimentalInput) return this.finishPractice();
    // A practice attempt never gets near the upload: its recording went through a teleport or noclip.
    const route = finishRoute({ practice: this.prac.practice, unranked: this.unranked, ticks: this.timer.endTick - this.timer.startTick });
    if (route === "practice") return this.finishPractice();
    // Longer than the leaderboard takes (run-limits.ts): kept on this device, never uploaded.
    if (this.recordingCapped || pastRanked(this.recorder.length)) return this.finishUnrankable();
    // A start and finish a tick or two apart (stacked zones): the server refuses it, so no time, PB or upload.
    if (route === "too_short") return this.finishTooShort();
    const pbOwner = pbAccount();
    const pbEpoch = accountGeneration();
    const watched = this.watch.stop();
    const beats = this.clock.finish();
    const t = this.timer;
    const mouse = TOUCH_PLAY ? null : this.runMouse.snapshot(); // (a finger has no DPI or mouse sensitivity)
    const replay = this.buildReplay(t.endTick);
    const frames = this.liveFrames.slice(0, (state.tick + 1) * FRAME_STRIDE);
    const frameEvents = this.liveFrameEvents.slice(0, state.tick + 1);
    const time = t.time();
    const track = t.track;
    const style = this.runStyle;
    const pb = getPB(this.o.map, style, track);
    const ticks = t.endTick - t.startTick;
    // (A practice run is never a PB: third person, the debug hook, a lesson, scripted commands.)
    const newPB = !this.unranked && (!pb || t.timeMs() < pbMs(pb));
    const pbDate = Date.now();
    // The finished run's stats, read now: a Segmented checkpoint load during the encode below puts the same timer back
    // to an earlier point of the run (segmentRestored).
    const done = { jumps: t.jumps, strafes: t.strafes, sync: t.syncPercent(), splits: t.splits.map((s): [number, number] => [s.index, s.ticks]) };
    const summary = this.clientSummary(newPB);
    const bytes = await encodeReplay(replay);
    if (this.experimentalInput) return; // opt-in while encoding invalidates this completion
    this.lastRun = { replay, bytes };
    // --- UI: end-of-run card (submission status: this.hud.setSubmission(...)) ---
    this.hud.runFinished({
      time, previousPB: pb?.time ?? null, newPB, jumps: done.jumps, strafes: done.strafes, sync: done.sync,
      style: styleLabel(style), fun: isFunStyle(style), toolStrafed: toolStrafed(style, done.strafes), track: track ? trackName(track) : null, onMap: this.onMap(),
      medal: route === "unranked" ? null : this.medalOf(Math.round(time * 1000)),
    });
    const clientResult = ++this.clientResult;
    const archive = (verified = false) => this.experimentalInput ? Promise.resolve() : saveClientRun({ ...summary, verified }).then((id) =>
      clientResultSettled(id, () => this.clientResult === clientResult && this.timer === t && t.status === "finished" && this.lastRun?.replay === replay));
    // --- /UI ---
    // (Bonus runs are timed and stored separately: PB, replay and ghost keyed by track. The result says "Bonus 1".)
    if (route === "unranked") {
      // Live third person, the debug hook, a tutorial lesson or scripted commands: a practice run. Watchable /
      // exportable, but not ranked and not a PB.
      void archive();
      const reason = this.practiceReason ?? "practice run";
      this.hud.setSubmission({ id: "", status: "rejected", reason });
      this.onSubmission?.({ id: "", status: "rejected", reason });
      await this.refreshMenu();
      return;
    }
    if (newPB && pbEpoch === accountGeneration()) {
      setPB({
        map: this.o.map,
        owner: pbOwner,
        style,
        track,
        ticks,
        time,
        date: pbDate,
        jumps: done.jumps,
        strafes: done.strafes,
        sync: done.sync,
        splits: done.splits,
      });
      void savePBReplay(this.o.map, style, bytes, track, pbOwner, pbDate).catch((e) => console.warn("PB replay storage:", e));
      if (pbOwner === pbAccount()) this.ghosts.setPB(track, frames, replay, t.startTick, t.endTick, frameEvents);
    }
    // Online: upload for server-side verification (guest identity issued automatically); status shows on the end card.
    // The upload goes out at once; the self-check (selfcheck.ts) re-simulates the same bytes in a worker meanwhile and
    // its diagnostics are attached to the run afterwards. A reload offered for a newer build (update.ts) waits for the
    // upload.
    let uploaded!: (id: string) => void;
    const upload = new Promise<string>((r) => (uploaded = r));
    holdReload(upload);
    void submitAndTrack(bytes, (m, ms) => this.hud.toast(m, ms), (st) => {
      this.hud.setSubmission(st, this.clientResult === clientResult); // (another run may have finished meanwhile)
      if (st.status === "rejected" && newPB) rejectPB(this.o.map, style, track, pbDate, pbOwner);
      // A guest's first finish or PB, now safely on the server: the "Keep this run" line.
      if (st.status === "verified" && newPB) void keepRunOffer().then((line) => line && this.hud.setKeepRun(line));
      this.onSubmission?.(st);
      if (st.status !== "submitting") uploaded("id" in st ? st.id : "");
      // Kept on this device until the server has it, with its run-session tokens; a failed upload is retried once
      // (uploads.ts).
    }, { map: this.o.map, style, track, time, beats, mouse }).then(
      (verdict) => archive(verdict?.status === "verified"),
      () => archive(),
    ).finally(() => uploaded(""));
    if (api.available()) {
      void reportRun({ check: this.physics.check(bytes), upload, watched, input: this.o.input, wasm: this.clientBuild, play: this.runPlay(watched.pollHz) });
    }
    runEnded();
    await this.refreshMenu();
  }

  /**
   * The player's side of the finished run for its stats card (selfcheck.ts RunPlay): its attempt on the map on this
   * device (the start was counted already) and the time played there, its attempt on the board this session, the frame
   * cap, the turn speed when it isn't the default, the mouse's polling rate over the run and the graphics settings.
   */
  private runPlay(pollHz?: number): RunPlay {
    const on = this.onMap();
    const a = this.runAttempt;
    const cap = this.frameCap();
    const gfx = this.graphics();
    const t = this.recorder.turnSpeed;
    const turned = t && (t.yawSpeed !== DEFAULT_TURN_SPEED.yawSpeed || t.angleSpeedKey !== DEFAULT_TURN_SPEED.angleSpeedKey);
    return {
      ...(on && on.attempts > 0 ? { attempt: on.attempts, seconds: Math.round(on.seconds) } : {}),
      ...(a ? { session: a[0], sessionSeconds: a[3] } : {}),
      ...(cap ? { frameCap: cap } : {}),
      ...(turned ? { turn: { yawSpeed: t.yawSpeed, angleSpeedKey: t.angleSpeedKey } } : {}),
      ...(pollHz ? { pollHz } : {}),
      ...(TOUCH_PLAY ? { touch: true as const } : pitchPlay(this.o.input.settings)),
      ...(gfx ? { gfx } : {}),
    };
  }

  /** The map's attempts and time on this device, for the result (not on the tutorial). */
  private onMap(): MapTimes | undefined {
    return this.o.map === TUTORIAL_MAP ? undefined : mapTime.get(this.o.map);
  }

  private clientSummary(personalBest: boolean): ClientRunSummary {
    return {
      mapId: this.o.map, mapName: this.o.map, style: this.runStyle,
      timeMs: this.timer.time() * 1000, ticks: this.timer.ticks(), tickRate: 1 / this.timer.tickInterval,
      personalBest, verified: false,
      mode: this.unranked ? "practice" : this.multiplayer ? "multiplayer" : "solo",
    };
  }

  /**
   * A practice finish (practice mode, a checkpoint teleport, noclip, a practice spawn): the end card for your own
   * reference, never a PB, a ghost or an upload. When the recording plays back (practiceReplayLoss) it's kept on this
   * device as a practice replay (practice-mode/replays.ts) and becomes the last run (V); otherwise the card says why not.
   */
  private async finishPractice(): Promise<void> {
    const watched = this.watch.stop();
    this.clock.stop();
    this.segmentedOffer = null;
    const t = this.timer;
    const pb = getPB(this.o.map, this.runStyle, t.track);
    const loss = this.practiceReplayLoss();
    this.hud.runFinished({
      time: t.time(), previousPB: pb?.time ?? null, newPB: false, jumps: t.jumps, strafes: t.strafes, sync: t.syncPercent(),
      style: styleLabel(this.runStyle), track: t.track ? trackName(t.track) : null, noReplay: loss !== null, onMap: this.onMap(),
    });
    const clientResult = ++this.clientResult;
    if (!this.experimentalInput) void saveClientRun(this.clientSummary(false)).then((id) => clientResultSettled(id, () => this.clientResult === clientResult && this.timer === t && t.status === "finished"));
    const reason = this.practiceReason ?? "practice mode";
    const replay = loss === null ? this.buildReplay(t.endTick) : null;
    const line = this.experimentalInput ? reason : replay ? `${reason}. Replay kept on this device` : `${reason}. No replay: ${loss}`;
    this.hud.setSubmission({ id: "", status: "rejected", reason: line });
    this.onSubmission?.({ id: "", status: "rejected", reason: line });
    if (!replay) return;
    const time = t.time();
    // Actual segments (attempt.ts submitSegmentedProblem): offered for the Segmented board, sent only if the player
    // chooses (submitSegmented). Read before the encode: a load or restart meanwhile changes the attempt.
    const offer = this.segmentedProblem() === null
      ? {
          replay: asSegmented(replay), time, timeMs: t.timeMs(), ticks: t.endTick - t.startTick, track: t.track, result: clientResult, watched, mouse: this.runMouse.snapshot(),
          stats: { jumps: t.jumps, strafes: t.strafes, sync: t.syncPercent(), splits: t.splits.map((s): [number, number] => [s.index, s.ticks]) },
        }
      : null;
    const bytes = await encodeReplay(replay);
    this.lastRun = { replay, bytes, practice: true };
    if (offer && this.clientResult === clientResult) {
      this.segmentedOffer = offer;
      this.hud.setCardExtra(h("div.endcard-sub.ok", null, "Counts for Segmented: type !submitseg to submit it"));
    }
    await this.keepPracticeReplay(replay, bytes, { time, at: null });
  }

  /**
   * Why this attempt's recording can't go to the Segmented board now (attempt.ts submitSegmentedProblem), or null when it
   * can. Only asked of a practice attempt: a real one submits to its own board.
   */
  segmentedProblem(): string | null {
    return submitSegmentedProblem({
      style: this.runStyle,
      trackProblem: trackStyleProblem(this.o.map, this.timer.track, "segmented") ?? (this.o.map === TUTORIAL_MAP ? "tutorial" : null),
      loads: this.recorder.segments.length,
      replayLoss: this.practiceReplayLoss(),
      tainted: this.segLog.tainted,
      spawn: this.prac.spawnUsed,
      slowed: this.prac.timescale !== null,
      other: this.otherPracticeReason,
      tooLong: pastRanked(this.recorder.length),
    });
  }

  /** A phone on a track whose board takes one computer style (the tutorial's final course): the run has no board to go to. */
  private get offBoard(): boolean {
    return TOUCH_PLAY && trackStyleProblem(this.o.map, this.timer.track, this.runStyle) !== null;
  }

  /**
   * Why this attempt is practice apart from practice mode and the practice tools (third person, a gun, scripted input,
   * the debug hook, a lesson, experimental input), or null. A Segmented load doesn't undo these.
   */
  private get otherPracticeReason(): string | null {
    if (this.experimentalInput) return "experimental input";
    return practiceReason({ touch: TOUCH_PLAY, style: this.runStyle, propsMissing: this.o.propsMissing, debug: this.debug, thirdPerson: this.practice, scripted: this.scripted, lesson: this.lessonPractice, freeGun: this.freeGun, offBoard: this.offBoard });
  }

  /** The last practice finish, when it was actual segments: what !submitseg sends. Used once; any finish replaces it. */
  private segmentedOffer: {
    replay: Replay; time: number; timeMs: number; ticks: number; track: number; result: number;
    watched: ReturnType<RunWatch["stop"]>; mouse: ReturnType<RunMouseSettings["snapshot"]>;
    stats: { jumps: number; strafes: number; sync: number; splits: [number, number][] };
  } | null = null;

  /** The pause menu's "Submit to Segmented": the last practice finish can go there. */
  get canSubmitSegmented(): boolean {
    return this.segmentedOffer !== null;
  }

  /**
   * !submitseg and the pause menu: the last practice finish (when it was actual segments) uploaded to the Segmented
   * board, verified like any Segmented run. A PB there is kept like one; the current style's PB and ghosts aren't
   * touched. Returns the line to show.
   */
  async submitSegmented(): Promise<string> {
    const o = this.segmentedOffer;
    if (!o) return "Nothing to submit. Finish a practice run that loaded checkpoints, with no noclip after the last load.";
    if (!api.available()) return "Leaderboards are offline. Try again when they're back.";
    this.segmentedOffer = null;
    const map = this.o.map, style = "segmented", track = o.track, time = o.time;
    const pbOwner = pbAccount();
    const pbEpoch = accountGeneration();
    const pb = getPB(map, style, track);
    const newPB = !pb || o.timeMs < pbMs(pb);
    const pbDate = Date.now();
    const bytes = await encodeReplay(o.replay);
    if (newPB && pbEpoch === accountGeneration()) {
      setPB({ map, owner: pbOwner, style, track, ticks: o.ticks, time, date: pbDate, ...o.stats });
      void savePBReplay(map, style, bytes, track, pbOwner, pbDate).catch((e) => console.warn("PB replay storage:", e));
    }
    // The end card shows the status while it's still this finish's; otherwise one line when it's settled.
    const onCard = () => this.clientResult === o.result && this.hud.cardShown;
    let uploaded!: (id: string) => void;
    const upload = new Promise<string>((r) => (uploaded = r));
    holdReload(upload);
    void submitAndTrack(bytes, (m, ms) => this.hud.toast(m, ms), (st) => {
      if (onCard()) this.hud.setSubmission(st);
      if (st.status === "rejected" && newPB) rejectPB(map, style, track, pbDate, pbOwner);
      if (st.status !== "submitting") uploaded("id" in st ? st.id : "");
      if (!onCard() && (st.status === "verified" || st.status === "rejected")) this.hud.toast(st.status === "verified" ? "Segmented run verified" : `Segmented run rejected${st.reason ? `: ${st.reason}` : ""}`, 4000);
    }, { map, style, track, time, mouse: o.mouse }).finally(() => uploaded(""));
    void reportRun({ check: this.physics.check(bytes), upload, watched: o.watched, input: this.o.input, wasm: this.clientBuild, play: this.runPlay(o.watched.pollHz) });
    if (onCard()) this.hud.setCardExtra(null);
    await this.refreshMenu();
    return "Submitting to Segmented";
  }

  /**
   * Each recorded tick: past the leaderboard's limit while the timer runs, the HUD says so once (again only if a
   * Segmented load takes the recording back under it); at RECORDING_CAP_TICKS recording stops (capRecording).
   */
  private watchLength(): void {
    const n = this.recorder.length;
    if (n >= RECORDING_CAP_TICKS) return void this.capRecording();
    if (!pastRanked(n)) {
      this.pastRankedSaid = false;
      return;
    }
    if (this.pastRankedSaid || this.timer.status !== "running" || this.unranked) return;
    this.pastRankedSaid = true;
    this.hud.toast(PAST_RANKED_LINE, 10_000, "long-run");
  }

  /**
   * The recording reached RECORDING_CAP_TICKS (the browser's memory, run-limits.ts): it stops there, and what was recorded
   * is kept on this device like a run over the leaderboard's limit (and is the last run: Esc, Replays, Export last run).
   * The attempt plays on; its finish says the recording stopped.
   */
  private async capRecording(): Promise<void> {
    if (this.recordingCapped) return;
    this.recordingCapped = true;
    this.clock.stop();
    const t = this.timer;
    const replay = this.buildReplay(t.status === "finished" ? t.endTick : 0, true);
    const bytes = await encodeReplay(replay);
    if (this.experimentalInput) return;
    this.lastRun = { replay, bytes, ...(this.unranked ? { practice: true } : {}) };
    const kept = this.keepLongReplay(replay, bytes, { time: null, at: t.status === "running" ? t.time() : null });
    holdReload(kept.then(() => ""));
    const where = (await kept) ? "The run so far is saved to your replays." : "Esc, Replays, Export last run saves the run so far.";
    this.hud.toast(`Recording stopped at ${RECORDING_CAP_HOURS} hours (the browser's memory). ${where}`, 12_000, "long-run");
    await this.refreshMenu();
  }

  /**
   * A finish under the leaderboard's minimum (run-limits.ts MIN_RUN_TICKS: stacked start and end zones): the end card
   * without a time or a PB, and one line saying why. Never uploaded (the server refuses it), never a PB or a ghost; the
   * replay is still the last run, to watch.
   */
  private async finishTooShort(): Promise<void> {
    this.watch.stop();
    this.clock.stop();
    const t = this.timer;
    const pb = getPB(this.o.map, this.runStyle, t.track);
    this.hud.runFinished({
      time: t.time(), previousPB: pb?.time ?? null, newPB: false, tooShort: true, jumps: t.jumps, strafes: t.strafes, sync: t.syncPercent(),
      style: styleLabel(this.runStyle), track: t.track ? trackName(t.track) : null, onMap: this.onMap(),
    });
    const clientResult = ++this.clientResult;
    void saveClientRun(this.clientSummary(false)).then((id) => clientResultSettled(id, () => this.clientResult === clientResult && this.timer === t && t.status === "finished"));
    this.hud.setSubmission({ id: "", status: "rejected", reason: TOO_SHORT_LINE });
    this.onSubmission?.({ id: "", status: "rejected", reason: TOO_SHORT_LINE });
    const replay = this.buildReplay(t.endTick);
    const bytes = await encodeReplay(replay);
    if (this.experimentalInput) return;
    this.lastRun = { replay, bytes };
    runEnded();
    await this.refreshMenu();
  }

  /**
   * A finish too long for the leaderboard (run-limits.ts): the end card, then the replay kept on this device (with the
   * practice replays, outside their caps) and as the last run. Never uploaded, never a PB or a ghost.
   */
  private async finishUnrankable(): Promise<void> {
    this.watch.stop();
    this.clock.stop();
    const t = this.timer;
    const pb = getPB(this.o.map, this.runStyle, t.track);
    this.hud.runFinished({
      time: t.time(), previousPB: pb?.time ?? null, newPB: false, jumps: t.jumps, strafes: t.strafes, sync: t.syncPercent(),
      style: styleLabel(this.runStyle), track: t.track ? trackName(t.track) : null, onMap: this.onMap(),
    });
    const clientResult = ++this.clientResult;
    void saveClientRun(this.clientSummary(false)).then((id) => clientResultSettled(id, () => this.clientResult === clientResult && this.timer === t && t.status === "finished"));
    const say = (line: string) => {
      this.hud.setSubmission({ id: "", status: "rejected", reason: line });
      this.onSubmission?.({ id: "", status: "rejected", reason: line });
    };
    const over = `over ${RANKED_MAX_HOURS} hours, the leaderboard's limit`;
    if (this.recordingCapped) {
      // (capRecording kept the first RECORDING_CAP_HOURS hours already.)
      say(`${over}. The recording stopped at ${RECORDING_CAP_HOURS} hours; that part is in your replays`);
      return;
    }
    const replay = this.buildReplay(t.endTick);
    const bytes = await encodeReplay(replay);
    if (this.experimentalInput) return;
    this.lastRun = { replay, bytes };
    const kept = this.keepLongReplay(replay, bytes, { time: t.time(), at: null });
    holdReload(kept.then(() => ""));
    say((await kept) ? `${over}. Saved to your replays (Esc, Replays: Export last run downloads it)` : `${over}. Couldn't save it on this device: Esc, Replays, Export last run downloads it`);
    runEnded();
    await this.refreshMenu();
  }

  /** A run too long for the leaderboard, kept with the practice replays (outside their caps). False if it couldn't be. */
  private async keepLongReplay(replay: Replay, bytes: Uint8Array, when: { time: number | null; at: number | null }): Promise<boolean> {
    const h = replay.header;
    return !!(await practiceReplays.keep(bytes, { map: h.map, style: replayStyle(h), track: h.track ?? 0, ...when, teleports: replay.segments?.length ?? 0, long: true }).catch(() => null));
  }

  /**
   * Why the recording since the reset can't be kept as a practice replay now (a phrase for "No replay: ..."), or null
   * when every command from the reset plays back to where the player is (attempt.ts replayLoss).
   */
  practiceReplayLoss(): string | null {
    if (this.experimentalInput) return "experimental input";
    if (this.recordingCapped) return `the recording stopped at ${RECORDING_CAP_HOURS} hours (that part is in your replays)`;
    const loss = this.prac.replayLoss;
    if (loss === "noclip") return "noclip can't be played back";
    if (loss === "speed") return "a teleport that reset your speed can't be played back";
    if (loss || this.recorder.length !== this.o.core.state().tick) return "that teleport can't be played back";
    if (!this.recorder.length) return "nothing recorded yet";
    return null;
  }

  /**
   * !keepreplay and the pause menu: this attempt so far kept as a practice replay, also one that never finishes (a route
   * test). Works in any attempt whose recording plays back; a real run carries on untouched (buildReplay `live`).
   * Returns the line to show.
   */
  async keepAttempt(): Promise<string> {
    const loss = this.practiceReplayLoss();
    if (loss) return `Can't keep this attempt: ${loss}.`;
    const t = this.timer;
    const done = t.status === "finished";
    const replay = this.buildReplay(done ? t.endTick : 0, true);
    const when = { time: done ? t.time() : null, at: t.status === "running" ? t.time() : null };
    const kept = await this.keepPracticeReplay(replay, await encodeReplay(replay), when);
    return kept ? "Attempt kept. Watch it from Esc, Replays." : "Couldn't keep it on this device.";
  }

  private async keepPracticeReplay(replay: Replay, bytes: Uint8Array, when: { time: number | null; at: number | null }): Promise<PracticeReplayMeta | null> {
    const h = replay.header;
    const scale = this.prac.timescale;
    const kept = await practiceReplays.keep(bytes, { map: h.map, style: replayStyle(h), track: h.track ?? 0, ...when, teleports: replay.segments?.length ?? 0, ...(scale !== null ? { scale } : {}) });
    await this.refreshMenu();
    return kept;
  }

  // -------------------------------------------------------------------------------------------
  // Practice mode (practice-mode/controller.ts)

  /** Practice mode is on: every attempt is practice until it's turned off. */
  get practiceMode(): boolean {
    return this.prac.mode;
  }

  /** This attempt is practice through practice mode or a practice tool (never submitted; turn binds work). */
  get practicing(): boolean {
    return this.prac.practice;
  }

  /** A tick is about to run at `scale` (main.ts): any but the style's own speed makes the attempt practice (attempt.ts ticked). */
  practiceTicked(scale: number): void {
    this.prac.ticked(scale, styleSpeed(this.runStyle));
  }

  /** Turns practice mode on (this attempt becomes practice) or off (the caller restarts right after). */
  setPracticeMode(on: boolean): void {
    this.prac.setMode(on);
    // No run session while practising (run-clock.ts); leaving practice restarts, and the next timer start opens a new one.
    this.clock.stop();
  }

  /**
   * A checkpoint teleport or noclip is about to move the player outside the simulation: from here this attempt is
   * practice until the next reset. A clean attempt says so once (toast). Call it before touching the core.
   */
  practiceUse(tool: PracticeUse): void {
    const flipped = this.prac.use(tool);
    this.clock.stop();
    if (flipped && this.o.map !== TUTORIAL_MAP) this.hud.toast(practiceFlipLine(this.timer.status === "running", restartKey(), tool, this.segmentResumable && this.segLog.holding > 0, NO_RESTART_KEY), 5000, "practice");
  }

  /**
   * A noclip tick (the core ran practice_noclip_tick instead of step): the HUD and the live frames follow, nothing is
   * recorded, and a run in progress keeps its clock going without zones (timer.ts coast). The attempt is practice.
   */
  afterNoclip(u: UserCmd, events: number): PlayerState {
    const cmd: TickCmd = { forward: u.forwardmove, side: u.sidemove, yaw: u.yaw, pitch: u.pitch, buttons: u.buttons };
    const state = this.o.core.state();
    if (this.timer.status === "running") this.timer.coast(state.tick);
    this.hud.tick(cmd, state, events, { settings: this.settings, noclip: true });
    this.ssj.feed(cmd, state, events, { inStart: false, time: null, noclip: true });
    this.movementStats.reset(state);
    this.pushFrame(state, cmd);
    return state;
  }

  /**
   * A checkpoint teleport: the core state was just restored from the checkpoint's snapshot (its settings are that
   * style's). The run style, timer, key filter and per-tick HUD follow it. The attempt is practice (practiceUse came
   * first). With the checkpoint's playable `path` (pathMark) and the speed it was saved with, the recording goes back
   * to the checkpoint's commands as in a Segmented load, so the practice replay still plays back (attempt.ts
   * replayLoss); otherwise the recording starts over and the attempt keeps no replay.
   */
  practiceRestored(style: StyleId, timer: TimerSnapshot, path: { mark: SegmentMark; filter: StyleFilter } | null = null): void {
    if (!this.prac.practice) this.prac.use("teleport"); // (the controller already said so; never a clean attempt here)
    this.setRunStyle(style);
    loadTimer(this.timer, timer);
    const at = this.o.core.state();
    if (path && !this.experimentalInput && at.tick === path.mark.ticks && this.segLog.usable(path.mark)) {
      const shared = this.segLog.shared(path.mark);
      this.styleFilter = Object.assign(Object.create(Object.getPrototypeOf(path.filter)), path.filter) as StyleFilter;
      this.segLog.load(path.mark, at, this.recorder, (tick, frame, events) => this.putFrame(tick, frame, events));
      this.turnSpeedLoaded();
      this.prac.rejoined();
      this.tas?.loaded(this.live, shared);
    } else {
      this.styleFilter.reset();
      this.newRecording();
      this.segLog.begin([], 0); // (nothing logged from here can be marked: replayLoss)
      // A teleport the recording can't follow (no playable path: a kept checkpoint from an earlier visit, a speed reset,
      // one saved after noclip): what's recorded from here never goes to Segmented, until a load of a clean path.
      this.segLog.tainted = true;
      this.tas?.restarted(this.live, false);
    }
    this.hud.resetTicks();
    const s = this.o.core.state();
    this.ssj.moved(s); // (a teleport: jump stats carry on, as in CS:S)
    this.movementStats.reset(s);
    this.pushFrame(s, { forward: 0, side: 0, yaw: s.teleportAngles[1], pitch: s.teleportAngles[0], buttons: 0 });
    this.updateInfo(this.timer.track);
  }

  /**
   * "Practice from here" (controller.ts fromReplay): the live core just played `replay`'s first `sim.ticks` commands from
   * the reset (its restart point included). As a checkpoint teleport, but the recording becomes those commands, so the
   * attempt's practice replay plays back from the replay's start.
   */
  practiceFromReplay(style: StyleId, timer: TimerSnapshot, replay: Replay, sim: SimResult): void {
    this.practiceRestored(style, timer);
    const f = sim.frames, e = sim.frameEvents;
    if (this.experimentalInput || !f || !e || replayStyle(replay.header) !== style) return;
    this.styleFilter = Object.assign(Object.create(Object.getPrototypeOf(sim.filter)), sim.filter) as StyleFilter;
    seedRecording(replay, { ticks: sim.ticks, frames: f, frameEvents: e }, this.recorder, this.segLog, (tick, frame, events) => this.putFrame(tick, frame, events));
    this.prac.rejoined();
  }

  /** A teleport just set the speed to zero (Keep speed off): this attempt keeps no practice replay (attempt.ts). */
  practiceSpeedReset(): void {
    this.prac.speedReset();
  }

  // -------------------------------------------------------------------------------------------
  // Segmented (styles.ts isSegmented, practice-mode/segments.ts, research/SEGMENTED.md)

  /** A clean Segmented attempt: a checkpoint load rewinds the run (timer, recording) instead of making it practice. */
  get segmenting(): boolean {
    return isSegmented(this.runStyle) && !this.unranked;
  }

  /**
   * A Segmented attempt that only a noclip or a practice teleport made practice (attempt.ts resumable), with nothing else
   * against it: loading a checkpoint saved while the run was clean takes it back to a real Segmented run (segmentRestored),
   * since the load throws away everything since the save. Practice mode, a practice spawn, timescale, third person, a gun
   * or scripted input keep it practice.
   */
  get segmentResumable(): boolean {
    return isSegmented(this.runStyle) && this.prac.resumable && this.otherPracticeReason === null && this.o.map !== TUTORIAL_MAP;
  }

  /** Checkpoint loads on the current Segmented run's path (0 outside one). */
  get segmentLoads(): number {
    return this.segmenting ? this.segLog.loadCount : 0;
  }

  /**
   * Where the Segmented run is, for a checkpoint saved now: its path through the history. Null outside a clean
   * Segmented attempt, or when the history can't rebuild it (full; out of step with the recording).
   */
  segmentMark(): SegmentMark | null {
    return this.segmenting ? this.pathMark() : null;
  }

  /**
   * The attempt's path through the history for a checkpoint saved now, in any attempt: a practice teleport to it
   * rebuilds a recording that plays back (practiceRestored). Null when the recording doesn't play back to here
   * (attempt.ts replayLoss), the history is full or out of step with the recording.
   */
  pathMark(): SegmentMark | null {
    const n = this.recorder.length;
    if (this.experimentalInput || this.prac.replayLoss || this.segLog.length !== n || this.o.core.state().tick !== n) return null;
    // An attempt that can't count (third person, a practice spawn, a slowed tick, ...) taints the path for good: a later
    // attempt that loads it can't submit it to Segmented either (attempt.ts submitSegmentedProblem). So does Slow-Mo:
    // its commands were played at half speed.
    const tainted = this.otherPracticeReason !== null || this.prac.spawnUsed || this.prac.timescale !== null || styleSpeed(this.runStyle) !== 1;
    return this.segLog.mark({ nullBinds: this.recorder.nullBinds, timedInput: this.recorder.timedInput, timedPresses: this.recorder.timedPresses, wRelease: this.recorder.wRelease, turnSpeed: this.recorder.turnSpeed, tainted });
  }

  /** About how much memory the paths of the kept checkpoints take (practice-mode/checkpoints.ts budget). */
  get segmentBytes(): number {
    return this.segLog.retainedBytes;
  }

  /** A checkpoint holding `m` is gone. */
  segmentDrop(m: SegmentMark): void {
    this.segLog.drop(m);
  }

  /** The checkpoint's Segmented path can still be rebuilt here (its history wasn't dropped). */
  segmentUsable(m: SegmentMark): boolean {
    return this.segLog.usable(m);
  }

  /** The live key filter's state (plain fields: shallow copies), for a Segmented checkpoint. */
  filterState(): StyleFilter {
    return Object.assign(Object.create(Object.getPrototypeOf(this.styleFilter)), this.styleFilter) as StyleFilter;
  }

  /**
   * A Segmented checkpoint load: the core was just restored from the checkpoint's snapshot, which it took after
   * `m.ticks` commands. The timer, the key filter, the recording (back to the checkpoint's path plus this load) and the
   * live frames follow it, and the attempt stays clean: no practiceUse. A resumable attempt (segmentResumable: noclip or
   * a practice teleport since) is clean again: the load threw that stretch away. False (nothing changed) if `m` can't be
   * rebuilt or the core isn't at its tick; the caller then treats it as a practice teleport.
   */
  segmentRestored(style: StyleId, timer: TimerSnapshot, filter: StyleFilter, m: SegmentMark): boolean {
    const s = this.o.core.state();
    if (!(this.segmenting || this.segmentResumable) || style !== this.runStyle || s.tick !== m.ticks || !this.segLog.usable(m) || m.tainted) return false;
    if (this.prac.resume()) this.practiceStartHint = "off";
    const was = this.timer.status;
    loadTimer(this.timer, timer);
    this.styleFilter = Object.assign(Object.create(Object.getPrototypeOf(filter)), filter) as StyleFilter;
    const shared = this.segLog.shared(m);
    this.segLog.load(m, s, this.recorder, (tick, frame, events) => this.putFrame(tick, frame, events));
    this.turnSpeedLoaded();
    this.tas?.loaded(this.live, shared);
    this.wentBack(s, was);
    return true;
  }

  /** The run is at an earlier point of itself now, `s` (a Segmented load, a TAS rewind): what reads it tick by tick follows. */
  private wentBack(s: PlayerState, was: RunTimer["status"]): void {
    this.clientResult++; // a finished run's pending archive no longer describes the run on screen (as onReset)
    this.hud.resetTicks();
    this.ssj.moved(s); // (a checkpoint load is a teleport: jump stats carry on, as in CS:S)
    this.movementStats.reset(s);
    this.ghosts.onReset();
    // Into a running run from a stopped timer (back from the start zone or the finish, or a checkpoint of an attempt
    // before a restart): the run's frame watch (selfcheck.ts) and the start zone's curtain follow, as on a timer start.
    if (this.timer.status === "running" && was !== "running") {
      this.watch.start((now, windowMs) => this.o.input.filter.stats.pollHz(now, windowMs));
      this.view.startRun(this.timer.track);
    } else if (this.timer.status === "idle") this.view.reset();
    this.updateInfo(this.timer.track);
  }

  // -------------------------------------------------------------------------------------------
  // TAS (styles.ts "tas", tas/)

  /** The attempt runs in the TAS style: its tools work (tas/tools.ts). */
  get tasRun(): boolean {
    return this.tas !== null;
  }

  /** The attempt as tas/ sees it. */
  private get live() {
    return { core: this.o.core, timer: this.timer, filter: this.styleFilter, recorder: this.recorder, log: this.segLog };
  }

  /** The ticks a rewind can go between, or null: the recording doesn't lead here (noclip, a checkpoint from another visit). */
  tasRange(): { from: number; to: number } | null {
    if (!this.tas || this.experimentalInput || this.prac.replayLoss) return null;
    const from = this.tas.from(this.live);
    return from === null ? null : { from, to: this.recorder.length };
  }

  /**
   * The TAS run goes back to its first `tick` commands: core, timer, recording and history. The states to draw between and
   * the view the player had (yaw and pitch of the last two commands), or null when it can't. tasRewound() once it stops.
   */
  tasRewind(tick: number): { prev: PlayerState; curr: PlayerState; view: { yaw: number; pitch: number }[] } | null {
    if (!this.tasRange()) return null;
    const live = this.live;
    this.rewoundFrom ??= this.timer.status;
    const s = this.tas!.rewind(live, tick);
    if (!s) return null;
    this.styleFilter = live.filter;
    if (this.timer.status === "idle") this.view.reset();
    const n = this.recorder.length;
    const view = [n - 2, n - 1].map((i) => (i >= 0 ? this.recorder.command(i) : null)).filter((c) => c !== null);
    return { ...s, view: view.map(({ yaw, pitch }) => ({ yaw, pitch })) };
  }
  private rewoundFrom: RunTimer["status"] | null = null;

  /** The rewind stopped here: the run carries on from this tick. */
  tasRewound(): void {
    const was = this.rewoundFrom;
    this.rewoundFrom = null;
    if (was !== null) this.wentBack(this.o.core.state(), was);
  }

  // -------------------------------------------------------------------------------------------
  // Frame / camera

  /** A rendered frame in which the live game doesn't run (main.ts: the replay viewer is open): the run is paused. */
  frameHeld(): void {
    this.clock.hold();
  }

  /** `now`: the frame's requestAnimationFrame timestamp (the clock tripwire, selfcheck.ts RunWatch). */
  frame(alpha: number, prev: PlayerState, curr: PlayerState, now?: number): void {
    const t = this.timer;
    const placeOn = prefs.get().hud.place === "place" || prefs.get().hud.place === "top";
    // (Before the ghosts: the WR ghost's read takes this board instead of a read of its own.)
    if (placeOn) this.loadPlaceBoard();
    // --- ghost: race ghosts
    // Your speed as the ghost's is measured: the last tick's move (none across a teleport: main.ts sets prev = curr).
    const mx = curr.position[0] - prev.position[0], my = curr.position[1] - prev.position[1];
    const ghostSplit = this.ghosts.frame(t, alpha, curr.position, this.cam, prev.tick !== curr.tick ? Math.sqrt(mx * mx + my * my) / t.tickInterval : null);
    // The split beside the timer: the ghost's while running, held when the ghost has none this frame.
    if (t.status !== "running") this.lastSplit = null;
    else if (ghostSplit !== null) this.lastSplit = ghostSplit;
    this.watch.frame(now);
    this.clock.frame(this.o.input.locked);
    // --- /ghost
    this.editor?.frame();
    if (t.status === "idle") this.view.reset(); // back on the start: dropped curtains come up (cheap when none is down)
    this.view.frame(now ?? performance.now());
    this.hudFrames++;
    if (!this.uncappedFrames()) {
      this.hudArgs = null;
      if (this.hudPace?.due(now ?? performance.now(), `${t.status}${t.splits.length}`) ?? true) this.drawHud(alpha, prev, curr);
      if (this.hudPace) {
        const weak = this.hudPace.slow || prefs.get().graphics.potato;
        ghostPose.ticks = weak ? 3 : 2;
        ghostPose.frames = weak ? 2 : 1;
      }
      return;
    }
    // Past the display's rate, the HUD is drawn just before the display's next frame, with the latest frame's state.
    this.hudArgs = [alpha, prev, curr];
    this.hudRaf ||= requestAnimationFrame(() => {
      this.hudRaf = 0;
      if (this.hudArgs) this.drawHud(...this.hudArgs);
      this.hudArgs = null;
    });
  }
  /** The map's items, counted as you play (collectibles.ts); null on nearly every map. */
  items: Collecting | null = null;
  /** `items.picks` as the HUD last showed it. */
  private itemsLanded = 0;
  private hudFrames = 0;
  /** A phone behind on its frames draws the HUD's numbers on some of them (hud/pace.ts). */
  private hudPace = TOUCH_PLAY ? new HudPace() : null;
  private hudArgs: [number, PlayerState, PlayerState] | null = null;
  private hudRaf = 0;

  /** The HUD for the frame drawn last (`hudFrames`: game frames since the last call, for its FPS readout). */
  private drawHud(alpha: number, prev: PlayerState, curr: PlayerState): void {
    const t = this.timer;
    const placeOn = prefs.get().hud.place === "place" || prefs.get().hud.place === "top";
    const vx = prev.velocity[0] + (curr.velocity[0] - prev.velocity[0]) * alpha;
    const vy = prev.velocity[1] + (curr.velocity[1] - prev.velocity[1]) * alpha;
    this.updateInfo();
    // The Practice line under the crosshair and the yellow timer, whenever this attempt won't count (not on the
    // tutorial: its lessons are practice and its coach does the talking). Cheap when unchanged.
    const loads = this.segmentLoads;
    // Freecam takes the line while it's on; a run that counts keeps a quiet line (no yellow timer).
    if (this.freecam !== null) this.hud.setPractice(this.freecam, !(this.unranked && this.o.map !== TUTORIAL_MAP));
    // (TAS says so in its own panel and the map line: here only its loads.)
    else if (this.segmenting) this.hud.setPractice(this.tasRun && !loads ? null : `${styleLabel(this.runStyle)}${loads ? ` · ${loads} load${loads === 1 ? "" : "s"}` : ""}`, true);
    // Infinite's noclip counts (the flight is recorded and simulated): a quiet line while flying.
    else if (this.flying && !this.unranked) this.hud.setPractice("Noclip", true);
    else {
      const slow = this.timescale === 1 ? "" : ` · ${timescaleLabel(this.timescale)}`;
      // No slide (practice-mode/rules.ts noSlideLanding): only ever in practice mode, and said on the line.
      const noSlide = this.practiceMode && prefs.get().practice.noSlide ? " · no slide" : "";
      this.hud.setPractice(this.unranked && this.o.map !== TUTORIAL_MAP ? (this.practiceNoclip || this.flying ? "Practice · noclip" : "Practice") + noSlide + slow : null, false, this.onPracticeSpawn ? practiceSpawnLine(clearStartKey()) : null);
    }
    if (this.items) {
      this.hud.setItems(this.items.count(), this.items.picks !== this.itemsLanded);
      this.itemsLanded = this.items.picks;
    }
    const pb = getPB(this.o.map, this.styleFor(t.track), t.track);
    const splitTotal = t.splitTotal();
    const lastSplit = t.splits[t.splits.length - 1];
    const stage =
      splitTotal && t.status !== "idle"
        ? lastSplit?.kind === "checkpoint" || (!lastSplit && t.zones.some((z) => z.kind === "checkpoint" && (z.track ?? 0) === t.track))
          ? `CP ${t.splits.length}/${splitTotal}`
          : `Stage ${t.splits.length + 1}/${splitTotal + 1}`
        : null;
    const split = t.status === "running" ? this.lastSplit : t.status === "finished" && pb ? t.time() - pb.time : null;
    const time = t.status === "running" ? (t.ticks() + alpha) * t.tickInterval : t.time();
    this.hud.update({
      speed: Math.sqrt(vx * vx + vy * vy),
      status: t.status,
      time,
      // Prespeeding inside the start zone: the run's clock is already going, so show it.
      pending: t.started && t.status === "idle" ? (t.pendingTicks() + alpha) * t.tickInterval : 0,
      jumps: t.jumps,
      strafes: t.strafes,
      sync: t.syncPercent(),
      perf: this.runStyle === "scroll" || this.runStyle === "legit" ? (t.measuredJumps ? t.perfPercent() : null) : undefined,
      perfectHop: !this.unranked && (this.runStyle === "scroll" || this.runStyle === "legit") && t.lastPerfectTick >= 0 && t.lastTick - t.lastPerfectTick < Math.ceil(0.35 / t.tickInterval),
      pb: pb?.time ?? null,
      split,
      place: placeOn ? this.placeText(time) : null,
      // --- UI: ghost keys overlay (the main keys overlay is fed per tick from afterStep) + start-zone state ---
      ghostTick: this.ghosts.pbTick(t.track),
      ghostSpeed: this.ghosts.speedDelta,
      inStart: t.inStart,
      hasZones: t.zones.length > 0,
      // --- /UI ---
      track: t.track,
      stage,
    }, this.hudFrames);
    this.hudFrames = 0;
  }
  private lastSplit: number | null = null;

  // --- the leaderboard place beside the split (Settings -> HUD -> Leaderboard place; board-place.ts). One board read
  // per map / style / track per session, the first time it's on there; nothing per tick.
  private placeTrack = -1;
  private placeStyle = "";
  private place: PlaceBoard | null = null;
  private placeShown = { place: 0, of: 0, atLeast: false, top: false, text: "" };

  private loadPlaceBoard(): void {
    const track = this.timer.track;
    const style = this.timer.status === "idle" ? this.styleFor(track) : this.runStyle;
    if (track === this.placeTrack && style === this.placeStyle) return;
    this.placeTrack = track;
    this.placeStyle = style;
    this.place = null;
    if (this.o.map === TUTORIAL_MAP || !api.available()) return;
    void placeBoard(this.o.map, style, track)
      .then((lb) => {
        if (this.placeTrack === track && this.placeStyle === style) this.place = placeBoardFrom(lb);
      })
      .catch(() => {});
  }

  /** The place `time` would take on the board being run, or null (not timing, practice, the board not read yet). */
  private placeText(time: number): string | null {
    const t = this.timer;
    const b = this.place;
    if (!b || this.unranked || (t.status !== "running" && t.status !== "finished") || this.placeTrack !== t.track || this.placeStyle !== this.runStyle) return null;
    const top = prefs.get().hud.place === "top";
    const p = placeFor(b, time);
    // (Formatted only when it changes: no string per frame.)
    const s = this.placeShown;
    if (p.place !== s.place || p.of !== s.of || p.atLeast !== s.atLeast || top !== s.top) Object.assign(s, p, { top, text: formatPlace(p, top) });
    return s.text;
  }
  // --- ghost
  private cam: THREE.PerspectiveCamera | null = null;

  /** Remembers the render camera (ghost tags / trails face it). main.ts places the camera itself. */
  camera(camera: THREE.PerspectiveCamera): boolean {
    this.cam = camera;
    return false;
  }

  /** Game keys while pointer-locked. Returns true if consumed. */
  onKey(code: string): boolean {
    return this.editor?.onKey(code) ?? false;
  }

  /** !zones (chat-game.ts): the zone editor for stage zones only; 5 calls `send`. Closes it when open. */
  stageEditor(send: (set: ZoneSet) => Promise<string>): void {
    if (!this.editor) return;
    if (this.editor.active) return void this.editor.toggle();
    this.editor.send = send;
    this.editor.toggle("stages");
  }

  // -------------------------------------------------------------------------------------------
  // Menu + debug hook

  async refreshMenu(): Promise<void> {
    const hasPB = !!getPB(this.o.map, this.selectedStyle);
    await renderMenu({
      map: this.o.map,
      style: this.selectedStyle,
      currentTrack: () => this.currentTrack(),
      bonuses: this.modeLock ? [] : this.bonusTracks(),
      onStyle: (id) => void this.setStyle(id),
      onTrack: (track) => (this.modeLock && track ? this.hud.toast(this.modeLock, 2500, "mode-lock") : this.o.restart(track)),
      onWatchPB: hasPB ? () => openReplayViewer({ pb: { map: this.o.map, style: this.selectedStyle, track: 0 } }) : null,
      onWatchLast: this.lastRun ? () => this.watchLast() : null,
      onExportLast: this.lastRun ? () => this.exportLast() : null,
      onLoadReplay: (f) => void f.arrayBuffer().then((b) => openReplayViewer({ bytes: new Uint8Array(b), name: f.name.replace(/\.bhr$/, "") })),
      practice: this.practiceMenu?.() ?? null,
      clearStart: () => (this.onPracticeSpawn ? () => this.clearStartPoint() : null),
      practiceReplays: () => practiceReplays.forMap(this.o.map).map((m) => ({ meta: m, watch: () => void this.watchPracticeReplay(m) })),
      keepAttempt: () => {
        const why = this.practiceReplayLoss();
        return { go: why ? null : () => void this.keepAttempt().then((line) => this.hud.toast(line, 3000, "practice")), why };
      },
      submitSegmented: () => (this.canSubmitSegmented ? () => void this.submitSegmented().then((line) => this.hud.toast(line, 3000, "practice")) : null),
      onClearPracticeReplays: () => void practiceReplays.clear(this.o.map).then(() => this.refreshMenu()),
    });
  }

  /** The last finish in the replay viewer (V, the pause menu): a practice one says so. */
  watchLast(): void {
    const r = this.lastRun;
    if (r) openReplayViewer(r.practice ? { bytes: r.bytes, name: "Practice", practice: true } : { bytes: r.bytes, name: "Last run" });
  }

  private async watchPracticeReplay(m: PracticeReplayMeta): Promise<void> {
    const bytes = await practiceReplays.load(m.key);
    if (bytes) openReplayViewer({ bytes, name: "Practice", practice: true });
    else {
      this.hud.toast("That practice replay isn't on this device any more.", 3000);
      await this.refreshMenu();
    }
  }

  exportLast(): void {
    const r = this.lastRun;
    if (!this.experimentalInput && r) download(r.bytes, r.practice ? replayFileName(r.replay.header).replace(/\.bhr$/, "_practice.bhr") : replayFileName(r.replay.header));
  }

  /** Current recording (from the last reset up to now) as an encoded replay. */
  async exportCurrent(): Promise<Uint8Array> {
    return encodeReplay(this.buildReplay(this.timer.status === "finished" ? this.timer.endTick : 0));
  }

  /**
   * This attempt is practice: practice mode, third person, the debug hook in a non-dev build, a tutorial lesson or
   * scripted commands.
   */
  get unranked(): boolean {
    return this.practiceReason !== null;
  }

  /** Why this attempt is practice (the end card's line), or null for a normal run. */
  get practiceReason(): string | null {
    if (this.experimentalInput) return "experimental input · permanently unranked session · local diagnostics only";
    return practiceReason({ touch: TOUCH_PLAY, style: this.runStyle, propsMissing: this.o.propsMissing, debug: this.debug, thirdPerson: this.practice, scripted: this.scripted, lesson: this.lessonPractice, mode: this.prac.practice && !this.prac.tool, tool: this.prac.tool, freeGun: this.freeGun, offBoard: this.offBoard });
  }

  /**
   * window.__bunnyhop (core, scripted commands, zones, uploads) for automated checks and tools/verify/receive.ts.
   * Always on the dev server; elsewhere only when opted in with `?debug=1` or localStorage "bunnyhop:debug" = "1",
   * and then the whole session is practice (debugHookOptIn).
   */
  private installDebugHook(): void {
    if (!import.meta.env.DEV) {
      if (!debugHookOptIn()) return;
      this.debug = true;
      this.hud.showDebugBadge();
    }
    const b64 = (u: Uint8Array) => {
      let s = "";
      for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
      return btoa(s);
    };
    const f32hex = (v: number) => {
      const d = new DataView(new ArrayBuffer(4));
      d.setFloat32(0, v, true);
      return d.getUint32(0, true).toString(16).padStart(8, "0");
    };
    const hook = {
      core: this.o.core,
      session: this,
      /** Queue exact commands [forward, side, yaw, pitch, buttons][] for the next ticks (they bypass input). */
      script: (cmds: number[][]) => {
        for (const c of cmds) this.script.push(quantize(c[0], c[1], c[2], c[3], c[4]));
      },
      /** Restart (default: current track; N = bonus N, 0 = main). */
      restart: (track?: number) => this.o.restart(track),
      /** Restart onto `track` at an explicit start-zone restart point (feet position + yaw). */
      restartAt: (track: number, x: number, y: number, z: number, yaw: number) => this.o.restart(track, { position: [x, y, z], yaw }),
      setStyle: (id: StyleId) => this.setStyle(id),
      restartTarget: (track: number) => this.restartTarget(track),
      /** Runs the given commands immediately (synchronously), one tick each; returns status(). */
      run: (cmds: number[][]) => {
        for (const c of cmds) {
          this.script.push(quantize(c[0], c[1], c[2], c[3], c[4]));
          this.o.tick();
        }
        return hook.status();
      },
      setZones: (json: unknown) => {
        const set = parseZoneSet(json, this.o.map, "debug");
        this.setZones(set);
        this.o.restart();
        return !!set;
      },
      status: () => {
        const s = this.o.core.state();
        return {
          tick: s.tick,
          status: this.timer.status,
          track: this.timer.track,
          style: this.runStyle,
          selectedStyle: this.selectedStyle,
          spawn: restartPoint(this.o.core),
          splits: this.timer.splits,
          inStart: this.timer.inStart,
          startTick: this.timer.startTick,
          endTick: this.timer.endTick,
          time: this.timer.time(),
          jumps: this.timer.jumps,
          strafes: this.timer.strafes,
          sync: this.timer.syncPercent(),
          recorded: this.recorder.length,
          segmenting: this.segmenting,
          segmentLoads: this.recorder.segments.length,
          position: s.position,
          velocity: s.velocity,
          bits: [...s.position, ...s.velocity].map(f32hex).join(" "),
        };
      },
      lastRunBase64: () => (this.lastRun ? b64(this.lastRun.bytes) : null),
      currentBase64: async () => b64(await this.exportCurrent()),
      exportLast: () => this.exportLast(),
      /** POSTs the last finished run (or the current recording) to tools/verify/receive.ts. */
      upload: async (opts: { current?: boolean; url?: string } = {}) => {
        const bytes = opts.current ? await this.exportCurrent() : this.lastRun?.bytes;
        if (!bytes) throw new Error("no finished run to upload");
        const res = await fetch(opts.url ?? "http://localhost:5199/replay", { method: "POST", body: bytes as Uint8Array<ArrayBuffer> });
        return res.json();
      },
      watchBase64: (s: string) => openReplayViewer({ bytes: Uint8Array.from(atob(s), (c) => c.charCodeAt(0)) }),
      /** A positional ghost (no simulation): frames are [x, y, z, flags, yaw, pitch] per tick (ghost.ts fromFrames). */
      ghostFrames: (name: string, frames: number[], startTick: number, endTick: number, tickInterval: number, track = 0) =>
        void this.ghosts.fromFrames(name, Float32Array.from(frames), startTick, endTick, tickInterval, track),
      /** The loaded ghosts (load probes: when a PB / WR ghost arrived). */
      ghosts: () => this.ghosts.list().map((g) => ({ kind: g.kind, name: g.d.name, track: g.track, ticks: g.ticks })),
    };
    (window as unknown as { __bunnyhop: unknown }).__bunnyhop = hook;
  }
}

const NO_RESTART_KEY = TOUCH_PLAY ? "Tap Restart" : undefined;

/** The restart bind's label ("R"), or null when it's unbound. */
function restartKey(): string | null {
  if (TOUCH_PLAY) return null;
  const c = prefs.get().binds.restart[0];
  return c ? keyLabel(c) : null;
}

/** The clear start point bind's label, or null when it's unbound (it is by default). */
function clearStartKey(): string | null {
  if (TOUCH_PLAY) return null;
  const c = prefs.get().binds.clearStart[0];
  return c ? keyLabel(c) : null;
}

/** Debug hook opt-in outside dev: `?debug=1` in the page URL, or localStorage "bunnyhop:debug" = "1". */
export function debugHookOptIn(): boolean {
  try {
    if (appLocation().searchParams.get("debug") === "1") return true;
  } catch {
    /* no location (workers) */
  }
  try {
    return localStorage.getItem("bunnyhop:debug") === "1";
  } catch {
    return false; // storage blocked
  }
}
