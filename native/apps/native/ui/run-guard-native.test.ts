import { expect, test } from "bun:test";
import {
  againLine,
  AskAgain,
  endRunDialog,
  guardNeeded,
  NativeRunGuard,
  spectateAgainLine,
  typedPracticeTaints,
  type RunClock,
} from "./run-guard-native";

const FIVE_MIN = { always: false, afterMin: 5 };
const clock = (o: Partial<RunClock> = {}): RunClock => ({
  seconds: 0,
  run: 7,
  practicing: false,
  practiceOn: false,
  segmenting: false,
  flying: false,
  checkpoints: 0,
  ...o,
});

test("the rule is the website's guardNeeded on the host's clock", () => {
  expect(guardNeeded("menuLeave", { seconds: 299.99, practicing: false }, FIVE_MIN)).toBe(false);
  expect(guardNeeded("menuLeave", { seconds: 300, practicing: false }, FIVE_MIN)).toBe(true);
  // Practice attempts: an end still asks, a taint has nothing left to lose.
  expect(guardNeeded("menuLeave", { seconds: 400, practicing: true }, FIVE_MIN)).toBe(true);
  expect(guardNeeded("menuPractice", { seconds: 400, practicing: true }, FIVE_MIN)).toBe(false);
  // 0 = off; Hold to restart = any running clock; no clock = never.
  expect(guardNeeded("menuLeave", { seconds: 3600, practicing: false }, { always: false, afterMin: 0 })).toBe(false);
  expect(guardNeeded("menuLeave", { seconds: 1, practicing: false }, { always: true, afterMin: 0 })).toBe(true);
  expect(guardNeeded("menuLeave", { seconds: 0, practicing: false }, { always: true, afterMin: 5 })).toBe(false);
});

test("typed practice commands ask only when they would make the run practice", () => {
  const long = clock({ seconds: 1930 });
  expect(typedPracticeTaints("practice", long)).toBe(true);
  expect(typedPracticeTaints("practice", { ...long, practiceOn: true })).toBe(false);
  expect(typedPracticeTaints("noclip", long)).toBe(true);
  expect(typedPracticeTaints("noclip", { ...long, flying: true })).toBe(false);
  expect(typedPracticeTaints("cpTeleport", long)).toBe(false);
  expect(typedPracticeTaints("cpTeleport", { ...long, checkpoints: 2 })).toBe(true);
  expect(typedPracticeTaints("cpTeleport", { ...long, checkpoints: 2, segmenting: true })).toBe(false);
  expect(typedPracticeTaints("noclip", { ...long, practicing: true })).toBe(false);
});

test("type it again: same key, same run, inside ten seconds", () => {
  const again = new AskAgain();
  expect(again.confirm("noclip", 1, 0)).toBe(false);
  expect(again.confirm("noclip", 1, 9_999)).toBe(true);
  expect(again.confirm("noclip", 1, 20_000)).toBe(false);
  expect(again.confirm("noclip", 2, 20_001)).toBe(false);
  expect(again.confirm("tele", 2, 20_002)).toBe(false);
});

test("the lines and the dialog read like the website's", () => {
  expect(againLine(1930, "!noclip", "noclip")).toBe("Your run is 32:10.000 in. Type !noclip again to noclip");
  expect(againLine(301, null, "switch to Sideways")).toBe(
    "Your run is 05:01.000 in. Type it again to switch to Sideways",
  );
  expect(spectateAgainLine(301)).toBe("Your run is 05:01.000 in. Do that again to spectate");
  expect(endRunDialog(1930, "ends")).toEqual({
    title: "End your 32:10.000 run?",
    body: "This run is lost.",
    confirm: "End run",
  });
  expect(endRunDialog(1930, "taints").confirm).toBe("Practice");
});

test("the guard: typed commands, spectating and pause-menu rows", async () => {
  let now = 0;
  const asked: string[] = [];
  let answer = false;
  const guard = new NativeRunGuard({
    prefs: () => FIVE_MIN,
    confirm: async (d) => {
      asked.push(d.title);
      return answer;
    },
    now: () => now,
  });
  const replies: string[] = [];
  const reply = (t: string) => replies.push(t);

  // A short run: everything goes at once.
  guard.update(clock({ seconds: 60 }));
  expect(guard.typedPractice("noclip", reply)).toBe(true);
  let went = 0;
  await guard.menu("menuLeave", () => went++);
  expect(went).toBe(1);

  // A long run: !noclip twice, !practice off (toggle with practice on) never asks.
  guard.update(clock({ seconds: 1930 }));
  expect(guard.typedPractice("noclip", reply)).toBe(false);
  expect(replies.at(-1)).toBe("Your run is 32:10.000 in. Type !noclip again to noclip");
  now = 3_000;
  expect(guard.typedPractice("noclip", reply)).toBe(true);
  expect(guard.typedPractice("save", reply)).toBe(true);
  guard.update(clock({ seconds: 1930, practiceOn: true }));
  expect(guard.typedPractice("toggle", reply)).toBe(true);

  // Spectating: the same pick again.
  expect(guard.spectate(reply)).toBe(false);
  expect(guard.spectate(reply)).toBe(true);

  // Pause menu: one dialog; Cancel leaves the run alone.
  await guard.menu("menuLeave", () => went++);
  expect(asked).toEqual(["End your 32:10.000 run?"]);
  await guard.menu("menuPractice", () => went++);
  expect(asked.at(-1)).toBe("Make your 32:10.000 run practice?");
  asked.pop();
  expect(went).toBe(1);
  answer = true;
  await guard.menu("menuLeave", () => went++);
  expect(went).toBe(2);

  // The pause screen's own timer report, and leaving the map.
  guard.timer(10, true, false);
  await guard.menu("menuLeave", () => went++);
  expect(went).toBe(3);
  expect(asked.length).toBe(2);
  guard.timer(1930, true, true);
  expect(guard.needed("menuPractice")).toBe(false);
  guard.clear();
  expect(guard.needed("menuLeave")).toBe(false);
});
