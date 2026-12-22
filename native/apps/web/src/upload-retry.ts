// One look at the runs kept on this device (uploads.ts holds the rules, online.ts the timers). DOM-free, with everything
// it touches passed in, so apps/web/test/upload-retry.test.ts can play out a refused, waiting and finally accepted run.

import { effectiveFailure, expired, failureOf, failureText, holds, interruptedAt, MAX_SEND_ATTEMPTS, MAX_SLOW_ATTEMPTS, outdatedRefusal, shouldRetry, SLOW_RETRY_MS, spendAttempt, tooLongRefusal, type StoredUpload } from "./uploads";
import { RANKED_MAX_HOURS } from "./run-limits";
import type { Submission, User } from "./api";

/** More runs than this in one go get a single line, not their own toasts. */
const BACKLOG_TOASTS = 3;

export interface RetryIO {
  me: () => Promise<Pick<User, "id" | "name"> | null>;
  /** The last me() came from memory, not from the server. */
  meStale: () => boolean;
  store: { all: () => Promise<StoredUpload[]>; put: (u: StoredUpload) => Promise<void>; remove: (sha: string) => Promise<void> };
  /** The run is one a gauntlet attempt sends itself. */
  heldElsewhere: (u: StoredUpload) => boolean;
  queueLegacy: (me: Pick<User, "id" | "name">) => Promise<void>;
  send: (u: StoredUpload, me: Pick<User, "id" | "name">) => Promise<Submission>;
  verdict: (sub: Submission) => Promise<Submission>;
  accepted: (id: string) => void;
  rejected: (u: StoredUpload) => void;
  say: (msg: string, ms?: number) => void;
  sayBad: (msg: string) => void;
  label: (u: StoredUpload) => string;
  now: () => number;
  /** A run refused as too long for the leaderboard (uploads.ts tooLongRefusal): kept on this device before it leaves the store. */
  keepTooLong?: (u: StoredUpload) => Promise<unknown>;
}

export interface RetryOutcome {
  /** Runs remain that a later look can send. */
  waiting: boolean;
  /** Some run reached the server. */
  delivered: boolean;
  /** Look again in this many ms (absent: no need): an upload an earlier page was cut off in is too fresh to send yet, or a run is down to its slow sends. */
  againIn?: number;
}

/** Sends every stored run due a retry. Throws only if the store or me() does. */
export async function retryStored(io: RetryIO): Promise<RetryOutcome> {
  const me = await io.me();
  const now = io.now();
  const all = await io.store.all();
  for (const u of all) if (expired(u, now)) await io.store.remove(u.sha);
  // Without a session the server would refuse the run or make it a new guest, and a stale `me` is only what this browser
  // remembers. Nothing is sent or used up; me() asks for a session again on the next look.
  if (!me || io.meStale()) {
    return { waiting: all.some((u) => !expired(u, now) && !io.heldElsewhere(u) && shouldRetry(u, u.account, now)), delivered: false };
  }
  await io.queueLegacy(me);
  const kept = await io.store.all();
  const due = kept.filter((u) => !expired(u, now) && !io.heldElsewhere(u) && shouldRetry(u, me.id, now)).sort((a, b) => a.at - b.at);
  const quiet = due.length > BACKLOG_TOASTS;
  const result: RetryOutcome = { waiting: false, delivered: false };
  const fresh = kept.filter((u) => !io.heldElsewhere(u)).map((u) => interruptedAt(u, me.id, now)).filter((at) => at !== null);
  if (fresh.length) result.againIn = Math.min(...fresh) - now;
  let uploaded = 0;
  for (const stored of due) {
    const wasHeld = holds(effectiveFailure(stored, now));
    const spent = spendAttempt(stored, now);
    // The first real send decides whose run this is, before its answer: if the answer is lost the server may have it, and
    // the server only dedupes per account, so nobody else can send it after that. What was recorded for the guest stays behind.
    const u = spent.account === null ? { ...spent, account: me.id, beats: undefined, gauntlet: null } : spent;
    if (u !== stored) await io.store.put(u);
    let sub: Submission;
    try {
      sub = await io.send(u, me);
    } catch {
      // A run that was waiting keeps waiting; the rest have counted this send.
      if (!wasHeld) await io.store.put({ ...u, state: "failed", failure: "network", at: io.now() });
      if (wasHeld || !u.retried) result.waiting = true;
      else if (u.failure !== "too_large" && (u.attempts ?? 0) < MAX_SLOW_ATTEMPTS) {
        // Said once, when the quick sends are used up; the slow ones go on quietly.
        if (u.attempts === MAX_SEND_ATTEMPTS) io.sayBad(`Your earlier ${io.label(u)} still hasn't uploaded. It's saved on this device and will be sent again later.`);
        result.againIn = Math.min(result.againIn ?? Infinity, SLOW_RETRY_MS);
      } else io.sayBad(`Your earlier ${io.label(u)} still hasn't uploaded.`);
      continue;
    }
    const failure = failureOf(sub);
    if (failure && holds(failure)) {
      // The answer every other run here would get too, so they wait together. `at` stays: it's how long this has waited.
      await io.store.put({ ...u, state: "failed", failure, account: failure === "guest_limit" ? null : u.account, at: wasHeld ? u.at : io.now() });
      result.waiting = true;
      break;
    }
    if (failure) {
      await io.store.put({ ...u, state: "failed", failure, at: io.now() });
      io.sayBad(`Your earlier ${io.label(u)} still hasn't uploaded: ${failureText(failure)}.`);
      continue;
    }
    // Over the leaderboard's limit: final, and the replay stays on this device (never dropped for its length).
    const tooLong = tooLongRefusal(sub);
    if (tooLong) await io.keepTooLong?.(u).catch(() => {});
    await io.store.remove(u.sha);
    result.delivered = true;
    if (tooLong) {
      io.sayBad(`Your earlier ${io.label(u)} is over ${RANKED_MAX_HOURS} hours, too long for the leaderboard: it's in your replays.`);
      continue;
    }
    if (!sub.id) {
      if (sub.status === "rejected") io.rejected(u);
      // Recorded by an older build than the server takes now: nothing to fix, so no server wording.
      if (outdatedRefusal(sub.code)) io.sayBad(`Your earlier ${io.label(u)} was played on an older version and can't be submitted.`);
      else io.sayBad(`Your earlier ${io.label(u)} wasn't accepted: ${sub.reason ?? "refused"}.`);
      continue;
    }
    io.accepted(sub.id);
    uploaded++;
    if (!quiet) io.say(`Your earlier ${io.label(u)} is uploaded. Checking it now.`, 5000);
    const v = await io.verdict(sub);
    if (v.status === "rejected") {
      io.rejected(u);
      io.sayBad(`Your earlier ${io.label(u)} wasn't accepted: ${v.reason ?? "rejected"}.`);
    } else if (!quiet && v.status === "verified") io.say(`Your earlier ${io.label(u)} is on the board${v.rank ? ` at #${v.rank}` : ""}.`, 8000);
    else if (!quiet && v.status === "error") io.say(`Your earlier ${io.label(u)} is waiting for review.`, 8000);
  }
  if (quiet && uploaded) io.say(`${uploaded} earlier runs uploaded.`, 8000);
  return result;
}

/**
 * One timer, kept at the soonest time asked for: a later request changes nothing, an earlier one moves it up (an hour's
 * wait must not hold back a run that failed just now).
 */
export function soonest(set: (ms: number, run: () => void) => number, clear: (id: number) => void, now: () => number): { in(ms: number, run: () => void): void } {
  let timer: { id: number; due: number } | null = null;
  return {
    in(ms, run) {
      const due = now() + ms;
      if (timer && timer.due <= due) return;
      if (timer) clear(timer.id);
      timer = { due, id: set(ms, () => ((timer = null), run())) };
    },
  };
}
