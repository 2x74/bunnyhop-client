// What to keep of the maps on a phone (offline/files.ts), without storage (test/offline.test.ts).

export interface SavedMap {
  name: string;
  /** The map build's sha256. */
  sha: string;
  /** Its files' sizes by sha256, the map file included. Other maps may use them too. */
  files: Record<string, number>;
  /** When it was last played or saved. */
  at: number;
  /** It has everything it needs to start. */
  whole: boolean;
}

/** Bytes on the phone, a shared file once. */
export function bytesOf(maps: readonly SavedMap[]): number {
  const files = new Map(maps.flatMap((m) => Object.entries(m.files)));
  let sum = 0;
  for (const n of files.values()) sum += n;
  return sum;
}

/** The maps to let go of, longest unplayed first, for the rest to fit in `room` bytes; never `keep`. */
export function overBy(maps: readonly SavedMap[], room: number, keep: string | null): SavedMap[] {
  const rest = [...maps].sort((a, b) => a.at - b.at);
  const gone: SavedMap[] = [];
  while (bytesOf(rest) > room) {
    const i = rest.findIndex((m) => m.name !== keep);
    if (i < 0) break;
    gone.push(...rest.splice(i, 1));
  }
  return gone;
}

/** "340 MB", "1.2 GB". */
export const sizeText = (bytes: number): string => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);

/** The build's files a phone keeps: not its music and other long sounds, nor sounds in the format it doesn't play. */
export function shellFiles(files: readonly [string, number][], sounds: "webm" | "m4a"): string[] {
  return files.filter(([n, size]) => !/\.(webm|m4a)$/.test(n) || (n.endsWith(`.${sounds}`) && size < 400_000)).map(([n]) => n);
}
