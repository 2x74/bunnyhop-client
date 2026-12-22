// The knife viewmodel's rig as the client reads it (viewmodel_pose.hpp KnifeRig).
import { vmRig } from "../../web/src/viewmodel/rig";
import { KNIVES } from "../../web/src/viewmodel/knives/index";
import { Arm } from "../../web/src/viewmodel/inspects/kit";

/** What native needs to blend knife poses and move the hand (inspects/kit.ts Arm, inspects/runtime.ts blends). */
export function knifeRigData() {
  const vr = vmRig();
  const arm = new Arm(vr);
  const parts = [...new Set(KNIVES.flatMap((def) => def.joints ?? []))].map((name) => vr.bone(name));
  const knife = new Set(arm.knife);
  return {
    parent: Array.from(vr.parent),
    bind: Array.from(vr.bind),
    inv: Array.from(vr.inv),
    blend: [...arm.all.filter((i) => !knife.has(i)).sort((a, b) => a - b), ...arm.knife, ...parts],
    hand: arm.hand,
    helper: arm.helper,
    knife: [...arm.knife, ...parts],
    rightArm: [...vr.subtree(vr.bone("Root36")), ...arm.knife, ...parts],
    leftArm: vr.subtree(vr.bone("Root34")),
    parts,
    fingers: arm.fingers,
    handBone: arm.handBone,
    armBone: arm.armBone,
    knifeHandle: arm.kb,
    knifeParent: vr.bone("knife_Parent"),
  };
}
