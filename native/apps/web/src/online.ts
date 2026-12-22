// Online glue on top of api.ts: run submission + verification polling (reported to the HUD's end-of-run
// card) and the Discord login return toast. Identity chip and leaderboard UI live in ui/account.ts and
// ui/leaderboard.ts (pause menu). Everything no-ops when the API is unavailable (VITE_API_URL unset).

import { saveItem } from "./storage-guard";
import { appHref } from "./platform/navigation";
import { api, type Submission } from "./api";
import { myProfile, refreshMyProfile } from "./ui/account";
import { forgetBoards } from "./shared-reads";
import { announce, rankGroupImproved } from "./audio";
import { celebrate, titleEmblem } from "./ui/unlocks";
import { RANK_GROUPS } from "./ranking";
import { knownStanding, noteStanding, standingNews, tellStanding } from "./overall";
import { onMyProfile } from "./ui/account-state";
import { currentRace, currentRoom, voiceAfterRoomLine } from "./net/presence";
import { currentGauntlet, heldByGauntlet } from "./gauntlet/state";
import { currentDaily } from "./daily/state";
import type { SubmissionView } from "./hud";
import { noteSubmittedRun } from "./feedback/state";
import { largePBReplays, syncPBs, rejectPBForRun } from "./pb";
import { decodeReplay, replayStyle, sha256Hex, type Replay } from "./replay";
import { formatTime } from "./timer";
import { trackName } from "./zones";
import { toast } from "./notify";
import { failureOf, holdDelayMs, holds, LEGACY_UPLOAD_LIMIT, legacyCandidate, legacyScanKey, tooLongRefusal, TRACKING_SINCE_KEY, type StoredUpload } from "./uploads";
import { practiceReplays } from "./practice-mode/replays";
import { RANKED_MAX_HOURS } from "./run-limits";
import { trackSending } from "./upload-leave";
import { uploadStore } from "./upload-store";
import { retryStored, soonest } from "./upload-retry";
import { holdExitFor } from "./exit-game";
import { noteVerifiedRun } from "./ui/share";

/**
 * Delay before each status poll. Most runs are verified 2-5 s after upload, so the first seconds poll often; long runs
 * (which report progress) and slow periods settle at 1 s, then back off.
 */
const POLL_MS = [300, 300, 400, 400, 500, 500, 500, 750, 750, 1000];
const pollDelay = (i: number, elapsedMs: number) => (i < POLL_MS.length ? POLL_MS[i] : elapsedMs < 30_000 ? 1000 : elapsedMs < 90_000 ? 2000 : 5000);
/** Stop polling (and say so) after this long. */
const POLL_GIVE_UP_MS = 5 * 60_000;
/** After a verdict the profile is read this much later (trackVerdict). */
const STANDING_READ_MS = 500;
onMyProfile(noteStanding);

/** What submitAndTrack keeps about a run if its upload fails (uploads.ts): for messages when it's retried. */
export interface RunInfo {
  map: string;
  style: string;
  track: number;
  time: number;
  /** Run-session tokens (run-clock.ts), sent with the replay and stored with it, so a retried upload still has them. */
  beats?: string[];
  gauntlet?: string | null;
  /** The Daily it was played for (daily/state.ts currentDaily). */
  daily?: string | null;
  mouse?: import("./mouse-settings").MouseSettings | null;
}

/**
 * Submits a finished run and reports progress until the server verifies or rejects it.
 * `onStatus` drives the end-of-run card; `notify` (toasts) is only used for slow verifications and retries.
 * With `run`, the replay (and its run-session tokens, `run.beats`) is stored on this device until the server has it, and
 * an upload that fails in a way a retry can fix is sent again (uploads.ts).
 */
export async function submitAndTrack(
  bytes: Uint8Array,
  notify: (msg: string, ms?: number) => void,
  onStatus: (s: SubmissionView) => void = () => {},
  run?: RunInfo,
): Promise<Submission | null> {
  if (!api.available()) {
    onStatus({ status: "local" });
    return null;
  }
  onStatus({ status: "submitting" });
  const gauntlet = currentGauntlet(run);
  // (Exit game waits a moment for these two: exit-game.ts. The next map: upload-leave.ts.)
  const storing = run ? holdExitFor(keepUntilUploaded(bytes, { ...run, gauntlet, daily: currentDaily(run) })) : Promise.resolve(null);
  let answered!: () => void;
  trackSending({ stored: storing, answered: new Promise<void>((r) => (answered = r)) });
  try {
    return await sendAndTrack(bytes, notify, onStatus, run, gauntlet, await storing, answered);
  } finally {
    answered();
  }
}

/** submitAndTrack once the run is stored. `answered`: the server has it, or its stored copy says what went wrong. */
async function sendAndTrack(
  bytes: Uint8Array,
  notify: (msg: string, ms?: number) => void,
  onStatus: (s: SubmissionView) => void,
  run: RunInfo | undefined,
  gauntlet: string | null,
  stored: string | null,
  answered: () => void,
): Promise<Submission | null> {
  let sub: Submission;
  const room = currentRoom();
  try {
    sub = await holdExitFor(api.submitRun(bytes, { room, race: currentRace(run), gauntlet, daily: currentDaily(run), beats: run?.beats, mouse: run?.mouse }));
  } catch {
    if (!stored) {
      onStatus({ status: "error", reason: "leaderboard offline" });
      return null;
    }
    await uploadStore.fail(stored, "network").catch(() => {});
    answered();
    onStatus({ status: "unsent", failure: "network" });
    retrySoon(notify);
    return null;
  }
  const failure = failureOf(sub);
  if (stored && failure) {
    await uploadStore.fail(stored, failure).catch(() => {});
    onStatus({ status: "unsent", failure });
    if (holds(failure)) retryIn(holdDelayMs(holdRound), notify);
    return sub;
  }
  if (tooLongRefusal(sub)) {
    // Over the leaderboard's limit (the game keeps such runs itself, session.ts finishUnrankable; this is the server
    // saying so): final, and the replay stays on this device.
    const kept = run ? await keepTooLong(bytes, run) : false;
    if (stored) await uploadStore.remove(stored).catch(() => {});
    onStatus({ ...sub, reason: `over ${RANKED_MAX_HOURS} hours, the leaderboard's limit${kept ? ". Saved to your replays" : ""}` });
    return sub;
  }
  if (stored) await uploadStore.remove(stored).catch(() => {});
  answered();
  onStatus(sub);
  noteSubmittedRun(sub.id); // the feedback form attaches it
  if (sub.status === "rejected" && !sub.id) return sub; // refused at upload (e.g. unranked map); card explains
  const done = await trackVerdict(sub, onStatus, notify, room);
  // Esc, Replays, Send or share last run (and !send <friend> run).
  if (run && done.status === "verified") noteVerifiedRun({ runId: done.id, map: run.map, style: run.style, track: run.track, time: done.time ?? run.time, rank: done.pb ? (done.rank ?? null) : null });
  return done;
}

/** A run the server refused as too long (uploads.ts tooLongRefusal), kept with the practice replays, outside their caps. */
async function keepTooLong(bytes: Uint8Array, run: Pick<RunInfo, "map" | "style" | "track" | "time">): Promise<boolean> {
  return !!(await practiceReplays.keep(bytes, { map: run.map, style: run.style, track: run.track, time: run.time, at: null, teleports: 0, long: true }).catch(() => null));
}

/**
 * Polls a submission until it has a verdict (or POLL_GIVE_UP_MS passes), reporting each status. `room`: the room it was
 * sent from (its announcement goes before the voice).
 */
async function trackVerdict(sub: Submission, onStatus: (s: SubmissionView) => void, notify: (msg: string, ms?: number) => void, room: string | null = null): Promise<Submission> {
  const t0 = performance.now();
  for (let i = 0; sub.status === "queued" || sub.status === "verifying"; i++) {
    const elapsed = performance.now() - t0;
    if (elapsed > POLL_GIVE_UP_MS) {
      notify("Still checking your run. It'll show on the board.", 5000);
      return sub;
    }
    await new Promise((r) => setTimeout(r, pollDelay(i, elapsed)));
    try {
      sub = await api.submission(sub.id);
      onStatus(sub);
      if (sub.status === "verified") {
        const { announcer, id, achievements = [] } = sub;
        const before = knownStanding();
        if (announcer) voiceAfterRoomLine(id, room, () => announce(announcer, id));
        refreshMyProfile(); // level / rank / suggestions changed
        forgetBoards(); // and maybe a board's top rows
        // The result shows what the run earned (hud/result.ts). The overall place and rank title come with the profile,
        // read a moment later: the server adds the run's points and achievements just after it says "verified".
        void new Promise((r) => setTimeout(r, STANDING_READ_MS)).then(myProfile).then((p) => {
          if (!p?.mine) return void tellStanding({ run: id, change: null, late: [] });
          const i = RANK_GROUPS.findIndex((g) => g.id === p.rank.group.id);
          const up = rankGroupImproved(p.player.id, i < 0 ? RANK_GROUPS.length : i); // unranked sorts below every group
          if (tellStanding(standingNews(id, before, p, achievements, up)) || !up) return;
          // No result on this page (a stored run sent from the menus).
          const g = RANK_GROUPS[i];
          celebrate({ stage: true, title: g.name, detail: p.rank.rank ? `New rank, #${p.rank.rank.toLocaleString("en-US")} overall` : "New rank", mood: "proud", color: g.color, emblem: titleEmblem(g.color), sound: "rank_up", confetti: 70, priority: 45, key: `rank-${g.id}` });
        });
      }
    } catch {
      /* transient; keep polling */
    }
  }
  if (sub.status === "verified") void syncPBs(true);
  return sub;
}

/** Stores the replay before its upload ("uploading"); its sha256, or null if storing failed (then it isn't kept). */
async function keepUntilUploaded(bytes: Uint8Array, run: RunInfo): Promise<string | null> {
  try {
    noteTrackingStart();
    const sha = await sha256Hex(bytes as Uint8Array<ArrayBuffer>);
    const account = (await api.me())?.id ?? null;
    await uploadStore.put({ sha, bytes, ...run, account, state: "uploading", retried: false, at: Date.now() });
    return sha;
  } catch {
    return null;
  }
}

/** The first load that records upload failures (uploads.ts TRACKING_SINCE_KEY): PB replays from before it are legacy. */
function noteTrackingStart(): number {
  const v = Number(localStorage.getItem(TRACKING_SINCE_KEY));
  if (v > 0) return v;
  const now = Date.now();
  saveItem(TRACKING_SINCE_KEY, String(now)); // (storage full: the run is still kept, in IndexedDB)
  return now;
}

const looks = soonest((ms, run) => window.setTimeout(run, ms), (id) => clearTimeout(id), () => performance.now());
/** A later look at the stored runs in this session: the soonest one asked for counts. */
const retryIn = (ms: number, notify: (msg: string, ms?: number) => void): void => looks.in(ms, () => void retryStoredUploads(notify));
/** After a network failure: 30 s later in this session (or on the next load if the tab goes first). */
const retrySoon = (notify: (msg: string, ms?: number) => void) => retryIn(30_000, notify);
/** How many looks in a row this page has found its runs still waiting (uploads.ts holdDelayMs). */
let holdRound = 0;

const runLabel = (u: Pick<StoredUpload, "time" | "map" | "track">) => `${formatTime(u.time)} run on ${u.map}${u.track ? ` (${trackName(u.track)})` : ""}`;
/** A retry that failed or was refused: an error Notice (red, its own sound), not the plain line the callers' toasts give. */
const bad = (msg: string, ms = 8000) => toast(msg, { ms, tone: "bad" });
let retrying = false;
let heldToastShown = false;

/**
 * Sends every stored run due a retry (upload-retry.ts) for the signed-in account, and first, once per account, queues
 * pre-v0.0.10 PB replays over the old upload cap (the legacy path). Says what happened in toasts. Called on load
 * (mountOnlinePanel) and on the timers here. Never throws.
 */
export async function retryStoredUploads(notify: (msg: string, ms?: number) => void): Promise<void> {
  if (retrying || !api.available()) return;
  retrying = true;
  let waiting = false;
  let againIn: number | undefined;
  try {
    const outcome = await retryStored({
      me: () => api.me(),
      meStale: () => api.meStale(),
      store: uploadStore,
      heldElsewhere: heldByGauntlet,
      queueLegacy: (me) => queueLegacyPBs(me.id, me.name),
      // With the run-session tokens it was played with (uploads.ts StoredUpload.beats), checked like a first upload.
      // Only for the account that recorded it: tokens are issued to one player, and another's would fail the check.
      send: (u, me) => api.submitRun(u.bytes, { beats: u.account === me.id ? u.beats : undefined, mouse: u.mouse, gauntlet: u.account === me.id ? u.gauntlet : undefined, daily: u.account === me.id ? u.daily : undefined }),
      verdict: (sub) => trackVerdict(sub, () => {}, notify),
      accepted: noteSubmittedRun,
      rejected: (u) => rejectPBForRun(u.map, u.style, u.track, u.time, u.account),
      say: notify,
      sayBad: (msg) => bad(msg),
      label: runLabel,
      now: () => Date.now(),
      keepTooLong: (u) => keepTooLong(u.bytes, u),
    });
    waiting = outcome.waiting;
    againIn = outcome.againIn;
    if (outcome.delivered) holdRound = 0;
  } catch (e) {
    console.warn("stored upload retry failed", e);
  } finally {
    retrying = false;
    // (First: it is at most two minutes away, and a look then finds the waiting ones too.)
    if (againIn !== undefined) retryIn(againIn, notify);
    if (waiting) {
      if (!heldToastShown) {
        heldToastShown = true;
        notify("Finished runs are saved on this device. They upload by themselves once the server can take them.", 8000);
      }
      retryIn(holdDelayMs(holdRound++), notify);
    }
  }
}

/**
 * Gauntlet mode (gauntlet/mode.ts): the stored run tagged for `attemptId` on `map` that never reached the server (its
 * upload failed for the connection, or a reload or a crash cut it off), oldest first, or null.
 */
export async function storedGauntletRun(attemptId: string, map: string): Promise<StoredUpload | null> {
  const sendable = (x: StoredUpload) => x.state === "uploading" || x.failure === "network" || x.failure === "interrupted";
  try {
    return (await uploadStore.all()).filter((x) => x.gauntlet === attemptId && x.map === map && sendable(x)).sort((a, b) => a.at - b.at)[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * Sends a stored gauntlet run (storedGauntletRun) again, whether or not its one automatic retry is used: while the
 * attempt is open, that finish is the map's candidate until the server has it. Its reply, "network" (still no
 * connection), or null (another account's run, or a failure a retry can't fix).
 */
export async function resendGauntletRun(u: StoredUpload): Promise<Submission | "network" | null> {
  if (!api.available()) return null;
  let sub: Submission;
  try {
    const me = await api.me();
    if (u.account !== null && u.account !== me?.id) return null;
    sub = await api.submitRun(u.bytes, { beats: u.beats, mouse: u.mouse, gauntlet: u.gauntlet });
  } catch {
    await uploadStore.put({ ...u, state: "failed", failure: "network" }).catch(() => {});
    return "network";
  }
  const failure = failureOf(sub);
  if (failure) {
    await uploadStore.put({ ...u, state: "failed", failure, at: Date.now() }).catch(() => {});
    return null;
  }
  await uploadStore.remove(u.sha).catch(() => {});
  if (sub.id) {
    noteSubmittedRun(sub.id);
    void trackVerdict(sub, () => {}, () => {});
  }
  return sub;
}

/**
 * The legacy path (uploads.ts): once per account, stored local PB replays over the old 1 MiB cap, recorded before this
 * browser started tracking failures and under this player's name, are queued as too_large (if not already stored).
 */
async function queueLegacyPBs(account: string, name: string): Promise<void> {
  const flag = legacyScanKey(account);
  if (localStorage.getItem(flag)) return;
  const since = noteTrackingStart();
  for (const { bytes } of await largePBReplays(LEGACY_UPLOAD_LIMIT)) {
    let replay: Replay;
    try {
      replay = await decodeReplay(bytes);
    } catch {
      continue;
    }
    const h = replay.header;
    if (!legacyCandidate(bytes.byteLength, h, name, since)) continue;
    const sha = await sha256Hex(bytes as Uint8Array<ArrayBuffer>);
    if (await uploadStore.get(sha)) continue;
    const time = (h.endTick - h.startTick) * Math.fround(h.settings.tickInterval);
    await uploadStore.put({ sha, bytes, map: h.map, style: replayStyle(h), track: h.track ?? 0, time, account, state: "failed", failure: "too_large", retried: false, legacy: true, at: Date.now() });
  }
  saveItem(flag, String(Date.now()));
}

/** Strips ?login / ?login_error left by the Discord callback; returns a message to show, if any. */
function consumeLoginParams(): { msg: string; ok: boolean } | null {
  const url = new URL(appHref());
  const ok = url.searchParams.get("login");
  const err = url.searchParams.get("login_error");
  if (!ok && !err) return null;
  url.searchParams.delete("login");
  url.searchParams.delete("login_error");
  history.replaceState(null, "", url);
  if (err) console.warn("Discord sign-in:", err);
  if (ok === "discord-roles") return { msg: "Discord linked. Your stats show on your Discord profile now.", ok: true };
  return ok ? { msg: "Discord linked. Your runs are saved to your account.", ok: true } : { msg: "Discord sign-in didn't finish.", ok: false };
}

/** Session startup hook: shows the Discord login result and warms the guest identity. */
export async function mountOnlinePanel(_map: string, _style: string, notify: (msg: string, ms?: number) => void): Promise<void> {
  if (!api.available()) return;
  const login = consumeLoginParams();
  if (login) login.ok ? notify(login.msg, 6000) : bad(login.msg, 6000);
  await api.me();
  // Runs whose upload failed earlier get their one retry once the game has loaded (uploads.ts).
  window.setTimeout(() => void retryStoredUploads(notify), 4000);
  // The network is back: don't sit out the rest of a wait that can be an hour (spread, as in holdDelayMs).
  addEventListener("online", () => retryIn(1500 + Math.random() * 3000, notify));
}
