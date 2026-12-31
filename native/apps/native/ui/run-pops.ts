// What runs earned beside their medals, waiting for the small popups the game draws in a corner (src/result_pops.hpp).
// The game decides when one may show and says so (onPop); this keeps what is still to be told, joins things of one kind
// in one popup however many runs they came from, as web hud/earned-plan.ts PopQueue does.
import { type Beat, type Pop as WebPop, popsOf as webPopsOf } from "../../web/src/hud/earned-plan";
import { equipKeyFor } from "../../web/src/hud/equip-key";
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

/** The item's own words: what it is, and the key that puts it on. */
function itemRow(pop: WebPop, item: CosmeticDef, binds: Binds, keyLabel: (code: string) => string): Partial<PopRow> {
  const words = [itemKind(item), pop.sub].filter(Boolean).join(" ");
  const withKey = (code: string | null): string => (code ? `${words}, ${keyLabel(code)} to equip` : words);
  // Over the result the run is over and "use" doesn't matter; back at the start that key is the game's again.
  const code = equipKeyFor(binds);
  const idleCode = equipKeyFor(binds, false);
  const color = item.color ?? (item.rarity ? RARITY[item.rarity].color : AMBER);
  if (!code) return { sub: withKey(null), color };
  return { sub: withKey(code), color, code, idleSub: withKey(idleCode), ...(idleCode ? { idleCode } : {}) };
}

function markOf(pop: WebPop): Partial<PopRow> {
  if (pop.kind === "rank") return { color: pop.change?.title?.to.color ?? pop.change?.group.color };
  if (pop.kind === "achievement" && pop.achievements) return { color: RING_COLORS[pop.achievements[0].ring] };
  if (pop.kind !== "level") return {};
  return { number: String(Math.max(...pop.beats.map((beat) => (beat.kind === "level" ? beat.to : 0)))) };
}

/** Everything that waits, as popups in the order they come, with the website's words. */
function popsOf(beats: readonly Beat[], binds: Binds, keyLabel: (code: string) => string): Pop[] {
  return webPopsOf(beats).map((pop) => {
    const item = pop.items?.[0];
    const extra = item ? itemRow(pop, item, binds, keyLabel) : markOf(pop);
    return { beats: pop.beats, item, row: { kind: pop.kind, ms: pop.ms, name: pop.name, sub: pop.sub, ...extra } };
  });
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
