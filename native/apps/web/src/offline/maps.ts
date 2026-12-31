// Keeping whole maps on a phone (offline/files.ts has the files): the one being opened, by itself, or one saved from its
// sheet without playing it. Besides its files a map needs a few of the server's answers (its zones, its content list)
// and gets its Mobile board and that board's record replay, all in the cache the service worker answers from
// (public-site/sw.js).

import { api } from "../api";
import { prefetchMapContent } from "../content";
import { fetchBytes } from "../content/fetch";
import { bspUrl, indexSha } from "../content/map-url";
import { manifestKey } from "../content/manifest";
import { topBoard } from "../shared-reads";
import { PHONE_STYLE } from "../touch/mode";
import { fetchMapIndex } from "../ui/maps";
import { keepFile, keeping, keptWhole, savedMaps, savingOn, settled } from "./files";

const KEPT = "bunnyhop-kept-v1";
let opened: { name: string; sha: string } | null = null;

/** The map with this build starts loading; `bytes`: its file, when it was already in hand. */
export function startKeeping(name: string, sha: string, bytes?: Uint8Array): void {
  if (!savingOn() || opened?.sha === sha) return;
  opened = { name, sha };
  keeping(name, sha);
  if (bytes) keepFile(sha, bytes);
}

/** The opened map is up, with all its files. */
export async function mapKept(): Promise<void> {
  if (!opened || !savingOn()) return;
  await keepAnswers(opened.name, opened.sha);
  await keptWhole();
  void navigator.storage?.persist?.().catch(() => false);
}

/** The server's answers a map starts with. Throws when one the map can't do without didn't come. */
async function keepAnswers(name: string, sha: string): Promise<void> {
  const cache = await caches.open(KEPT);
  const get = async (url: string, must = false) => {
    // (The game has just asked for the same: the browser's own copy will do.)
    const res = await fetch(url, { cache: "force-cache", credentials: "include" }).catch(() => null);
    if (res?.ok) await cache.put(url, res);
    else if (must && !(await cache.match(url))) throw new Error(`${url} didn't load`);
  };
  const pictures = (await fetchMapIndex()).find((m) => m.name === name);
  await Promise.all([
    ...[pictures?.thumbnail, pictures?.hero].filter((u) => u?.startsWith("/thumbs/")).map((u) => get(u!)),
    get(`/api/${manifestKey(sha)}`),
    get(`/api/maps/${encodeURIComponent(name)}`, true),
    get(`/${name}.zones.json`),
    get("/index-list.json", true),
    get("/index-art.json"),
    get("/api/maps"),
    get(`/api/maps?style=${PHONE_STYLE}`),
  ]);
  // Its board and the record's replay, through the service worker, which keeps both.
  try {
    const first = (await topBoard(name, PHONE_STYLE, 0)).entries[0];
    const url = first && api.replayUrl(first.runId);
    if (url && !(await caches.match(url))) await (await fetch(url, { credentials: "include" })).arrayBuffer();
  } catch {
    // Without a record to watch the map still plays.
  }
}

/** Saves a map from its sheet. `onProgress`: 0 to 1. Throws when the download stops. */
export async function saveMap(name: string, onProgress: (part: number) => void): Promise<void> {
  const entry = (await fetchMapIndex()).find((m) => m.name === name);
  const sha = indexSha(entry);
  if (!sha) throw new Error("unknown map");
  opened = null;
  keeping(name, sha);
  try {
    const content = prefetchMapContent(sha, false);
    await fetchBytes(bspUrl(name, sha), { cacheSha256: sha, attempts: 4, resume: true, sha256: sha, expectedSize: entry?.size, onProgress: (got, total) => total && onProgress((got / total) * 0.7) });
    const manifest = await content.manifest;
    const all = await content.all;
    const want = new Set(Object.values(manifest?.files ?? {}).map((f) => f.sha256));
    if (all && all.size < want.size) throw new Error("some files didn't load");
    onProgress(0.95);
    await keepAnswers(name, sha);
    await keptWhole();
    await settled();
    if (!(await savedMaps()).some((m) => m.name === name)) throw new Error("the phone is full");
    onProgress(1);
  } finally {
    keeping(null);
  }
}
