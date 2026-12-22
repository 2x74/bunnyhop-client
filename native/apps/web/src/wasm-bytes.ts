// The sim core's wasm file, downloaded once per page: the game (main.ts) and the animation loader's own core
// (player/studio/loader.ts) each asked for it, and on a first visit the second request started before the first had
// finished, so it was downloaded twice (589 KB each).

import wasmUrl from "./wasm/bunnyhop_core.wasm?url";
import { fetchBytes } from "./content/fetch";

let bytes: Promise<Uint8Array<ArrayBuffer>> | null = null;

/** The file's bytes (content/fetch.ts: time limits, retries). Shared: never transfer or write to them. A failed download is tried again by the next caller. */
export function coreWasm(): Promise<Uint8Array<ArrayBuffer>> {
  if (!bytes) {
    const p = fetchBytes(wasmUrl) as Promise<Uint8Array<ArrayBuffer>>;
    p.catch(() => bytes === p && (bytes = null)); // (reported by the callers that await it)
    bytes = p;
  }
  return bytes;
}
