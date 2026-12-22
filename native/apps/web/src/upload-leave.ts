// Leaving a map with a run's upload still going (the result's "Enter: next map", next-map-mode.ts). The page can't take
// a request with it, but the run is already stored on this device (uploads.ts): the stored copy is marked interrupted,
// so the next page sends it at its first look (upload-retry.ts) instead of taking it for an upload still going in
// another tab. If the first request did arrive, the server knows the replay by its hash and answers with the same run.
// DOM-free (test/upload-leave.test.ts).

import type { uploadStore } from "./upload-store";

export interface Sending {
  /** The stored copy's key; null: it couldn't be stored. */
  stored: Promise<string | null>;
  /** Settles when the server answered or the request failed: the stored copy is dealt with by then. */
  answered: Promise<unknown>;
}

/** The longest a player waits here: only when the run can't be stored, so the upload itself has to finish. */
export const LEAVE_WAIT_MS = 8000;

const sending = new Set<Sending>();

export function trackSending(s: Sending): void {
  sending.add(s);
  const done = () => void sending.delete(s);
  s.answered.then(done, done);
}

/** Resolves once every run this page is sending is safe to leave: answered, or stored for the next page to send. */
export async function leaveUploads(store: Pick<typeof uploadStore, "fail" | "persistent">, waitMs = LEAVE_WAIT_MS): Promise<void> {
  const deadline = new Promise<void>((r) => setTimeout(r, waitMs));
  await Promise.all(
    [...sending].map(async (s) => {
      const answered = s.answered.then(() => undefined, () => undefined);
      const sha = await Promise.race([s.stored.catch(() => null), answered, deadline]);
      if (!sending.has(s)) return;
      if (sha && store.persistent(sha)) return store.fail(sha, "interrupted").catch(() => undefined);
      await Promise.race([answered, deadline]);
    }),
  );
}
