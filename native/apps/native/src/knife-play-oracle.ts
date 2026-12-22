// The website's own Viewmodel holding every knife still: the sway, each habit, the Bunnyfly's fan and thumb, a habit
// and a draw that a swing cuts short, and reduced motion. knife_play_tests.cpp runs the C++ port over the same frames
// and compares the clocks on every one and the whole hand on the ones listed.
import { writeFile } from "node:fs/promises";

// Before anything asks: the system's reduced-motion setting, which one of the runs turns on.
const reducedMotion = { matches: false };
Object.assign(globalThis, { matchMedia: () => reducedMotion });

const { Viewmodel } = await import("../../web/src/viewmodel/viewmodel");
const { VmProcedural, baseAction } = await import("../../web/src/viewmodel/procedural");
const { KnifeHold } = await import("../../web/src/viewmodel/knives/hold");
const { KNIVES } = await import("../../web/src/viewmodel/knives/index");
const { clampFingers } = await import("../../web/src/viewmodel/fingers");
const { vmRig } = await import("../../web/src/viewmodel/rig");
const { DEFAULT_LOADOUT, GLOVE_STYLE, GLOVE_STYLE_IDS } = await import("../../web/src/loadout");
const { heldStill, knifeGrip, knifeRest } = await import("./export-knife-rests");
const { knifeRigData } = await import("./knife-rig-data");

type Action = Parameters<InstanceType<typeof KnifeHold>["apply"]>[1];
type Knife = (typeof KNIVES)[number];
/** The parts of the Viewmodel the test follows. */
interface Shown {
  W: Float32Array;
  now: number;
  action: Action;
  actionT: number;
  inspects: { active: boolean };
  restT: number;
  restW: number;
  drawT: number;
  drawW: number;
  knifeHold: InstanceType<typeof KnifeHold>;
}

const STILL = {
  velocity: [0, 0, 0] as [number, number, number],
  grounded: true,
  viewOffsetZ: 64,
  sidemove: 0,
  yaw: 0,
  pitch: 0,
  landed: 0,
};
const NOTHING_HELD = { primary: false, secondary: false };
const FRAME_SECONDS = [1 / 30, 1 / 50, 1 / 24];
/** Seconds between the poses compared while a habit plays, and otherwise. */
const HABIT_POSE_EVERY = 0.16;
const POSE_EVERY = 1.7;
/** At rest: when the first habit of every knife starts, and how long the longest runs. */
const HABIT_AT = [4.5, 12.5, 14];
const HABIT_SECONDS = 2;

const rig = vmRig();
const gloveOf = (style: string) => Object.keys(GLOVE_STYLE).find((id) => GLOVE_STYLE[id].style === style);

function run(knife: Knife, glove: string, swings: readonly number[], seconds: number) {
  const view = new Viewmodel({ follow: false, silent: true });
  view.setLoadout({ ...DEFAULT_LOADOUT, glove: gloveOf(glove) ?? DEFAULT_LOADOUT.glove });
  view.setKnife(knife);
  view.draw();
  const shown = view as unknown as Shown;
  const hold = new KnifeHold(knife, rig, glove as (typeof GLOVE_STYLE_IDS)[number]);
  const base = new VmProcedural(rig);
  const still = new Float32Array(rig.names.length * 12);
  base.pose("idle", 0, still);
  heldStill(hold, still);
  hold.solve(still);
  clampFingers(still, rig);
  // The bundle is built without reduced motion; the client scales it down.
  const { matches } = reducedMotion;
  reducedMotion.matches = false;
  const rest = knifeRest(knife, hold, rig, new Float32Array(still.length));
  reducedMotion.matches = matches;
  const frames = [];
  const pending = [...swings];
  let nextPose = 0;
  for (let f = 0, t = 0; t < seconds; f++) {
    const dt = FRAME_SECONDS[f % FRAME_SECONDS.length];
    const before = shown.action;
    const drawnFor = shown.actionT;
    const swing = pending.length > 0 && t >= pending[0];
    if (swing) {
      pending.shift();
      view.simAttack(f % 2 ? 1 : 2);
    }
    view.update(dt, STILL, NOTHING_HELD);
    // The hand's idle turns the wrist after the knife's moving parts were placed, so on the website they trail the
    // handle by a degree or so. The client keeps them on it: put them there before comparing.
    shown.knifeHold.state.local = null;
    shown.knifeHold.solve(shown.W);
    t += dt;
    const sinceSwing = swings.some((at) => t >= at && t < at + 0.3);
    const habit = HABIT_AT.some((at) => shown.restT > at && shown.restT < at + HABIT_SECONDS);
    const compare = shown.action !== "draw" && (t >= nextPose || sinceSwing);
    if (compare) nextPose = t + (habit ? HABIT_POSE_EVERY : POSE_EVERY);
    if (habit) nextPose = Math.min(nextPose, t + HABIT_POSE_EVERY);
    const swinging = shown.action !== "idle" && shown.action !== "draw";
    const under = new Float32Array(still.length);
    if (compare && swinging) {
      Object.assign(hold.state, { time: shown.now, rest: 0, play: 0, drawW: 0 });
      base.pose(baseAction(shown.action, knife), shown.actionT, under);
      hold.apply(under, shown.action, shown.actionT, "procedural");
      hold.solve(under);
      clampFingers(under, rig);
    }
    frames.push({
      dt,
      // How long the draw had run when this frame left it (before the frame's own step, or after it at its end).
      leftDraw: before === "draw" && shown.action !== "draw" ? (swing ? drawnFor : drawnFor + dt) : -1,
      swing,
      action: shown.action,
      resting: shown.action === "idle" && !shown.inspects.active,
      now: shown.now,
      clock: [shown.restT, shown.restW, shown.drawT, shown.drawW],
      ...(compare ? { pose: Array.from(shown.W) } : {}),
      ...(compare && swinging ? { base: Array.from(under) } : {}),
    });
  }
  return {
    knife: knife.id,
    glove,
    reduced: reducedMotion.matches,
    rest,
    grip: knifeGrip(hold),
    held: Array.from(still),
    frames,
  };
}

// Every knife through both of its habits, in a different glove each, with a swing into the second.
const DRAW_SECONDS = 1;
const runs = KNIVES.map((knife, k) =>
  run(knife, GLOVE_STYLE_IDS[k % GLOVE_STYLE_IDS.length], [DRAW_SECONDS + 14.4], DRAW_SECONDS + 15.2),
);
const bunnyfly = KNIVES.find((knife) => knife.id === "bunnyfly")!;
// Its draw cut short at once, and part way.
runs.push(run(bunnyfly, "knit", [0.15], 0.6), run(bunnyfly, "moto", [0.42], 0.9));
reducedMotion.matches = true;
runs.push(
  run(bunnyfly, "knit", [0.3], 7),
  run(
    KNIVES.find((knife) => knife.id === "snips")!,
    "knit",
    [6],
    6.6,
  ),
);

await writeFile(process.argv[2] ?? "knife-play-oracle.json", JSON.stringify({ rig: knifeRigData(), runs }));
