import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { Profile, Submission } from "../../web/src/api";
import { noteStanding } from "../../web/src/overall";
import { levelInfo, xpForLevel } from "../../web/src/progression";
import { RANK_GROUPS } from "../../web/src/ranking";
import { mockHostBridge, type HostBridge } from "./host-bridge-fixture";
import { NativeRunEarned, wrapLines, type EarnedMessage } from "./run-earned";

type Of<T extends EarnedMessage["type"]> = Extract<EarnedMessage, { type: T }>;
const [best, second] = RANK_GROUPS;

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
  return { earned, sent, equipped, pass, last };
}

let host: HostBridge;
beforeEach(() => {
  host = mockHostBridge();
});
afterEach(() => host.restore());

describe("a verified run's rows", () => {
  test("the numbers, the level, the achievement and the item it gave", async () => {
    const after = xpForLevel(3) + 10;
    const f = fixture(null);
    void f.earned.verified(
      4,
      verdict({ xp: 60, points: 120.4, level: levelOf(after), achievements: ["first_finish"] }),
    );
    const message = f.last("runEarned")!;
    expect(message).toMatchObject({ generation: 4, xp: 60, points: 120 });
    expect(message.beats.map((beat) => beat.kind)).toEqual(["level", "achievement", "item"]);
    const [level, achievement, item] = message.beats;
    expect(level).toMatchObject({ name: "Level up", from: 2, to: 3 });
    expect(achievement).toMatchObject({ name: "First Hop", badges: ["#c98a50"] });
    expect(achievement.lines[0]).toBe("Finish a run on any map");
    expect(item).toMatchObject({ code: "KeyE", key: "E", side: "Equip" });
    expect(new Set(message.beats.map((beat) => beat.id)).size).toBe(3);
  });

  test("the overall place and a new title follow, with the way between them", async () => {
    noteStanding(profile(400, second.minPoints + 5, second.id));
    const f = fixture(profile(1, best.minPoints + 500, best.id));
    void f.earned.verified(1, verdict({ xp: 10 }));
    expect(f.last("runStanding")).toBeUndefined();
    await f.pass(500);
    const [overall, title] = f.last("runStanding")!.beats;
    expect(overall).toMatchObject({ kind: "overall", from: 400, to: 1, lines: ["Up 399 places overall"] });
    expect(overall.way).toMatchObject({ now: 1, from: second.name, to: best.name });
    expect(title).toMatchObject({ kind: "title", name: best.name, oldName: second.name, color: best.color });
  });

  test("an achievement the verdict missed joins the row that is still to come", async () => {
    noteStanding(profile(400, 1000, second.id));
    const f = fixture(profile(400, 1000, second.id, ["first_finish", "time_bhop_eazy_30"]));
    void f.earned.verified(1, verdict({ xp: 10, achievements: ["first_finish"] }));
    const row = f.last("runEarned")!.beats.find((beat) => beat.kind === "achievement")!;
    await f.pass(500);
    const { merge } = f.last("runStanding")!;
    expect(merge).toMatchObject({ replaces: row.id, joined: { name: "2 achievements" }, own: { name: "Eazy Money" } });
  });

  test("a run is told once", () => {
    const f = fixture(null);
    const result = verdict({ xp: 10 });
    void f.earned.verified(1, result);
    void f.earned.verified(1, result);
    expect(f.sent.filter((m) => m.type === "runEarned")).toHaveLength(1);
  });

  test("a key you use for something else is left alone", () => {
    const f = fixture(null, { use: ["KeyE"], inspect: ["KeyE"] });
    void f.earned.verified(1, verdict({ xp: 10, achievements: ["first_finish"] }));
    expect(f.last("runEarned")!.beats.at(-1)!.code).toBe("KeyJ");
  });
});

describe("what a restart took away", () => {
  test("comes on one card, once the standing is in", async () => {
    const f = fixture(null);
    void f.earned.verified(1, verdict({ xp: 10, achievements: ["first_finish"] }));
    const ids = f.last("runEarned")!.beats.map((beat) => beat.id);
    f.earned.onLeft({ generation: 1, ids });
    expect(f.last("runLater")).toBeUndefined();
    await f.pass(500);
    const card = f.last("runLater")!;
    expect(card.title).toMatch(/^New .+: /);
    expect(card.text).toContain("First Hop");
    f.earned.onTold();
    f.earned.onLeft({ generation: 1, ids });
    expect(f.sent.filter((m) => m.type === "runLater")).toHaveLength(1);
  });

  test("a level alone isn't worth one", async () => {
    const f = fixture(null);
    const xp = xpForLevel(5) + 10;
    void f.earned.verified(1, verdict({ xp: 40, level: levelOf(xp) }));
    const rows = f.last("runEarned")!.beats.filter((beat) => beat.kind === "level");
    expect(rows).toHaveLength(1);
    f.earned.onLeft({ generation: 1, ids: rows.map((beat) => beat.id) });
    await f.pass(500);
    expect(f.last("runLater")).toBeUndefined();
  });
});

test("the item's key puts it on and says how that went", async () => {
  const f = fixture(null);
  void f.earned.verified(6, verdict({ xp: 10, achievements: ["first_finish"] }));
  const item = f.last("runEarned")!.beats.at(-1)!;
  await f.earned.onEquip(item.id);
  expect(f.equipped).toHaveLength(1);
  expect(f.last("runWorn")).toEqual({ type: "runWorn", generation: 6, id: item.id, ok: true });
  await f.earned.onEquip(9999);
  expect(f.equipped).toHaveLength(1);
});

test("long lines wrap on words and end in an ellipsis", () => {
  expect(wrapLines("one two three", 7, 2)).toEqual(["one two", "three"]);
  expect(wrapLines("one two three four", 7, 1)).toEqual(["one tw…"]);
  expect(wrapLines("“".repeat(200), 57, 1)[0]).toEndWith("“");
});
