import { describe, expect, test } from "bun:test";
import { medalTimesOf, NativeMapMedals, verdictMedal, type MapMedalsMessage } from "./map-medals";

const EAZY = { name: "bhop_eazy", medals: [36_500, 41_250, 50_630, 75_000] };
const TIMES = [75_000, 50_630, 41_250, 36_500];
const at = (map: string, style = "autohop", track = 0) => ({ map, style, track, generation: 1 });
const settled = () => new Promise((resolve) => setTimeout(resolve, 1));

function fixture(maps: Record<string, unknown> = { "bhop_eazy/autohop": EAZY }) {
  const sent: MapMedalsMessage[] = [];
  const best = new Map<string, { time: number; medal?: string }>();
  const medals = new NativeMapMedals({
    map: async (map, style) => maps[`${map}/${style}`],
    best: (map, style) => best.get(`${map}/${style}`) ?? null,
    send: (message) => sent.push(message),
  });
  return { medals, sent, best };
}

describe("a map's medals", () => {
  test("times go Bronze first; a young board has no Diamond", () => {
    expect(medalTimesOf(EAZY)).toEqual(TIMES);
    expect(medalTimesOf({ medals: [null, 3, 4, 5] })).toEqual([5, 4, 3, null]);
    for (const medals of [undefined, null, [], [1, 2, 3], [1, 2, null, 4], [1, 2, "3", 4]])
      expect(medalTimesOf({ medals })).toBeNull();
  });

  test("yours is what your best is good for, or what the server says you keep", async () => {
    const f = fixture();
    f.best.set("bhop_eazy/autohop", { time: 50.2 });
    f.medals.update(at("bhop_eazy"));
    await settled();
    expect(f.sent).toEqual([{ type: "mapMedals", map: "bhop_eazy", style: "autohop", times: TIMES, mine: "silver" }]);
    f.best.set("bhop_eazy/autohop", { time: 50.2, medal: "gold" });
    f.medals.refresh();
    f.medals.refresh();
    expect(f.sent).toHaveLength(2);
    expect(f.sent[1].mine).toBe("gold");
  });

  test("none on a bonus, in Segmented, Slow-Mo and TAS, or where the list has none", async () => {
    const f = fixture({
      "bhop_eazy/autohop": EAZY,
      "bhop_eazy/slowmo": EAZY,
      "bhop_new/autohop": { name: "bhop_new" },
    });
    for (const board of [at("bhop_eazy", "autohop", 1), at("bhop_eazy", "slowmo"), at("bhop_new"), null]) {
      f.medals.update(board);
      await settled();
    }
    expect(f.sent).toEqual([]);
  });

  test("a map that was left before its list came isn't told", async () => {
    const f = fixture();
    f.medals.update(at("bhop_eazy"));
    f.medals.update(at("bhop_new"));
    await settled();
    expect(f.sent).toEqual([]);
  });

  test("the verdict's times count from then on, and an earned medal stays", async () => {
    const f = fixture();
    f.medals.update(at("bhop_eazy"));
    await settled();
    const medal = verdictMedal({
      medal: { times: { diamond: null, gold: 40_000, silver: 45_000, bronze: 60_000 }, before: null, now: "gold" },
    });
    expect(medal).toEqual({ gold: 40_000, silver: 45_000, bronze: 60_000, before: null, now: "gold" });
    f.medals.verdict(at("bhop_other"), medal);
    expect(f.sent).toHaveLength(1);
    f.medals.verdict(at("bhop_eazy"), medal);
    expect(f.sent.at(-1)).toMatchObject({ times: [60_000, 45_000, 40_000, null], mine: "gold" });
  });
});

test("a verdict without a readable medal has none", () => {
  for (const result of [null, {}, { medal: null }, { medal: { times: null } }, { medal: { times: { gold: 1 } } }])
    expect(verdictMedal(result)).toBeNull();
});
