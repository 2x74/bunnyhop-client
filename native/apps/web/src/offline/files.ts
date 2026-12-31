// Map files kept on a phone, so a map starts without downloading it again, and without a connection. The download layer
// (content/client-cache.ts) asks here for every file it knows the hash of: the map itself and its textures, models and
// sounds. While a map is being kept (keeping()), what it uses is stored; which file belongs to which map is one small
// record per map. Files are shared between maps: one goes when no map kept here uses it.
//
// Cache Storage, not IndexedDB: it holds big files without copying them through the page's memory.

import { setPhoneStore } from "../content/client-cache";
import { WAVEDASH } from "../platform/env";
import { TOUCH_PLAY } from "../touch/mode";
import { overBy, type SavedMap } from "./rules";

const FILES = "bunnyhop-map-files-v1";
const MAPS = "bunnyhop-map-list-v1";
const KEY = "bunnyhop:save-maps";
/** Room for maps at most; less where the browser allows less. */
const MOST_BYTES = 3e9;

/** This phone can keep maps. */
export const canSave = TOUCH_PLAY && !WAVEDASH && typeof caches !== "undefined" && typeof navigator !== "undefined" && "serviceWorker" in navigator;
let on = canSave && read();
function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return false;
  }
}
export const savingOn = (): boolean => on;
export function setSaving(v: boolean): void {
  on = canSave && v;
  try {
    localStorage.setItem(KEY, v ? "on" : "off");
  } catch {
    // Private storage: for this visit only.
  }
}

const fileKey = (sha: string) => `/kept/file/${sha}`;
const mapKey = (name: string) => `/kept/map/${encodeURIComponent(name)}`;

let current: SavedMap | null = null;
let dirty: ReturnType<typeof setTimeout> | undefined;
let writes: Promise<unknown> = Promise.resolve();
/** One at a time, in order; a failure (a full phone) costs that one only. */
const queue = <T>(f: () => Promise<T>): Promise<T | undefined> => {
  const p = writes.then(f).catch((e) => (console.warn("kept maps:", e), undefined));
  writes = p;
  return p;
};

/** From here on, the files that load belong to this map (null: to none, and none are stored). */
export function keeping(name: string | null, sha = ""): void {
  flush();
  current = name && sha && on ? { name, sha, files: {}, at: Date.now(), whole: false } : null;
}

function flush(): void {
  clearTimeout(dirty);
  dirty = undefined;
  if (current?.whole) void record({ ...current, files: { ...current.files } });
}

const record = (m: SavedMap) => queue(async () => (await caches.open(MAPS)).put(mapKey(m.name), Response.json(m)));

/** The map being kept has everything it needs to start. */
export async function keptWhole(): Promise<void> {
  if (!current) return;
  const map = current;
  await queue(async () => {
    // Sounds an earlier visit used stay the map's; an older build's files go.
    const before = (await savedMaps()).find((m) => m.name === map.name);
    if (before?.sha === map.sha) map.files = { ...before.files, ...map.files };
    else if (before) await drop([before.name]);
  });
  if (map !== current) return;
  map.whole = true;
  flush();
  await queue(trim);
}

export async function savedMaps(): Promise<SavedMap[]> {
  if (!canSave) return [];
  try {
    if (!(await caches.has(MAPS))) return [];
    const cache = await caches.open(MAPS);
    const all = await Promise.all((await cache.keys()).map(async (k) => (await cache.match(k))?.json() as Promise<SavedMap>));
    return all.filter((m) => m?.whole);
  } catch {
    return [];
  }
}

/** A kept file, or null. */
export async function keptFile(sha: string): Promise<Uint8Array | null> {
  if (!on) return null;
  try {
    const hit = await (await caches.open(FILES)).match(fileKey(sha));
    if (!hit) return null;
    const bytes = new Uint8Array(await hit.arrayBuffer());
    note(sha, bytes.length);
    return bytes;
  } catch {
    return null;
  }
}

function note(sha: string, size: number): void {
  if (!current || current.files[sha] !== undefined) return;
  current.files[sha] = size;
  // (Sounds and the like can come minutes after the start.)
  if (current.whole) dirty ??= setTimeout(flush, 3000);
}

/** Stores a file that was just downloaded, if a map is being kept. The bytes are read before this returns: the caller may give them away. */
export function keepFile(sha: string, bytes: Uint8Array): void {
  if (!on || !current) return;
  const body = new Blob([bytes as Uint8Array<ArrayBuffer>]);
  const sum = crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  note(sha, bytes.length);
  const map = current;
  void queue(async () => {
    const hex = [...new Uint8Array(await sum)].map((b) => b.toString(16).padStart(2, "0")).join("");
    try {
      if (hex !== sha) throw new Error("wrong hash");
      await (await caches.open(FILES)).put(fileKey(sha), new Response(body));
    } catch (e) {
      // Not whole after all: it must not be offered as a map that works offline.
      delete map.files[sha];
      map.whole = false;
      if (map === current) current = null;
      await (await caches.open(MAPS)).delete(mapKey(map.name));
      throw e;
    }
  });
}

/** Lets go of maps, and of every file no map uses (a page left while a sound was stored leaves one behind, too). */
async function drop(gone: readonly string[]): Promise<void> {
  const maps = await caches.open(MAPS);
  for (const name of gone) await maps.delete(mapKey(name));
  const used = new Set([...(await savedMaps()), ...(current ? [current] : [])].flatMap((m) => Object.keys(m.files).map(fileKey)));
  const files = await caches.open(FILES);
  for (const k of await files.keys()) if (!used.has(new URL(k.url).pathname)) await files.delete(k);
}

/** Oldest maps out when they take more than their share of the phone. */
async function trim(): Promise<void> {
  const { quota = Infinity } = (await navigator.storage?.estimate?.()) ?? {};
  await drop(overBy(await savedMaps(), Math.min(MOST_BYTES, quota / 2), current?.name ?? null).map((m) => m.name));
}

export async function removeMap(name: string): Promise<void> {
  await queue(() => drop([name]));
}

export async function removeAllMaps(): Promise<void> {
  current = null;
  await queue(async () => {
    await caches.delete(FILES);
    await caches.delete(MAPS);
  });
}

/** Everything asked for so far has been written. */
export const settled = (): Promise<unknown> => writes;

setPhoneStore(() => (on ? { get: keptFile, put: keepFile } : null));
