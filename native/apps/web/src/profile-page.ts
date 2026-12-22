// What a player can arrange on their player page besides the card (profiles.page, migration 0114): a status from a fixed
// list, a favourite map and the order of the overview's sections. Nothing stored means the page as it always was, so no
// page changes until its owner changes it. DOM-free: the client, the API and the tests share it.

/** The overview's sections a player can order, as they stand when nothing is stored (someone else's page). */
export const PAGE_SECTIONS = [
  { id: "map", name: "Favourite map" },
  { id: "best", name: "Best runs" },
  { id: "achievements", name: "Achievements" },
  { id: "recent", name: "Recent personal bests" },
  { id: "mapper", name: "Maps they made" },
  { id: "gauntlets", name: "Gauntlets" },
  { id: "daily", name: "Daily" },
] as const;
export type PageSection = (typeof PAGE_SECTIONS)[number]["id"];

/** The statuses, as others read them under your name. Fixed words: nothing here is typed by a player. */
export const PAGE_STATUSES = [
  { id: "race", name: "Up for a race" },
  { id: "challenge", name: "Send me challenges" },
  { id: "learning", name: "Learning to bhop" },
  { id: "records", name: "Chasing records" },
  { id: "completion", name: "Clearing every map" },
  { id: "bonuses", name: "Hunting bonuses" },
  { id: "helping", name: "Helping new players" },
  { id: "chill", name: "Just hopping around" },
  { id: "mapping", name: "Making a map" },
  { id: "break", name: "Taking a break" },
] as const;
export type PageStatus = (typeof PAGE_STATUSES)[number]["id"];

export interface ProfilePage {
  /** The order of every section, or null: the standard order. */
  order: PageSection[] | null;
  /** Favourite map (null: none picked). */
  map: string | null;
  status: PageStatus | null;
}
export const DEFAULT_PAGE: ProfilePage = { order: null, map: null, status: null };

const isSection = (v: unknown): v is PageSection => PAGE_SECTIONS.some((s) => s.id === v);
const isStatus = (v: unknown): v is PageStatus => PAGE_STATUSES.some((s) => s.id === v);
export const statusName = (id: PageStatus | null | undefined): string | null => PAGE_STATUSES.find((s) => s.id === id)?.name ?? null;

/** Every section once: the stored ones in their order, then any it doesn't name (added in a later version) in ours. */
export function fullOrder(order: readonly PageSection[] | null | undefined, standard: readonly PageSection[] = PAGE_SECTIONS.map((s) => s.id)): PageSection[] {
  const picked = [...new Set((order ?? []).filter(isSection))];
  return [...picked, ...standard.filter((s) => !picked.includes(s))];
}

/** What is stored, read back: anything unknown (an id since removed, a damaged row) reads as not set. */
export function readPage(raw: unknown): ProfilePage {
  let v: unknown = raw;
  if (typeof raw === "string") {
    try {
      v = JSON.parse(raw);
    } catch {
      v = null;
    }
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ...DEFAULT_PAGE };
  const o = v as Record<string, unknown>;
  const order = Array.isArray(o.order) ? o.order.filter(isSection) : [];
  return { order: order.length ? [...new Set(order)] : null, map: typeof o.map === "string" && o.map ? o.map : null, status: isStatus(o.status) ? o.status : null };
}

/** Why a save is refused (null: fine). Only the fields named are changed; the map's existence is the server's check. */
export function pageProblem(b: Record<string, unknown>): string | null {
  const known = ["order", "map", "status"];
  const odd = Object.keys(b).find((k) => !known.includes(k));
  if (odd) return `unknown field ${odd.slice(0, 40)}`;
  if (!Object.keys(b).length) return "nothing to change";
  if (b.status !== undefined && b.status !== null && !isStatus(b.status)) return "that status isn't on the list";
  if (b.map !== undefined && b.map !== null && (typeof b.map !== "string" || !b.map || b.map.length > 100)) return "map must be a map's name";
  if (b.order !== undefined && b.order !== null && (!Array.isArray(b.order) || !b.order.length || !b.order.every(isSection) || new Set(b.order).size !== b.order.length)) return "order must list sections, each once";
  return null;
}
