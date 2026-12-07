import { describe, expect, test } from "bun:test";
import { NO_STAGES } from "../../web/src/stages";
import { NativeStages, parseHostStages, type StageRequest, type StageView } from "./stages-native";

const box = (track: number, index: number, x: number) => ({
  track,
  index,
  mins: [x, 0, 100] as [number, number, number],
  maxs: [x + 64, 64, 164] as [number, number, number],
});

function view(over: Partial<StageView> = {}): StageView {
  return {
    map: null,
    style: "autohop",
    track: 0,
    zones: [box(0, 5, 1000), box(0, 2, 0), box(1, 1, 500)],
    unavailable: null,
    timedRun: null,
    hold: { always: false, afterMin: 5 },
    restartKey: "R",
    ...over,
  };
}

function run(stages: NativeStages, arg: string, v: StageView) {
  const replies: string[] = [];
  const sent: StageRequest[] = [];
  const result = stages.go(
    arg,
    v,
    (t) => replies.push(t),
    (r) => sent.push(r),
  );
  return { result, replies, sent };
}

describe("native stages", () => {
  test("numbers the track's stage zones from 2 and teleports to the box's middle, feet above its floor", () => {
    const { sent, replies } = run(new NativeStages(), "3", view());
    expect(replies).toEqual([]);
    expect(sent).toEqual([
      {
        type: "practice",
        action: "stage",
        position: [1032, 32, 102],
        line: "Stage 3 of 3, practice. Press R for a real run",
      },
    ]);
  });

  test("!s 1 is a restart; no zones and bad numbers answer", () => {
    expect(run(new NativeStages(), "1", view()).result).toBe("restart");
    expect(run(new NativeStages(), "2", view({ zones: [] })).replies).toEqual([NO_STAGES]);
    expect(run(new NativeStages(), "9", view()).replies).toEqual(["This map has stages 1 to 3"]);
    expect(run(new NativeStages(), "2", view({ unavailable: "Not in a gauntlet" })).replies).toEqual([
      "Not in a gauntlet",
    ]);
  });

  test("a long timed run asks once, the same stage again within the window goes", () => {
    let now = 1000;
    const stages = new NativeStages(() => now);
    const long = view({ timedRun: { seconds: 400, run: 7 } });
    const first = run(stages, "2", long);
    expect(first.sent).toEqual([]);
    expect(first.replies[0]).toContain("Type !s 2 again");
    now += 1000;
    expect(run(stages, "2", long).sent).toHaveLength(1);
    expect(run(stages, "2", view({ timedRun: { seconds: 60, run: 7 } })).sent).toHaveLength(1);
  });

  test("!stages lists the bonus track's own stages", () => {
    expect(new NativeStages().list(view({ track: 1 }))).toBe("Stages: 1 start, 2. !s <n> takes you to one as practice");
  });

  test("the host list keeps only well-formed boxes", () => {
    expect(parseHostStages([box(0, 1, 0), { track: 0, index: 1, mins: [0, 0], maxs: [1, 1, 1] }, null])).toEqual([
      box(0, 1, 0),
    ]);
    expect(parseHostStages("x")).toEqual([]);
  });
});
