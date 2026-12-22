// The website's sheet of points over the thumb (viewmodel/charms/anchors.ts measure) as its three thumb joints and the
// height it reaches, read back from a measured fit: the exporter writes it and the client fills it in (charm_fit.hpp).
import { concat, invert34 } from "../../web/src/player/bunny/rig";
import { vmRig } from "../../web/src/viewmodel/rig";
import type { KnifeDef } from "../../web/src/viewmodel/knives/types";
import { charmFit } from "../../web/src/viewmodel/charms/anchors";
import { tieOf } from "../../web/src/viewmodel/charms/places";
import type { GloveStyleId } from "../../web/src/loadout";

/** anchors.ts SHELF_UP, and how far over the guard its bar collider sits. */
const SHELF_UP = 1.2;
const GUARD_BAR_LIFT = 0.05;
const THUMB = ["Right_Thumb01", "Right_Thumb02", "Right_Thumb03"];

/** Whether the guard's knot is on the fingers' side of the knife (charms/knife.ts KnifeCharm.side). */
export const guardBesideHand = (knife: string) => Math.abs(tieOf(knife).guard.turn ?? 0) < 90;

export interface ThumbShelf {
  joints: number[][];
  top: number;
}

export function thumbShelf(knife: KnifeDef, glove: GloveStyleId): ThumbShelf | null {
  // Measured without a hilt: the bar collider then stands on the guard's own top, which the shelf reaches past.
  const fit = charmFit(knife, null, glove);
  const bar = fit.guard.colliders.find((c) => c.guard);
  if (!bar || !guardBesideHand(knife.id)) return null;
  const rig = vmRig();
  const inverse = new Float32Array(12);
  const joint = new Float32Array(12);
  invert34(fit.rest, rig.bone("Knife_Handle") * 12, inverse, 0);
  const joints = THUMB.map((name) => {
    concat(inverse, 0, fit.rest, rig.bone(name) * 12, joint, 0);
    return [joint[3], joint[7], joint[11]];
  });
  return { joints, top: bar.a[2] - GUARD_BAR_LIFT + SHELF_UP };
}
