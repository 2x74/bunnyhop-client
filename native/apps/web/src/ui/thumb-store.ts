// The Loadout's rendered thumbnails kept across page loads and releases (IndexedDB), so only the first visit draws them:
// every knife in every finish, gloves, hats, colourways each cost a model build, sometimes a shader compile and a GPU
// readback, and the grid used to draw them all again on every page load (slow on first open, worst on Windows / older
// PCs), and again after every release.
//
// A thumbnail is stored under its key (ui/thumb-key.ts: its family's look hash, what it shows and the run-time state its
// pixels depend on), so a release that doesn't change how a family looks keeps its pictures, and one that does never
// shows an old one. Keys of a look this page doesn't have (an older release's) are pruned in idle time after the
// Loadout opens, and the store is held to MAX_ENTRIES (oldest saves go first). Anything failing (no IndexedDB, private
// mode, quota) just means drawing them again, as before.

const DB = "bunnyhop-thumbs";
/** 2: keys by look (thumb-key.ts), values { b: Blob, t: saved at }. Version 1 (keyed per build) is dropped on upgrade. */
const DB_VERSION = 2;
const STORE = "thumbs";
/** At most this many stored thumbnails (~15-25 kB each). Every tile of every tab is ~300. */
export const MAX_ENTRIES = 1500;

interface Entry {
  b: Blob;
  t: number;
}

let open: Promise<IDBDatabase | null> | null = null;

const req = <T>(r: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

/**
 * The connection, or null (this page draws every thumbnail, as before the store). An upgrade blocked by an older tab
 * answers null at once, so the Loadout never waits on it; the open still pending then may finish later (the old tab
 * closed) and is closed unused, so it can't block a later upgrade. A kept connection closes when another tab upgrades.
 */
function db(): Promise<IDBDatabase | null> {
  open ??= new Promise<IDBDatabase | null>((resolve) => {
    let settled = false;
    const done = (d: IDBDatabase | null) => {
      settled = true;
      resolve(d);
    };
    try {
      const r = indexedDB.open(DB, DB_VERSION);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (d.objectStoreNames.contains(STORE)) d.deleteObjectStore(STORE);
        d.createObjectStore(STORE);
      };
      r.onerror = () => done(null);
      r.onblocked = () => done(null);
      r.onsuccess = () => {
        const d = r.result;
        if (settled) return d.close();
        d.onversionchange = () => {
          d.close();
          open = Promise.resolve(null);
        };
        done(d);
      };
    } catch {
      done(null);
    }
  });
  return open;
}

/** A stored thumbnail as a canvas (a software one, like the stage's own), or null. */
export async function loadThumb(key: string): Promise<HTMLCanvasElement | null> {
  try {
    const d = await db();
    if (!d) return null;
    const e = (await req(d.transaction(STORE).objectStore(STORE).get(key))) as Entry | undefined;
    if (!(e?.b instanceof Blob)) return null;
    const bmp = await createImageBitmap(e.b);
    const c = document.createElement("canvas");
    c.width = bmp.width;
    c.height = bmp.height;
    c.getContext("2d", { willReadFrequently: true })?.drawImage(bmp, 0, 0);
    bmp.close();
    return c;
  } catch {
    return null;
  }
}

/**
 * Thumbnails waiting to be stored. toBlob encodes off the main thread, but its snapshot of the canvas is on it (~0.7 ms
 * a thumbnail, ~3 ms on a slow PC), and the stage draws a few thumbnails a frame while a category fills in: the saves
 * wait for idle time instead.
 */
const pending: { key: string; c: HTMLCanvasElement }[] = [];
let idleQueued = false;
/** Idle time a save needs left in the idle period (ms). */
const SAVE_MS = 4;

function flush(deadline?: IdleDeadline): void {
  idleQueued = false;
  while (pending.length && (!deadline || deadline.didTimeout || deadline.timeRemaining() > SAVE_MS)) {
    const { key, c } = pending.shift()!;
    try {
      c.toBlob(
        (blob) => {
          if (!blob) return;
          const e: Entry = { b: blob, t: Date.now() };
          void db()
            .then((d) => d && req(d.transaction(STORE, "readwrite").objectStore(STORE).put(e, key)))
            .catch(() => {});
        },
        "image/webp",
        0.92,
      );
    } catch {
      /* not stored: drawn again next time */
    }
    if (deadline?.didTimeout) break; // one per overdue callback, then back to waiting for idle time
  }
  if (pending.length) queueFlush();
}

const idle = (fn: (d?: IdleDeadline) => void, timeout: number) =>
  typeof requestIdleCallback === "function" ? requestIdleCallback(fn, { timeout }) : setTimeout(fn, 200);

function queueFlush(): void {
  if (idleQueued) return;
  idleQueued = true;
  idle(flush, 3000);
}

/** Stores a thumbnail (in idle time, encoded off the main thread by toBlob), fire and forget. */
export function saveThumb(key: string, c: HTMLCanvasElement): void {
  pending.push({ key, c });
  queueFlush();
}

let pruned = false;

/**
 * Once a page, in idle time: deletes the stored thumbnails this build can never show (`live` false: an older look), then
 * the oldest saves past `max`. Walks keys first (no pictures read), then only the save times when over the limit.
 */
export function pruneThumbs(live: (key: string) => boolean, max = MAX_ENTRIES): Promise<void> {
  if (pruned) return Promise.resolve();
  pruned = true;
  return new Promise<void>((resolve) => {
    idle(() => {
      void pruneNow(live, max).finally(resolve);
    }, 10_000);
  });
}

/** pruneThumbs' work, now (tests). Returns how many it deleted. */
export async function pruneNow(live: (key: string) => boolean, max = MAX_ENTRIES): Promise<number> {
  try {
    const d = await db();
    if (!d) return 0;
    const keys = (await req(d.transaction(STORE).objectStore(STORE).getAllKeys())) as IDBValidKey[];
    const dead = keys.filter((k) => typeof k !== "string" || !live(k));
    const kept = keys.length - dead.length;
    let gone = dead;
    if (kept > max) {
      // Over the limit: the oldest saves among the rest go too.
      const times: [IDBValidKey, number][] = [];
      await new Promise<void>((resolve, reject) => {
        const c = d.transaction(STORE).objectStore(STORE).openCursor();
        c.onsuccess = () => {
          const cur = c.result;
          if (!cur) return resolve();
          if (typeof cur.key === "string" && live(cur.key)) times.push([cur.key, (cur.value as Entry)?.t ?? 0]);
          cur.continue();
        };
        c.onerror = () => reject(c.error);
      });
      times.sort((a, b) => a[1] - b[1]);
      gone = [...dead, ...times.slice(0, kept - max).map(([k]) => k)];
    }
    if (!gone.length) return 0;
    const tx = d.transaction(STORE, "readwrite");
    const s = tx.objectStore(STORE);
    for (const k of gone) s.delete(k);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
    return gone.length;
  } catch {
    return 0;
  }
}
