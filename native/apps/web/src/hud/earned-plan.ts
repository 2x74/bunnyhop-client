// What a verified run earned beside its place, points and XP: the overall place, a new rank title, a level, achievements,
// items. None of it is on the result any more (v0.1.2): each is a small popup in a corner, one at a time, once the medal has
// landed (hud/pops.ts draws them, PopQueue decides), and the pause menu's "Last run" lists all of it (hud/earned.ts).
//
//   overall place with the new rank title -> level -> achievements -> items
//
// Popups wait while you run, while something is in front of the game and until the result has had its say. A restart takes
// nothing away: what wasn't told, or was up too briefly to be read, comes once you stand still, or on the next result, or
// on the next map's page. Things of one kind join in one popup however many runs they came from. The overall place arrives
// last (the profile is read after the verdict), so the others wait for it a moment and then go without. DOM-free and
// clock-free (test/earned.test.ts).

import { achievement, cosmetic, type AchievementDef, type CosmeticDef, type CosmeticSlot } from "../progression";
import { shareHave, shareLabel, shareOrder, type AchievementShares } from "../achievement-share";
import type { StandingChange } from "../overall";
import { itemNames } from "../ui/unlock-text";

export interface LevelBeat {
  kind: "level";
  from: number;
  to: number;
  /** XP to the level after it. */
  left: number;
  /** Things it unlocked that have no beat of their own (backgrounds, titles, trails). */
  extras: CosmeticDef[];
}
export interface AchievementBeat {
  kind: "achievement";
  list: AchievementDef[];
  extras: CosmeticDef[];
  /** How many players have each (achievement-share.ts). */
  shares?: AchievementShares | null;
}
export interface ItemBeat {
  kind: "item";
  /** The one shown (and what the equip key puts on), then the others you can wear. */
  items: CosmeticDef[];
  /** "Level 20", "Tier 4": what gave the first one. */
  why: string;
}
export type Beat = { kind: "overall"; change: StandingChange } | { kind: "title"; change: StandingChange } | LevelBeat | AchievementBeat | ItemBeat;

/** What you can put on, best shown first when two are equally rare. The rest (backgrounds, titles, trails) is named. */
const WORN: CosmeticSlot[] = ["knife", "finish", "glove", "hilt", "camo", "back", "worn", "hat", "outfit", "charm", "hop"];

export interface Rewards {
  achievements: AchievementDef[];
  cosmetics: CosmeticDef[];
  levelUp: [number, number] | null;
  shares?: AchievementShares | null;
}

/** "4.2% of players have this"; of several, the rarest by name: "4.2% of players have Top 10". Null: not known. */
export function rareText(b: AchievementBeat): string | null {
  if (b.list.length < 2) return shareHave(b.shares, b.list[0].id);
  const order = (a: AchievementDef) => shareOrder(b.shares, a.id);
  const top = b.list.reduce((x, y) => (order(y) < order(x) ? y : x));
  const label = shareLabel(b.shares, top.id);
  return label && `${label} have ${top.name}`;
}

/** The beats of a run's own rewards (ui/unlocks.ts runRewards), in order. `left`: XP to the next level. */
export function rewardBeats(r: Rewards, left = 0): Beat[] {
  const out: Beat[] = [];
  const worn = r.cosmetics.filter((c) => WORN.includes(c.slot)).sort((a, b) => (b.rarity ?? 0) - (a.rarity ?? 0) || WORN.indexOf(a.slot) - WORN.indexOf(b.slot));
  const rest = r.cosmetics.filter((c) => !WORN.includes(c.slot));
  const byLevel = rest.filter((c) => c.unlock.kind === "level");
  const byAch = rest.filter((c) => c.unlock.kind !== "level");
  if (r.levelUp) out.push({ kind: "level", from: r.levelUp[0], to: r.levelUp[1], left, extras: byLevel });
  if (r.achievements.length) out.push({ kind: "achievement", list: r.achievements, extras: byAch, shares: r.shares });
  if (worn.length) {
    const u = worn[0].unlock;
    const why = u.kind === "level" ? `Level ${u.level}` : u.kind === "achievement" ? (r.achievements.find((a) => a.id === u.id)?.name ?? "") : "";
    out.push({ kind: "item", items: worn, why });
  }
  return out;
}

/** The beats of a changed standing (overall.ts): the places, then the title that came with them. */
export function standingBeats(c: StandingChange | null): Beat[] {
  if (!c) return [];
  const out: Beat[] = [];
  if (c.places) out.push({ kind: "overall", change: c });
  if (c.title) out.push({ kind: "title", change: c });
  return out;
}

const place = (n: number) => `#${n.toLocaleString("en-US")}`;
const some = (names: string[], most: number) => (names.length > most ? `${names.slice(0, most).join(", ")} and ${names.length - most} more` : names.join(", "));

/** One popup: a name and a line. */
export interface Pop {
  kind: "rank" | "level" | "achievement" | "item";
  /** What it tells, taken off the queue with it. */
  beats: Beat[];
  name: string;
  sub: string;
  /** How long it stays. */
  ms: number;
  /** rank: the title it's about. */
  change?: StandingChange;
  achievements?: AchievementDef[];
  /** The one shown first, then the others you can wear. */
  items?: CosmeticDef[];
}

/** Everything that is waiting, as popups in the order they come. */
export function popsOf(beats: readonly Beat[]): Pop[] {
  const of = <K extends Beat["kind"]>(...kinds: K[]) => beats.filter((b): b is Extract<Beat, { kind: K }> => (kinds as string[]).includes(b.kind));
  const out: Pop[] = [];
  const rank = of("overall", "title");
  if (rank.length) {
    const title = of("title").at(-1)?.change, moves = of("overall").map((b) => b.change.places!);
    const change = title ?? rank.at(-1)!.change;
    // (Two runs' places are one way up.)
    const from = moves[0]?.from ?? null, to = moves.at(-1)?.to ?? title?.places?.to ?? null, up = from !== null && to !== null ? from - to : 0;
    out.push(
      title?.title
        ? { kind: "rank", beats: rank, name: title.title.to.name, sub: to === null ? "New rank" : `New rank, ${place(to)}`, ms: 2400, change }
        : { kind: "rank", beats: rank, name: `${place(to!)} overall`, sub: from === null ? "Your first place overall" : `Up ${up.toLocaleString("en-US")} ${up === 1 ? "place" : "places"}`, ms: 1900, change },
    );
  }
  const levels = of("level");
  if (levels.length) {
    const top = levels.reduce((a, b) => (b.to > a.to ? b : a)), extras = levels.flatMap((b) => b.extras.map((c) => c.name));
    out.push({ kind: "level", beats: levels, name: `Level ${top.to}`, sub: extras.length ? `New: ${some(extras, 2)}` : top.left > 0 ? `${top.left.toLocaleString("en-US")} XP to level ${top.to + 1}` : "Level up", ms: extras.length ? 2300 : 1800 });
  }
  const rows = of("achievement");
  if (rows.length) {
    const achievements = [...new Map(rows.flatMap((b) => b.list).map((a) => [a.id, a])).values()];
    const one = achievements.length === 1;
    // What it unlocked that has no popup of its own (a card frame, a title) is said here, like a level's.
    const extras = one ? itemNames([...new Map(rows.flatMap((b) => b.extras).map((c) => [c.id, c])).values()]) : [];
    out.push({ kind: "achievement", beats: rows, name: one ? achievements[0].name : `${achievements.length} achievements`, sub: extras.length ? `New: ${some(extras, 2)}` : one ? achievements[0].desc.replace(/\.$/, "") : some(achievements.map((a) => a.name), 3), ms: extras.length ? 2600 : one ? 2100 : 2800, achievements });
  }
  const found = of("item");
  if (found.length) {
    const items = [...new Map(found.flatMap((b) => b.items).map((c) => [c.id, c])).values()].sort((a, b) => (b.rarity ?? 0) - (a.rarity ?? 0));
    out.push({ kind: "item", beats: found, name: items[0].name, sub: items.length > 1 ? `and ${items.length - 1} more` : "", ms: 4500, items });
  }
  return out;
}

/** no: nothing may show. result: the result is up and has said its own. still: no run is going and nothing is in front. */
export type PopGate = "no" | "result" | "still";
/** A popup that had to go before this (ms) wasn't read: it comes again. */
export const POP_READ = 1200;
/** Between two of them: one leaves before the next comes. */
export const POP_GAP = 240;

export class PopQueue {
  private wait: Beat[] = [];
  /** Runs whose standing is still on its way -> when to stop waiting for it. */
  private due = new Map<string, number>();
  private up: { pop: Pop; at: number } | null = null;
  private free = 0;
  private stillSince: number | null = null;

  /** `idleMs`: off the result, you have to stand this long (a restart's second in the start zone isn't that). */
  constructor(private readonly idleMs = 2500) {}

  get empty(): boolean {
    return !this.wait.length && !this.due.size && !this.up;
  }
  /** The item whose popup is still to come. */
  get item(): CosmeticDef | null {
    return this.wait.some((b) => b.kind === "item") ? (popsOf(this.wait).at(-1)?.items?.[0] ?? null) : null;
  }

  /** `standing`: ms to wait for that run's standing (0: it came). */
  add(run: string, beats: readonly Beat[], now: number, standing = 0): void {
    this.wait.push(...beats);
    if (standing > 0) this.due.set(run, now + standing);
    else this.due.delete(run);
  }

  /** What to do now: a popup to show, "hide" for the one that is up, or null. */
  step(now: number, gate: PopGate): Pop | "hide" | null {
    if (gate !== "still") this.stillSince = null;
    else this.stillSince ??= now;
    for (const [run, until] of this.due) if (now >= until) this.due.delete(run);
    if (this.up) {
      if (gate !== "no" && now < this.up.at + this.up.pop.ms) return null;
      this.end(now);
      return "hide";
    }
    if (gate === "no" || now < this.free || this.due.size) return null;
    if (gate === "still" && now - this.stillSince! < this.idleMs) return null;
    const pop = popsOf(this.wait)[0];
    if (!pop) return null;
    this.wait = this.wait.filter((b) => !pop.beats.includes(b));
    this.up = { pop, at: now };
    return pop;
  }

  /** The page is going: all that wasn't read. */
  drain(now: number): Beat[] {
    this.end(now);
    this.due.clear();
    const out = this.wait;
    this.wait = [];
    return out;
  }

  private end(now: number): void {
    if (this.up && now - this.up.at < Math.min(POP_READ, this.up.pop.ms)) this.wait.unshift(...this.up.pop.beats);
    this.up = null;
    this.free = now + POP_GAP;
  }
}

// ---------------------------------------------------------------------------------------------
// Where they go

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
const hits = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * The corner for a popup of `w` x `h`: bottom right, else bottom left, else as low as it goes on the right and then the left
 * over what stands there. `never`: the timer, the speed, the keys and the result; `rather`: everything else on the HUD,
 * given up when there's no other room. The HUD's parts can be anywhere (hud/layout.ts), so this looks at the real boxes.
 */
export function popSpot(w: number, h: number, view: { w: number; h: number }, never: readonly Box[], rather: readonly Box[], edge = 16): { left: number; top: number; side: "left" | "right" } {
  const at = (side: "left" | "right", bottom: number) => ({ side, left: side === "right" ? view.w - edge - w : edge, top: bottom - h });
  const fits = (s: { left: number; top: number }, boxes: readonly Box[]) => s.top >= edge && !boxes.some((b) => hits({ left: s.left - 8, top: s.top - 8, right: s.left + w + 8, bottom: s.top + h + 8 }, b));
  const low = view.h - edge;
  for (const boxes of [[...never, ...rather], never]) {
    const heights = boxes.map((b) => b.top - 9).filter((y) => y < low).sort((a, b) => b - a);
    const spots = [at("right", low), at("left", low), ...heights.flatMap((y) => [at("right", y), at("left", y)])];
    const found = spots.find((s) => fits(s, boxes));
    if (found) return found;
  }
  return at("right", low);
}

/** Beats as text for the next page (Enter on the result opens the next map), and back. Older than five minutes, or not readable: none. */
export function packBeats(beats: readonly Beat[], now = Date.now()): string {
  return JSON.stringify({ at: now, beats }, (k, v) => (["list", "items", "extras"].includes(k) ? (v as { id: string }[]).map((x) => x.id) : v));
}
export function unpackBeats(text: string | null, now = Date.now()): Beat[] {
  try {
    const p = JSON.parse(text ?? "null") as { at: number; beats: Beat[] } | null;
    if (!p || now - p.at > 5 * 60_000) return [];
    const back = <T>(ids: unknown, find: (id: string) => T | null) => (ids as string[]).map(find).filter((x): x is T => !!x);
    return p.beats
      .map((b): Beat => {
        if (b.kind === "level") return { ...b, extras: back(b.extras, cosmetic) };
        if (b.kind === "achievement") return { ...b, list: back(b.list, achievement), extras: back(b.extras, cosmetic) };
        return b.kind === "item" ? { ...b, items: back(b.items, cosmetic) } : b;
      })
      .filter((b) => (b.kind === "achievement" ? b.list.length : b.kind === "item" ? b.items.length : true));
  } catch {
    return [];
  }
}
