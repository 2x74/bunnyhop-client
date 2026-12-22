// Browsers can block a site's storage (cookies / site data turned off): then reading `localStorage` itself throws, in
// about 80 places here, and the page never got past the splash. guardStorage puts an in-memory stand-in on the window
// before anything reads it (main.ts's first import), so the game runs; settings and times last until the tab closes.
// main.ts says so. No imports: this has to run before every other module.

/** A Storage that lasts as long as the page. */
export class MemoryStorage implements Storage {
  private items = new Map<string, string>();
  get length(): number {
    return this.items.size;
  }
  key(i: number): string | null {
    return [...this.items.keys()][i] ?? null;
  }
  getItem(k: string): string | null {
    return this.items.get(String(k)) ?? null;
  }
  setItem(k: string, v: string): void {
    this.items.set(String(k), String(v));
  }
  removeItem(k: string): void {
    this.items.delete(String(k));
  }
  clear(): void {
    this.items.clear();
  }
}

let blocked = false;
/** The browser gives this site no localStorage: nothing saved here outlives the page. */
export const storageBlocked = (): boolean => blocked;

/** Replaces the storages `w` can't read (they throw, or are null in some embedded browsers). Whether localStorage was one. */
export function guardStorage(w: object): boolean {
  let local = false;
  for (const name of ["localStorage", "sessionStorage"] as const) {
    let ok = false;
    try {
      const s = (w as Partial<Record<typeof name, Storage>>)[name];
      if (s) {
        s.getItem("bunnyhop:probe");
        ok = true;
      }
    } catch {
      /* blocked */
    }
    if (ok) continue;
    try {
      Object.defineProperty(w, name, { value: new MemoryStorage(), configurable: true, writable: true });
      if (name === "localStorage") blocked = local = true;
    } catch {
      /* can't be replaced: start.ts says what breaks */
    }
  }
  return local;
}

if (typeof window !== "undefined") guardStorage(window);

/**
 * localStorage.setItem for things the game can do without (the last map, a name's copy): a full storage throws there,
 * and must not stop what the player was doing. Whether it was kept.
 */
export function saveItem(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
