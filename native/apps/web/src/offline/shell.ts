// The game itself on the phone, so it opens without a connection: every file of the build this page is from, then its
// page, which the service worker (public-site/sw.js) falls back to. The page is written last and names its files, so a
// phone never holds half a version: until a new release is here in full, the one before it is what starts offline.
// Done on the menu, once a map has been kept: a visitor who only looks around downloads nothing extra.

import { preferredFormat } from "../audio/assets";
import { canSave, removeAllMaps, savedMaps, savingOn } from "./files";
import { shellFiles } from "./rules";

const SHELL = "bunnyhop-shell-v1";
const CACHES = [SHELL, "bunnyhop-kept-v1", "bunnyhop-data-v1", "bunnyhop-pics-v1", "bunnyhop-replays-v1"];

async function register(): Promise<void> {
  await navigator.serviceWorker.register("/sw.js");
}

async function unregister(): Promise<void> {
  const here = await navigator.serviceWorker.getRegistration("/");
  await here?.unregister();
  await Promise.all(CACHES.map((c) => caches.delete(c)));
}

let busy = false;
/** Fetches what this build has and the phone doesn't. */
export async function keepShell(): Promise<void> {
  if (busy || !savingOn() || navigator.onLine === false) return;
  busy = true;
  try {
    const list = (await (await fetch("/app-files.json", { cache: "no-cache" })).json()) as { entry: string; files: [string, number][] };
    const cache = await caches.open(SHELL);
    const old = await (await cache.match("/"))?.text();
    if (old?.includes(list.entry)) return;
    const want = shellFiles(list.files, preferredFormat()).map((n) => `/assets/${n}`);
    const have = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
    const todo = want.filter((u) => !have.has(u));
    // A few at a time: the menu goes on drawing.
    await Promise.all(Array.from({ length: 4 }, async () => { for (let u = todo.pop(); u; u = todo.pop()) await cache.add(u); }));
    const page = await fetch("/", { cache: "no-cache" });
    const html = await page.clone().text();
    if (!page.ok || !html.includes(list.entry)) return; // a release came out in between: next time
    await cache.put("/", page);
    const keep = new Set(["/", ...want]);
    for (const r of await cache.keys()) if (!keep.has(new URL(r.url).pathname)) await cache.delete(r);
  } catch (e) {
    console.warn("offline copy:", e);
  } finally {
    busy = false;
  }
}

/** Once a page. */
export function initOffline(): void {
  if (!canSave) return;
  if (!savingOn()) return void (navigator.serviceWorker.controller && unregister().catch(() => {}));
  void register().catch((e) => console.warn("service worker:", e));
  // On the menu, after its own downloads.
  if (new URLSearchParams(location.search).has("map")) return;
  setTimeout(() => void savedMaps().then((m) => void (m.length && keepShell())), 8000);
}

/** The switch in Settings. Off lets go of everything. */
export async function applySaving(): Promise<void> {
  if (savingOn()) return register();
  await removeAllMaps();
  await unregister();
}
