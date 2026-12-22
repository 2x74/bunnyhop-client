// A map's core made in a worker (map-core-worker.ts) and moved here, for a map that's got ready behind a moving picture
// (attract-stage.ts). Reading a BSP, unpacking its textures and building its props are single calls into the core: on
// some maps they take seconds, and the page would stand still for as long. Here only the finished memory is copied in,
// a part at a time. The downloads stay on the page, which has the caches.

import { Core } from "./core";
import { adoptContentGroups, prefetchMapContent, sha256Hex, type PreparedContent } from "./content";
import type { MapCoreFile, MapCoreJob, MapCoreReply } from "./map-core-worker";

let compiled: Promise<WebAssembly.Module> | null = null;

/** Rejects when the worker can't do it (or `signal` aborts): nothing is left running. */
export async function mapCoreApart(bsp: Uint8Array, o: { wasm: Promise<Uint8Array>; signal: AbortSignal; pace: () => Promise<void> }): Promise<{ core: Core; content: PreparedContent }> {
  compiled ??= o.wasm.then((b) => WebAssembly.compile(b as Uint8Array<ArrayBuffer>));
  compiled.catch(() => (compiled = null));
  const module = await compiled;
  const sha = await sha256Hex(bsp);
  const fetching = prefetchMapContent(sha, false);
  let stopAsking = () => {};
  const drop = () => (fetching.stop(true), stopAsking());
  o.signal.addEventListener("abort", drop, { once: true });
  let worker: Worker | null = null;
  try {
    const manifest = await fetching.manifest;
    const files = (await fetching.all) ?? new Map();
    o.signal.throwIfAborted();
    const w = (worker = new Worker(new URL("./map-core-worker.ts", import.meta.url), { type: "module" }));
    const ask = (m: MapCoreJob | "part") =>
      new Promise<MapCoreReply>((yes, no) => {
        w.onmessage = (e: MessageEvent<MapCoreReply>) => ("error" in e.data ? no(new Error(e.data.error)) : yes(e.data));
        w.onerror = (e) => no(new Error(`worker: ${e.message || "failed to start"}`));
        stopAsking = () => no(new Error("aborted"));
        w.postMessage(m);
      });
    // (Each message is copied: one file at a time.)
    for (const [file, bytes] of files) {
      w.postMessage({ file, bytes } satisfies MapCoreFile);
      await o.pace();
    }
    const made = await ask({ module, bsp, sha, manifest });
    if (!("ready" in made)) throw new Error("worker: no core");
    const { content, bytes } = made.ready;
    const core = await Core.copyOf(module, bytes, async (into) => {
      for (let at = 0; at < bytes; ) {
        const r = await ask("part");
        if (!("part" in r)) throw new Error("worker: no memory");
        await o.pace();
        into.set(r.part, at);
        at += r.part.length;
      }
    });
    adoptContentGroups(core, manifest);
    return { core, content };
  } finally {
    worker?.terminate();
    o.signal.removeEventListener("abort", drop);
  }
}
