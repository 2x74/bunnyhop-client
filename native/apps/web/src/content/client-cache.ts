import { nativeClient } from "../client-bridge";

/** Where files with a known digest are kept: the desktop client's cache, or on a phone the site's own storage. */
interface Store {
  get(hash: string): Promise<Uint8Array | null>;
  put(hash: string, bytes: Uint8Array): unknown;
}
/** A phone's store, or null while it keeps nothing. Handed in by offline/files.ts: the server builds this file as well. */
let phone: () => Store | null = () => null;
export const setPhoneStore = (f: typeof phone): void => void (phone = f);
function store(): Store | null {
  const native = nativeClient();
  if (native?.getCachedContent && native.cacheContent) return { get: (h) => native.getCachedContent!(h), put: (h, b) => native.cacheContent!(h, b) };
  return phone();
}
export const keepsContent = (): boolean => !!store();

/** Only immutable bytes with a known digest belong in there. */
export async function cachedContent(hash: string | undefined, download: () => Promise<Uint8Array>, signal?: AbortSignal, progress?: (got: number, total: number | null) => void): Promise<Uint8Array> {
  const kept = typeof hash === "string" && /^[a-f0-9]{64}$/.test(hash) ? store() : null;
  if (!kept) return download();
  if (signal?.aborted) throw new DOMException("aborted", "AbortError");
  let hit: Uint8Array | null = null;
  try { hit = await kept.get(hash!); } catch { /* Cache failure must not block play. */ }
  if (signal?.aborted) throw new DOMException("aborted", "AbortError");
  if (hit instanceof Uint8Array) {
    progress?.(hit.length, hit.length);
    return hit;
  }
  const bytes = await download();
  if (!signal?.aborted) {
    try { await kept.put(hash!, bytes); } catch { /* Full disk or unavailable bridge: use the downloaded bytes. */ }
  }
  return bytes;
}
