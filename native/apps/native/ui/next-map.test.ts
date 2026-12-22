import { describe, expect, test } from "bun:test";
import type { MapSummary } from "../../web/src/api";
import type { FinishKind } from "../../web/src/next-maps";
import { finishOf, NativeNextMap, type NextMapMessage } from "./next-map";

const alone: FinishKind = { practice: false, multiplayer: false, racing: false, gauntlet: false, queued: false };
const index = ["bhop_lol_meadow", "bhop_easyhop", "bhop_ambience"].map((name) => ({ name, tier: 1 }));
const online = new Map(
  index.map(({ name }) => [
    name,
    { name, tier: 1, ranked: true, runners: 40, wr: { time: 41.747 } } as unknown as MapSummary,
  ]),
);
const run = { generation: 3, map: "bhop_lol_meadow", style: "autohop", track: 0, time: 20 };

function fixture(kind: Partial<FinishKind> = {}, bound: string[] = [], read = async () => online) {
  const sent: NextMapMessage[] = [];
  const opened: string[] = [];
  const next = new NativeNextMap({
    send: (message) => sent.push(message),
    index: async () => index,
    online: read,
    kind: () => ({ ...alone, ...kind }),
    bound: (code) => bound.includes(code),
    open: (map) => opened.push(map),
    after: (_ms, go) => go(),
  });
  return { next, sent, opened };
}
const read = () => new Promise((resolve) => setTimeout(resolve, 1));

describe("the finish card's next map", () => {
  test("Enter opens the map the card names, once", async () => {
    const f = fixture();
    f.next.opened("autohop");
    await read();
    await f.next.finished(run);
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0]).toMatchObject({ generation: 3, map: "bhop_easyhop", tier: "T1" });
    expect(f.sent[0].detail).toBe("Next map, record 00:41.747");
    f.next.go();
    f.next.go();
    expect(f.opened).toEqual(["bhop_easyhop"]);
  });

  test("a finish before the list was read gets its next map when it is", async () => {
    const f = fixture();
    await f.next.finished(run);
    expect(f.sent.map((message) => message.map)).toEqual(["", "bhop_easyhop"]);
  });

  test.each(["practice", "multiplayer", "racing", "gauntlet", "queued"] as const)("nothing in %s", async (kind) => {
    const f = fixture({ [kind]: true });
    await f.next.finished(run);
    expect(f.sent).toEqual([]);
    f.next.go();
    expect(f.opened).toEqual([]);
  });

  test("Enter bound to something else keeps doing that: only Go again", async () => {
    const f = fixture({}, ["Enter"]);
    await f.next.finished(run);
    expect(f.sent.every((message) => message.map === "")).toBe(true);
  });

  test("offline without a list: only Go again", async () => {
    const f = fixture({}, [], async () => Promise.reject(new Error("offline")));
    await f.next.finished(run);
    expect(f.sent.map((message) => message.map)).toEqual([""]);
  });
});

test("only the game's finish event is a finish", () => {
  const event = { type: "finish", generation: 3, map: "bhop_eazy", style: "autohop", track: 0, timeMs: 16731 };
  expect(finishOf(event)).toEqual({ generation: 3, map: "bhop_eazy", style: "autohop", track: 0, time: 16.731 });
  expect(finishOf({ ...event, type: "reset" })).toBeNull();
  expect(finishOf({ ...event, type: "segmentedFinish" })).toBeNull();
  expect(finishOf(null)).toBeNull();
});
