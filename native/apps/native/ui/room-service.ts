// Existing room wire transport only. All local/remote game poses are produced,
// interpolated and rendered by the native client.
import {
  parseClientMsg,
  styleIndex,
  WORLD_LIMIT,
  MAX_SAMPLES,
  CLOSE,
  type ClientMsg,
  type NetInput,
  type NetMeta,
  type MapInfo,
  type NetSample,
  type RoomInfo,
  type RosterPlayer,
  type ServerMsg,
  type Snapshot,
  type VoteView,
  type PoolEntry,
  type RaceView,
  type RoomRaceView,
  type GainLogReport,
  type RoomDaily,
} from "../../web/src/net/protocol";
import { nativeChatDecoration } from "./chat-decoration";
import { chatKeyHintDue, chatKeyKnown, chatKeyLine } from "../../web/src/net/chat-key-hint";
import { announceLine, recordBand, roomChatLines, type RoomChatLine } from "./room-chat-lines";
import { isStyleId } from "../../web/src/styles";
import { validRoomRace } from "./room-race";
import { roomStyleId } from "./room-styles";
import type { RoomHandlers, RoomStatus } from "../../web/src/net/room";
import type { MenuMessage } from "./bridge";
import { VoiceRelay } from "./voice-relay";
import { poseInput, snapshotInputsValid } from "./room-input";
import { withLoadoutPacks } from "./room-loadout";
import { metaRate, practiceMessage } from "../../web/src/net/slow-clock";
export interface RoomTransport {
  rtt?: number;
  send(message: ClientMsg): void;
  pushSample(sample: NetSample): void;
  flushSamples(
    meta: Omit<NetMeta, "ping">,
    weapon?: number | null,
    silenced?: boolean,
    input?: NetInput | null,
    log?: GainLogReport | null,
  ): void;
  close(code?: number): void;
  /** Voice chat (voice-relay.ts): VOICE_DOWN frames in, VOICE_UP packets out. */
  onVoice?: ((buf: ArrayBuffer) => void) | null;
  sendBinary?(bytes: Uint8Array<ArrayBuffer>): boolean;
  toLocal?(serverTime: number): number;
  serverNow?(): number;
}
interface Dependencies {
  connect(id: string, handlers: RoomHandlers): RoomTransport;
  ensureAccount(): Promise<boolean>;
  send(message: MenuMessage): void;
  now?: () => number;
  /** The chat bind's first key for the welcome line ("Y"), or null while it has none. */
  chatKey?: () => string | null;
  /** The knife and finish held now: the knife pool's pick (player/cosmetics.ts getHeldLoadout). */
  heldKnife?: () => { knife: string; finish: string };
  /** Chat says who joined and left (hud.chat.joins). */
  chatJoins?: () => boolean;
  /** Voice chat is on in settings (voiceEnabled). */
  voiceEnabled?: () => boolean;
  /** Gain logs (gain-logs-native.ts): the room's bar, other players' lines, and the bar to ask the room for. */
  gainLogs?: RoomGainLogs;
  /**
   * A Daily room's day (welcome `room.daily` / `map.daily`, a map message's `map.daily`), before the host hears of the
   * room's map: main.ts plays it in the day's style (web: ?server=<id>&daily=<day>, net/daily-room.ts).
   */
  dailyRoom?: (daily: RoomDaily) => void;
}
/** What the room side of gain logs needs (the website's ssj/logs.ts GainLogs, through gain-logs-native.ts). */
export interface RoomGainLogs {
  /** The room's bar while in a room that relays gain logs (the welcome's room.logs), else null. */
  roomBar(bar: number | null): void;
  /** Other players' lines at your bar, or none (null): what { t: "logs" } asks for. */
  wanted(roomBar: number): number | null;
  /** Another player's line, by name. */
  other(log: GainLogReport, name: string): void;
  /** Hidden players: voice-muted or blocked. */
  hidden(id: string): boolean;
}
/** At most one practice message this often, so restarts on a practice spawn send the latest state (net/mp.ts). */
const PRACTICE_SEND_MS = 600;
/** Restarts that swap the knife send one message once they stop (net/mp.ts sendHeldKnife's pause). */
const HELD_KNIFE_PAUSE_MS = 1500;
export interface RoomView {
  mapInfo?: MapInfo | null;
  nextMap?: string | null;
  metaAt?: Record<string, number>;
  /** A TAS player's timer: how fast it went between their last two metas (web net/slow-clock.ts metaRate). */
  metaRates?: Record<string, number>;
  /** The newest sample's tick of the batch each meta came with: the player's own clock. */
  metaTicks?: Record<string, number>;
  id: string | null;
  generation: number;
  status: RoomStatus;
  detail: string;
  room: RoomInfo | null;
  map: string;
  you: number;
  players: RosterPlayer[];
  chat: ({ name?: string; text: string; kind?: string } & Record<string, unknown>)[];
  nominations: { map: string; name: string }[];
  change: { map: string; at: number } | null;
  metas: Record<string, NetMeta>;
  vote: VoteView | null;
  pool: PoolEntry[];
  race: RaceView | null;
  roomRace: RoomRaceView | null;
  rtv: { count: number; needed: number };
}
const validMap = (map: unknown): map is string => typeof map === "string" && /^[a-zA-Z0-9_.-]{1,128}$/.test(map);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
function sampleValid(sample: unknown): sample is NetSample {
  if (!sample || typeof sample !== "object") return false;
  const s = sample as NetSample;
  return (
    Number.isSafeInteger(s.tick) &&
    s.tick >= 0 &&
    s.tick <= 0xffffffff &&
    Number.isInteger(s.flags) &&
    s.flags >= 0 &&
    s.flags <= 255 &&
    [s.x, s.y, s.z].every((v) => finite(v) && Math.abs(v) <= WORLD_LIMIT) &&
    [s.vx, s.vy, s.vz, s.yaw, s.pitch].every(finite)
  );
}
const uint = (n: unknown, max = 0xffffffff): n is number =>
  Number.isSafeInteger(n) && Number(n) >= 0 && Number(n) <= max;
// Any style byte: a style this build doesn't know shows without a style tag.
const metaValid = (m: NetMeta): boolean =>
  !!m && uint(m.style, 255) && uint(m.track, 64) && uint(m.timer, 3) && uint(m.timerTicks) && uint(m.ping, 65535);
/** A batch from the game: up to MAX_SAMPLES valid samples, ticks rising past the last batch's. */
function poseSamplesValid(samples: unknown, lastTick: number): samples is NetSample[] {
  if (!Array.isArray(samples) || samples.length < 1 || samples.length > MAX_SAMPLES) return false;
  let previous = lastTick;
  for (const sample of samples) {
    if (!sampleValid(sample) || sample.tick <= previous) return false;
    previous = sample.tick;
  }
  return true;
}
function poseMeta(value: unknown): Omit<NetMeta, "ping"> | null {
  if (!value || typeof value !== "object") return null;
  const meta = value as Record<string, unknown>;
  if (!isStyleId(meta.style) || !uint(meta.track, 64) || !uint(meta.timer, 3) || !uint(meta.timerTicks)) return null;
  return { style: styleIndex(meta.style), track: meta.track, timer: meta.timer, timerTicks: meta.timerTicks };
}
export function validSnapshot(value: Snapshot): boolean {
  return (
    !!value &&
    uint(value.serverTime) &&
    Array.isArray(value.blocks) &&
    value.blocks.length <= 64 &&
    value.blocks.every(
      (block) =>
        uint(block.slot, 255) &&
        Array.isArray(block.samples) &&
        block.samples.length <= 8 &&
        block.samples.every(sampleValid) &&
        (!block.meta || metaValid(block.meta)) &&
        (block.weapon === undefined || uint(block.weapon, 25)) &&
        (block.silenced === undefined || typeof block.silenced === "boolean"),
    ) &&
    snapshotInputsValid(value.inputs)
  );
}
const person = (p: RosterPlayer): boolean =>
  !!p &&
  uint(p.slot, 255) &&
  typeof p.id === "string" &&
  p.id.length <= 128 &&
  typeof p.name === "string" &&
  p.name.length <= 128 &&
  roomStyleId(p.style);
const voteValid = (v: VoteView): boolean =>
  !!v &&
  uint(v.id) &&
  ["end", "rtv"].includes(v.kind) &&
  finite(v.endsAt) &&
  Array.isArray(v.options) &&
  v.options.length <= 16 &&
  v.options.every(
    (option) =>
      !!option &&
      typeof option === "object" &&
      ("extend" in option
        ? option.extend === true && finite(option.minutes) && option.minutes > 0
        : validMap(option.map)),
  ) &&
  Array.isArray(v.counts) &&
  v.counts.length === v.options.length &&
  v.counts.every((n) => uint(n, 256));
const raceValid = (r: RaceView | null): boolean =>
  r === null ||
  (!!r &&
    typeof r.id === "string" &&
    r.id.length <= 128 &&
    ["challenge", "countdown", "live", "settling", "over"].includes(r.state) &&
    validMap(r.map) &&
    roomStyleId(r.style) &&
    uint(r.track, 64) &&
    ["a", "b"].includes(r.you) &&
    !!r.a &&
    !!r.b &&
    typeof r.a.name === "string" &&
    typeof r.b.name === "string" &&
    [r.expiresAt, r.goAt, r.endsAt].every((n) => n === null || finite(n)));
export function validRoomEvent(message: ServerMsg): boolean {
  try {
    if (
      !message ||
      typeof message !== "object" ||
      new TextEncoder().encode(JSON.stringify(message)).byteLength > 128 * 1024
    )
      return false;
    switch (message.t) {
      case "welcome":
        return (
          message.v === 1 &&
          uint(message.you, 255) &&
          typeof message.youId === "string" &&
          !!message.room &&
          typeof message.room.id === "string" &&
          typeof message.room.name === "string" &&
          validMap(message.map?.name) &&
          finite(message.now) &&
          Array.isArray(message.players) &&
          message.players.length <= 64 &&
          message.players.every(person) &&
          !!message.rtv &&
          uint(message.rtv.count, 256) &&
          uint(message.rtv.needed, 256) &&
          Array.isArray(message.pool) &&
          message.pool.length <= 2048 &&
          message.pool.every((map) => validMap(map?.name)) &&
          (!message.vote || voteValid(message.vote)) &&
          (!message.change || (validMap(message.change.map) && finite(message.change.at))) &&
          (message.race === undefined || raceValid(message.race)) &&
          (message.roomRace === undefined || validRoomRace(message.roomRace))
        );
      case "map":
        return validMap(message.map?.name);
      case "change":
        return validMap(message.change?.map) && finite(message.change.at);
      case "chat":
        return (
          typeof message.text === "string" &&
          message.text.length <= 4096 &&
          (message.name === undefined || typeof message.name === "string")
        );
      case "vote":
        return voteValid(message.vote);
      case "voteEnd":
        return uint(message.id);
      case "rtv":
        return uint(message.count, 256) && uint(message.needed, 256);
      case "nominations":
        return (
          Array.isArray(message.list) &&
          message.list.length <= 64 &&
          message.list.every((entry) => validMap(entry.map) && typeof entry.name === "string")
        );
      case "join":
        return person(message.player);
      case "leave":
        return uint(message.slot, 255) && typeof message.name === "string";
      case "player":
        return (
          uint(message.slot, 255) &&
          !!message.patch &&
          typeof message.patch === "object" &&
          (message.patch.name === undefined || typeof message.patch.name === "string") &&
          (message.patch.style === undefined || roomStyleId(message.patch.style))
        );
      case "roomRace":
        return validRoomRace(message.race);
      case "race":
        return raceValid(message.race);
      case "announce":
        return (
          !!message.a &&
          typeof message.a.name === "string" &&
          typeof message.a.kind === "string" &&
          validMap(message.a.map) &&
          finite(message.a.time)
        );
      case "host":
        return message.slot === null || uint(message.slot, 255);
      case "kicked":
        return typeof message.reason === "string";
      case "achievement":
        return typeof message.id === "string";
      case "error":
        return typeof message.message === "string" && typeof message.code === "string";
      case "gift":
        return Array.isArray(message.recipients) && message.recipients.length <= 1000 && uint(message.count, 1000);
      default:
        return false;
    }
  } catch {
    return false;
  }
}
export class NativeRoomService {
  readonly view: RoomView = {
    id: null,
    // The host ignores rooms older than the last one it knew. This page may be a second one (menu_reload.hpp), so it
    // starts past every room an earlier page can have joined.
    generation: Date.now(),
    status: "closed",
    detail: "",
    room: null,
    map: "",
    you: -1,
    players: [],
    chat: [],
    nominations: [],
    change: null,
    metas: {},
    vote: null,
    pool: [],
    race: null,
    roomRace: null,
    rtv: { count: 0, needed: 0 },
  };
  private transport: RoomTransport | null = null;
  private listeners = new Set<() => void>();
  private now: () => number;
  private lastSnapshot = -Infinity;
  private lastTick = -1;
  private pendingSnapshot: Snapshot | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private connectionEpoch = 0;
  /**
   * Gain logs (0.0.43): the room's bar (null: an older room), your window waiting for the next state batch, and the
   * bar last asked of the room (undefined: nothing yet on this connection).
   */
  private roomLogs: number | null = null;
  private pendingLog: GainLogReport | null = null;
  private logsSent: number | null | undefined = undefined;
  /** The connection the last welcome came on: a second welcome on it is the socket reconnecting by itself. */
  private welcomedEpoch = -1;
  private pendingMap: string | null = null;
  private changeTimer: ReturnType<typeof setTimeout> | null = null;
  private audioMapSecond = -1;
  private audioRaceSecond = -1;
  private audioRaceId = "";
  private audioGifts = new Set<string>();
  private audioAnnouncements = new Set<string>();
  private youId: string | null = null;
  private introducedLobbies = new Set<string>();
  private knifeTimer: ReturnType<typeof setTimeout> | null = null;
  private practicing = false;
  /** The speed the game runs at while practising: 1 but in Slow-Mo. */
  private practiceSpeed = 1;
  private practiceSent = "";
  private practiceAt = -Infinity;
  private sentPing = 0;
  private keyHint = false;
  private keyLine = "";
  private pingAt = -Infinity;
  private cue(id: string): void {
    this.dependencies.send({ type: "audioCue", id, gain: 1, rate: 1 });
  }
  private audioCountdown(): void {
    const now = this.serverNow();
    const change = this.view.change;
    if (change) {
      const second = Math.max(0, Math.ceil((change.at - now) / 1000));
      if (second !== this.audioMapSecond && second <= 3) this.cue(second === 0 ? "countdown_go" : "countdown_tick");
      this.audioMapSecond = second;
    }
    const race = this.view.race;
    if (race?.state === "countdown" && race.goAt !== null) {
      if (this.audioRaceId !== race.id) {
        this.audioRaceId = race.id;
        this.audioRaceSecond = -1;
      }
      const second = Math.ceil((race.goAt - now) / 1000);
      if (second !== this.audioRaceSecond && second > 0 && second <= 3) this.cue("countdown_tick");
      this.audioRaceSecond = second;
    }
  }
  /** Voice chat on this room's socket. */
  readonly voice: VoiceRelay;
  constructor(private dependencies: Dependencies) {
    this.now = dependencies.now ?? (() => performance.now());
    this.voice = new VoiceRelay({
      send: (message) => dependencies.send(message),
      enabled: () => dependencies.voiceEnabled?.() ?? true,
    });
  }
  clockNow(): number {
    return this.now();
  }
  ping(): number | null {
    return this.transport?.rtt ? Math.round(this.transport.rtt) : null;
  }
  serverNow(): number {
    return this.transport?.serverNow?.() ?? Date.now();
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private changed(): void {
    for (const listener of this.listeners) listener();
  }
  async join(id: string): Promise<void> {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(id)) throw new Error("Invalid room identifier");
    this.leave();
    const generation = ++this.view.generation;
    this.view.id = id;
    this.view.status = "connecting";
    this.view.detail = "Connecting…";
    this.changed();
    if (!(await this.dependencies.ensureAccount())) {
      if (this.view.generation === generation) {
        this.view.status = "closed";
        this.view.detail = "Sign in or retry your guest account before joining.";
        this.changed();
      }
      return;
    }
    if (this.view.generation !== generation) return;
    this.connect(id, generation);
    this.timer = setInterval(() => this.flush(), 200);
  }
  private connect(id: string, generation: number): void {
    const epoch = ++this.connectionEpoch;
    const current = () => this.view.generation === generation && this.view.id === id && epoch === this.connectionEpoch;
    this.transport = this.dependencies.connect(id, {
      message: (message) => {
        if (current()) this.message(message);
      },
      snapshot: (snapshot) => {
        if (!current() || !validSnapshot(snapshot)) return;
        // Gain log lines ride on whichever snapshot carried them: shown now, as coalescing keeps only the newest.
        for (const entry of snapshot.logs ?? []) this.showLog(entry.slot, entry.log);
        this.queueSnapshot(snapshot);
      },
      status: (status, detail) => {
        if (!current()) return;
        this.view.status = status;
        if (status === "closed") this.view.roomRace = null;
        this.view.detail = detail ?? "";
        this.event({ t: "nativeStatus", status, detail: detail ?? "" });
        this.changed();
      },
    });
    this.voice.attach(this.transport, id, generation);
  }
  private scheduleChange(change: { map: string; at: number } | null): void {
    if (this.changeTimer) clearTimeout(this.changeTimer);
    this.changeTimer = null;
    if (!change) return;
    const generation = this.view.generation,
      id = this.view.id;
    const at = this.transport?.toLocal?.(change.at) ?? change.at;
    this.changeTimer = setTimeout(
      () => {
        this.changeTimer = null;
        if (this.view.generation !== generation || this.view.id !== id) return;
        this.connectionEpoch++;
        this.transport?.close(CLOSE.MAP_CHANGE);
        this.transport = null;
        this.pendingSnapshot = null;
        this.view.status = "connecting";
        this.view.detail = `Loading ${change.map}…`;
        this.pendingMap = change.map;
        this.event({ t: "nativeMap", map: change.map });
        this.changed();
      },
      Math.max(0, Math.min(86_400_000, at - Date.now() + 250)),
    );
  }
  hostMap(map: string | null, loading = false): void {
    if (loading || !map || map !== this.pendingMap || !this.view.id || this.view.status === "closed") return;
    this.pendingMap = null;
    const { id, generation } = this.view;
    this.connectionEpoch++;
    this.transport?.close(CLOSE.MAP_CHANGE);
    this.pendingSnapshot = null;
    this.view.status = "connecting";
    this.view.detail = "Joining the new map…";
    this.connect(id, generation);
    this.changed();
  }
  leave(): void {
    const id = this.view.id,
      generation = this.view.generation;
    this.voice.detach();
    this.connectionEpoch++;
    this.transport?.close();
    this.transport = null;
    this.pendingMap = null;
    this.roomLogs = null;
    this.pendingLog = null;
    this.dependencies.gainLogs?.roomBar(null);
    if (this.changeTimer) clearTimeout(this.changeTimer);
    this.changeTimer = null;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.view.id = null;
    this.view.status = "closed";
    this.view.room = null;
    this.view.players = [];
    this.view.chat = [];
    this.view.nominations = [];
    this.view.change = null;
    this.view.metas = {};
    this.view.vote = null;
    this.view.pool = [];
    this.view.race = null;
    this.view.roomRace = null;
    this.view.map = "";
    this.view.mapInfo = null;
    this.view.nextMap = null;
    this.view.metaAt = {};
    this.pendingSnapshot = null;
    this.lastSnapshot = -Infinity;
    this.lastTick = -1;
    this.view.generation++;
    this.keyHint = false;
    this.syncKeyLine();
    if (id) this.dependencies.send({ type: "roomEvent", id, generation, event: { t: "nativeLeave" } });
    this.changed();
  }
  /**
   * The held knife changed (a knife pool swap): the room shows it once restarts stop. The room checks the pair against
   * the saved pool and patches your roster entry (rooms/room.ts holdKnife); older servers drop the message.
   */
  heldKnifeChanged(): void {
    if (this.knifeTimer) clearTimeout(this.knifeTimer);
    this.knifeTimer = setTimeout(() => {
      this.knifeTimer = null;
      this.sendHeldKnife();
    }, HELD_KNIFE_PAUSE_MS);
  }
  private sendHeldKnife(): void {
    const held = this.dependencies.heldKnife?.();
    const shown = this.view.players.find((player) => player.slot === this.view.you)?.loadout;
    if (!held || !shown || !this.transport || this.view.status !== "open") return;
    if (shown.knife === held.knife && shown.finish === held.finish) return;
    this.transport.send({ t: "knife", knife: held.knife, finish: held.finish });
  }
  /** The host says this attempt is practice, or a real run again. The next batch of your movement tells the room. */
  practice(on: boolean, speed = 1): void {
    this.practicing = on;
    this.practiceSpeed = speed;
  }
  /** Sent with the movement batches, as net/mp.ts syncPractice does: a spectator or a menu sends nothing. */
  private syncPractice(): void {
    const now = this.now();
    const message = practiceMessage(this.practicing, this.practiceSpeed);
    const state = message.on ? JSON.stringify(message) : "";
    if (state === this.practiceSent || !this.transport || this.view.status !== "open") return;
    if (this.view.you < 0 || now - this.practiceAt < PRACTICE_SEND_MS) return;
    this.practiceSent = state;
    this.practiceAt = now;
    this.transport.send(message);
  }
  command(value: unknown): boolean {
    let message: ClientMsg | null = null;
    try {
      const text = JSON.stringify(value);
      if (typeof text === "string") message = parseClientMsg(text);
    } catch {
      return false;
    }
    if (!message || !this.transport || this.view.status !== "open") return false;
    this.transport.send(message);
    return true;
  }
  /** Your gain log window for the room, sent with the next state batch (only a room that relays them). */
  relayLog(log: GainLogReport): boolean {
    if (this.roomLogs === null || this.view.status !== "open") return false;
    this.pendingLog = log;
    return true;
  }
  /** Asks the room for other players' gain logs at your bar, or for none, when that changed (and after each welcome). */
  /** "Press Y to chat" in a player's first rooms, following their bind; gone for good once they open the chat. */
  syncKeyLine(): void {
    const text = this.keyHint ? chatKeyLine(this.dependencies.chatKey?.() ?? null) : "";
    if (text === this.keyLine) return;
    this.keyLine = text;
    this.dependencies.send({ type: "chatKeyLine", text });
  }
  /** The chat was opened in the game. */
  chatOpened(): void {
    if (!this.view.id) return;
    chatKeyKnown();
    this.keyHint = false;
    this.syncKeyLine();
  }
  syncLogs(): void {
    const logs = this.dependencies.gainLogs;
    if (!logs || this.roomLogs === null || !this.transport || this.view.status !== "open") return;
    const want = logs.wanted(this.roomLogs);
    if (want === this.logsSent) return;
    this.logsSent = want;
    this.transport.send({ t: "logs", min: want });
  }
  /** Another player's gain log from the room: never your own, nor from someone you muted or blocked. */
  private showLog(slot: number, log: GainLogReport): void {
    const logs = this.dependencies.gainLogs;
    const player = slot === this.view.you ? null : this.view.players.find((p) => p.slot === slot);
    if (!logs || !player || logs.hidden(player.id)) return;
    logs.other(log, player.name);
  }
  /**
   * One batch of your movement from the game (room_pose.hpp), sent on arrival. The game paces batches by simulated
   * ticks, so the hidden page's throttled timers never delay them.
   */
  pose(value: unknown): boolean {
    if (!value || typeof value !== "object" || !this.transport || this.view.status !== "open") return false;
    const pose = value as Record<string, unknown>;
    if (pose.generation !== this.view.generation || pose.id !== this.view.id || pose.map !== this.view.map)
      return false;
    const meta = poseMeta(pose.meta);
    if (!meta || !poseSamplesValid(pose.samples, this.lastTick)) return false;
    for (const sample of pose.samples) this.transport.pushSample(sample);
    this.lastTick = pose.samples[pose.samples.length - 1].tick;
    const you = String(this.view.you);
    this.view.metas[you] = { ...meta, ping: this.ping() ?? 0 };
    (this.view.metaAt ??= {})[you] = this.now();
    this.syncPractice();
    const weapon = uint(pose.weapon, 25) ? pose.weapon : null;
    // Older rooms refuse a state message with an input block: only a room whose welcome says so gets one.
    const input = this.view.room?.inputs === 1 ? poseInput(pose.input) : null;
    this.transport.flushSamples(meta, weapon, pose.silenced === true, input, this.pendingLog);
    this.pendingLog = null;
    // The page timer that also drives the countdown cues can be throttled while the page is hidden.
    this.audioCountdown();
    return true;
  }
  flush(): void {
    this.audioCountdown();
    this.sendPing();
    this.flushSnapshot();
  }
  /** Your ping for the HUD's FPS counter: at most once a second, and only when it changed. */
  private sendPing(): void {
    const ms = this.view.status === "open" ? (this.ping() ?? 0) : 0;
    const now = this.now();
    if (ms === this.sentPing || now - this.pingAt < 1000) return;
    this.sentPing = ms;
    this.pingAt = now;
    this.event({ t: "nativePing", ms });
  }
  private flushSnapshot(): void {
    if (this.pendingSnapshot && this.now() - this.lastSnapshot >= 50) {
      const snapshot = this.pendingSnapshot;
      this.pendingSnapshot = null;
      this.lastSnapshot = this.now();
      this.dependencies.send({ type: "roomSnapshot", generation: this.view.generation, id: this.view.id!, snapshot });
    }
  }
  private queueSnapshot(snapshot: Snapshot): void {
    const blocks = new Map(this.pendingSnapshot?.blocks.map((block) => [block.slot, block]) ?? []);
    for (const block of snapshot.blocks) {
      const previous = blocks.get(block.slot);
      if (!previous) {
        blocks.set(block.slot, block);
        continue;
      }
      const samples = new Map(previous.samples.map((sample) => [sample.tick, sample]));
      for (const sample of block.samples) samples.set(sample.tick, sample);
      blocks.set(block.slot, {
        ...previous,
        ...block,
        meta: block.meta ?? previous.meta,
        samples: [...samples.values()].sort((a, b) => a.tick - b.tick).slice(-8),
        ...(block.weapon === undefined && previous.weapon !== undefined ? { weapon: previous.weapon } : {}),
        ...(block.silenced === undefined && previous.silenced !== undefined ? { silenced: previous.silenced } : {}),
      });
    }
    for (const block of snapshot.blocks)
      if (block.meta) {
        const slot = String(block.slot);
        const now = this.now();
        const ticks = (this.view.metaTicks ??= {});
        const tick = block.samples.at(-1)?.tick;
        const rate = metaRate(this.view.metas[slot] ?? null, ticks[slot], block.meta, tick);
        const rates = (this.view.metaRates ??= {});
        if (tick === undefined) delete ticks[slot];
        else ticks[slot] = tick;
        if (rate === undefined) delete rates[slot];
        else rates[slot] = rate;
        this.view.metas[slot] = block.meta;
        (this.view.metaAt ??= {})[slot] = now;
      }
    // Input blocks are a stream, not a state: every one goes through, the newest kept if there are too many.
    const inputs = [...(this.pendingSnapshot?.inputs ?? []), ...(snapshot.inputs ?? [])].slice(-64);
    this.pendingSnapshot = {
      serverTime: snapshot.serverTime,
      blocks: [...blocks.values()].slice(0, 64),
      ...(inputs.length ? { inputs } : {}),
    };
    this.flushSnapshot();
  }
  private event(event: Record<string, unknown>): void {
    if (this.view.id)
      this.dependencies.send({ type: "roomEvent", generation: this.view.generation, id: this.view.id, event });
  }
  private sendLine(line: RoomChatLine): void {
    this.dependencies.send({ type: "chatLine", ...line } as unknown as MenuMessage);
  }
  /** The website's own room lines for this message, worked out before it changes the view. */
  private chatLines(message: ServerMsg): RoomChatLine[] {
    if (message.t === "gift" && this.audioGifts.has(message.batchId)) return [];
    if (message.t === "welcome") this.youId = message.youId;
    const coming = message.t === "join" || message.t === "leave";
    if (coming && !(this.dependencies.chatJoins?.() ?? true)) return [];
    const lobby = message.t === "welcome" && message.room.private ? message.room.id : null;
    const introduced = lobby !== null && this.introducedLobbies.has(lobby);
    if (lobby !== null) this.introducedLobbies.add(lobby);
    const context = {
      you: this.view.you,
      youId: this.youId,
      room: this.view.room,
      host: this.view.room?.host ?? null,
      changing: this.view.change !== null || this.pendingMap !== null,
      chatKey: this.dependencies.chatKey?.() ?? null,
    };
    return roomChatLines(message, context, introduced);
  }
  private message(message: ServerMsg): void {
    if (!validRoomEvent(message)) return;
    if (message.t === "welcome" && message.room?.id !== this.view.id) return;
    const lines = this.chatLines(message);
    // Compare before updating room state, so vote refreshes and reconnects
    // cannot duplicate a cue. Identity fencing above rejects stale sockets.
    // A quiet join is a player coming back after a dropped connection or a map change: no sound.
    const joins = this.dependencies.chatJoins?.() ?? true;
    if (message.t === "join" && !message.quiet && joins) this.cue("player_join");
    else if (message.t === "chat" && message.slot !== undefined && message.slot !== this.view.you) this.cue("chat");
    else if (message.t === "gift" && !this.audioGifts.has(message.batchId)) {
      this.audioGifts.add(message.batchId);
      if (this.audioGifts.size > 512) this.audioGifts.delete(this.audioGifts.values().next().value!);
      this.cue("supporter_gift");
    } else if (message.t === "achievement") this.cue("achievement");
    else if (message.t === "vote") {
      if (message.vote.id !== this.view.vote?.id) this.cue("vote_open");
      else if (
        message.vote.counts.reduce((a, b) => a + b, 0) > (this.view.vote?.counts.reduce((a, b) => a + b, 0) ?? 0)
      )
        this.cue("vote_tick");
    } else if (
      message.t === "change" &&
      (message.change.map !== this.view.change?.map || message.change.at !== this.view.change?.at)
    ) {
      this.cue("map_change");
      this.audioMapSecond = -1;
    } else if (message.t === "race" && message.race) {
      const race = message.race,
        prev = this.view.race;
      if (race.state === "live" && prev?.id === race.id && prev.state === "countdown") this.cue("countdown_go");
      else if (race.state === "challenge" && race.you === "b" && race.id !== prev?.id) this.cue("vote_open");
      else if (
        race.state === "over" &&
        race.goAt !== null &&
        race.winner &&
        (prev?.id !== race.id || prev.state !== "over")
      )
        this.cue(race.winner === race.you ? "finish_pb" : "chat");
    } else if (message.t === "announce") {
      const a = message.a;
      if (a.runId && (a.kind === "wr" || (a.slot === this.view.you && a.pb)) && !this.audioAnnouncements.has(a.runId)) {
        this.audioAnnouncements.add(a.runId);
        if (this.audioAnnouncements.size > 512)
          this.audioAnnouncements.delete(this.audioAnnouncements.values().next().value!);
        this.dependencies.send({
          type: "announce",
          event: a.kind === "wr" ? "wr" : "pb",
          id: a.runId,
          remote: a.slot !== this.view.you,
        });
      }
      this.cue(a.kind === "wr" || a.kind === "sr" ? "shine" : "chat");
      const band = recordBand(a);
      if (band) this.dependencies.send({ type: "recordBand", ...band });
    }
    if (message.t === "welcome") {
      // After a reconnect, keep watching the same player (by id; their slot may have changed): web net/mp.ts.
      const resumed = this.welcomedEpoch === this.connectionEpoch;
      this.welcomedEpoch = this.connectionEpoch;
      const me = this.view.players.find((p) => p.slot === this.view.you);
      const watchedId =
        resumed && me?.spec != null ? (this.view.players.find((p) => p.slot === me.spec)?.id ?? null) : null;
      this.view.status = "open";
      this.view.room = message.room;
      this.view.map = message.map.name;
      this.view.mapInfo = message.map;
      this.view.nextMap = message.nextMap;
      this.view.you = message.you;
      this.view.players = message.players;
      this.view.vote = message.vote;
      this.view.pool = message.pool;
      this.view.rtv = message.rtv;
      this.view.race = message.race ?? null;
      this.view.roomRace = message.roomRace ?? null;
      this.view.nominations = message.nominations ?? [];
      this.view.metas = message.metas ?? {};
      this.view.metaAt = Object.fromEntries(Object.keys(this.view.metas).map((slot) => [slot, this.now()]));
      this.view.metaRates = {};
      this.view.change = message.change;
      this.scheduleChange(message.change);
      this.keyHint = chatKeyHintDue(message.room.id);
      this.syncKeyLine();
      this.voice.welcome(message.room);
      this.sendHeldKnife();
      // A new connection: the room knows nothing of practice yet (the next batch says so if it is).
      this.practiceSent = "";
      this.practiceAt = -Infinity;
      const again = watchedId ? message.players.find((p) => p.id === watchedId && p.slot !== message.you) : undefined;
      if (again) this.command({ t: "spec", target: again.slot });
      this.roomLogs = typeof message.room.logs === "number" ? message.room.logs : null;
      this.dependencies.gainLogs?.roomBar(this.roomLogs);
      this.logsSent = undefined;
      this.pendingLog = null;
      this.syncLogs();
    } else if (message.t === "join") {
      this.view.players = this.view.players.filter((p) => p.slot !== message.player.slot);
      if (this.view.players.length < 64) this.view.players.push(message.player);
    } else if (message.t === "leave") {
      this.view.players = this.view.players.filter((player) => player.slot !== message.slot);
      // The room drops spec targets on the one who left without a patch (net/mp.ts leave). Drop them here too, or
      // your own row still says you're spectating and !r only ever tries to stop.
      for (const player of this.view.players) {
        if (player.spec === message.slot) player.spec = null;
      }
      delete this.view.metas[String(message.slot)];
      if (this.view.metaAt) delete this.view.metaAt[String(message.slot)];
    } else if (message.t === "player") {
      const player = this.view.players.find((player) => player.slot === message.slot);
      if (player) Object.assign(player, message.patch);
    } else if (message.t === "chat") {
      this.view.chat.push({ ...message });
      this.dependencies.send({
        ...message,
        ...nativeChatDecoration({
          ...this.view.players.find((player) => player.slot === message.slot),
          ...message,
        } as unknown as Record<string, unknown>),
        type: "chatLine",
      } as unknown as MenuMessage);
      this.view.chat = this.view.chat.slice(-100);
    } else if (message.t === "nominations") this.view.nominations = message.list;
    else if (message.t === "vote") this.view.vote = message.vote;
    else if (message.t === "voteEnd") this.view.vote = null;
    else if (message.t === "rtv") this.view.rtv = message;
    else if (message.t === "map") {
      if (this.view.map !== message.map.name) this.pendingMap = message.map.name;
      this.view.map = message.map.name;
      this.view.mapInfo = message.map;
      this.view.nextMap = message.nextMap;
      this.view.metas = {};
      this.view.metaAt = {};
      this.pendingSnapshot = null;
      this.changed();
    } else if (message.t === "change") {
      this.view.change = message.change;
      this.scheduleChange(message.change);
    } else if (message.t === "roomRace") this.view.roomRace = message.race;
    else if (message.t === "race") this.view.race = message.race;
    else if (message.t === "error") this.view.detail = message.message;
    if (message.t === "announce") this.view.chat.push({ text: announceLine(message.a).text, kind: "announce" });
    if (message.t === "kicked") {
      this.pendingMap = null;
      this.view.change = null;
      if (this.changeTimer) clearTimeout(this.changeTimer);
      this.changeTimer = null;
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      this.view.detail = message.reason;
      this.view.status = "closed";
      this.connectionEpoch++;
      this.transport?.close();
      this.transport = null;
      this.pendingSnapshot = null;
      this.view.players = [];
      this.view.vote = null;
      this.view.race = null;
      this.view.roomRace = null;
      this.event({ t: "nativeStatus", status: "closed", detail: message.reason });
    }
    if (message.t === "host" && this.view.room) this.view.room.host = message.slot;
    // Before the event below reaches the host, which loads the room's map in the style it has then.
    const daily =
      message.t === "welcome"
        ? (message.map.daily ?? message.room.daily)
        : message.t === "map"
          ? message.map.daily
          : null;
    if (daily) this.dependencies.dailyRoom?.(daily);
    this.view.chat = this.view.chat.slice(-100);
    for (const line of lines) this.sendLine(line);
    this.event({
      ...withLoadoutPacks(message),
      ...(message.t === "welcome" || message.t === "race" || message.t === "roomRace" || message.t === "change"
        ? { nativeClockOffsetMs: (this.transport?.serverNow?.() ?? Date.now()) - Date.now() }
        : {}),
    } as unknown as Record<string, unknown>);
    this.changed();
  }
}
