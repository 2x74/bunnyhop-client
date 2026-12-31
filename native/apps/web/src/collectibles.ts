// Things to collect: five maps have a door that opens once you have picked up every item of a room (or of the whole map).
// This counts them for the HUD ("4/11"), from what the movement core already shows: no core change, nothing recorded.
//
// Four of the maps use one prefab (crates/core/src/game/map_fixes.rs PLAYER_IO). Touching item N names the player after
// it (ng3, pot2) and gives them a ticket; a trigger in front of the door counts the tickets and, with all of them there,
// names the player ng0_pass / potpass, the one name the door lets through. The room's entrance names the player `clear` /
// `s3c4` and takes the tickets away. So the player's name, read after every tick, says what was picked up and when it is
// gone again. The names are Core.playerName(); a test plays random orders against the door itself (collectibles.test.ts).
//
// bhop_cooksassistant runs a script instead (crates/core/src/game/vscript.rs) and never renames the player. The core
// doesn't hand out the script's list, so its four ingredients are counted where the core touches triggers: the player's
// box at PlayerState.touchPosition against the ingredients' own boxes, which is the test the core makes.
//
// The count is part of the simulation's state, so it goes where that goes: Core tells its follower about every tick, reset
// and saved or loaded state, and a checkpoint load (practice, Segmented) or a replay seek brings its own count back.
// DOM-free: the HUD element is hud/items.ts.

import type { Core, CoreFollower, PlayerState } from "./core";
import { EVENT_TELEPORTED } from "./core";
import { EVENT_RESPAWNED } from "./timer";

/** What a map's items are: the HUD's small drawing beside the count, and the word a screen reader gets. */
export type ItemKind = "light" | "coin" | "bottle" | "key" | "ingredient";

type Box = readonly [minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number];

export interface CollectMap {
  kind: ItemKind;
  /** Worldspawn values that pin the build, as in the core's own tables: another version of the map shows nothing. */
  world: Readonly<Record<string, string>>;
  /** The prefab: the names its items give, the name the entrance gives, the name of someone who has them all. */
  names?: { items: readonly string[]; start: string; pass: string };
  /** The script: the ingredients' boxes and the boxes that empty the list. */
  boxes?: { items: readonly Box[]; clear: readonly Box[] };
}

const ng = (...n: number[]) => n.map((i) => `ng${i}`);

export const COLLECT_MAPS: Readonly<Record<string, CollectMap>> = {
  bhop_enlightened: {
    kind: "light",
    world: { world_mins: "-12032 -15584 -15776", world_maxs: "13504 15248 512", mapversion: "344" },
    names: { items: ng(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11), start: "clear", pass: "ng0_pass" },
  },
  bhop_lego3: {
    kind: "coin",
    world: { world_mins: "-13216 -4576 -3680", world_maxs: "11136 12288 1856", mapversion: "4978" },
    names: { items: ng(1, 2, 4), start: "clear", pass: "ng0_pass" },
  },
  bhop_wonderland: {
    kind: "key",
    world: { world_mins: "-11616 -16184 -13814", world_maxs: "12588 15864 2454", mapversion: "136" },
    names: { items: ng(1, 2, 3), start: "clear", pass: "ng0_pass" },
  },
  bhop_synthetic_fix: {
    kind: "bottle",
    world: { world_mins: "-15884 -16291 -14628", world_maxs: "15856 16291 13654", mapversion: "50" },
    names: { items: ["pot1", "pot2", "pot3"], start: "s3c4", pass: "potpass" },
  },
  bhop_cooksassistant: {
    kind: "ingredient",
    world: { world_mins: "0 0 0", world_maxs: "8192 8704 576", mapversion: "1085" },
    boxes: {
      items: [
        [6016, 6292, 12, 6148, 6380, 76],
        [7382, 4580, 128, 7700, 4908, 192],
        [1168, 6004, 164, 1768, 6788, 228],
        [1864, 6724, 568, 1984, 6824, 632],
      ],
      clear: [
        [5440, 832, 120, 5568, 960, 238],
        [5440, 832, 130, 5568, 960, 194],
      ],
    },
  },
};

/** What the HUD shows of it: `have` of `of`. */
export interface ItemCount {
  kind: ItemKind;
  have: number;
  of: number;
}

/** Not in the room yet (nothing to show), collecting, or named as someone who has them all. */
const AWAY = 0, OPEN = 1, PASSED = 2;
/** How long a full count stays after the door is behind you, in ticks (1.5 s at 100 tick). */
const LEAVE_TICKS = 150;

interface CollectState {
  /** Items held, a bit each. */
  held: number;
  phase: number;
  /** Ticks until a passed door's count goes, -1 while it stays. */
  leaving: number;
  /** The player's name as last read. */
  name: string;
}

/** CS:S player box half width and heights (the core's hulls). */
const HALF = 16, STANDING = 62, CROUCHED = 45;

export class Collecting implements CoreFollower {
  /** Goes up with every item picked up in play, never with a load: what the HUD animates. */
  picks = 0;
  private s: CollectState;
  private readonly saves = new Map<number, CollectState>();

  constructor(
    private readonly core: Core,
    readonly map: CollectMap,
  ) {
    this.s = this.fresh();
  }

  get of(): number {
    return (this.map.names?.items ?? this.map.boxes!.items).length;
  }

  get have(): number {
    let n = 0;
    for (let b = this.s.held; b; b &= b - 1) n++;
    return n;
  }

  /** What to show now, or null: outside the room, or past its door. */
  count(): ItemCount | null {
    return this.s.phase === AWAY ? null : { kind: this.map.kind, have: this.have, of: this.of };
  }

  /** A script's list is the whole map's, from the start; a room's count starts at its entrance. */
  private fresh(): CollectState {
    return { held: 0, phase: this.map.boxes ? OPEN : AWAY, leaving: -1, name: "" };
  }

  stepped(events: number): void {
    if (events & EVENT_RESPAWNED) this.s = this.fresh();
    if (this.map.boxes) return this.touched(this.core.state());
    const s = this.s;
    const name = this.core.playerName();
    const renamed = name !== s.name;
    if (renamed) this.named((s.name = name));
    if (s.phase !== PASSED) return;
    if (s.leaving < 0) {
      if (events & EVENT_TELEPORTED || (renamed && name !== this.map.names!.pass)) s.leaving = LEAVE_TICKS;
    } else if (--s.leaving <= 0) (s.phase = AWAY), (s.held = 0), (s.leaving = -1);
  }

  private named(name: string): void {
    const s = this.s;
    const { items, start, pass } = this.map.names!;
    const i = items.indexOf(name);
    if (i >= 0) {
      this.pick(i);
      s.phase = OPEN;
    } else if (name === start) (s.held = 0), (s.phase = OPEN);
    else if (name === pass) {
      const all = (1 << items.length) - 1;
      if (s.held !== all) this.picks++;
      s.held = all;
      s.phase = PASSED;
    } else return; // (the map's other names: a stage's fail teleport, "ng0" at the door with some missing)
    s.leaving = -1;
  }

  private touched(p: PlayerState): void {
    const at = p.touchPosition;
    if (!at) return;
    const top = p.touchCrouched ? CROUCHED : STANDING;
    const hit = (b: Box) => at[0] + HALF >= b[0] && at[0] - HALF <= b[3] && at[1] + HALF >= b[1] && at[1] - HALF <= b[4] && at[2] + top >= b[2] && at[2] <= b[5];
    const { items, clear } = this.map.boxes!;
    if (clear.some(hit)) this.s.held = 0;
    items.forEach((b, i) => hit(b) && this.pick(i));
  }

  private pick(i: number): void {
    if (this.s.held & (1 << i)) return;
    this.s.held |= 1 << i;
    this.picks++;
  }

  cleared(): void {
    this.s = this.fresh();
  }

  saved(handle: number): void {
    this.saves.set(handle, { ...this.s });
  }

  loaded(handle: number): void {
    const s = this.saves.get(handle);
    this.s = s ? { ...s } : this.fresh();
  }

  freed(handle: number): void {
    this.saves.delete(handle);
  }
}

/** The map's items as `core` (with the map loaded) plays it, or null: no items here, or another build of the map. */
export function collectingOn(core: Core, map: string): Collecting | null {
  const m = COLLECT_MAPS[map];
  if (!m) return null;
  const world = new Map(core.entityPairs().find((e) => e.some(([k, v]) => k === "classname" && v === "worldspawn")) ?? []);
  return Object.entries(m.world).every(([k, v]) => world.get(k) === v) ? new Collecting(core, m) : null;
}
