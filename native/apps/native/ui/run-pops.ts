// What runs earned beside their medals, waiting for the small popups the game draws in a corner (src/result_pops.hpp).
// The game decides when one may show and says so (onPop); this keeps what is still to be told, joins things of one kind
// in one popup however many runs they came from, and has the words, as web hud/earned-plan.ts PopQueue and popsOf do.
import { type AchievementBeat, type Beat, type ItemBeat, type LevelBeat } from "../../web/src/hud/earned-plan";
import { equipKeyFor } from "../../web/src/hud/equip-key";
import type { StandingChange } from "../../web/src/overall";
import { RARITY, type CosmeticDef } from "../../web/src/progression";
import { itemKind } from "../../web/src/ui/unlocks";
import { clipUtf8 } from "./host-text";

/** The host's limits (result_pops.hpp ResultPop), without the byte that ends a text. */
const NAME_BYTES = 95;
const SUB_BYTES = 143;
/** The host asks about a popup it was sent a while ago when the list changed in between. */
const REMEMBERED = 48;
const RING_COLORS = ["#c98a50", "#b9c3d6", "#f2b628", "#b98cff"] as const;
const AMBER = "#ffb43c";

/** One popup, as src/result_pops.hpp ResultPop::parse reads it. */
export interface PopRow {
  id: number;
  kind: "rank" | "level" | "achievement" | "item";
  ms: number;
  name: string;
  sub: string;
  color?: string;
  /** The level's number, drawn as its mark. */
  number?: string;
  /** The key that puts the item on, over the result and off it. */
  code?: string;
  idleCode?: string;
  idleSub?: string;
}
export type PopsMessage = { type: "runPops"; pops: PopRow[] } | { type: "runWorn"; id: number; ok: boolean };

/** One popup before it has an id: its words and what it tells. */
interface Pop {
  row: Omit<PopRow, "id">;
  beats: Beat[];
  item?: CosmeticDef;
}
export type Binds = { binds: Record<string, string[]>; cmdBinds?: Record<string, string> };

const number = (value: number): string => value.toLocaleString("en-US");
const place = (value: number): string => `#${number(value)}`;
const some = (names: string[], most: number): string =>
  names.length > most ? `${names.slice(0, most).join(", ")} and ${names.length - most} more` : names.join(", ");
const uniqueById = <T extends { id: string }>(list: T[]): T[] => [...new Map(list.map((x) => [x.id, x])).values()];

function rankPop(beats: { kind: "overall" | "title"; change: StandingChange }[]): Pop {
  const title = beats.filter((beat) => beat.kind === "title").at(-1)?.change;
  const moves = beats.filter((beat) => beat.kind === "overall").map((beat) => beat.change.places!);
  const change = title ?? beats.at(-1)!.change;
  // Two runs' places are one way up.
  const from = moves[0]?.from ?? null;
  const to = moves.at(-1)?.to ?? title?.places?.to ?? null;
  const color = change.title?.to.color ?? change.group.color;
  if (title?.title) {
    const sub = to === null ? "New rank" : `New rank, ${place(to)}`;
    return { beats, row: { kind: "rank", ms: 2400, name: title.title.to.name, sub, color } };
  }
  const up = from !== null && to !== null ? from - to : 0;
  const sub = from === null ? "Your first place overall" : `Up ${number(up)} ${up === 1 ? "place" : "places"}`;
  return { beats, row: { kind: "rank", ms: 1900, name: `${place(to!)} overall`, sub, color } };
}

function levelPop(beats: LevelBeat[]): Pop {
  const top = beats.reduce((a, b) => (b.to > a.to ? b : a));
  const extras = beats.flatMap((beat) => beat.extras.map((item) => item.name));
  const left = top.left > 0 ? `${number(top.left)} XP to level ${top.to + 1}` : "Level up";
  const sub = extras.length ? `New: ${some(extras, 2)}` : left;
  const row = { kind: "level" as const, ms: extras.length ? 2300 : 1800, name: `Level ${top.to}`, sub };
  return { beats, row: { ...row, number: String(top.to) } };
}

function achievementPop(beats: AchievementBeat[]): Pop {
  const list = uniqueById(beats.flatMap((beat) => beat.list));
  const [first] = list;
  const color = RING_COLORS[first.ring];
  if (list.length === 1) {
    const sub = first.desc.replace(/\.$/, "");
    return { beats, row: { kind: "achievement", ms: 2100, name: first.name, sub, color } };
  }
  const sub = some(
    list.map((x) => x.name),
    3,
  );
  return { beats, row: { kind: "achievement", ms: 2800, name: `${list.length} achievements`, sub, color } };
}

function itemPop(beats: ItemBeat[], binds: Binds, keyLabel: (code: string) => string): Pop {
  const items = uniqueById(beats.flatMap((beat) => beat.items)).sort((a, b) => (b.rarity ?? 0) - (a.rarity ?? 0));
  const [item] = items;
  const words = [itemKind(item), items.length > 1 ? `and ${items.length - 1} more` : ""].filter(Boolean).join(" ");
  const withKey = (code: string | null): string => (code ? `${words}, ${keyLabel(code)} to equip` : words);
  // Over the result the run is over and "use" doesn't matter; back at the start that key is the game's again.
  const code = equipKeyFor(binds);
  const idleCode = equipKeyFor({ ...binds, binds: { ...binds.binds, useInPlay: binds.binds.use ?? [] } });
  return {
    beats,
    item,
    row: {
      kind: "item",
      ms: 4500,
      name: item.name,
      sub: withKey(code),
      color: item.color ?? (item.rarity ? RARITY[item.rarity].color : AMBER),
      ...(code ? { code, idleSub: withKey(idleCode), ...(idleCode ? { idleCode } : {}) } : {}),
    },
  };
}

/** Everything that waits, as popups in the order they come. */
function popsOf(beats: readonly Beat[], binds: Binds, keyLabel: (code: string) => string): Pop[] {
  const of = <K extends Beat["kind"]>(...kinds: K[]) =>
    beats.filter((beat): beat is Extract<Beat, { kind: K }> => (kinds as string[]).includes(beat.kind));
  const rank = of("overall", "title");
  const levels = of("level");
  const achievements = of("achievement");
  const items = of("item");
  return [
    ...(rank.length ? [rankPop(rank)] : []),
    ...(levels.length ? [levelPop(levels)] : []),
    ...(achievements.length ? [achievementPop(achievements)] : []),
    ...(items.length ? [itemPop(items, binds, keyLabel)] : []),
  ];
}

export interface RunPopsDependencies {
  send(message: PopsMessage): void;
  binds(): Binds;
  keyLabel(code: string): string;
}

export class RunPops {
  private nextId = 1;
  private waiting: Beat[] = [];
  /** Runs whose standing is still on its way: nothing is told until it's in, as things of one kind join. */
  private readonly due = new Set<string>();
  /** Popups the game may still ask about, newest last. */
  private readonly sent = new Map<number, Pop>();
  /** The ones it has now. */
  private current = new Set<number>();

  constructor(private readonly deps: RunPopsDependencies) {}

  /** A run's rewards. `more`: its standing is still to come. */
  add(run: string, beats: readonly Beat[], more: boolean): void {
    this.waiting.push(...beats);
    if (more) this.due.add(run);
    else this.due.delete(run);
    this.tell();
  }

  /** The run's standing took too long: the others go without it. */
  settle(run: string): void {
    if (this.due.delete(run)) this.tell();
  }

  /** The game shows a popup now, or had to take it away before it could be read. */
  onPop(id: unknown, shown: unknown): void {
    const pop = this.sent.get(Number(id));
    if (!pop) return;
    if (shown !== true) {
      this.waiting.unshift(...pop.beats);
      this.tell();
      return;
    }
    this.waiting = this.waiting.filter((beat) => !pop.beats.includes(beat));
    // One from an older list came up just before the game had the new one: the new one still has it.
    if (this.current.delete(Number(id))) return;
    this.tell();
  }

  /** The item a popup shows. */
  item(id: unknown): CosmeticDef | null {
    return this.sent.get(Number(id))?.item ?? null;
  }

  private tell(): void {
    const pops = this.due.size ? [] : popsOf(this.waiting, this.deps.binds(), this.deps.keyLabel);
    if (!pops.length && !this.current.size) return;
    this.current = new Set();
    const rows = pops.map((pop): PopRow => {
      const id = this.nextId++;
      this.sent.set(id, pop);
      this.current.add(id);
      return { ...pop.row, id, name: clipUtf8(pop.row.name, NAME_BYTES), sub: clipUtf8(pop.row.sub, SUB_BYTES) };
    });
    for (const old of this.sent.keys()) {
      if (this.sent.size <= REMEMBERED) break;
      this.sent.delete(old);
    }
    this.deps.send({ type: "runPops", pops: rows });
  }
}
