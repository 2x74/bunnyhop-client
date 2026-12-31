import { appHref } from "../platform/navigation";
import { getHeldLoadout, onHeldLoadout, setPlayerGlow } from "../player/cosmetics";
import { lastKnownMe } from "../api";
import { cursorHeld, holdFreeCursor, takeFreeCursor } from "../free-cursor";
import { openFeedback } from "../feedback/state";
import { openGiftDialog } from "../ui/gifting";
import { resolveGiftTarget } from "./gift-target";
// Multiplayer controller: one room per page (?map=<map>&server=<id>). main.ts creates it after the map loaded and
// calls four hooks; nothing here runs in solo play.
//
//   filterInput(sample)          neutral movement while spectating or typing in chat (view angles still follow)
//   afterTick(state, cmd, ev)    every sim tick: 20 Hz samples, a state batch every 10 ticks (10 Hz)
//   frame(camera, dt)            every rendered frame, after main.ts placed the camera: remote players, spectator
//                                camera (returns true when it moved the camera), HUD widgets
//   onAction(action)             bound actions (R while spectating = respawn)
//
// Your own movement is simulated locally exactly as in solo play; the room only relays it to the others, and your
// finished runs are still uploaded and verified (tagged ?room=<id> so the room can announce them).

import * as THREE from "three";
import { EVENT_JUMPED, EVENT_TELEPORTED, traceRay, type Core, type PlayerState } from "../core";
import type { Input, UserCmd } from "../input";
import { isTextField } from "../input";
import { closeGunPicker, menuKey, modifierHeld } from "../weapon-commands";
import { ballotSpec, voteHintDue } from "./ballot";
import { noteStall } from "../stall-log";
import { voice } from "../voice/client";
import { can } from "../moderation/staff";
import type { RunSession } from "../session";
import { bindLabel, prefs, type Action } from "../ui/settings";
import { formatTime } from "../timer";
import { IN_WEAPON_COMMAND_MASK } from "../weapon-rules";
import { ATTACK_STAB } from "../viewmodel/events";
import { strafeKeys, styleDef, styleLabel, type StyleId } from "../styles";
import { practiceTag, watchedPractice } from "../hud/practice-line";
import { rankText } from "../hud/rank-change";
import { copyRunStart, playerRunOn } from "../copy-start-request";
import { tierLabel } from "../tiers";
import { trackName } from "../zones";
import { FREE_SPEED, freeSpeedStep, SpectatorCamera, type SpectatorMode, type SpectatorTarget } from "../viewer/cameras";
import { StairSamples, type StairSample } from "../viewer/stair-smooth";
import { Banner, ChatBox, localLine, NumberMenu, releaseCursorOnClose, Scoreboard, SpecBar, type ScoreHead, type ScoreRow } from "./hud";
import { TOUCH_PLAY } from "../touch/mode";
import type { PhoneRoom, Watching } from "../phone/chat/room";
import { forgetHoverCard } from "../ui/hover-card";
import { RemotePlayers, slotColor } from "./players";
import { registerRoomActions, roomLineShown, roomUrl, setRoomPresence } from "./presence";
import { chatKeyHintDue, chatKeyKnown, chatKeyLine } from "./chat-key-hint";
import { connectedLine, dayAt, roomTimeLeft } from "./daily-room";
import { prefetchMap } from "../content/map-prefetch";
import { copyLobbyInvite, lobbyInviteUrl } from "./lobby";
import { allowLeave, resumePlay } from "../play-lock";
import { uploadInFlight, uploadsSettled } from "../update";
import { spectateSlot, welcomeSpectate, type WelcomeSpectate } from "../social/spectate";
import { spectatorsOf } from "./spectators";
import { buttonsOf, InputFeed, InputRecorder, jhudOf, shownSsj } from "./spectate-input";
import { gainLogs, ssjChat } from "../ssj";
import { logsWanted } from "../ssj/logs";
import { voicePeople } from "../voice/people";
import { friendsView } from "../social/state";
import {
  CLOSE,
  IR_ITEMS,
  IR_START_PRE,
  SF_CROUCHED,
  SF_SLASH,
  SF_STAB,
  SF_GROUNDED,
  SF_JUMPED,
  SF_TELEPORT,
  SF_INSPECT_SHIFT,
  IS_HELD,
  IS_RESET,
  styleAt,
  styleIndex,
  TIMER_FINISHED,
  TIMER_IDLE,
  TIMER_RUNNING,
  TIMER_START,
  TICK_MS,
  type Announcement,
  type MapChange,
  type MapInfo,
  type NetSample,
  type Nomination,
  type PoolEntry,
  type RoomDaily,
  type RoomInfo,
  type GainLogReport,
  type RosterPlayer,
  type ServerMsg,
  type VoteView,
} from "./protocol";
import { RoomConnection, type RoomStatus } from "./room";
import { heldByRace } from "./room-race";
import { RaceUi } from "./race";
import { NetClock, practiceMessage, remoteTime, watchedSpeed } from "./slow-clock";
import type { GunImpacts } from "../viewmodel/guns/impacts";
import { announce, keySounds, sfx } from "../audio";
import { knownShares } from "../overall";
import { celebrateRun, openCustomise, runRewards } from "../ui/unlocks";
import type { StaffRole } from "../progression";
import { staffBadgeOf, type PlayerMarks } from "../creators";
import { scoreOrder } from "./score-order";
import { banner as notifyBanner } from "../notify";
import { AskAgain } from "../run-guard";
import { askEndRun } from "../ui/end-run-ask";
import { normalizeChatLine, runChatLine, suggestChat, type ChatContext, type ChatGame, type ReplyOpts } from "../chat-commands";

export interface MultiplayerInit {
  serverId: string;
  map: string;
  scene: THREE.Scene;
  core: Core;
  input: Input;
  session: RunSession;
  /** main.ts restart (resets the run onto a track's start). */
  restart: (track?: number, at?: null, canonical?: boolean) => void;
  /** The live game's gun impacts (main.ts GunPresenter): other players' shots draw their tracers with them. */
  impacts?: GunImpacts | null;
  /** The game behind the chat commands (chat-game.ts): keys for !help, practice, styles, records. */
  game?: ChatGame | null;
  /** Long run guard (run-guard.ts): the run's seconds when spectating (which ends it) should ask first, else null. */
  spectateGuard?: () => number | null;
  /** Other players' models compile their shaders with it before they're drawn (net/players.ts). */
  renderer?: THREE.WebGLRenderer | null;
  /** ?spectate=<player id> (the friends list's Spectate, social/spectate.ts): watch them on arrival instead of spawning. */
  spectate?: string | null;
}

const HIDE_KEY = "bunnyhop:mp-hide";
/** Least time between two { t: "practice" } messages (the room's text budget is 2 a second). */
const PRACTICE_SEND_MS = 600;
const HOST_COMMANDS = "!map <map>, !mapvote, !extend, !kick <player>";

export class Multiplayer {
  readonly conn: RoomConnection;
  private players: RemotePlayers;
  readonly chat: ChatBox;
  private menu: NumberMenu;
  private board: Scoreboard;
  private banner: Banner;
  private specBar: SpecBar;
  /** !race (net/race.ts). */
  private race: RaceUi;
  private you = -1;
  private room: RoomInfo | null = null;
  private map: MapInfo | null = null;
  private nextMap: string | null = null;
  private change: MapChange | null = null;
  private vote: VoteView | null = null;
  private myVote: number | null = null;
  private voteHidden = -1;
  /** The last vote shown, and the one whose ballot carries the number keys hint. */
  private voteSeen = -1;
  private voteHint = -1;
  /** Last map-change countdown second beeped. */
  private lastCountdown = -1;
  private rtv = { count: 0, needed: 1 };
  /** Private lobbies: the host's slot (welcome room.host, then { t: "host" }). */
  private host: number | null = null;
  private nominations: Nomination[] = [];
  private pool: PoolEntry[] = [];
  // Local sampling
  /** The net clock of your samples: stretched while practice timescale or Slow-Mo slows you (net/slow-clock.ts). */
  private clock = new NetClock();
  private jumped = false;
  /** SF_SLASH / SF_STAB since the last sample. */
  private attackFlags = 0;
  /** A gun reload (or a shell going in) waiting for a sample without a shot (onGunReload). */
  private gunReload = false;
  /** Inspect field for the next sample (protocol.ts SF_INSPECT_*): a start / next event, else the held level. */
  private inspectSig = 0;
  private inspectHeld = false;
  /** Weapon in hand (core.ts WEAPON_IDS), reported with every state batch; null = this build's core reports none. */
  private weapon: number | null = null;
  /** The gun in hand has its silencer on (core weaponReport().silencer; 0.0.12). */
  private silenced = false;
  private teleported = true;
  private lastSample: NetSample | null = null;
  // Spectating
  private spectating: number | null = null;
  /** Long run guard: the second spectate pick that goes (run-guard.ts AskAgain). */
  private specAgain = new AskAgain();
  /** A welcome came on this page already: the next one follows a dropped connection (net/room.ts reconnects). */
  private welcomed = false;
  /** Reconnect attempts since the connection was last open (the banner waits out the first, quick one). */
  private lostSeq: number | null = null;
  /** The chat key's line is owed (chat-key-hint.ts): from joining until the chat is opened. */
  private keyHint = false;
  /** Back after a drop while the one you watch hasn't come back yet: watch them again if they do before `until`. */
  private rewatch: { id: string; until: number } | null = null;
  /** How long a spectator waits for the watched player to come back after both dropped (a room restart). */
  private static readonly REWATCH_MS = 25_000;
  private spec: SpectatorCamera | null = null;
  /** cl_smoothstairs for the watched player's eyes, from their samples, and whose they are. */
  private readonly specStairs = new StairSamples();
  private specStairsOf: number | null = null;
  private readonly stairA: StairSample = { tick: 0, z: 0, grounded: false, viewZ: 0, cut: false };
  private readonly stairB: StairSample = { tick: 0, z: 0, grounded: false, viewZ: 0, cut: false };
  private readonly stairC: StairSample = { tick: 0, z: 0, grounded: false, viewZ: 0, cut: false };
  private specMode: SpectatorMode = "eye";
  /** The last in-eye / chase spectator view: free look starts from it. */
  private lastSpecView: { p: THREE.Vector3; q: THREE.Quaternion } | null = null;
  /** Free look (spectator mode "free"): its base speed (the wheel steps it), and start it from the current view next frame. */
  private freeSpeed = FREE_SPEED;
  private freeStart = false;
  /** The player to watch once the welcome lists them (MultiplayerInit.spectate); first welcome only. */
  private specOnJoin: string | null;
  private uiAt = 0;
  private navigating = false;
  private status: RoomStatus = "connecting";
  /** A knife pool swap waiting to be sent (sendHeldKnife after a pause, so restart spam sends one). */
  private knifeTimer = 0;
  /** What the room was last told about practice ({ t: "practice" }; a new connection starts as not practising). */
  private practiceSent = false;
  /** The timescale last sent with it (1: none). */
  private scaleSent = 1;
  private practiceAt = -Infinity;
  /** The room takes input blocks (welcome room.inputs, 0.0.42); older rooms refuse them. */
  private roomInputs = false;
  /** Gain logs (0.0.43): the room's bar (welcome room.logs; null: an older room), your window waiting for the next
   * state batch, and the bar last asked of the room ({ t: "logs" }; undefined: nothing yet on this connection). */
  private roomLogs: number | null = null;
  private pendingLog: GainLogReport | null = null;
  private logsSent: number | null | undefined = undefined;
  /** Your HUD feed for your spectators (sent while someone watches), and the watched player's while you spectate. */
  private inputs = new InputRecorder();
  private watchFeed = new InputFeed();
  /** The speed on the watched player's own screen, from their feed (null: none came). */
  private watchSpeed: number | null = null;
  /** The watched player's buttons on the last tick played (their key sounds: the keys that go down); -1 before one. */
  private watchButtons = -1;

  /** What the phone's chat, player list and spectate bar use (phone/chat; they set `on`). Unused on a computer. */
  readonly phone: PhoneRoom = {
    rows: () => this.scoreRows(performance.now()),
    head: () => this.scoreHead(),
    others: () => this.roster().filter((p) => p.slot !== this.you).map((p) => p.name),
    maps: () => this.pool.filter((p) => p.name !== this.map?.name).map((p) => ({ name: p.name, note: p.tier ? tierLabel(p.tier) : undefined })),
    watch: (slot) => this.startSpectate(slot),
    next: (dir) => this.cycleSpectate(dir),
    stopWatching: () => this.stopSpectating(),
    camera: () => this.setSpecMode(this.specMode === "eye" ? "chase" : "eye"),
    race: (slot) => this.race.command(`#${slot}`),
    on: null,
  };

  /**
   * The knife and finish you hold (the knife pool's pick) when the room shows another one for you: the room checks the
   * pair against your saved pool and patches your roster entry (rooms/room.ts holdKnife).
   */
  private sendHeldKnife(): void {
    const shown = this.players.players.get(this.you)?.info.loadout;
    const held = getHeldLoadout();
    if (!shown || (shown.knife === held.knife && shown.finish === held.finish)) return;
    this.conn.send({ t: "knife", knife: held.knife, finish: held.finish });
  }

  constructor(private o: MultiplayerInit) {
    this.specOnJoin = o.spectate ?? null;
    // Knife pool swaps (player/cosmetics.ts): the others see the knife you hold now, once you've stopped restarting.
    onHeldLoadout(() => {
      clearTimeout(this.knifeTimer);
      this.knifeTimer = window.setTimeout(() => this.sendHeldKnife(), 1500);
    });
    const hud = o.session.hud;
    hud.tap = { tick: (cmd, state, events, t) => {
      this.inputs.hudTick(cmd, state, events, t);
      if (o.session.items) this.inputs.itemsTick(o.session.items);
    }, reset: () => this.inputs.hudReset() };
    o.session.jumpStatsRelay = (r) => this.inputs.report(r);
    o.session.gainLogRelay = (r) => {
      if (this.roomLogs !== null) this.pendingLog = r;
    };
    prefs.watch(() => this.syncLogs());
    const root = document.getElementById("hud")!;
    this.chat = new ChatBox(hud.chatEl);
    prefs.watch(() => this.syncKeyHint());
    hud.els.chat.classList.remove("empty");
    this.menu = new NumberMenu(root);
    this.board = new Scoreboard(root);
    this.banner = new Banner(root);
    this.specBar = new SpecBar(root);
    this.race = new RaceUi(root, {
      menu: this.menu,
      banner: this.banner,
      others: () => this.others(),
      remoteTimer: (slot) => {
        const p = this.players.players.get(slot);
        const rt = p ? remoteTime(p, performance.now()) : null;
        return rt ? { status: rt.status, seconds: rt.seconds } : null;
      },
      toLocal: (t) => this.conn.toLocal(t),
      send: (text) => this.conn.send({ t: "chat", text }),
      reply: (text) => this.chat.add(localLine(text)),
      selectedStyle: () => o.session.selectedStyle,
      setStyle: (id) => o.session.setStyle(id),
      bonusTracks: () => o.session.bonusTracks(),
      restart: (track) => o.restart(track),
      roomRestart: (track) => o.restart(track, null, true),
      spectating: () => this.spectating !== null,
      stopSpectating: () => this.stopSpectating(),
      changing: () => !!this.change || this.navigating,
    });
    this.players = new RemotePlayers(o.scene, () => this.you, (a, b) => traceRay(o.core, a, b, 0), o.impacts ?? null, o.renderer ?? null);
    // Show other players (Settings → Ghosts & players, !hide): a pref since 0.0.36; the old !hide key carries over once.
    if (localStorage.getItem(HIDE_KEY) === "1") prefs.update((p) => (p.showPlayers = false));
    localStorage.removeItem(HIDE_KEY);
    prefs.watch((p) => (this.players.hidden = !p.showPlayers));
    this.chatCtx = { ...this.chatCtx, game: o.game ?? null };
    this.chat.onSend = (t) => this.onChat(t);
    this.chat.suggest = (t) => suggestChat(t, "room");
    this.chat.onClose = () => {
      o.input.releaseAll();
      // A command that opened a pick menu (!spec, !nominate, !race) keeps the cursor out until the menu closes, so its
      // rows can be clicked as well as picked with the number keys (guest-1349 clicked a name and nothing happened).
      // After the line ran (the chat closes before its onSend); a click anywhere else takes the lock back.
      const before = this.menu.open ? this.menu.id.current : "";
      setTimeout(() => {
        if (!(this.menu.open && this.menu.id.current !== before && holdFreeCursor())) o.input.recapture();
      });
    };
    releaseCursorOnClose(this.menu, () => o.input.recapture());
    const closed = this.menu.onHide;
    this.menu.onHide = () => {
      closed();
      // The map vote comes back when a menu that took its place (!spec, !nominate, !race) closes; 0 hides it for good.
      setTimeout(() => !this.menu.open && this.vote && this.showVote());
    };
    this.conn = new RoomConnection(o.serverId, () => o.session.selectedStyle, {
      message: (m) => this.onMessage(m),
      snapshot: (s, now) => {
        for (const b of s.blocks) if (b.slot !== this.you) this.players.feed(b.slot, b.meta, b.samples, now, b.weapon, b.silenced);
        for (const x of s.inputs ?? []) if (x.slot === this.spectating) this.watchFeed.push(x.input, now);
        for (const l of s.logs ?? []) this.showLog(l.slot, l.log);
      },
      status: (s, detail) => this.onStatus(s, detail),
    });
    // voice: push to talk in this room (voice/client.ts); the welcome says whether the room relays it.
    voice.attach(this.conn, {
      you: () => (this.status === "open" ? this.you : null),
      person: (slot) => {
        const i = this.players.players.get(slot)?.info;
        return i
          ? { slot, id: i.id, name: i.name, color: slotColor(slot), avatarUrl: null, guest: i.provider === "guest", roomMuted: !!i.voiceMuted, look: { supporter: i.supporter, nameColor: i.nameColor, nameEffect: i.nameEffect, nameColor2: i.nameColor2, nameFont: i.nameFont, avatarDeco: i.avatarDeco, card: i.card } }
          : null;
      },
      canRoomMute: () => can(this.roleOf(this.you), "player.mute") || (!!this.room?.private && this.host === this.you),
      playing: () => o.input.locked && !isTextField(document.activeElement) && !document.body.classList.contains("menu-open"),
      hudParent: () => document.getElementById("hud") ?? document.body,
    });
    this.banner.set("Connecting…", o.serverId);
    // net_graph: your ping beside the FPS counter (hud.ts).
    o.session.hud.pingMs = () => (this.status === "open" && this.conn.rtt > 0 ? this.conn.rtt : null);
    document.addEventListener("keydown", (e) => this.keydown(e));
    document.addEventListener("keyup", (e) => {
      if (e.code === "Tab") this.board.show(false);
    });
    document.addEventListener("mousedown", (e) => {
      if (cursorHeld() && this.menu.open && !(e.target instanceof Element && e.target.closest("#mp-menu"))) this.menu.hide();
      if (this.spectating === null || !o.input.pointerLocked || TOUCH_PLAY) return;
      if (e.button === 0) this.cycleSpectate(1);
      else if (e.button === 2) this.cycleSpectate(-1);
    });
    document.addEventListener("pointerlockchange", () => {
      if (!o.input.locked) {
        this.chat.close();
        this.board.show(false);
      }
    });
    addEventListener("beforeunload", () => !this.navigating && this.conn.close(CLOSE.LEAVE));
    registerRoomActions({
      summary: () => this.summary(),
      spectate: () => this.openSpectateMenu(),
      canWatch: (id) => spectateSlot(this.roster(), id, this.you) !== null,
      watch: (id) => {
        const slot = spectateSlot(this.roster(), id, this.you);
        if (slot === null) return;
        // (A click in a menu: a long run asks in the dialog, ui/end-run-ask.ts.)
        void askEndRun("spectate").then((ok) => {
          if (!ok) return;
          this.startSpectate(slot, true);
          void resumePlay();
        });
      },
      nominate: () => this.openNominateMenu(),
      race: () => this.race.pickPlayer(),
      invite: () => void this.invite(),
      changeMap: () => this.openNominateMenu(0, true),
      rtv: () => this.conn.send({ t: "rtv" }),
      leave: () => this.leave(),
      scoreboard: () => this.showScores(true),
      self: () => this.roster().find((p) => p.slot === this.you) ?? null,
    });
  }

  // -------------------------------------------------------------------------------------------
  // Hooks for main.ts

  filterInput(cmd: UserCmd): UserCmd {
    // A race's countdown holds you on the start (the view still turns), like a race plugin's freeze.
    if (heldByRace(this.race.frozen, this.status)) return { ...cmd, forwardmove: 0, sidemove: 0, buttons: cmd.buttons & IN_WEAPON_COMMAND_MASK };
    if (this.spectating === null && !this.chat.isOpen) return cmd;
    // Typing: no movement, but a weapon command typed in chat (!usp) still goes through.
    return { ...cmd, forwardmove: 0, sidemove: 0, buttons: this.spectating === null ? cmd.buttons & IN_WEAPON_COMMAND_MASK : 0 };
  }

  /** `weapon`: the active weapon id this tick (core weaponReport().active), null when the core reports none. */
  afterTick(s: PlayerState, cmd: UserCmd, events: number, weapon: number | null = null, silenced = false, rate?: number): void {
    if (this.spectating !== null) return void (this.inputs.on = false);
    this.weapon = weapon;
    this.silenced = silenced;
    // (A reload still waiting when the gun went away is dropped: SF_STAB with the knife would be a stab.)
    if (weapon === null || weapon < 2) this.gunReload = false;
    // Slowed (practice timescale since 0.0.46, Slow-Mo): the net clock keeps the wall clock's pace, so the others see you
    // move slowly and smoothly (net/slow-clock.ts). At 1x the clock is the one before.
    // TAS (`rate`): no tick, 10 ms of real time with the body moving at that much of its speed (tas/tools.ts others).
    const scale = rate ?? this.o.session.timescale;
    const step = this.clock.step(scale, this.o.session.tickReal);
    const netTick = step.tick;
    // The input block's records are consecutive net ticks: the ones a slowed tick lasts repeat it (IS_HELD).
    if (!this.inputs.on) this.inputs.clear();
    else if (rate !== undefined) this.inputs.hold(netTick, s.velocity, cmd.yaw);
    else this.inputs.commit(netTick, scale);
    // From the next tick on: kept while someone watches you and the room relays it (net/spectate-input.ts).
    this.inputs.on = this.roomInputs && this.status === "open" && this.watched();
    if (events & EVENT_JUMPED) this.jumped = true;
    if (events & EVENT_TELEPORTED) this.teleported = true;
    if (step.sample) {
      const p = s.position;
      const v = s.velocity;
      const prev = this.lastSample;
      // A gun reload rides SF_STAB on a sample without a shot (protocol.ts SF_STAB: older clients ignore SF_STAB with a
      // gun in hand, and one carrying both bits would read as a stab to them, losing the shot); else the next sample.
      if (this.gunReload && !(this.attackFlags & (SF_SLASH | SF_STAB))) {
        this.attackFlags |= SF_STAB;
        this.gunReload = false;
      }
      let flags = (s.grounded ? SF_GROUNDED : 0) | (s.crouched ? SF_CROUCHED : 0) | (this.jumped ? SF_JUMPED : 0) | this.attackFlags | ((this.inspectSig || (this.inspectHeld ? 3 : 0)) << SF_INSPECT_SHIFT);
      // Restarts reset the core without an event: catch any jump the movement can't explain.
      if (this.teleported || !prev || Math.hypot(p[0] - prev.x, p[1] - prev.y, p[2] - prev.z) > Math.hypot(v[0], v[1], v[2]) * Math.max(1, Math.abs(rate ?? 1)) * 0.05 + 48) flags |= SF_TELEPORT;
      // Velocity on the wire is per real second while slowed: the others' interpolation tangents, legs and gap
      // extrapolation then match the slowed body (the teleport check above keeps game speed: its distance is per tick).
      const smp: NetSample = { tick: netTick, x: p[0], y: p[1], z: p[2], vx: v[0] * scale, vy: v[1] * scale, vz: v[2] * scale, yaw: cmd.yaw, pitch: cmd.pitch, flags };
      this.lastSample = smp;
      this.jumped = this.teleported = false;
      this.attackFlags = 0;
      this.inspectSig = 0;
      this.conn.pushSample(smp);
    }
    if (step.send) {
      this.syncPractice();
      const t = this.o.session.timer;
      const timer = t.status === "running" ? TIMER_RUNNING : t.status === "finished" ? TIMER_FINISHED : t.inStart ? TIMER_START : TIMER_IDLE;
      this.conn.flushSamples({ style: styleIndex(this.o.session.runStyle), track: t.track, timer, timerTicks: t.ticks() }, this.weapon, this.silenced, this.inputs.on ? this.inputs.take() : null, this.pendingLog);
      this.pendingLog = null;
    }
  }

  /** Asks the room for other players' gain logs at your bar, or for none, when that changed (and after each welcome). */
  private syncLogs(): void {
    if (this.roomLogs === null || this.status !== "open") return;
    const want = logsWanted(prefs.get().hud.logs, this.roomLogs);
    if (want === this.logsSent) return;
    this.logsSent = want;
    this.conn.send({ t: "logs", min: want });
  }

  /** Another player's gain log from the room: never from someone you muted or blocked (ssj/logs.ts formats it). */
  private showLog(slot: number, log: GainLogReport): void {
    const p = slot === this.you ? null : this.players.players.get(slot)?.info;
    if (!p || voicePeople.muted(p.id) || friendsView()?.blocked.some((b) => b.id === p.id)) return;
    gainLogs.other(log, p.name);
  }

  /**
   * Tells the room when this attempt turns into practice or back (the others' "practice" tag, protocol.ts `practice`).
   * At most every PRACTICE_SEND_MS, so restart spam on a practice spawn sends the latest state, not every flip.
   */
  private syncPractice(): void {
    // With the timescale while slowed (0.0.46): the others' tag says "practice · 0.5x".
    const msg = practiceMessage(this.o.session.practicing, this.o.session.timescale);
    const now = performance.now();
    if ((msg.on === this.practiceSent && (msg.scale ?? 1) === this.scaleSent) || this.status !== "open" || this.you < 0 || now - this.practiceAt < PRACTICE_SEND_MS) return;
    this.practiceSent = msg.on;
    this.scaleSent = msg.scale ?? 1;
    this.practiceAt = now;
    this.conn.send(msg);
  }

  /** `poseBehind`: players behind the camera are posed too (RemotePlayers.frame). */
  frame(camera: THREE.PerspectiveCamera, dt: number, poseBehind = true): boolean {
    const now = performance.now();
    let moved = false;
    if (this.spectating !== null) {
      const st = this.players.stateOf(this.spectating);
      this.spec ??= new SpectatorCamera({ trace: (a, b, r) => traceRay(this.o.core, a, b, r), chase: { distance: 110, followRate: 10 } });
      if (this.specMode === "free") {
        // Free look: your movement keys and mouse fly the camera (the same controls as freecam), wherever the target is.
        // It starts where the in-eye / chase view last was: by now this frame has put the camera on your own body.
        if (this.freeStart) {
          if (this.lastSpecView) camera.position.copy(this.lastSpecView.p), camera.quaternion.copy(this.lastSpecView.q);
          this.spec.startFree(camera);
        }
        this.freeStart = false;
        this.spec.free.move(this.o.input.freeIntent(), dt, this.freeSpeed);
        this.spec.free.place(camera);
        moved = true;
      } else if (st) {
        if (st.snapped) this.spec.snap();
        const target: SpectatorTarget = { pos: st.pos, vel: st.vel, viewZ: st.crouched ? 46 : 64, yaw: st.yaw, pitch: st.pitch, crouched: st.crouched, grounded: st.grounded };
        this.spec.update(camera, target, dt, this.specMode, this.watchedStairs(this.spectating, st.snapped));
        this.lastSpecView ??= { p: new THREE.Vector3(), q: new THREE.Quaternion() };
        this.lastSpecView.p.copy(camera.position);
        this.lastSpecView.q.copy(camera.quaternion);
        moved = true;
      }
      this.players.inEye = this.specMode === "eye" ? this.spectating : null;
      // Their speed and timer in your HUD (P10: spectating looks like playing), with their practice / Segmented state
      // (0.0.44: the roster's `practice` and their style), not yours.
      const p = this.players.players.get(this.spectating);
      const rt = p ? remoteTime(p, now) : null;
      this.o.session.hud.setSpectated({
        speed: watchedSpeed(p, st ? Math.hypot(st.vel[0], st.vel[1]) : 0, this.watchSpeed),
        status: rt?.status === TIMER_RUNNING ? "running" : rt?.status === TIMER_FINISHED ? "finished" : "idle",
        time: rt?.seconds ?? 0,
        inStart: rt?.status === TIMER_START,
        ...(p ? watchedPractice(p) : {}),
      });
      this.playWatchFeed(this.spectating, now);
    } else this.players.inEye = null;
    this.players.frame(camera, dt, now, poseBehind);
    if (now - this.uiAt > 200) {
      this.uiAt = now;
      this.refreshUi(now);
    }
    return moved;
  }

  /** Someone spectates you (the roster's spec targets). */
  private watched(): boolean {
    for (const p of this.players.players.values()) if (p.info.spec === this.you && p.slot !== this.you) return true;
    return false;
  }

  /**
   * The watched player's HUD feed (net/spectate-input.ts), played into your HUD up to the tick the camera shows. A
   * player whose client sends none (older clients, native) keeps the keys and jump readouts hidden (net.css).
   */
  private playWatchFeed(slot: number, now: number): void {
    const hud = this.o.session.hud;
    const live = this.watchFeed.live(now);
    hud.setWatching(live);
    document.body.classList.toggle("mp-spec-inputs", live);
    const upTo = live ? this.players.renderTick(slot, now) : null;
    if (upTo === null) return void ((this.watchButtons = -1), (this.watchSpeed = null));
    const p = this.players.players.get(slot);
    const strafe = strafeKeys(styleDef(styleAt(p?.meta?.style ?? -1) ?? p?.info.style ?? ""));
    this.watchFeed.take(Math.floor(upTo), (t, s) => {
      this.watchSpeed = Math.hypot(t.vx, t.vy);
      if (t.state & IS_HELD) return; // (their tick is still going on: nothing new for the readouts)
      hud.watchedTick(t, s);
      const b = buttonsOf(t.keys);
      if (this.watchButtons >= 0 && !(t.state & IS_RESET)) keySounds.edges(this.watchButtons, b, strafe);
      this.watchButtons = b;
    }, (r) => {
      if (r.kind === IR_START_PRE) return hud.setStartPre(r.speed);
      // (Same map as yours, so your own count says what the things are.)
      const kind = this.o.session.items?.map.kind;
      if (r.kind === IR_ITEMS) return kind && hud.setWatchedItems(r.of ? { kind, have: r.have, of: r.of } : null, r.landed);
      const ssj = shownSsj(r, prefs.get().hud.ssj.mode);
      if (ssj) {
        hud.setJumpStats(ssj);
        ssjChat(ssj);
      }
      const j = jhudOf(r);
      if (j) hud.setJhud(j);
    });
  }

  /** Stop playing a watched player's feed (a new target starts from nothing). */
  private endWatchFeed(): void {
    this.watchFeed.reset();
    this.watchButtons = -1;
    this.watchSpeed = null;
    this.o.session.hud.setWatching(false);
    document.body.classList.remove("mp-spec-inputs");
  }

  /**
   * The stair smoothing for the watched player's eye (viewer/stair-smooth.ts StairSamples), from the span of their
   * samples drawn this frame; your cl_smoothstairs decides. 0 while holding, extrapolating or across a teleport.
   */
  private watchedStairs(slot: number, snapped: boolean): number {
    if (slot !== this.specStairsOf || snapped) (this.specStairs.reset(), (this.specStairsOf = slot));
    const track = this.players.players.get(slot)?.track;
    if (!prefs.get().viewmodel.smoothStairs || !track?.spanFrom || !track.spanTo) return 0;
    const sample = (s: NetSample, out: StairSample) => {
      out.tick = s.tick;
      out.z = s.z;
      out.grounded = (s.flags & SF_GROUNDED) !== 0;
      out.viewZ = s.flags & SF_CROUCHED ? 46 : 64;
      out.cut = (s.flags & SF_TELEPORT) !== 0;
      return out;
    };
    const next = track.spanNext ? sample(track.spanNext, this.stairC) : null;
    return this.specStairs.offset(sample(track.spanFrom, this.stairA), sample(track.spanTo, this.stairB), next, track.spanAt, TICK_MS / 1000);
  }

  /** !freecam or the freecam bind while spectating: free look, or back in-eye from it. */
  freeLook(): void {
    if (this.spectating === null) return;
    this.setSpecMode(this.specMode === "free" ? "eye" : "free");
  }

  /** In-eye, chase or free. Free look takes the mouse and wheel (Input.lookSink); leaving it gives them back. */
  private setSpecMode(mode: SpectatorMode): void {
    const input = this.o.input;
    if (mode === "free" && this.specMode !== "free") {
      input.releaseAllUntilKeyup();
      this.freeStart = true;
      input.lookSink = (dYaw, dPitch) => this.spec?.free.lookDeg(dYaw, dPitch);
      input.wheelSink = (steps) => (this.freeSpeed = freeSpeedStep(this.freeSpeed, steps));
    } else if (mode !== "free" && this.specMode === "free") {
      input.lookSink = null;
      input.wheelSink = null;
      input.releaseAllUntilKeyup();
    }
    this.specMode = mode;
    this.spec?.snap();
    this.refreshSpecBar();
  }

  /** The scoreboard; a phone has the players in its chat panel (from the pause menu too: back into the game first). */
  private showScores(on: boolean): void {
    if (!TOUCH_PLAY) return this.board.show(on);
    if (this.o.input.locked) return this.phone.on?.players();
    void resumePlay().then(() => setTimeout(() => this.phone.on?.players()));
  }

  /** "Press Y to chat" (chat-key-hint.ts), following the player's bind. */
  private syncKeyHint(): void {
    this.chat.setKeyLine(this.keyHint && !TOUCH_PLAY ? chatKeyLine(bindLabel("chat")) : null);
  }

  onAction(a: Action): boolean {
    if (a === "chat") {
      if (!this.chat.isOpen && this.o.input.locked) {
        this.o.input.releaseAll();
        this.chat.open();
        this.keyHint = false;
        chatKeyKnown();
        this.o.input.freeCursor();
      }
      return true;
    }
    if (this.spectating !== null && (a === "restart" || a === "restartMain" || a === "restartBonus")) {
      this.stopSpectating();
      return true;
    }
    if (this.spectating !== null && (a === "setStart" || a === "clearStart" || a === "cycleStyle" || a === "thirdPerson" || a === "attack" || a === "attack2" || a === "inspect")) return true;
    return false;
  }

  /** Spectating someone (main.ts hides the viewmodel). */
  get isSpectating(): boolean {
    return this.spectating !== null;
  }

  /** In a !race duel or a room race (net/race.ts racing): no practice timescale then. */
  get racing(): boolean {
    return this.race.racing;
  }

  /** Your viewmodel swung (cosmetic): sent with the next sample so the others see the third-person slash / stab. */
  onAttack(kind: number): void {
    if (this.spectating !== null) return;
    this.attackFlags |= kind === ATTACK_STAB ? SF_STAB : SF_SLASH;
  }

  /** You fired a gun (the core's attack report): SF_SLASH on the next sample, a shot for the others (protocol.ts). */
  onShot(): void {
    if (this.spectating !== null) return;
    this.attackFlags |= SF_SLASH;
  }

  /**
   * Your gun started a reload, or a tube gun's shell went in: SF_STAB on the next sample without a shot, which receivers
   * read as a reload when the sample's weapon is a gun (protocol.ts SF_STAB). Only ever with a gun in hand.
   */
  onGunReload(): void {
    if (this.spectating !== null) return;
    this.gunReload = true;
  }

  /** An inspect trick started (combo.ts SIG_START / SIG_NEXT): sent with the next sample (SF_INSPECT_*). */
  onInspect(sig: number): void {
    if (this.spectating !== null) return;
    // A start and a next in one 50 ms sample: the next wins (receivers pick the chain up at trick 1).
    this.inspectSig = Math.max(this.inspectSig, sig & 3);
  }

  /** The inspect key is held during an inspect (sent every sample as the SF_INSPECT held level). */
  setInspectHeld(h: boolean): void {
    this.inspectHeld = h;
  }

  // -------------------------------------------------------------------------------------------
  // Messages

  private name(slot: number): string {
    return this.players.players.get(slot)?.info.name ?? `#${slot}`;
  }

  private onStatus(s: RoomStatus, detail?: string): void {
    this.status = s;
    // A blip is usually back within a second (net/room.ts retryDelay): the banner only for one that isn't.
    if (s === "reconnecting") {
      const shown = (this.lostSeq = (this.lostSeq ?? 0) + 1);
      setTimeout(() => this.status === "reconnecting" && this.lostSeq === shown && this.banner.set("Connection lost", detail ?? "Reconnecting…"), shown > 1 ? 0 : 1500);
    }
    else if (s === "closed") {
      setRoomPresence(null);
      if (!this.navigating && TOUCH_PLAY) this.gone(detail);
      else if (!this.navigating) this.banner.set("Disconnected", detail ? `${detail} · Esc → Servers` : "Esc → Servers to rejoin");
    } else if (s === "open") {
      this.lostSeq = null;
      if (!this.change) this.banner.set(null);
    }
  }

  private readonly giftBatches = new Set<string>();

  private onMessage(m: ServerMsg): void {
    const now = performance.now();
    switch (m.t) {
      case "welcome": {
        const resumed = this.welcomed;
        this.welcomed = true;
        // Whom you were watching, by player id (the room keeps slots across a drop, but a slot is only a slot).
        const watched = this.spectating === null ? null : (this.rewatch?.id ?? this.players.players.get(this.spectating)?.info.id ?? null);
        this.you = m.you;
        this.room = m.room;
        this.host = m.room.host ?? null;
        this.map = m.map;
        this.nextMap = m.nextMap;
        this.vote = m.vote;
        this.myVote = m.myVote;
        this.rtv = m.rtv;
        this.nominations = m.nominations;
        this.pool = m.pool;
        this.players.clear();
        for (const p of m.players) this.players.upsert(p);
        // A new connection: the room knows nothing of practice yet (the next state batch says so if it is).
        this.practiceSent = false;
        this.scaleSent = 1;
        this.practiceAt = -Infinity;
        this.roomInputs = m.room.inputs === 1;
        this.roomLogs = typeof m.room.logs === "number" ? m.room.logs : null;
        gainLogs.roomBar = this.roomLogs;
        this.logsSent = undefined;
        this.syncLogs();
        const own = m.players.find(p => p.slot === this.you);
        if (own?.id === lastKnownMe()?.id) setPlayerGlow(own?.playerGlow ?? null);
        for (const [slot, meta] of Object.entries(m.metas)) this.players.setMeta(Number(slot), meta, now);
        for (const [slot, w] of Object.entries(m.weapons ?? {})) this.players.setWeapon(Number(slot), w);
        this.sendHeldKnife();
        this.teleported = true;
        this.lastSample = null;
        const spec: WelcomeSpectate = this.spectating !== null && watched === null ? { k: "end" } : welcomeSpectate(m.players, watched, resumed, this.you);
        if (spec.k === "keep") {
          // Back after a dropped connection while watching someone who is still here: keep watching them (the room
          // starts every connection as a player, so it is told again).
          this.rewatch = null;
          this.spectating = spec.slot;
          this.endWatchFeed();
          this.spec?.snap();
          this.conn.send({ t: "spec", target: spec.slot });
          this.refreshSpecBar();
        } else if (spec.k === "wait") {
          // Not here yet: they dropped too (a room restart drops everyone). Wait a little for them.
          this.rewatch = { id: spec.id, until: performance.now() + Multiplayer.REWATCH_MS };
          this.endWatchFeed();
          this.refreshSpecBar();
        } else if (spec.k === "end") this.endSpectate();
        if (m.map.name !== this.o.map) return this.goto(m.map.name, (m.map.daily ?? m.room.daily)?.day);
        voice.welcome(m.room);
        setRoomPresence({ id: m.room.id, name: m.room.name });
        this.race.onState(m.race ?? null);
        this.race.room.onState(m.roomRace ?? null);
        this.race.connected();
        this.setChange(m.change);
        if (!resumed) this.chat.add({ kind: "local", text: connectedLine({ room: m.room.name, players: m.players.length, max: m.room.maxPlayers, map: m.map.name, chat: bindLabel("chat") ?? "Settings → Keys →", phone: TOUCH_PLAY, daily: this.daily() }) });
        this.keyHint = !this.chat.isOpen && chatKeyHintDue(m.room.id);
        this.syncKeyHint();
        this.prefetchNext();
        if (m.room.private) this.lobbyIntro(m.room.id);
        if (this.specOnJoin) {
          // Straight from the friends list: watching before the first sample goes out, so you never spawn.
          const slot = spectateSlot(m.players, this.specOnJoin, this.you);
          this.specOnJoin = null;
          if (slot !== null) this.startSpectate(slot);
          else this.chat.add({ kind: "local", text: "Your friend isn't on this server anymore." });
        }
        this.showVote();
        document.title = `${m.map.name} · ${m.room.name}`;
        break;
      }
      case "join":
        this.players.upsert(m.player);
        if (this.rewatch && this.spectating !== null) {
          // The one you watched before both connections dropped is back: watch them again (the room was told nothing).
          if (m.player.id === this.rewatch.id) {
            this.rewatch = null;
            this.spectating = m.player.slot;
            this.conn.send({ t: "spec", target: m.player.slot });
            this.refreshSpecBar();
          } else if (m.player.slot === this.spectating) this.endSpectate();
        }
        if (!m.quiet && prefs.get().hud.chat.joins) {
          this.chat.add({ kind: "server", text: `${m.player.name} joined${m.player.rank ? ` (${m.player.rank.name})` : ""}.` });
          sfx("player_join");
        }
        break;
      case "leave":
        if (!m.quiet && prefs.get().hud.chat.joins) this.chat.add({ kind: "server", text: `${m.name} left${m.reason ? ` (${m.reason})` : ""}.` });
        this.players.remove(m.slot);
        voice.left(m.slot);
        // The room also patches each spectator back to spec null (0.0.42; older rooms sent no patch): drop them here too.
        for (const p of this.players.players.values()) if (p.info.spec === m.slot) p.info = { ...p.info, spec: null };
        if (this.spectating === m.slot) this.cycleSpectate(1, true);
        break;
      case "player": {
        const p = this.players.players.get(m.slot);
        if (p) this.players.upsert({ ...p.info, ...m.patch });
        // Their marks or rank changed live (a shadow, a staff edit): their hover card is read again (ui/hover-card.ts).
        if (p && ("special" in m.patch || "rank" in m.patch)) forgetHoverCard(p.info.id);
        if (m.slot === this.you && p?.info.id === lastKnownMe()?.id && "playerGlow" in m.patch) setPlayerGlow(m.patch.playerGlow ?? null);
        if (m.patch.spec !== undefined && m.slot === this.spectating && m.patch.spec !== null) this.cycleSpectate(1, true);
        break;
      }
      case "gift": {
        if (this.giftBatches.has(m.batchId)) break;
        this.giftBatches.add(m.batchId);
        sfx("supporter_gift");
        const names = m.names.join(", ");
        this.chat.add({ kind: "server", text: m.count === 1 ? `${m.sender.name} gifted Supporter to ${names}!` : `${m.sender.name} gifted Supporter to ${m.count} players: ${names}${m.count > m.names.length ? " and more" : ""}!` });
        if (m.recipients.some((p) => p.id === this.players.players.get(this.you)?.info.id)) this.chat.add({ kind: "server", text: `You received Supporter from ${m.sender.name}. Enjoy your new perks!` });
        break;
      }
      case "chat": {
        if (m.slot !== undefined && m.slot !== this.you) sfx("chat");
        // The room stamps the speaker's role on the line; older servers only have the roster's admin flag.
        const role = m.role !== undefined ? m.role : m.slot !== undefined ? this.roleOf(m.slot) : null;
        this.chat.add({
          kind: m.kind,
          // (The room names the number keys and the Esc menu; a phone has buttons for both.)
          text: TOUCH_PLAY && m.slot === undefined ? m.text.replace(/ \((?:keys 1[^)]*|or Esc [^)]*)\)/, "") : m.text,
          name: m.name,
          slotColor: m.slot !== undefined ? slotColor(m.slot) : undefined,
          rank: m.rank ?? null,
          // Staff / Verified / Creator / Booster / Supporter marks and the name colour stamped by the room on the line
          // (older servers: from the roster).
          ...(m.verified !== undefined || m.creator !== undefined
            ? { verified: m.verified, creator: m.creator, special: m.special, booster: m.booster, supporter: m.supporter, nameColor: m.nameColor, nameEffect: m.nameEffect, nameColor2: m.nameColor2, nameFont: m.nameFont, nameStyle: m.nameStyle, nameBadges: m.nameBadges, giftsSent: m.giftsSent, gifterColors: m.gifterColors, gifterAnimated: m.gifterAnimated }
            : m.slot !== undefined
              ? this.marksOf(m.slot)
              : {}),
          staff: m.staff !== undefined ? m.staff : staffBadgeOf(role),
          id: m.slot !== undefined ? this.players.players.get(m.slot)?.info.id : undefined,
        });
        break;
      }
      case "achievement":
        // The room recorded an achievement for you (Play with the Owner): the same celebration as a run's unlocks
        // (its sound with it; held until your run ends if you're mid-run).
        celebrateRun(runRewards({ achievements: [m.id], achievementShares: knownShares() }), openCustomise);
        break;
      case "vote":
        // A new vote resets your choice; updates carry your own vote back.
        if (m.vote.id !== this.vote?.id) {
          sfx("vote_open");
          noteStall("vote");
        }
        else if (m.vote.counts.reduce((a, b) => a + b, 0) > (this.vote?.counts.reduce((a, b) => a + b, 0) ?? 0)) sfx("vote_tick");
        if (m.vote.id !== this.vote?.id) this.myVote = m.myVote ?? null;
        else if (m.myVote !== undefined && m.myVote !== null) this.myVote = m.myVote;
        this.vote = m.vote;
        this.showVote();
        break;
      case "voteEnd":
        this.vote = null;
        this.myVote = null;
        this.menu.hide("vote");
        break;
      case "rtv":
        this.rtv = { count: m.count, needed: m.needed };
        break;
      case "nominations":
        this.nominations = m.list;
        break;
      case "map":
        this.map = m.map;
        this.nextMap = m.nextMap;
        if (m.map.name !== this.o.map) this.goto(m.map.name, this.daily()?.day);
        else this.prefetchNext();
        break;
      case "change":
        this.setChange(m.change);
        break;
      case "announce":
        this.announce(m.a);
        break;
      case "host": {
        const was = this.host === this.you;
        this.host = m.slot;
        // Not while a map change is under way: everyone reconnects then, and the host is back on the next map.
        if (m.slot === this.you && !was && !this.change && !this.navigating) this.chat.add({ kind: "local", text: `You're the host now: ${HOST_COMMANDS}.` });
        break;
      }
      case "roomRace":
        this.race.room.onState(m.race);
        break;
      case "race":
        this.race.onState(m.race);
        break;
      case "kicked":
        this.chat.add({ kind: "admin", text: `Disconnected: ${m.reason}` });
        this.goneWhy = m.reason;
        this.banner.set("Disconnected", m.reason);
        break;
      case "error":
        this.chat.add({ kind: "private", text: m.message });
        this.goneWhy = m.message;
        this.banner.set(m.code === "full" ? "Server full" : m.code === "banned" ? "Banned" : m.code === "lobby_closed" ? "Lobby closed" : "Can't join", m.message);
        break;
    }
  }

  /** A phone out of the room for good (kicked, full, closed): why, and the two ways on, as rows to tap. */
  private gone(why?: string): void {
    this.banner.set(null);
    this.menu.show("gone", {
      title: this.goneWhy ?? why ?? "Disconnected",
      items: [{ label: "Join again" }, { label: "Play on alone" }],
      onPick: (i) => {
        if (i) return this.leave();
        this.navigating = true;
        void this.navigate(location.href);
      },
    });
  }
  private goneWhy: string | null = null;

  /** Staff / Verified / Creator / Server Booster / Supporter marks and the name colour of a slot from the roster (set by the room). */
  private marksOf(slot: number): PlayerMarks {
    const info = this.players.players.get(slot)?.info;
    return info
      ? { verified: info.verified, creator: info.creator, special: info.special, booster: info.booster, supporter: info.supporter, nameColor: info.nameColor, nameEffect: info.nameEffect, nameColor2: info.nameColor2, nameFont: info.nameFont, nameStyle: info.nameStyle, nameBadges: info.nameBadges, giftsSent: info.giftsSent, gifterColors: info.gifterColors, gifterAnimated: info.gifterAnimated, staff: info.staff !== undefined ? info.staff : staffBadgeOf(this.roleOf(slot)) }
      : {};
  }

  /** Staff role of a slot from the roster (`role` from the room; older servers: the admin flag). */
  private roleOf(slot: number): StaffRole | null {
    const info = this.players.players.get(slot)?.info;
    if (!info) return null;
    return info.role !== undefined ? info.role : info.admin ? "admin" : null;
  }

  private setChange(c: MapChange | null): void {
    if (c && (c.map !== this.change?.map || c.at !== this.change?.at)) sfx("map_change");
    this.change = c;
    this.lastCountdown = -1;
    if (!c) return;
    const at = this.conn.toLocal(c.at);
    const go = () => {
      if (this.change !== c) return;
      // The Daily room changes map when the day does: the new map is the new day's.
      this.goto(c.map, c.daily?.day ?? (this.daily() ? dayAt(c.at) : null));
    };
    this.prefetchNext();
    setTimeout(go, Math.max(0, at - Date.now()) + 250);
  }

  /**
   * Reload onto the room's (new) map; the socket closes as a map change so nobody sees a leave/join. `day`: in the
   * Daily room, the day the map is played for (?daily=<day>: main.ts plays the page in the day's style).
   */
  private goto(map: string, day?: string | null): void {
    if (this.navigating) return;
    this.navigating = true;
    this.banner.set(`Loading ${map}…`, this.room?.name ?? "", "change");
    voice.detach();
    this.conn.close(CLOSE.MAP_CHANGE);
    const url = roomUrl(this.o.serverId, map, { spectate: this.specOnJoin, daily: day });
    void this.navigate(url);
  }

  /** Off this page, once a run just finished is on the server (update.ts uploadsSettled: a few seconds at most). */
  private async navigate(url: string): Promise<void> {
    if (uploadInFlight()) await uploadsSettled();
    allowLeave(); // no "Leave site?" prompt for the room's own map change or Leave
    location.href = url;
  }

  private leave(): void {
    this.navigating = true;
    voice.detach();
    this.conn.close(CLOSE.LEAVE);
    setRoomPresence(null);
    const url = new URL(appHref());
    url.searchParams.delete("server");
    if (uploadInFlight()) this.banner.set("Sending your run…", this.room?.name ?? "", "change");
    void this.navigate(url.toString());
  }

  private announce(a: Announcement): void {
    const style = a.style !== "autohop" ? ` (${styleLabel(a.style)})` : "";
    const where = `${a.map}${a.track ? ` ${trackName(a.track)}` : ""}`;
    const time = formatTime(a.time);
    const rank = a.rank ? ` · rank ${rankText(a)}` : "";
    const prev = a.prev ? ` (was ${formatTime(a.prev)})` : "";
    const text =
      a.kind === "wr"
        ? `★ NEW WORLD RECORD by ${a.name} on ${where}: ${time}${style}${prev}`
        : a.kind === "sr"
          ? `${a.name} set a new server record on ${where}: ${time}${style}${rank}${prev}`
          : a.kind === "top10"
            ? `${a.name} is now top 10 on ${where}: ${time}${style}${rank}`
            : `${a.name} beat their PB on ${where}: ${time}${style}${rank}`;
    // The chat line first: nothing the announcer voice does (audio, settings) may cost it.
    this.chat.add({ kind: "announce", tone: a.kind, text });
    if (a.runId) roomLineShown(a.runId); // (the submission poller's voice waits for it: presence.ts)
    if (a.runId && (a.kind === "wr" || (a.slot === this.you && a.pb))) {
      try {
        announce(a.kind === "wr" ? "wr" : "pb", a.runId, a.slot !== this.you);
      } catch (e) {
        console.warn("announcer failed", e);
      }
    }
    // Records get a compact band across the top with a soft shine (someone else's record: quieter than your own
    // achievements); PBs / top 10s stay chat lines with a soft pop.
    if (a.kind === "wr" || a.kind === "sr")
      notifyBanner({ title: a.kind === "wr" ? "New world record" : "New server record", sub: `${a.name} on ${where}, ${time}${style}`, tone: a.kind, compact: true, sound: "shine", ms: 6000, key: `ann-${a.kind}-${a.map}-${a.time}` });
    else sfx("chat");
  }

  // -------------------------------------------------------------------------------------------
  // Chat + commands handled on this side: chat-commands.ts, the same registry as solo chat. Client commands (!r, !hide,
  // !setstart, ...) never reach the room; server commands and chat are sent as typed; !help, unknown commands and
  // practice attempts are answered here and sent `local` (the room logs them and adds staff help).

  private chatCtx: ChatContext = {
    where: "room",
    reply: (text, o?: ReplyOpts) => this.chat.add(localLine(text, o)),
    game: null, // (set in the constructor: o isn't there yet)
    restart: (track) => this.o.restart(track),
    restartBonus: () => this.o.session.restartBonus(this.chatCtx.reply),
    setStartPoint: () => this.o.session.setStartPoint(this.chatCtx.reply),
    clearStartPoint: () => this.o.session.clearStartPoint(this.chatCtx.reply),
    room: {
      spectating: () => this.spectating !== null,
      stopSpectating: () => this.stopSpectating(),
      spectate: (name) => this.spectateByName(name),
      hidePlayers: (toggle) => {
        prefs.update((p) => (p.showPlayers = toggle ? !p.showPlayers : true));
        this.chat.add({ kind: "local", text: this.players.hidden ? "Other players hidden (!hide to show)." : "Other players visible." });
      },
      toggleScores: () => this.showScores(!this.board.open),
      openNominateMenu: () => this.openNominateMenu(),
      invite: () => void this.invite(),
      race: (arg) => this.race.command(arg),
      gift: (arg) => {
        const result = resolveGiftTarget(arg, [...this.players.players.values()].map((p) => ({ id: p.info.id, name: p.info.name })));
        if (result.kind === "error") return this.chatCtx.reply(result.message);
        // Take over chat's released cursor before its deferred recapture runs.
        takeFreeCursor();
        openGiftDialog({ roomId: this.o.serverId, ...(result.kind === "player" ? { recipientId: result.id, recipientName: result.name } : {}) });
      },
      copyStart: (arg) => this.copyStartCommand(arg),
      report: (arg) => {
        // Someone in this room by name (exact, else the only one it starts with); anyone else is looked up by the server.
        const q = arg.trim().toLowerCase();
        const here = [...this.players.players.values()].filter((p) => p.slot !== this.you).map((p) => ({ id: p.info.id, name: p.info.name, style: styleAt(p.meta?.style ?? -1) ?? p.info.style }));
        const exact = here.filter((p) => p.name.toLowerCase() === q);
        const starts = here.filter((p) => p.name.toLowerCase().startsWith(q));
        const p = !q ? null : exact.length === 1 ? exact[0]! : !exact.length && starts.length === 1 ? starts[0]! : null;
        takeFreeCursor();
        openFeedback({ category: "report", ...(p ? { report: { id: p.id, name: p.name, style: p.style } } : q ? { report: { name: arg.trim() } } : {}) });
      },
    },
  };

  private onChat(typed: string): void {
    // ".spec" or a Russian layout's "!ызус": the room gets "/spec", as its server parses (chat-commands.ts).
    const text = normalizeChatLine(typed);
    const r = runChatLine(text, this.chatCtx);
    // "log": answered here (!help, an unknown command); the room only logs it (and adds staff help for staff).
    if (r !== "done") this.conn.send(r === "log" ? { t: "chat", text, local: true } : { t: "chat", text });
  }

  /**
   * A line typed in the console (console/view.ts): the same as typing it in the chat (commands, or chat to the room
   * for `say`), with local answers in the console.
   */
  consoleLine(typed: string, reply: (text: string) => void): void {
    const text = normalizeChatLine(typed);
    const r = runChatLine(text, { ...this.chatCtx, reply });
    if (r === "done") return;
    // Not connected: say so rather than drop it (the room's own checks answer everything else: limits, mutes, filters).
    if (this.status !== "open") return reply(r === "log" ? "" : "Not connected to the server: that didn't send.");
    this.conn.send(r === "log" ? { t: "chat", text, local: true } : { t: "chat", text });
  }

  /** !spec <name>: the first other player whose name starts with it; no name opens the spectate menu. */
  private spectateByName(arg: string): void {
    if (!arg) return this.openSpectateMenu();
    const q = arg.toLowerCase();
    const p = [...this.players.players.values()].find((x) => x.slot !== this.you && x.info.name.toLowerCase().startsWith(q));
    if (p) this.startSpectate(p.slot);
    else this.chat.add({ kind: "local", text: `No player "${arg}".` });
  }

  // -------------------------------------------------------------------------------------------
  // Keys

  private keydown(e: KeyboardEvent): void {
    if (this.chat.isOpen || !this.o.input.locked || modifierHeld(e, this.o.input) || isTextField(e.target)) return;
    if (cursorHeld() && this.menu.open && e.code === "Escape") return this.menu.hide();
    if (e.code === "Tab") {
      e.preventDefault();
      if (!e.repeat) {
        this.board.show(true);
        this.refreshUi(performance.now());
      }
      return;
    }
    if (e.repeat) return;
    // Number row or numpad: the open menu's (a map vote: your vote, again to change it). A digit bound to a move, jump
    // or turn keeps doing that instead (menuDigit).
    const digit = menuKey(e, this.o.input);
    if (digit !== null && this.menu.open) {
      e.preventDefault();
      this.menu.key(digit);
      return;
    }
    // (The chat key is an action, Settings -> Keys: onAction.) Bound actions keep their keys (rebinding N wins).
    if (e.code === "KeyN" && !this.o.input.isBound(e.code)) {
      e.preventDefault();
      if (this.menu.id.current === "spec") this.menu.hide();
      else this.openSpectateMenu();
      return;
    }
    if (this.spectating !== null && (e.code === "Space" || e.code === "KeyF")) {
      // In free look a movement key flies (Space rises); F, unless it's a movement key too, still changes the camera.
      if (this.specMode === "free" && this.o.input.isMovementCode(e.code)) return;
      // CS:S observer order: In-eye → Chase → Free (roaming) → In-eye.
      e.preventDefault();
      this.setSpecMode(this.specMode === "eye" ? "chase" : this.specMode === "chase" ? "free" : "eye");
    }
  }

  // -------------------------------------------------------------------------------------------
  // Votes / menus

  private showVote(): void {
    const v = this.vote;
    if (!v || v.id === this.voteHidden) return;
    const first = this.menu.id.current !== "vote";
    if (v.id !== this.voteSeen) {
      this.voteSeen = v.id;
      // One numbered menu at a time: the guns menu would sit on the ballot and take its digits.
      closeGunPicker();
      if (voteHintDue()) this.voteHint = v.id;
    }
    const spec = ballotSpec(
      {
        vote: v,
        myVote: this.myVote,
        hint: v.id === this.voteHint,
        secondsLeft: Math.ceil((this.conn.toLocal(v.endsAt) - Date.now()) / 1000),
        players: this.players.players.size,
      },
      {
        vote: (i) => {
          this.myVote = i;
          this.conn.send({ t: "vote", option: i });
          this.showVote();
        },
        hide: () => (this.voteHidden = v.id),
      },
    );
    if (first) this.menu.show("vote", spec);
    else this.menu.update("vote", spec);
  }

  /** Everyone in the room, you included (RosterPlayer: slot, id, spec). */
  /** Everyone's name here, to keep them out of error reports (client-errors.ts). */
  names(): string[] {
    return this.roster().map((p) => p.name);
  }

  private roster(): RosterPlayer[] {
    return [...this.players.players.values()].map((p) => p.info);
  }

  private others(): { slot: number; name: string; detail: string; style: string }[] {
    const now = performance.now();
    return [...this.players.players.values()]
      .filter((p) => p.slot !== this.you && p.info.spec === null)
      .map((p) => {
        const rt = remoteTime(p, now);
        return { slot: p.slot, name: p.info.name, detail: rt && (rt.status === TIMER_RUNNING || rt.status === TIMER_FINISHED) ? formatTime(rt.seconds) : "", style: styleAt(p.meta?.style ?? -1) ?? p.info.style };
      });
  }

  private openSpectateMenu(): void {
    const list = this.others().slice(0, 8);
    if (!list.length) {
      this.chat.add({ kind: "local", text: "Nobody to spectate yet." });
      return;
    }
    const items = list.map((p) => ({ label: p.name, detail: p.detail, selected: p.slot === this.spectating }));
    if (this.spectating !== null) items.push({ label: "Stop spectating (respawn)", detail: "", selected: false });
    this.menu.show("spec", {
      title: "Spectate",
      items,
      footer: TOUCH_PLAY ? undefined : "Mouse 1 and 2 switch players. Space changes the camera.",
      onPick: (i) => {
        this.menu.hide();
        if (i < list.length) this.startSpectate(list[i].slot);
        else this.stopSpectating();
      },
    });
  }

  /**
   * !copystart in the room: no argument opens a menu (the world record, then the players here), a player here copies
   * their PB's start. The room doesn't know anyone's saved start point (it's kept on their device), so a player's start
   * is their PB run's on this map. False: not one for the room (a rank, a name nobody here has); the board takes it.
   */
  private copyStartCommand(arg: string): boolean {
    const q = arg.trim().toLowerCase();
    if (!q) return this.openCopyStartMenu(), true;
    if (/^#?\d+$/.test(q)) return false;
    const here = [...this.players.players.values()].filter((p) => p.slot !== this.you);
    const exact = here.filter((p) => p.info.name.toLowerCase() === q);
    const starts = here.filter((p) => p.info.name.toLowerCase().startsWith(q));
    const p = exact.length === 1 ? exact[0] : !exact.length && starts.length === 1 ? starts[0] : null;
    if (!p) return false;
    void this.copyPlayerStart(p.slot);
    return true;
  }

  private openCopyStartMenu(): void {
    const list = this.others().slice(0, 8);
    const reply = this.chatCtx.reply;
    this.menu.show("copystart", {
      title: "Copy start",
      items: [{ label: "World record", detail: "" }, ...list.map((p) => ({ label: p.name, detail: "" }))],
      onPick: (i) => {
        this.menu.hide();
        if (i === 0) this.chatCtx.game?.copyStart?.("", reply);
        else if (list[i - 1]) void this.copyPlayerStart(list[i - 1].slot);
      },
    });
  }

  /** Their PB on the track you're on: in the style they're playing, else yours, else any style they have a PB in. */
  private async copyPlayerStart(slot: number): Promise<void> {
    const p = this.players.players.get(slot);
    const reply = this.chatCtx.reply;
    if (!p) return;
    const sess = this.o.session;
    const track = sess.timer.track;
    const theirs = styleAt(p.meta?.style ?? -1) ?? p.info.style;
    const pbs = (Object.entries(p.info.pb) as [StyleId, number][]).sort((a, b) => a[1] - b[1]).map(([s]) => s);
    // (Their roster PBs are main-track times.)
    const styles = track > 0 ? [theirs, sess.runStyle, "autohop" as StyleId] : [theirs, sess.runStyle, ...pbs];
    let entry;
    try {
      entry = await playerRunOn(this.o.map, track, p.info.id, styles);
    } catch {
      return reply("Couldn't load the leaderboard.");
    }
    if (!entry) return reply(`${p.info.name} has no time on ${track > 0 ? trackName(track) : "this map"} yet.`);
    await copyRunStart(entry.runId, p.info.name, (replay, who) => sess.copyStartPoint(replay, who, reply), reply);
  }

  /** Once per lobby per tab (every map change reconnects): what a private lobby is, and the host's commands. */
  private lobbyIntro(id: string): void {
    const key = `bunnyhop:lobby-intro:${id}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
    if (this.host === this.you) this.chat.add({ kind: "local", text: `Your private lobby. Invite friends with !invite (copies the link) or ${TOUCH_PLAY ? "the pause menu" : "Esc → Server"}. As host: ${HOST_COMMANDS}.` });
    else this.chat.add({ kind: "local", text: "Private lobby. !invite copies the invite link." });
  }

  private async invite(): Promise<void> {
    if (!this.room?.private) return void this.chat.add({ kind: "local", text: "Only in private lobbies: Play online → Create private lobby." });
    const ok = await copyLobbyInvite(this.room.id);
    this.chat.add({ kind: "local", text: ok ? "Invite link copied. Send it to your friends." : `Invite link: ${lobbyInviteUrl(this.room.id)}` });
  }

  /** `host`: the lobby host's "Change lobby map" (sends !map), over the whole pool; else nominations. */
  private openNominateMenu(page = 0, host = false): void {
    const recentlyBlocked = new Set(host ? [this.map?.name] : [this.map?.name, ...this.nominations.map((n) => n.map)]);
    const pool = this.pool.filter((p) => !recentlyBlocked.has(p.name));
    // (Seven a page for the number keys; a phone's rows scroll.)
    const per = TOUCH_PLAY ? 30 : 7;
    const pages = Math.max(1, Math.ceil(pool.length / per));
    const slice = pool.slice(page * per, page * per + per);
    const items = slice.map((p) => ({ label: p.name, detail: p.tier ? tierLabel(p.tier) : "" }));
    if (pages > 1) items.push({ label: "More…", detail: `${page + 1}/${pages}` });
    this.menu.show("nominate", {
      title: host ? "Change lobby map" : "Nominate a map",
      items,
      footer: !host && this.nominations.length ? `Nominated: ${this.nominations.map((n) => n.map).join(", ")}` : host ? "Or type !map <name>" : undefined,
      onPick: (i) => {
        if (i >= slice.length) return this.openNominateMenu((page + 1) % pages, host);
        this.menu.hide();
        if (host) this.conn.send({ t: "chat", text: `!map ${slice[i].name}` });
        else this.conn.send({ t: "nominate", map: slice[i].name });
      },
    });
  }

  // -------------------------------------------------------------------------------------------
  // Spectating

  /** `asked`: the long run guard already asked (a menu dialog). */
  private startSpectate(slot: number, asked = false): void {
    if (slot === this.you || !this.players.players.has(slot)) return;
    // Long run guard (run-guard.ts): spectating ends your run, so a long one needs the same pick again.
    const guardSecs = this.spectating === null && !asked ? (this.o.spectateGuard?.() ?? null) : null;
    if (guardSecs !== null && !this.specAgain.confirm("spec", this.o.session.runKey, Date.now())) {
      this.chat.add({ kind: "local", text: `Your run is ${formatTime(guardSecs)} in. Do that again to spectate` });
      return;
    }
    this.rewatch = null; // (a choice of your own replaces waiting for the one you watched before a drop)
    const was = this.spectating;
    this.spectating = slot;
    document.body.classList.add("mp-spectating");
    this.endWatchFeed();
    // A new watch starts in-eye; switching players keeps the camera mode (CS:S does), free look included.
    if (was === null) this.setSpecMode("eye");
    this.spec?.snap();
    this.conn.send({ t: "spec", target: slot });
    if (was === null) {
      // Like joining spectators in CS:S: your run is reset; you respawn in the start zone when you're back.
      this.o.restart(0);
      this.o.input.releaseAll();
    } else this.o.session.hud.resetTicks(); // the speed graph starts on the new player
    if (!TOUCH_PLAY) this.chat.add({ kind: "local", text: `Spectating ${this.name(slot)}. Mouse 1 and 2 switch players, Space changes the camera, ${this.stopKey()} stops watching.` });
  }

  private cycleSpectate(dir: number, forced = false): void {
    const list = this.others().map((p) => p.slot);
    if (!list.length) {
      if (forced || this.spectating !== null) this.stopSpectating();
      return;
    }
    const i = this.spectating === null ? -1 : list.indexOf(this.spectating);
    const next = list[(i + dir + list.length) % list.length] ?? list[0];
    if (next !== this.spectating) this.startSpectate(next);
  }

  /** Stops watching without touching your run (the connection moved on: see the welcome). */
  private endSpectate(): void {
    this.rewatch = null;
    if (this.spectating === null) return;
    this.setSpecMode("eye");
    this.spectating = null;
    document.body.classList.remove("mp-spectating");
    this.refreshSpecBar();
    this.o.session.hud.setSpectated(null);
    this.endWatchFeed();
  }

  private stopSpectating(): void {
    this.rewatch = null;
    if (this.spectating === null) return;
    this.setSpecMode("eye");
    this.spectating = null;
    document.body.classList.remove("mp-spectating");
    this.players.inEye = null;
    this.conn.send({ t: "spec", target: null });
    this.teleported = true;
    this.lastSample = null;
    this.refreshSpecBar();
    this.o.session.hud.setSpectated(null);
    this.endWatchFeed();
    this.o.restart(0);
    if (!TOUCH_PLAY) this.chat.add({ kind: "local", text: "Back in the run. N or !spec to watch again." });
  }

  /** How to stop watching: the restart key (R), else !r. */
  private stopKey(): string {
    return bindLabel("restart") ?? "!r";
  }

  /** Whom you watch, for the phone's bar. */
  private watching(): Watching | null {
    const slot = this.spectating;
    if (slot === null) return null;
    const p = this.players.players.get(slot);
    const { nameColor, nameEffect, nameColor2, nameFont, nameStyle } = p?.info ?? ({} as Partial<RosterPlayer>);
    return { slot, name: this.name(slot), color: slotColor(slot), look: { nameColor, nameEffect, nameColor2, nameFont, nameStyle }, waiting: !p?.has, talking: voice.isTalking(slot), behind: this.specMode !== "eye" };
  }

  /** The spectator bar: whom you watch, and one line on the camera and the way out. */
  private refreshSpecBar(): void {
    if (TOUCH_PLAY) return this.phone.on?.watching(this.watching());
    if (this.spectating === null) return this.specBar.set(null);
    const p = this.players.players.get(this.spectating);
    const st = p?.has ? p.state : null;
    const out = `${this.stopKey()} stops watching.`;
    const back = this.o.input.isMovementCode("KeyF") ? "!freecam" : "F";
    const hint = this.specMode === "free" ? `Free look. ${back} goes back in-eye, ${out}` : `Space changes the camera, ${out}`;
    this.specBar.set(p && st ? { name: p.info.name, color: slotColor(p.slot), hint, look: { nameColor: p.info.nameColor, nameEffect: p.info.nameEffect, nameColor2: p.info.nameColor2, nameFont: p.info.nameFont, nameStyle: p.info.nameStyle }, talking: voice.isTalking(p.slot) } : { name: this.name(this.spectating), color: "#fff", waiting: true, hint });
  }

  // -------------------------------------------------------------------------------------------
  // Periodic UI (5 Hz)

  private timeLeft(): string {
    if (this.change) return `changing to ${this.change.map}`;
    if (!this.map) return "";
    const daily = this.daily();
    return roomTimeLeft(Date.now(), this.conn.toLocal(this.map.endsAt), daily ? { endsAt: this.conn.toLocal(daily.endsAt) } : null);
  }

  /** The Daily room's day (the map's, else the room's); null in any other room. */
  private daily(): RoomDaily | null {
    return this.map?.daily ?? this.room?.daily ?? null;
  }

  /**
   * The room's next map, once it is known (the Daily room's next day from 15:50 UTC, a vote's pick, a change under
   * way), into the cache while this one is played: the reload onto it is then a cache hit for everyone at once.
   */
  private prefetchNext(): void {
    const next = this.change?.map ?? this.daily()?.nextMap ?? this.nextMap;
    if (!next || next === this.o.map) return;
    // (After a moment: the change's own sounds and banner first; a name is fetched once per page.)
    window.setTimeout(() => void import("../ui/maps").then((m) => prefetchMap(next, m.fetchMapIndex)), 1500);
  }

  private summary() {
    return { id: this.o.serverId, name: this.room?.name ?? this.o.serverId, map: this.map?.name ?? this.o.map, tier: this.map?.tier ?? null, players: this.players.players.size, max: this.room?.maxPlayers ?? 0, timeLeft: this.timeLeft(), rtv: this.rtv, spectating: this.spectating !== null, status: this.status, lobby: !!this.room?.private, host: !!this.room?.private && this.host === this.you, daily: !!this.daily() };
  }

  private refreshUi(now: number): void {
    if (this.rewatch && now > this.rewatch.until) this.endSpectate();
    // Map change countdown.
    if (this.change && !this.navigating) {
      const s = Math.max(0, Math.ceil((this.conn.toLocal(this.change.at) - Date.now()) / 1000));
      // Countdown beeps for the last three seconds.
      if (s !== this.lastCountdown && s <= 3) sfx(s === 0 ? "countdown_go" : "countdown_tick");
      this.lastCountdown = s;
      this.banner.set(`Changing map to ${this.change.map} in ${s}…`, this.change.tier ? `Tier ${this.change.tier}` : (this.room?.name ?? ""), "change");
    }
    if (this.vote && this.menu.id.current === "vote") this.showVote();
    this.race.refresh();
    // Spectator bar.
    this.refreshSpecBar();
    // Spectator list (HUD element "spectators"): who watches you, or whom you watch.
    this.o.session.hud.setSpectators(this.status === "open" ? spectatorsOf(this.roster(), this.you, this.spectating) : []);
    if (this.board.open) this.renderBoard(now);
  }

  private scoreRows(now: number): ScoreRow[] {
    const rows: ScoreRow[] = [];
    const sess = this.o.session;
    for (const p of this.players.players.values()) {
      const you = p.slot === this.you;
      const style = you ? sess.runStyle : (styleAt(p.meta?.style ?? -1) ?? p.info.style);
      let status = "—";
      let kind: ScoreRow["statusKind"] = "idle";
      if (p.info.spec !== null || (you && this.spectating !== null)) {
        const target = you ? this.spectating : p.info.spec;
        status = `SPEC → ${target !== null ? this.name(target) : "?"}`;
        kind = "spec";
      } else if (you ? sess.practicing : p.info.practice) {
        // A practice attempt (practice mode, a checkpoint teleport, noclip): never a run, so no time; "practice · 0.5x"
        // while slowed (0.0.46: the roster's `slow`, or your own timescale).
        (status = practiceTag(you ? { practice: true, slow: sess.timescale } : p.info)), (kind = "practice");
      } else if (you) {
        const t = sess.timer;
        if (t.status === "running") (status = formatTime(t.time())), (kind = "running");
        else if (t.status === "finished") (status = formatTime(t.time())), (kind = "finished");
        else if (t.inStart) status = "start zone";
      } else {
        const rt = remoteTime(p, now);
        if (rt?.status === TIMER_RUNNING) (status = formatTime(rt.seconds)), (kind = "running");
        else if (rt?.status === TIMER_FINISHED) (status = formatTime(rt.seconds)), (kind = "finished");
        else if (rt?.status === TIMER_START) status = "start zone";
      }
      rows.push({
        slot: p.slot,
        you,
        name: p.info.name,
        color: slotColor(p.slot),
        rank: p.info.rank,
        role: this.roleOf(p.slot),
        ...this.marksOf(p.slot),
        style,
        status,
        statusKind: kind,
        pb: p.info.pb[style] ?? null,
        pbAt: p.info.pbAt?.[style] ?? null,
        ping: you ? Math.round(this.conn.rtt) || null : (p.meta?.ping ?? null),
        host: !!this.room?.private && p.slot === this.host,
        country: p.info.country ?? null,
        id: p.info.id,
      });
    }
    // Equal PBs: who set theirs first, as on the boards.
    return rows.sort(scoreOrder);
  }

  private scoreHead(): ScoreHead {
    return { room: this.room?.name ?? this.o.serverId, map: this.map?.name ?? this.o.map, tier: this.map?.tier ?? null, timeLeft: this.timeLeft(), players: this.players.players.size, max: this.room?.maxPlayers ?? 0, nextMap: this.change?.map ?? this.nextMap ?? this.daily()?.nextMap ?? null, spectating: this.spectating !== null };
  }

  private renderBoard(now: number): void {
    this.board.render(this.scoreHead(), this.scoreRows(now));
  }
}

/** main.ts entry: only called with ?server=<id>. */
export function startMultiplayer(o: MultiplayerInit): Multiplayer {
  const mp = new Multiplayer(o);
  if (import.meta.env.DEV) Object.assign(window, { __mp: mp });
  return mp;
}
