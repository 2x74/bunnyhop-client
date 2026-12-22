// What a verified run earned, as one sequence on the result (hud/earned.ts draws it): which things get a beat of their
// own, in which order, and how long each has the stage before the next one lands. The time, the place on the map, the
// points and the XP are already up by then (hud/result.ts); what's left to press (go again, next map) stays under it.
//
//   overall place -> new rank title -> level -> achievements -> items
//
// The overall place and the title come first because most players are back at the start within a few seconds. They also
// arrive last (the profile is read after the verdict), so the sequence waits for them a moment and then goes on without;
// whenever they come, they land in their own spot at the top. Leaving the result (a restart) stops it at once and hands
// back what never got its turn. DOM-free and clock-free (test/earned.test.ts).

import { achievement, cosmetic, type AchievementDef, type CosmeticDef, type CosmeticSlot } from "../progression";
import { shareHave, shareLabel, shareOrder, type AchievementShares } from "../achievement-share";
import type { StandingChange } from "../overall";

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

const ORDER: Record<Beat["kind"], number> = { overall: 0, title: 1, level: 2, achievement: 3, item: 4 };
/** Where the standing's beats end: the ones after these wait for it (EarnedSequence). */
const STANDING = ORDER.title;

/** How long a beat has before the next one lands (ms): long enough to read, and for its sound to end. */
export function beatMs(b: Beat): number {
  switch (b.kind) {
    case "overall":
      return b.change.title ? 1000 : 1250;
    case "title":
      return 1700;
    case "level":
      return 850;
    case "achievement":
      return b.list.length > 1 ? 900 + 180 * Math.min(4, b.list.length) : 1100;
    case "item":
      return 1100;
  }
}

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

export interface Clock {
  now(): number;
  set(fn: () => void, ms: number): number;
  clear(id: number): void;
}

/** Plays beats one at a time, in order. */
export class EarnedSequence {
  private wait: Beat[] = [];
  private timer: number | null = null;
  /** Nothing plays before this. */
  private free = 0;
  /** The standing is still being read: beats after it wait until then at most (0: not waiting). */
  private until = 0;
  private going = false;

  constructor(
    private readonly play: (b: Beat) => void,
    private readonly clock: Clock,
  ) {}

  /** `after`: ms until the first beat (the place and the points count first). `standing`: ms to wait for the standing. */
  begin(beats: readonly Beat[], o: { after: number; standing: number }): void {
    this.stop();
    const t = this.clock.now();
    this.going = true;
    this.wait = [...beats];
    this.free = t + o.after;
    this.until = o.standing > 0 ? t + o.standing : 0;
    this.next();
  }

  /** The standing came (or there's nothing to say about it): its beats, and achievements the verdict had missed (they join a row
   * that is still to come). The beats that are new. */
  standing(beats: readonly Beat[]): Beat[] {
    if (!this.going) return [];
    this.until = 0;
    const own: Beat[] = [];
    for (const b of beats) {
      const same = b.kind === "achievement" ? this.wait.find((w): w is AchievementBeat => w.kind === "achievement") : undefined;
      if (same && b.kind === "achievement") Object.assign(same, { list: [...same.list, ...b.list], extras: [...same.extras, ...b.extras], shares: b.shares ?? same.shares });
      else {
        this.wait.push(b);
        own.push(b);
      }
    }
    this.next();
    return own;
  }

  /** Stops now. What never had its turn, in order. */
  stop(): Beat[] {
    if (this.timer !== null) this.clock.clear(this.timer);
    this.timer = null;
    this.going = false;
    this.until = 0;
    const left = this.wait.sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
    this.wait = [];
    return left;
  }

  private next(): void {
    if (this.timer !== null) this.clock.clear(this.timer);
    this.timer = null;
    if (!this.going || !this.wait.length) return;
    const t = this.clock.now();
    const b = this.wait.reduce((x, y) => (ORDER[y.kind] < ORDER[x.kind] ? y : x));
    const from = Math.max(this.free, this.until > t && ORDER[b.kind] > STANDING ? this.until : 0);
    if (from > t) {
      this.timer = this.clock.set(() => {
        this.timer = null;
        this.next();
      }, from - t);
      return;
    }
    this.wait.splice(this.wait.indexOf(b), 1);
    this.free = t + beatMs(b);
    this.play(b);
    this.next();
  }
}

/**
 * What the player left behind by restarting: it's told by one card, once they stand still for a moment (a restart's
 * second in the start zone isn't that), and never twice. A run's standing comes a little after its rewards, so a card
 * waits for it rather than being followed by another.
 */
export class Owed {
  private beats: Beat[] = [];
  /** Runs whose standing is still on its way -> when to stop waiting for it. */
  private due = new Map<string, number>();
  private idleSince: number | null = null;

  constructor(private readonly idleMs = 2500) {}

  get empty(): boolean {
    return !this.beats.length && !this.due.size;
  }

  /** `standing`: ms to wait for that run's standing (0: it came). */
  add(run: string, beats: readonly Beat[], now: number, standing = 0): void {
    this.beats.push(...beats);
    if (standing > 0) this.due.set(run, now + standing);
    else this.due.delete(run);
  }

  /** All of it, now: the page is going. */
  drain(): Beat[] {
    this.due.clear();
    const out = this.beats;
    this.beats = [];
    return out;
  }

  /** What to tell now, if it's time. `idle`: no run is going and nothing is in front of the game. */
  take(now: number, idle: boolean): Beat[] | null {
    if (!idle) this.idleSince = null;
    else this.idleSince ??= now;
    for (const [run, until] of this.due) if (now >= until) this.due.delete(run);
    if (this.due.size || this.idleSince === null || now - this.idleSince < this.idleMs) return null;
    return this.drain();
  }
}

const place = (n: number) => `#${n.toLocaleString("en-US")}`;

/** What one card says about all of it: led by the biggest, with the rest named. Null: only places or a level, not worth one. */
export interface LaterCard {
  title?: StandingChange;
  item?: ItemBeat;
  achievements: AchievementDef[];
  heading: string;
  detail?: string;
}
export function laterCardOf(beats: readonly Beat[]): LaterCard | null {
  // (More than one run may be in it: the last title, the rarest item.)
  const title = beats.filter((b): b is Extract<Beat, { kind: "title" }> => b.kind === "title").at(-1)?.change;
  const item = beats.filter((b): b is ItemBeat => b.kind === "item").sort((a, b) => (b.items[0].rarity ?? 0) - (a.items[0].rarity ?? 0))[0];
  const rows = beats.filter((b): b is AchievementBeat => b.kind === "achievement");
  const achievements = rows.flatMap((b) => b.list);
  const count = achievements.length > 1 ? `${achievements.length} achievements` : achievements[0]?.name;
  const say = (...x: (string | false | null | undefined)[]) => x.filter(Boolean).join(". ") || undefined;
  if (title?.title) {
    const p = title.places;
    const also = [item?.items[0].name, count].filter(Boolean).join(" and ");
    const from = p ? (p.from ? `${place(p.from)} to ${place(p.to)} overall` : `${place(p.to)} overall`) : title.title.from && `Up from ${title.title.from.name}`;
    return { title, item, achievements, heading: title.title.to.name, detail: say(from, also && `Also ${also}`) };
  }
  if (item) return { item, achievements, heading: item.items[0].name, detail: say(item.why && `For ${item.why}`, achievements.length > 1 && `Also ${count}`) };
  if (!achievements.length) return null;
  const one = achievements.length === 1;
  return { achievements, heading: count, detail: one ? say(achievements[0].desc.replace(/\.$/, ""), rareText(rows[0])) : achievements.map((a) => a.name).join(", ") };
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
