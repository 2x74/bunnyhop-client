// How each knife rests in the hand, for knife_play.hpp: its resting arm and wrist, the size of its sway, the habits it
// has, and how a glove's fingers are curled round it. Read off the website's own hold (viewmodel/knives/hold.ts).
import type { VmRig } from "../../web/src/viewmodel/rig";
import type { KnifeHold } from "../../web/src/viewmodel/knives/hold";
import type { HoldSpec, KnifeDef, KnifeState } from "../../web/src/viewmodel/knives/types";
import { DEFAULT_HABITS } from "../../web/src/viewmodel/habits";

type Vec3 = [number, number, number];
const FINGERS = ["index", "middle", "ring", "pinky"] as const;
/** knives/bayonet.ts idleSway: the wrist's pitch peaks here (s), and its yaw's share and phase. */
const SWAY_PEAK_SECONDS = Math.PI / 2 / 1.3;
const SWAY_YAW_SHARE = 0.6;
const SWAY_YAW_PHASE = 0.8;

/** The hold with nothing of its own added: no resting offset, no sway, no habit. */
export function heldStill(hold: KnifeHold, W: Float32Array): void {
  hold.devPose = (s: KnifeState) => {
    s.arm.o.fill(0);
    s.arm.a.fill(0);
    s.wrist.fill(0);
    s.offset.fill(0);
    s.local = null;
  };
  hold.apply(W, "idle", 0, "procedural");
  hold.devPose = null;
}

/** `scratch`: a pose to work in. */
export function knifeRest(def: KnifeDef, hold: KnifeHold, rig: VmRig, scratch: Float32Array) {
  const at = (time: number) => {
    Object.assign(hold.state, { time, rest: 0, play: 0, drawW: 0 });
    hold.apply(scratch, "idle", 0, "procedural");
    return { arm: structuredClone(hold.state.arm), wrist: [...hold.state.wrist] as Vec3 };
  };
  const still = at(0);
  const sway = at(SWAY_PEAK_SECONDS).wrist[0] - still.wrist[0];
  hold.state.time = 0;
  still.wrist[1] -= sway * SWAY_YAW_SHARE * Math.sin(SWAY_YAW_PHASE);
  return {
    armOffset: still.arm.o,
    armTurn: still.arm.a,
    wrist: still.wrist,
    sway,
    habits: def.habits ?? DEFAULT_HABITS,
    ownDraw: !!def.ownDraw,
    joints: (def.joints ?? []).map((name) => rig.bone(name)),
  };
}

export function knifeGrip(hold: KnifeHold) {
  // The solved curls are private to the hold; nothing else has them.
  const { spec, curls, thumb } = (hold as unknown as { loose: { spec: HoldSpec; curls: Vec3[]; thumb: Vec3 } }).loose;
  return {
    curls,
    spread: FINGERS.map((finger) => spec[finger].spread ?? 0),
    thumb,
    thumbSpread: spec.thumb.spread ?? 0,
    thumbOppose: spec.thumb.oppose ?? 0,
  };
}
