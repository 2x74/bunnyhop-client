import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { Profile, Submission } from "../../web/src/api";
import { noteStanding } from "../../web/src/overall";
import { levelInfo, xpForLevel } from "../../web/src/progression";
import { RANK_GROUPS } from "../../web/src/ranking";
import { mockHostBridge, type HostBridge } from "./host-bridge-fixture";
import { clipUtf8 } from "./host-text";
import { NativeRunEarned, type EarnedMessage } from "./run-earned";
import type { PopRow } from "./run-pops";

type Of<T extends EarnedMessage["type"]> = Extract<EarnedMessage, { type: T }>;
const [best, second] = RANK_GROUPS;
const STANDING_READ = 500;
const STANDING_WAIT = 2200;

function profile(rank: number, points: number, group: string, achievements: string[] = []): Profile {
  return {
    mine: true,
    player: { id: "me" },
    rank: { rank, ranked: 5000, points, group: { id: group } },
    achievements: achievements.map((id) => ({ id, unlockedAt: new Date().toISOString() })),
    achievementShares: null,
  } as unknown as Profile;
}
const levelOf = (xp: number) => ({ ...levelInfo(xp), xp }) as unknown as Submission["level"];
const verdict = (more: Partial<Submission> = {}): Submission => ({ id: `run-${++runs}`, status: "verified", ...more });
let runs = 0;

function fixture(after: Profile | null, binds: Record<string, string[]> = { use: ["KeyE"] }) {
  const sent: EarnedMessage[] = [];
  const equipped: string[] = [];
  const waits: { ms: number; done: () => void }[] = [];
  const earned = new NativeRunEarned({
    send: (message) => sent.push(message),
    profile: async () => after,
    forget: () => {},
    account: () => "me",
    binds: () => ({ binds }),
    keyLabel: (code) => code.replace("Key", ""),
    equip: async (item) => {
      equipped.push(item.id);
      return item.id !== "refused";
    },
    sleep: (ms) => new Promise((done) => waits.push({ ms, done })),
  });
  /** Lets the wait of `ms` end and what follows it run. */
  const pass = async (ms: number) => {
    waits.filter((wait) => wait.ms === ms).forEach((wait) => wait.done());
    await new Promise((resolve) => setTimeout(resolve, 5));
  };
  const last = <T extends EarnedMessage["type"]>(type: T) =>
    [...sent].reverse().find((m): m is Of<T> => m.type === type);
  const pops = (): PopRow[] => last("runPops")?.pops ?? [];
  return { earned, sent, equipped, pass, last, pops };
}

let host: HostBridge;
beforeEach(() => {
  host = mockHostBridge();
});
afterEach(() => host.restore());

describe("a verified run", () => {
  test("its points and XP at once, the rest as popups once the standing is in", async () => {
    const f = fixture(null);
    const level = levelOf(xpForLevel(3) + 10);
    void f.earned.verified(4, verdict({ xp: 60, points: 120.4, level, achievements: ["first_finish"] }));
    expect(f.last("runEarned")).toEqual({ type: "runEarned", generation: 4, xp: 60, points: 120 });
    expect(f.pops()).toEqual([]);
    await f.pass(STANDING_READ);
    const [levelUp, achievement, item] = f.pops();
    expect(f.pops()).toHaveLength(3);
    expect(levelUp).toMatchObject({ kind: "level", name: "Level 3", number: "3" });
    expect(achievement).toMatchObject({ name: "First Hop", sub: "Finish a run on any map", color: "#c98a50" });
    expect(item).toMatchObject({ kind: "item", code: "KeyE" });
    expect(item.sub).toEndWith(", E to equip");
    expect(new Set(f.pops().map((pop) => pop.id)).size).toBe(3);
  });

  test("a new title and the way up are one popup", async () => {
    noteStanding(profile(400, second.minPoints + 5, second.id));
    const f = fixture(profile(1, best.minPoints + 500, best.id));
    void f.earned.verified(1, verdict({ xp: 10 }));
    await f.pass(STANDING_READ);
    expect(f.pops()).toMatchObject([{ kind: "rank", name: best.name, sub: "New rank, #1", color: best.color }]);
  });

  test("places without a title say how far up", async () => {
    noteStanding(profile(1400, 1000, second.id));
    const f = fixture(profile(1200, 1010, second.id));
    void f.earned.verified(1, verdict({ xp: 10 }));
    await f.pass(STANDING_READ);
    expect(f.pops()).toMatchObject([{ kind: "rank", name: "#1,200 overall", sub: "Up 200 places" }]);
  });

  test("an achievement the verdict missed joins the other", async () => {
    noteStanding(profile(400, 1000, second.id));
    const f = fixture(profile(400, 1000, second.id, ["first_finish", "time_bhop_eazy_30"]));
    void f.earned.verified(1, verdict({ xp: 10, achievements: ["first_finish"] }));
    await f.pass(STANDING_READ);
    const [achievements] = f.pops().filter((pop) => pop.kind === "achievement");
    expect(achievements).toMatchObject({ name: "2 achievements", sub: "First Hop, Eazy Money" });
  });

  test("a profile that never comes holds nothing back", async () => {
    const f = fixture(null);
    void f.earned.verified(1, verdict({ xp: 10, achievements: ["first_finish"] }));
    await f.pass(STANDING_WAIT);
    expect(f.pops()).not.toEqual([]);
  });

  test("is told once", () => {
    const f = fixture(null);
    const result = verdict({ xp: 10 });
    void f.earned.verified(1, result);
    void f.earned.verified(1, result);
    expect(f.sent.filter((m) => m.type === "runEarned")).toHaveLength(1);
  });
});

describe("popups", () => {
  const twoRuns = async () => {
    const f = fixture(null);
    void f.earned.verified(1, verdict({ xp: 10, achievements: ["first_finish"] }));
    await f.pass(STANDING_READ);
    return f;
  };

  test("the ones that weren't read come again and join the next run's", async () => {
    const f = await twoRuns();
    const [achievement, item] = f.pops();
    f.earned.onPop(achievement.id, true);
    f.earned.onPop(achievement.id, false);
    expect(f.pops().map((pop) => pop.kind)).toEqual(["achievement", "item"]);
    f.earned.onPop(f.pops()[0].id, true);
    void f.earned.verified(2, verdict({ xp: 10, achievements: ["time_bhop_eazy_30"] }));
    // Nothing while the new run's standing is still on its way.
    expect(f.pops()).toEqual([]);
    await f.pass(STANDING_READ);
    expect(f.pops().map((pop) => pop.name)).toContain("Eazy Money");
    expect(f.pops().filter((pop) => pop.kind === "item")).toHaveLength(1);
    expect(item.name).toBeTruthy();
  });

  test("one the game showed from an older list isn't told twice", async () => {
    const f = await twoRuns();
    const [older] = f.pops();
    void f.earned.verified(2, verdict({ xp: 10 }));
    await f.pass(STANDING_READ);
    expect(f.pops()[0]).toMatchObject({ name: older.name });
    f.earned.onPop(older.id, true);
    expect(f.pops().map((pop) => pop.kind)).toEqual(["item"]);
  });

  test("the item's key is one the game doesn't use, off the result too", async () => {
    const f = await twoRuns();
    const item = f.pops().at(-1)!;
    expect(item).toMatchObject({ code: "KeyE", idleCode: "KeyJ" });
    expect(item.idleSub).toEndWith(", J to equip");
    const inspecting = fixture(null, { use: ["KeyE"], inspect: ["KeyE"] });
    void inspecting.earned.verified(1, verdict({ xp: 10, achievements: ["first_finish"] }));
    await inspecting.pass(STANDING_READ);
    expect(inspecting.pops().at(-1)).toMatchObject({ code: "KeyJ", idleCode: "KeyJ" });
  });

  test("the item's key puts it on and says how that went", async () => {
    const f = await twoRuns();
    const item = f.pops().at(-1)!;
    f.earned.onPop(item.id, true);
    await f.earned.onEquip(item.id);
    expect(f.equipped).toHaveLength(1);
    expect(f.last("runWorn")).toEqual({ type: "runWorn", id: item.id, ok: true });
    await f.earned.onEquip(9999);
    expect(f.equipped).toHaveLength(1);
  });
});

test("a long name is cut between characters", () => {
  expect(clipUtf8("Сова", 5)).toBe("Со");
  expect(clipUtf8("hop", 3)).toBe("hop");
});
