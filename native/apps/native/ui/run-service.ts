// Account/network transport only. Native code owns ticks, command hashes,
// heartbeat cadence, replay bytes and the local replay archive. This module
// never owns the gameplay clock, simulation, WebGL context or WASM verifier.
import { rankChange } from "../../web/src/hud/rank-change";
import type { Submission, RequestDispatch, GauntletSplitResult } from "../../web/src/api";
import { parseMouseSettings, type MouseSettings } from "../../web/src/mouse-settings";
import { isStyleId, type StyleId } from "../../web/src/styles";
import { verdictMedal, type VerdictMedal } from "./map-medals";
import {
  RETRY_ATTEMPTS,
  expired,
  retryDelayMs,
  validReplayId,
  type PendingUpload,
  type PendingUploadStore,
} from "./pending-uploads";

interface Identity {
  map: string;
  track: number;
  style: StyleId;
  build: string;
  wasm: string;
}
interface Generation {
  generation: number;
}
export type NativeRunEvent =
  | (Generation & { type: "reset" })
  | (Generation & Identity & { type: "beat"; tick: number; hash: string; paused: boolean })
  | (Generation &
      Identity & {
        type: "finish";
        replayBase64?: string;
        /** The archive's name for the replay (pending_uploads.hpp), where a failed upload is sent again from. */
        replayId?: string;
        /** The replay couldn't be written to the archive: these bytes are all there is. */
        unsaved?: boolean;
        diagnostics?: RunDiagnostics;
        mouse?: RunMouse;
        /** Past the ranked length: saved locally and never uploaded, so no replay bytes come with it. */
        tooLong?: boolean;
      });
/** What the leaderboard hover card shows about a run (apps/api src/diagnostics.ts), built by the host's recorder. */
export type RunDiagnostics = Record<string, unknown>;
/** The mouse settings sent with the replay, as the website sends them (`mouse` in api.submitRun). */
export type RunMouse = MouseSettings;
export interface RunServiceStatus {
  type: "runService";
  generation: number;
  status: "reset" | "beat" | "gap" | "checking" | "uploading" | "pending" | "verified" | "rejected" | "error" | "kept";
  message?: string;
  id?: string;
  progress?: number;
  rank?: number;
  /** Ranked players on the board, with this one. */
  rankOf?: number;
  /** The place a PB moved up from (web hud/rank-change.ts); only when it moved up. */
  prevRank?: number;
  time?: number;
  announcer?: "pb" | "wr";
  code?: string;
  pb?: boolean;
  beats?: number;
  gaps?: number;
  local?: boolean;
  /** Kept for now: it's sent again without the player doing anything. */
  sendsLater?: boolean;
  /** POST /runs?gauntlet=: whether the run became the attempt's split (gauntlet-native.ts). */
  gauntlet?: GauntletSplitResult;
  /** A gauntlet candidate that couldn't reach the server: kept and sent again (web gauntlet/mode.ts "held"). */
  held?: boolean;
  /** The Daily Challenge line under a verified run's result, and whether the run counted for the day. */
  daily?: string;
  dailyGood?: boolean;
  /** Your medal on the map before and after this run, and the times the server went by. */
  medal?: VerdictMedal;
}
/** Where a finished run is submitted for: a room, a race, a gauntlet attempt (?gauntlet=). */
export interface RunContext {
  room?: string | null;
  race?: string | null;
  gauntlet?: string | null;
  /** POST /runs?daily=: the run was played from the Daily entry (daily-native.ts). */
  daily?: string | null;
}
interface BeatBody {
  sid: string | null;
  map: string;
  track: number;
  style: string;
  tick: number;
  hash: string;
  paused: boolean;
}
export interface RunApi {
  runBeat(body: BeatBody, dispatch?: RequestDispatch): Promise<{ sid: string; token: string }>;
  submitRun(
    bytes: Uint8Array,
    options: {
      beats: string[];
      room?: string | null;
      race?: string | null;
      gauntlet?: string | null;
      daily?: string | null;
      mouse?: RunMouse | null;
      dispatch?: RequestDispatch;
    },
  ): Promise<Submission>;
  submission(id: string): Promise<Submission>;
  /** Best effort, like the website's: never throws. */
  runDiagnostics?(id: string, diagnostics: RunDiagnostics): Promise<void>;
}
export interface VersionPolicy {
  /** The server's current verifier. Older builds can still be listed in `native`, so this decides nothing here. */
  wasm?: unknown;
  /** Exactly what the server's upload check reads (apps/api native-builds.ts activeNativeBuilds). */
  native?: unknown;
}
export interface RunServiceDependencies {
  api: RunApi;
  version(): Promise<VersionPolicy>;
  send(status: RunServiceStatus): void;
  origin(): string;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  pollLimitMs?: number;
  pollDelayMs?: number;
  /** A verified new best, now safely on the server: a guest's moment to save their progress (ui/keep-run.ts). */
  verifiedBest?: () => void;
  /** A run played now was verified: what it earned goes on the finish card (run-earned.ts). */
  verified?: (generation: number, result: Submission, run: Identity | null) => void;
  /** The DPI the player entered in Settings (self-reported, null when unset or hidden), sent with the replay. */
  dpi?: () => number | null;
  /** The Daily Challenge line for a verdict (daily-native.ts), or null. */
  dailyLine?: (result: Submission, run: Identity | null) => { text: string; good: boolean } | null;
  /** Called once per finished run, with its generation: a gauntlet tag is spent here. */
  context?: (identity: Identity, generation: number) => RunContext;
  /**
   * A gauntlet candidate's upload failed for the connection: whether to send it again (the attempt and its map are
   * still the ones being played, and this generation is still their candidate). Without it, nothing is resent.
   */
  holdGauntlet?: (attempt: string, generation: number) => boolean;
  /** Between gauntlet resends (web gauntlet/state.ts RETRY_MS), and how many before it's given up (the grace period). */
  gauntletRetryMs?: number;
  gauntletRetries?: number;
  /** Confirmed account only; stale/offline identity must return null, which means unknown, not signed out. */
  account?: () => Promise<string | null>;
  /** Between account checks while they fail. */
  accountRetryMs?: number;
  /** Between checks for a run waiting on the server to accept this build, and how many before it's given up. */
  admissionRetryMs?: number;
  admissionRetries?: number;
  /** A run kept back at its finish has now been uploaded; the player may be on another map by then. */
  savedRunUploaded?: (map: string) => void;
  /** Where runs that failed to upload wait to be sent again, across restarts (pending-upload-host.ts). */
  uploads?: PendingUploadStore;
  /** The wait before each look at a failed upload (pending-uploads.ts retryDelayMs). */
  retryDelayMs?: (round: number) => number;
}
interface Session {
  generation: number;
  identity: Identity | null;
  sid: string | null;
  tokens: (string | undefined)[];
  sent: number;
  gaps: number;
  lastTick: number;
  carryPause: boolean;
  handshake: Promise<void> | null;
  finished: boolean;
  account: string | null | undefined;
  accountBlocked: boolean;
  /** A run sent again after a restart: its statuses would only confuse the run on screen now. */
  quiet?: boolean;
  /** A practice finish sent to Segmented (segmentedFinish): no room, race, gauntlet or daily of the attempt on screen. */
  detached?: boolean;
  /** Its replay isn't in the local archive. */
  unsaved?: boolean;
}
interface Upload {
  /** Empty for a run restored from disk until its replay is read back from the archive. */
  bytes: Uint8Array;
  diagnostics: RunDiagnostics | null;
  mouse: RunMouse | null;
  /** The replay's name in the local archive, when the host said. */
  replayId: string | null;
}
/** An account revision that may send (accountRevision), or why nothing may be sent for this session. */
type Ownership = number | "unknown" | "blocked";
type Admission = "admitted" | "not admitted" | "unknown";
/**
 * done: the server took the run (any verdict). refused: a 4xx a resend can't change. offline: no answer, a 5xx, 408 or
 * 429, sent again later. stopped: the account changed or the attempt is gone.
 */
type Delivery = "done" | "refused" | "offline" | "stopped" | "not admitted" | "not yet";

/** The server's caps (apps/api run-clock.ts MAX_BEATS, replay-io.ts MAX_REPLAY_BYTES): 8 hours plus pauses of 4 s beats. */
export const MAX_BEATS = 15_000,
  MAX_REPLAY_BYTES = 16 << 20;
/** The web's RETRY_MS, and its 10-minute grace period (state.ts GRACE_MS) in resends. */
const GAUNTLET_RETRY_MS = 10_000,
  GAUNTLET_RETRIES = 60;
/**
 * A run waits in memory while the game stays open, in case the server starts accepting this build: every 5 minutes
 * for a day. Eight replays at the 16 MiB limit is the most this holds.
 */
const ADMISSION_RETRY_MS = 5 * 60_000,
  ADMISSION_RETRIES = 288,
  MAX_WAITING_RUNS = 8;
const TOO_LONG = "Runs over 8 hours can't go on the leaderboard.";
const NOT_ADMITTED = "This game version isn't accepted for ranked runs right now.";
const UPLOADS_LATER = "Update from Settings, or leave the game open and the run uploads once it's accepted.";
const CHECK_FAILED = "Could not check whether this game version is accepted.";
const CHECKS_AGAIN = "Leave the game open and the run uploads once that works.";
const NOT_YET = "The server can't take this run yet.";
const ACCOUNT_RETRY_MS = 15_000;
const ACCOUNT_CHANGED = "Account changed during this attempt. Restart to submit under your current account.";
const ACCOUNT_UNKNOWN = "Your account could not be checked.";
const BUSY = "Four other runs are still uploading.";
const NOT_SENT = "This run isn't on the server yet.";
const OFFLINE = "The replay could not reach the server.";
const SENDS_ITSELF = "It uploads by itself once the server answers, even after a restart.";
const SENDS_ITSELF_LATER = "This run uploads by itself soon, even after a restart.";
const SENDS_ITSELF_IF_ACCEPTED =
  "Update from Settings. This run uploads by itself if the version is accepted again, even after a restart.";
/** An upload may take this long, and longer for a big replay on a slow line (web api.ts). */
const SEND_LIMIT_MS = 60_000,
  SLOW_LINE_BYTES_PER_MS = 10;
/** Finished runs uploading at once; each holds its replay in memory. */
const MAX_UPLOADS = 4;
/** Runs sent again at once; each holds its replay in memory while it waits. */
const MAX_RETRYING_RUNS = 8;
const SENDS_AGAIN = "Leave the game open and the run uploads once it can.";
const STALE_FILES =
  "This copy's files don't match its release, so runs can't be ranked. Unpack the download into an empty folder.";
/** Refusals that only mean "not yet" (web uploads.ts holds): the run waits, with nothing used up. */
const WAITING_REFUSALS = new Set(["guest_limit", "rate_limited"]);
const refusalWait = (code: unknown): "not admitted" | "not yet" | null => {
  if (code === "client_build_not_allowed") return "not admitted";
  return typeof code === "string" && WAITING_REFUSALS.has(code) ? "not yet" : null;
};
const serverMessage = (error: unknown): string | null => {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === "string" && message ? message : null;
};
/** A refusal a resend can't change (a 4xx other than a timeout / rate limit): never retried. */
const definiteRefusal = (error: unknown): boolean => {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" && status >= 400 && status < 500 && status !== 408 && status !== 429;
};
const LIVE_ORIGIN = "https://bunnyhop.lol";
const identityKeys = ["map", "track", "style", "build", "wasm"] as const;
const timeoutError = () => new Error("Native run service request timed out");

function bounded<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(timeoutError()), Math.max(1, ms));
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
/** Without one, the host couldn't match this copy's files to its manifest (startup.cpp load_release_identity). */
function hasReleaseIdentity(value: Record<string, unknown>): boolean {
  return (
    typeof value.build === "string" &&
    /^bunnyhop-native\/[0-9a-f]{12,64}$/.test(value.build) &&
    typeof value.wasm === "string" &&
    /^bunnyhop-web\/[0-9a-f]{12}$/.test(value.wasm)
  );
}
function validIdentity(value: Record<string, unknown>): value is Record<string, unknown> & Identity {
  return (
    typeof value.map === "string" &&
    /^[a-zA-Z0-9_.-]{1,128}$/.test(value.map) &&
    Number.isSafeInteger(value.track) &&
    Number(value.track) >= 0 &&
    isStyleId(value.style) &&
    hasReleaseIdentity(value)
  );
}
export function nativeBuildAllowed(
  policy: VersionPolicy,
  event: Pick<Identity, "build" | "wasm">,
  now: number,
): boolean {
  if (!Array.isArray(policy.native)) return false;
  const entries = policy.native.filter((value) => value && typeof value === "object" && value.build === event.build);
  if (entries.length !== 1) return false; // ambiguous identities fail closed
  const entry = entries[0];
  return (
    entry.build === event.build &&
    entry.wasm === event.wasm &&
    typeof entry.until === "number" &&
    Number.isFinite(entry.until) &&
    entry.until > now
  );
}
export function replayBytes(base64: string): Uint8Array {
  // A repeated-group regex can exhaust the engine on valid multi-megabyte runs.
  // Validate the alphabet/padding in a linear scan before decoding the bytes.
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  if (
    !base64 ||
    base64.length % 4 ||
    base64.length > Math.ceil(MAX_REPLAY_BYTES / 3) * 4 ||
    /[^A-Za-z0-9+/]/.test(base64.slice(0, base64.length - padding))
  )
    throw new Error("Invalid replay bytes");
  const raw = atob(base64);
  if (!raw.length || raw.length > MAX_REPLAY_BYTES) throw new Error("Replay exceeds upload limit");
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

export class NativeRunService {
  private current: Session | null = null;
  /** Finished runs whose upload isn't over. */
  private readonly completed = new Set<Session>();
  /** Runs the server has, waiting for their verdict. */
  private readonly awaitingVerdict = new Set<Session>();
  /** Runs that can only wait in memory: no archive id, or no account known yet to store them for. */
  private readonly waitingForAdmission = new Map<Session, Upload>();
  private readonly retrying = new Set<Session>();
  /** Stored runs being sent again, by replay id, so a resume after an account check doesn't send one twice. */
  private readonly retryingIds = new Set<string>();
  /** Runs on disk whose first upload is still going. */
  private readonly uploadingIds = new Set<string>();
  /** Runs were stored while MAX_RETRYING_RUNS others were being sent; they're next once one of those is done. */
  private storedBacklog = false;
  /** Ends every wait between resends (online). */
  private wake: { now: Promise<void>; end: () => void } = wakeCall();
  private latestGeneration = -1;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly pollLimit: number;
  private readonly pollDelay: number;
  /** Null while a check has failed, undefined before the first. */
  private accountId: string | null | undefined;
  /** The account of the last check that worked. Attempts started or finished while checks fail are bound to it. */
  private lastAccountId: string | undefined;
  private accountRevision = 0;
  private accountReady: Promise<void> = Promise.resolve();
  constructor(private readonly dependencies: RunServiceDependencies) {
    this.now = dependencies.now ?? Date.now;
    this.sleep = dependencies.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.pollLimit = Math.min(30_000, Math.max(1, dependencies.pollLimitMs ?? 30_000));
    this.pollDelay = Math.max(0, dependencies.pollDelayMs ?? 1000);
    this.refreshAccount();
  }
  /**
   * Suspend network writes until a refresh confirms which account owns them. A check that fails changes nothing about
   * the runs: they wait, and the check is made again.
   */
  refreshAccount(): void {
    if (!this.dependencies.account) return;
    const revision = ++this.accountRevision;
    this.accountReady = Promise.resolve()
      .then(() => bounded(this.dependencies.account!(), 10_000))
      .catch(() => null)
      .then((id) => {
        if (revision !== this.accountRevision) return;
        const cameBack = this.accountId === null;
        this.accountId = id;
        if (!id) {
          void this.checkAccountAgain(revision);
          return;
        }
        this.lastAccountId = id;
        const sessions = [
          ...this.completed,
          ...this.awaitingVerdict,
          ...this.waitingForAdmission.keys(),
          ...this.retrying,
          ...(this.current ? [this.current] : []),
        ];
        for (const session of new Set(sessions)) {
          if (typeof session.account === "string" && session.account !== id) {
            session.accountBlocked = true;
            this.kept(session, ACCOUNT_CHANGED);
          }
        }
        this.storeWaiting(id);
        // Runs that looked while the account was unknown wait for up to an hour: they look again now.
        if (cameBack) this.online();
        void this.resumeStored(id);
      });
  }
  /** The connection came back: runs waiting for their next send look now instead of up to an hour later. */
  online(): void {
    const { end } = this.wake;
    this.wake = wakeCall();
    end();
  }
  private pause(ms: number): Promise<void> {
    return Promise.race([this.sleep(ms), this.wake.now]);
  }
  /** Runs finished before any account was known can be stored now that one is. */
  private storeWaiting(account: string): void {
    for (const [session, upload] of this.waitingForAdmission) {
      if (session.account) continue;
      session.account = account;
      if (this.sendStored(session, upload, `${NOT_SENT} ${SENDS_ITSELF}`)) this.waitingForAdmission.delete(session);
    }
  }
  private async checkAccountAgain(revision: number): Promise<void> {
    await this.sleep(this.dependencies.accountRetryMs ?? ACCOUNT_RETRY_MS);
    if (revision === this.accountRevision) this.refreshAccount();
  }
  private async ownsAccount(session: Session): Promise<Ownership> {
    let revision: number;
    do {
      revision = this.accountRevision;
      await this.accountReady;
    } while (revision !== this.accountRevision);
    if (!this.active(session) || session.accountBlocked) return "blocked";
    if (!this.accountId) return "unknown";
    session.account ??= this.accountId;
    if (session.account !== this.accountId) {
      session.accountBlocked = true;
      this.kept(session, ACCOUNT_CHANGED);
      return "blocked";
    }
    return revision;
  }
  private accountDispatch(session: Session, completed: boolean): RequestDispatch | undefined {
    if (!this.dependencies.account) return undefined;
    return async (send) => {
      for (;;) {
        const revision = await this.ownsAccount(session);
        if (
          typeof revision !== "number" ||
          !this.active(session) ||
          session.accountBlocked ||
          (!completed && session.finished)
        )
          throw new Error("Native attempt cannot send under this account");
        if (revision !== this.accountRevision) continue;
        // The HTTP adapter has prepared headers. No await may separate this
        // ownership check from invoking fetch with the current credentials.
        return send();
      }
    };
  }
  private active(session: Session): boolean {
    return (
      this.current === session ||
      this.completed.has(session) ||
      this.awaitingVerdict.has(session) ||
      this.waitingForAdmission.has(session) ||
      this.retrying.has(session)
    );
  }
  private status(
    session: Session,
    status: RunServiceStatus["status"],
    extra: Omit<Partial<RunServiceStatus>, "type" | "generation" | "status"> = {},
  ): void {
    if (this.active(session) && !session.quiet && (!session.accountBlocked || status === "kept"))
      this.dependencies.send({ type: "runService", generation: session.generation, status, ...extra });
  }
  private kept(session: Session, message: string, sendsLater = false): void {
    const archived = session.unsaved ? "" : " Replay remains in your local native archive.";
    this.status(session, "kept", {
      message: message + archived,
      local: !session.unsaved,
      ...(sendsLater ? { sendsLater } : {}),
    });
  }
  async receive(value: unknown): Promise<void> {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    const event = value as Record<string, unknown>;
    if (!Number.isSafeInteger(event.generation) || Number(event.generation) < 0) return;
    const generation = Number(event.generation);
    if (event.type === "segmentedFinish") return this.segmentedFinish(event, generation);
    if (generation < this.latestGeneration) return;
    if (event.type === "reset") {
      this.latestGeneration = generation;
      this.current = {
        generation,
        identity: null,
        sid: null,
        tokens: [],
        sent: 0,
        gaps: 0,
        lastTick: 0,
        carryPause: false,
        handshake: null,
        finished: false,
        account: this.accountId ?? this.lastAccountId,
        accountBlocked: false,
      };
      this.status(this.current, "reset");
      return;
    }
    const session = this.current;
    if (!session || session.generation !== generation || session.finished) return;
    if (session.accountBlocked) {
      if (event.type !== "finish") return;
      session.finished = true;
      this.kept(session, ACCOUNT_CHANGED);
      return;
    }
    if ((event.style === "segmented" || event.style === "tas") && event.type === "beat") return;
    if (!validIdentity(event)) {
      if (event.type === "finish") {
        session.finished = true;
        this.kept(session, hasReleaseIdentity(event) ? "This run's details can't be uploaded." : STALE_FILES);
      }
      return;
    }
    const identity: Identity = {
      map: event.map,
      track: event.track,
      style: event.style,
      build: event.build,
      wasm: event.wasm,
    };
    if (session.identity && identityKeys.some((key) => session.identity![key] !== identity[key])) {
      this.kept(session, "The run identity changed before submission.");
      return;
    }
    session.identity ??= identity;
    if (event.type === "beat") {
      if (
        !Number.isSafeInteger(event.tick) ||
        Number(event.tick) < session.lastTick ||
        typeof event.hash !== "string" ||
        !/^[0-9a-f]{8}$/.test(event.hash) ||
        typeof event.paused !== "boolean"
      ) {
        session.gaps++;
        this.status(session, "gap", { message: "A malformed heartbeat was omitted.", gaps: session.gaps });
        return;
      }
      await this.beat(session, { ...identity, tick: Number(event.tick), hash: event.hash, paused: event.paused });
    } else if (event.type === "finish") {
      session.unsaved = event.unsaved === true;
      session.finished = true; // tokens are frozen in send order; late replies are gaps
      if (event.tooLong === true) {
        this.kept(session, TOO_LONG);
        return;
      }
      const replayId = validReplayId(event.replayId) ? event.replayId : null;
      const details = { diagnostics: plainObject(event.diagnostics), mouse: this.runMouse(event.mouse), replayId };
      await this.finish(session, event.replayBase64, details);
    }
  }
  /**
   * !submitseg (practice_segmented.hpp): the last practice finish, when its recording was actual segments, uploaded as
   * a Segmented run of its own. The attempt on screen keeps its session; Segmented runs carry no heartbeats.
   */
  private async segmentedFinish(event: Record<string, unknown>, generation: number): Promise<void> {
    if (event.style !== "segmented" || !validIdentity(event)) return;
    const session: Session = {
      generation,
      identity: { map: event.map, track: event.track, style: event.style, build: event.build, wasm: event.wasm },
      sid: null,
      tokens: [],
      sent: 0,
      gaps: 0,
      lastTick: 0,
      carryPause: false,
      handshake: null,
      finished: true,
      account: undefined,
      accountBlocked: false,
      detached: true,
      unsaved: event.unsaved === true,
    };
    const replayId = validReplayId(event.replayId) ? event.replayId : null;
    const details = { diagnostics: null, mouse: this.runMouse(event.mouse), replayId };
    await this.finish(session, event.replayBase64, details);
  }
  private async beat(
    session: Session,
    event: Identity & { tick: number; hash: string; paused: boolean },
  ): Promise<void> {
    if (session.sent >= MAX_BEATS) {
      session.gaps++;
      this.status(session, "gap", { gaps: session.gaps });
      return;
    }
    const slot = session.sent++;
    session.lastTick = event.tick;
    // Only the initial handshake waits: later beats may answer out of order, and
    // their reserved slots preserve send order without delaying native cadence.
    for (;;) {
      if (this.dependencies.account) {
        const revision = await this.ownsAccount(session);
        if (typeof revision !== "number") {
          session.carryPause ||= event.paused;
          return;
        }
        // Refresh can start between the ownership promise resolving and this
        // continuation. Observe its revision in the same turn as dispatch.
        if (revision !== this.accountRevision) continue;
      }
      if (!session.handshake) break;
      await session.handshake;
    }
    // No await between observing an empty handshake and reserving the next one:
    // account refreshes can release several waiting beats in the same turn.
    if (!this.active(session) || session.finished) return;
    const paused = event.paused || session.carryPause;
    session.carryPause = false;
    const request = (async () => {
      try {
        const result = await bounded(
          this.dependencies.api.runBeat(
            {
              sid: session.sid,
              map: event.map,
              track: event.track,
              style: event.style,
              tick: event.tick,
              hash: event.hash,
              paused,
            },
            this.accountDispatch(session, false),
          ),
          10_000,
        );
        if (!this.active(session) || session.finished || session.accountBlocked) return;
        if (
          typeof result.sid !== "string" ||
          !result.sid ||
          typeof result.token !== "string" ||
          !result.token ||
          result.token.length > 600
        )
          throw new Error("Invalid heartbeat response");
        session.sid ??= result.sid;
        if (result.sid !== session.sid) throw new Error("Heartbeat session changed");
        session.tokens[slot] = result.token;
        this.status(session, "beat", { beats: session.tokens.filter(Boolean).length, gaps: session.gaps });
      } catch {
        if (!this.active(session) || session.finished || session.accountBlocked) return;
        session.gaps++;
        session.carryPause ||= paused;
        this.status(session, "gap", {
          message: "A heartbeat could not be delivered; the gap will be included.",
          gaps: session.gaps,
        });
      }
    })();
    if (!session.sid) {
      session.handshake = request;
      await request;
      if (session.handshake === request) session.handshake = null;
    } else await request;
  }
  private async finish(session: Session, base64: unknown, details: Omit<Upload, "bytes">): Promise<void> {
    const busy = this.completed.size >= MAX_UPLOADS;
    this.completed.add(session);
    try {
      await this.upload(session, base64, details, busy);
    } finally {
      this.completed.delete(session);
      this.awaitingVerdict.delete(session);
    }
  }
  private async upload(
    session: Session,
    base64: unknown,
    details: Omit<Upload, "bytes">,
    busy: boolean,
  ): Promise<void> {
    const event = session.identity!;
    const context = session.detached ? {} : this.dependencies.context?.(event, session.generation);
    if (typeof base64 !== "string") {
      this.kept(session, "No replay bytes were supplied.");
      return;
    }
    let bytes: Uint8Array;
    try {
      bytes = replayBytes(base64);
    } catch {
      this.kept(session, "The replay cannot be uploaded.");
      return;
    }
    if (this.dependencies.origin() !== LIVE_ORIGIN) {
      this.kept(session, "Ranked uploads require the live service.");
      return;
    }
    const upload: Upload = { bytes, ...details };
    // On disk before anything is waited for: the account check alone can take ten seconds, and the record says which
    // account the run was made on. A run whose account isn't known yet is stored after the check.
    let held = context?.gauntlet ? null : this.holdStored(session, upload);
    try {
      const owner = this.dependencies.account ? await this.ownsAccount(session) : null;
      if (owner === "blocked") return;
      if (!context?.gauntlet) held ??= this.holdStored(session, upload);
      await this.send(session, upload, context ?? {}, owner, busy);
    } finally {
      if (held) this.uploadingIds.delete(held);
    }
  }
  /**
   * The run goes to disk before its upload starts (web online.ts keepUntilUploaded), so closing the game in the middle
   * loses nothing: the next start sends the same bytes and heartbeats, and the server knows a replay it already has. Its
   * id, while this upload is going; null when it can't be stored.
   */
  private holdStored(session: Session, upload: Upload): string | null {
    const record = this.dependencies.uploads ? this.pendingRecord(session, upload) : null;
    if (!record) return null;
    this.uploadingIds.add(record.id);
    void this.store(record);
    return record.id;
  }
  private async release(upload: Upload): Promise<void> {
    if (upload.replayId) await this.dependencies.uploads?.remove(upload.replayId);
  }
  private async send(
    session: Session,
    upload: Upload,
    context: RunContext,
    owner: Ownership | null,
    busy: boolean,
  ): Promise<void> {
    const event = session.identity!;
    // A gauntlet candidate goes on: submit holds it for its attempt.
    if (owner === "unknown" && !context.gauntlet) {
      this.waitForAccount(session, upload);
      return;
    }
    if (busy) {
      if (!this.sendStored(session, upload, `${BUSY} ${SENDS_ITSELF_LATER}`))
        this.waitInMemory(session, upload, BUSY, SENDS_AGAIN);
      return;
    }
    this.status(session, "checking", { message: "Checking native release compatibility…" });
    const admission = await this.admission(event);
    if (!this.active(session)) return;
    if (admission !== "admitted") {
      this.waitForAdmission(session, upload, admission);
      return;
    }
    const delivery = await this.deliver(session, upload, context);
    // "stopped" (another account signed in): the record stays for the account it belongs to.
    if (delivery === "refused") await this.release(upload);
    if (delivery === "offline") this.retryLater(session, upload);
    else if (delivery === "not admitted" || delivery === "not yet") this.waitForAdmission(session, upload, delivery);
  }
  private async admission(event: Identity): Promise<Admission> {
    const policy = await this.versionPolicy();
    if (!policy) return "unknown";
    return nativeBuildAllowed(policy, event, this.now()) ? "admitted" : "not admitted";
  }
  /** Null when the server can't be asked. */
  private async versionPolicy(): Promise<VersionPolicy | null> {
    try {
      return await bounded(this.dependencies.version(), 10_000);
    } catch {
      return null;
    }
  }
  private waitForAccount(session: Session, upload: Upload): void {
    if (this.sendStored(session, upload, `${ACCOUNT_UNKNOWN} ${SENDS_ITSELF}`)) return;
    this.waitInMemory(session, upload, ACCOUNT_UNKNOWN, CHECKS_AGAIN);
  }
  // The replay stays in the local archive whatever happens here. This only keeps its upload (with the heartbeats the
  // archive doesn't have), so it can go up without the player doing anything: on disk when it can, else in memory.
  private waitForAdmission(session: Session, upload: Upload, admission: Admission | "not yet"): void {
    const reason = admission === "unknown" ? CHECK_FAILED : admission === "not yet" ? NOT_YET : NOT_ADMITTED;
    const stored =
      admission === "unknown" ? SENDS_ITSELF : admission === "not yet" ? SENDS_ITSELF_LATER : SENDS_ITSELF_IF_ACCEPTED;
    if (this.sendStored(session, upload, `${reason} ${stored}`)) return;
    const next = admission === "unknown" ? CHECKS_AGAIN : admission === "not yet" ? SENDS_AGAIN : UPLOADS_LATER;
    this.waitInMemory(session, upload, reason, next);
  }
  private waitInMemory(session: Session, upload: Upload, reason: string, next: string): void {
    if (this.waitingForAdmission.size >= MAX_WAITING_RUNS) {
      this.kept(session, reason);
      return;
    }
    this.waitingForAdmission.set(session, upload);
    this.kept(session, `${reason} ${next}`, true);
    void this.retryAdmission(session, upload);
  }
  private async retryAdmission(session: Session, upload: Upload): Promise<void> {
    const event = session.identity!;
    const retries = this.dependencies.admissionRetries ?? ADMISSION_RETRIES;
    try {
      for (let tries = 0; tries < retries; tries++) {
        await this.pause(this.dependencies.admissionRetryMs ?? ADMISSION_RETRY_MS);
        if (session.accountBlocked || !this.waitingForAdmission.has(session)) return;
        if ((await this.admission(event)) !== "admitted") continue;
        // The room, race or gauntlet it was played for has moved on: it goes up as a plain run.
        const delivery = await this.deliver(session, upload, {}, true);
        if (delivery === "refused" || delivery === "stopped") return;
        if (delivery !== "done") continue;
        if (!session.accountBlocked) this.dependencies.savedRunUploaded?.(event.map);
        return;
      }
      this.kept(session, "Stopped trying to upload this run.");
    } catch {
      this.kept(session, "This run could not be uploaded.");
    } finally {
      this.waitingForAdmission.delete(session);
    }
  }
  private async deliver(session: Session, upload: Upload, context: RunContext, retrying = false): Promise<Delivery> {
    const tokens = session.tokens.filter((token): token is string => typeof token === "string");
    const gaps = session.sent - tokens.length;
    this.status(session, "uploading", {
      message: "Uploading replay for server verification…",
      beats: tokens.length,
      gaps,
    });
    const result = await this.submit(session, upload, context, tokens, gaps, retrying);
    if (result === null) return "stopped";
    if (typeof result === "string") return result;
    if (!retrying) await this.release(upload);
    if (!this.active(session)) return "done";
    if (this.completed.delete(session)) this.awaitingVerdict.add(session);
    this.attachDiagnostics(result.id, upload.diagnostics);
    this.verdict(session, result);
    await this.pollVerdict(session, result);
    return "done";
  }
  // A gauntlet candidate is the attempt's split on this map until the server has it (web gauntlet/mode.ts): an upload
  // that fails for the connection is sent again, the same bytes, beats and attempt, under the same account checks,
  // every GAUNTLET_RETRY_MS while holdGauntlet says it's still wanted, for up to the attempt's grace period.
  private async submit(
    session: Session,
    upload: Upload,
    context: RunContext,
    tokens: string[],
    gaps: number,
    retrying: boolean,
  ): Promise<Submission | Exclude<Delivery, "done" | "stopped"> | null> {
    for (let tries = 0; ; tries++) {
      // No await may separate the last ownership check from submitRun (accountDispatch fences the fetch itself).
      let owner: Ownership | null = null;
      while (this.dependencies.account && owner !== "unknown") {
        owner = await this.ownsAccount(session);
        if (owner === "blocked") return null;
        if (owner === this.accountRevision) break;
      }
      if (owner === "unknown" && !context.gauntlet) return "not yet";
      try {
        if (owner === "unknown") throw new Error(ACCOUNT_UNKNOWN);
        const result = await bounded(
          this.dependencies.api.submitRun(upload.bytes, {
            beats: tokens,
            ...(upload.mouse ? { mouse: upload.mouse } : {}),
            ...context,
            ...(this.dependencies.account ? { dispatch: this.accountDispatch(session, true) } : {}),
          }),
          SEND_LIMIT_MS + upload.bytes.length / SLOW_LINE_BYTES_PER_MS,
        );
        // The website's API answers a refusal with a result that has no run id, not by throwing.
        // An answer that isn't the API's own (a hotel's sign-in page, a proxy's 403) is no refusal: it's sent again.
        if (!result.id && result.code === "error" && !context.gauntlet) return "offline";
        const wait = result.id ? null : refusalWait(result.code);
        return wait ?? result;
      } catch (error) {
        if (session.accountBlocked || !this.active(session)) return null;
        const wait = refusalWait((error as { code?: unknown } | null)?.code);
        if (wait) return wait;
        const refused = definiteRefusal(error);
        const attempt = context.gauntlet;
        // A gauntlet candidate is held for its attempt below; any other run is sent again later (retryLater).
        if (!refused && (retrying || !attempt)) return "offline";
        const hold =
          !!attempt &&
          !refused &&
          tries < (this.dependencies.gauntletRetries ?? GAUNTLET_RETRIES) &&
          !!this.dependencies.holdGauntlet?.(attempt, session.generation);
        if (!hold) {
          const answer = refused ? serverMessage(error) : null;
          this.kept(session, answer ? `The server refused this run: ${answer}.` : OFFLINE);
          return refused ? "refused" : null;
        }
        this.status(session, "uploading", {
          message: "No connection. This run counts once it uploads.",
          held: true,
          beats: tokens.length,
          gaps,
        });
        await this.sleep(this.dependencies.gauntletRetryMs ?? GAUNTLET_RETRY_MS);
        if (!this.active(session) || session.accountBlocked) return null;
        if (!this.dependencies.holdGauntlet?.(attempt, session.generation)) {
          this.kept(session, "The gauntlet moved on before this run could upload.");
          return null;
        }
      }
    }
  }
  // An upload that got no answer, a 5xx, 408 or 429 (web uploads.ts "network"). It's written to disk with the
  // heartbeat tokens, which exist nowhere else, and sent again with a backoff; a restart picks it up (resumeStored).
  private retryLater(session: Session, upload: Upload): void {
    if (!this.sendStored(session, upload, `${OFFLINE} ${SENDS_ITSELF}`))
      this.waitInMemory(session, upload, OFFLINE, CHECKS_AGAIN);
  }
  /** Writes the run to disk and sends it from there, now or once others are done. False: it can't be stored. */
  private sendStored(session: Session, upload: Upload, message: string): boolean {
    const record = this.pendingRecord(session, upload);
    if (!record || !this.dependencies.uploads) return false;
    this.kept(session, message, true);
    if (this.retrying.size >= MAX_RETRYING_RUNS) {
      void this.store(record).then(() => {
        this.storedBacklog = true;
      });
      return true;
    }
    this.retrying.add(session);
    void this.retryStored(session, upload, record);
    return true;
  }
  /** A full disk only costs the run its restart: it's still in memory. */
  private async store(record: PendingUpload): Promise<void> {
    try {
      await this.dependencies.uploads?.save(record);
    } catch (error) {
      console.warn("Could not store a run waiting to upload", error);
    }
  }
  private pendingRecord(session: Session, upload: Upload): PendingUpload | null {
    const identity = session.identity;
    if (!identity || !upload.replayId || typeof session.account !== "string") return null;
    const beats = session.tokens.filter((token): token is string => typeof token === "string");
    return {
      id: upload.replayId,
      account: session.account,
      ...identity,
      beats,
      gaps: session.sent - beats.length,
      mouse: upload.mouse,
      diagnostics: upload.diagnostics,
      attempts: 0,
      at: this.now(),
    };
  }
  /** Sends a stored run again until the server takes it, refuses it, or its attempts run out. */
  private async retryStored(session: Session, upload: Upload, first: PendingUpload): Promise<void> {
    let record = first;
    this.retryingIds.add(record.id);
    try {
      await this.store(record);
      for (let round = 0; record.attempts < RETRY_ATTEMPTS; round++) {
        await this.pause((this.dependencies.retryDelayMs ?? retryDelayMs)(round));
        if (session.accountBlocked || !this.active(session)) return; // still stored, for its own account
        if (expired(record, this.now())) break;
        // Waiting for the server to accept this build, or for the connection, uses up nothing.
        if ((await this.admission(session.identity!)) !== "admitted") continue;
        record = { ...record, attempts: record.attempts + 1 };
        await this.store(record);
        const read = upload.bytes.length ? "read" : await this.readBack(record, upload);
        if (read === "gone") return;
        if (read === "later") {
          record = { ...record, attempts: record.attempts - 1 };
          await this.store(record);
          continue;
        }
        const delivery = await this.deliver(session, upload, {}, true);
        if (delivery === "offline") continue;
        if (delivery === "stopped") return;
        if (delivery === "not admitted" || delivery === "not yet") {
          record = { ...record, attempts: record.attempts - 1 };
          await this.store(record);
          continue;
        }
        await this.dependencies.uploads?.remove(record.id);
        if (delivery === "done") this.dependencies.savedRunUploaded?.(record.map);
        return;
      }
      await this.dependencies.uploads?.remove(record.id);
      this.kept(session, "Stopped trying to upload this run.");
    } catch {
      this.kept(session, "This run could not be uploaded.");
    } finally {
      this.retrying.delete(session);
      this.retryingIds.delete(record.id);
      if (this.storedBacklog && this.accountId) {
        this.storedBacklog = false;
        void this.resumeStored(this.accountId);
      }
    }
  }
  /**
   * A restored run's replay, from the archive. The record is dropped only when the replay is gone: a disk that is busy or
   * doesn't answer in time is asked again.
   */
  private async readBack(record: PendingUpload, upload: Upload): Promise<"read" | "gone" | "later"> {
    let base64: string | null | undefined;
    try {
      base64 = await this.dependencies.uploads?.replay(record.id);
    } catch {
      return "later";
    }
    try {
      upload.bytes = replayBytes(base64 ?? "");
      return "read";
    } catch {
      await this.dependencies.uploads?.remove(record.id);
      return "gone";
    }
  }
  /** Stored runs of this account, after a restart or a sign-in, are sent again. */
  private async resumeStored(account: string): Promise<void> {
    const store = this.dependencies.uploads;
    if (!store || this.dependencies.origin() !== LIVE_ORIGIN) return;
    if (!(await store.list()).length) return;
    const policy = await this.versionPolicy();
    // Listed again after the wait: a run that finished meanwhile is on its way already.
    const records = await store.list();
    const now = this.now();
    for (const record of records) {
      if (expired(record, now)) {
        await store.remove(record.id);
        continue;
      }
      if (record.account !== account || this.retryingIds.has(record.id) || this.uploadingIds.has(record.id)) continue;
      // Runs of a version that's no longer accepted stay on disk and are looked at next time: holding a place here,
      // they would keep newer runs from going up.
      if (policy && !nativeBuildAllowed(policy, record, now)) continue;
      if (this.retrying.size >= MAX_RETRYING_RUNS) {
        this.storedBacklog = true;
        return;
      }
      const session = restoredSession(record);
      this.retrying.add(session);
      const upload: Upload = {
        bytes: new Uint8Array(),
        diagnostics: record.diagnostics,
        mouse: record.mouse,
        replayId: record.id,
      };
      void this.retryStored(session, upload, record);
    }
  }
  private async pollVerdict(session: Session, first: Submission): Promise<void> {
    let result = first;
    const deadline = this.now() + this.pollLimit;
    while (this.active(session) && (result.status === "queued" || result.status === "verifying")) {
      let remaining = deadline - this.now();
      if (remaining <= 0 || !result.id) break;
      await this.sleep(Math.min(this.pollDelay, remaining));
      if (!this.active(session)) return;
      remaining = deadline - this.now();
      if (remaining <= 0) break;
      try {
        result = await bounded(this.dependencies.api.submission(result.id), remaining);
      } catch {
        continue;
      }
      if (this.active(session)) this.verdict(session, result);
    }
    if (this.active(session) && (result.status === "queued" || result.status === "verifying"))
      this.status(session, "pending", {
        id: result.id,
        message: "The server is still checking your run. Its result will appear on the board.",
        local: true,
      });
  }
  // The host sends the sensitivity; DPI is the menu's, as on the website.
  private runMouse(value: unknown): MouseSettings | null {
    const sent = plainObject(value);
    return sent ? parseMouseSettings({ dpi: this.dependencies.dpi?.() ?? null, ...sent }) : null;
  }
  // Sent once the server has stored the run, as the website does after an upload (selfcheck.ts reportRun).
  private attachDiagnostics(id: string | undefined, diagnostics: RunDiagnostics | null): void {
    if (!id || !diagnostics) return;
    void this.dependencies.api.runDiagnostics?.(id, diagnostics);
  }
  private verdict(session: Session, result: Submission): void {
    const status = result.status === "queued" || result.status === "verifying" ? "pending" : result.status;
    if (status === "verified" && result.pb) this.dependencies.verifiedBest?.();
    const announcer = result.announcer === "pb" || result.announcer === "wr" ? { announcer: result.announcer } : {};
    const daily = this.dependencies.dailyLine?.(result, session.identity) ?? null;
    const medal = status === "verified" ? verdictMedal(result) : null;
    this.status(session, status, {
      id: result.id,
      progress: result.progress,
      rank: result.rank,
      ...(result.rankOf ? { rankOf: result.rankOf } : {}),
      ...(rankChange(result) ? { prevRank: result.prevRank } : {}),
      time: result.time,
      pb: result.pb,
      ...announcer,
      code: result.code,
      message: result.reason,
      ...(result.gauntlet ? { gauntlet: result.gauntlet } : {}),
      ...(daily ? { daily: daily.text, dailyGood: daily.good } : {}),
      ...(medal ? { medal } : {}),
    });
    // After its status: the card takes the place first, then the points and the XP.
    if (status === "verified" && !session.quiet && !session.accountBlocked && this.active(session))
      this.dependencies.verified?.(session.generation, result, session.identity);
  }
}

function wakeCall(): { now: Promise<void>; end: () => void } {
  let end = () => {};
  const now = new Promise<void>((resolve) => {
    end = resolve;
  });
  return { now, end };
}

/** A finished attempt rebuilt from its stored record: same account, identity, tokens and gaps, and no statuses. */
function restoredSession(record: PendingUpload): Session {
  const style = isStyleId(record.style) ? record.style : "autohop";
  return {
    generation: -1,
    identity: { map: record.map, track: record.track, style, build: record.build, wasm: record.wasm },
    sid: null,
    tokens: [...record.beats],
    sent: record.beats.length + record.gaps,
    gaps: record.gaps,
    lastTick: 0,
    carryPause: false,
    handshake: null,
    finished: true,
    account: record.account,
    accountBlocked: false,
    quiet: true,
  };
}

function plainObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}
