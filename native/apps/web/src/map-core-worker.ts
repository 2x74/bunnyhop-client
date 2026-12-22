// Builds a map's core away from the page (map-core.ts): the BSP, its content and its props, then hands the core's memory
// over in parts, as fast as they're asked for. One map per worker.
//
// Messages in:  { file, bytes } for each file, MapCoreJob, then "part" for each part of the memory
// Messages out: { ready: { content, bytes } }, then { part: Uint8Array } (transferred) | { error }

import { Core } from "./core";
import { prepareMapContent, type ContentManifest, type PreparedContent } from "./content";

export interface MapCoreJob {
  module: WebAssembly.Module;
  bsp: Uint8Array;
  sha: string;
  manifest: ContentManifest | null;
}
/** One of the manifest's files that arrived, by its content sha. */
export interface MapCoreFile {
  file: string;
  bytes: Uint8Array;
}
export type MapCoreReply = { ready: { content: PreparedContent; bytes: number } } | { part: Uint8Array<ArrayBuffer> } | { error: string };

/** One part of the memory: a copy the page makes in a few ms. */
const PART = 4 << 20;

const ctx = self as unknown as { onmessage: ((e: MessageEvent<MapCoreFile | MapCoreJob | "part">) => void) | null; postMessage(m: MapCoreReply, transfer?: Transferable[]): void };
let core: Core | null = null;
let sent = 0;
const files = new Map<string, Uint8Array>();

ctx.onmessage = async (e) => {
  if (e.data === "part") {
    const part = core!.image().slice(sent, (sent += PART)) as Uint8Array<ArrayBuffer>;
    return ctx.postMessage({ part }, [part.buffer]);
  }
  if ("file" in e.data) return void files.set(e.data.file, e.data.bytes);
  try {
    const { module, bsp, sha, manifest } = e.data;
    core = await Core.create(module);
    core.loadMap(bsp);
    const lost = () => {
      const p = Promise.reject<Uint8Array>(new Error("not downloaded"));
      p.catch(() => {});
      return p;
    };
    const early = { sha, manifest: Promise.resolve(manifest), files: new Map(Object.values(manifest?.files ?? {}).map((f) => [f.sha256, files.has(f.sha256) ? Promise.resolve(files.get(f.sha256)!) : lost()])), stop() {} };
    const content = await prepareMapContent(core, { bsp, mapSha256: sha, early });
    content.propLight = content.propMaterials.length ? core.propsLighting(core.propsInfo().vfloats / 8) : null;
    ctx.postMessage({ ready: { content, bytes: core.image().length } });
  } catch (err) {
    ctx.postMessage({ error: String((err as Error)?.message ?? err) });
  }
};
