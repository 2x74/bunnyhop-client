// Inspect sets per knife (knives/ registry ids): each is a combo chain (combo.ts), trick 0 on a tap of F, the next ones
// on re-presses during a trick.
//
//   carrot           Hop Flip -> Double Flip -> Toss & Catch                              (carrot.ts)
//   golden           Gleam -> the Carrot's                                                (golden.ts)
//   karrotbit        Ring Spin (1 turn) -> Double Ring Spin -> Triple + reverse catch      (karrotbit.ts; hold F loops)
//   bunnyfly         Flip Check -> Flip Flops -> Aerial                                   (bunnyfly.ts, Bfly_* bones; hold F flips)
//   daikon           Twirl -> Blade Check -> Reverse Sheath                               (daikon.ts)
//   thornback        Thorn Toss -> Double Toss                                            (bayonets.ts)
//   thistle          Pinwheel -> Backspin                                                 (bayonets.ts; hold F spins)
//   whirligig        Flick -> Pinwheel -> Backspin, the spinner racing                     (whirligig.ts; hold F spins)
//   cleaver          Classic (a gentler first roll: the slab's face stays to you) -> Hop Flip   (classic.ts)
//   bayonet          Present Arms -> Thorn Toss -> Double Toss                            (garden.ts + bayonets.ts)
//   parsnip          Needle Roll -> Pinwheel -> Backspin                                  (garden.ts + bayonets.ts)
//   radish           Weight Check -> Hop Flip                                             (garden.ts + carrot.ts)
//   leek             Salute -> Twirl                                                      (garden.ts + daikon.ts)
//   sprouts          Tuning Fork -> Pinwheel -> Backspin                                  (garden.ts + bayonets.ts)
//   candycane        Barber Pole -> Hop Flip                                              (candycane.ts + carrot.ts)
//   spoon, hammer, brush, snips   their own (spoon.ts, hammer.ts, brush.ts, snips.ts)
//   anything else    Classic (v0.0.4's wrist roll) -> Hop Flip                            (classic.ts + carrot.ts)
//
// Dev: ?vminspect=<set id | clip id> forces a set (finishes/dev.ts): flip / carrot, classic, karrotbit, bunnyfly, daikon.

import type { KnifeDef } from "../knives/types";
import { backspin, doubleToss, pinwheel, thornToss, THISTLE_INSPECTS, THORNBACK_INSPECTS } from "./bayonets";
import { BRUSH_INSPECTS } from "./brush";
import { BUNNYFLY_INSPECTS } from "./bunnyfly";
import { CANDYCANE_INSPECTS } from "./candycane";
import { CARROT_INSPECTS, hopFlip } from "./carrot";
import { classic, cleaverClassic } from "./classic";
import { DAIKON_INSPECTS, twirl } from "./daikon";
import { needleRoll, presentArms, salute, tuningFork, weightCheck } from "./garden";
import { GOLDEN_INSPECTS } from "./golden";
import { HAMMER_INSPECTS } from "./hammer";
import { SNIPS_INSPECTS } from "./snips";
import { SPOON_INSPECTS } from "./spoon";
import { KARROTBIT_INSPECTS } from "./karrotbit";
import { WHIRLIGIG_INSPECTS } from "./whirligig";
import { inspectSet, type InspectSet } from "./types";

export const DEFAULT_INSPECTS = inspectSet("default", [classic, hopFlip]);
// The v0.0.38 garden knives (garden.ts): their own first trick, then an existing one that suits the shape.
export const CLEAVER_INSPECTS = inspectSet("cleaver", [cleaverClassic, hopFlip]);
export const BAYONET_INSPECTS = inspectSet("bayonet", [presentArms, thornToss, doubleToss]);
export const PARSNIP_INSPECTS = inspectSet("parsnip", [needleRoll, pinwheel, backspin]);
export const RADISH_INSPECTS = inspectSet("radish", [weightCheck, hopFlip]);
export const LEEK_INSPECTS = inspectSet("leek", [salute, twirl]);
export const SPROUTS_INSPECTS = inspectSet("sprouts", [tuningFork, pinwheel, backspin]);
export const CLASSIC_INSPECTS = inspectSet("classic", [classic]);

export const INSPECT_SETS: readonly InspectSet[] = [CARROT_INSPECTS, GOLDEN_INSPECTS, KARROTBIT_INSPECTS, BUNNYFLY_INSPECTS, DAIKON_INSPECTS, THORNBACK_INSPECTS, THISTLE_INSPECTS, WHIRLIGIG_INSPECTS, CLEAVER_INSPECTS, BAYONET_INSPECTS, PARSNIP_INSPECTS, RADISH_INSPECTS, LEEK_INSPECTS, SPROUTS_INSPECTS, CANDYCANE_INSPECTS, DEFAULT_INSPECTS, CLASSIC_INSPECTS, SPOON_INSPECTS, HAMMER_INSPECTS, BRUSH_INSPECTS, SNIPS_INSPECTS];

/** The inspect set for a knife (null = the carrot). */
export function inspectSetFor(knife: Pick<KnifeDef, "id"> | null | undefined): InspectSet {
  switch (knife?.id ?? "carrot") {
    case "carrot":
      return CARROT_INSPECTS;
    case "golden":
      return GOLDEN_INSPECTS;
    case "karrotbit":
      return KARROTBIT_INSPECTS;
    case "bunnyfly":
      return BUNNYFLY_INSPECTS;
    case "daikon":
      return DAIKON_INSPECTS;
    case "thornback":
      return THORNBACK_INSPECTS;
    case "thistle":
      return THISTLE_INSPECTS;
    case "whirligig":
      return WHIRLIGIG_INSPECTS;
    case "cleaver":
      return CLEAVER_INSPECTS;
    case "bayonet":
      return BAYONET_INSPECTS;
    case "parsnip":
      return PARSNIP_INSPECTS;
    case "radish":
      return RADISH_INSPECTS;
    case "leek":
      return LEEK_INSPECTS;
    case "sprouts":
      return SPROUTS_INSPECTS;
    case "candycane":
      return CANDYCANE_INSPECTS;
    case "spoon":
      return SPOON_INSPECTS;
    case "hammer":
      return HAMMER_INSPECTS;
    case "brush":
      return BRUSH_INSPECTS;
    case "snips":
      return SNIPS_INSPECTS;
    default:
      return DEFAULT_INSPECTS;
  }
}

/** Dev flag lookup: a set id, or a clip id (a one-trick set). */
export function inspectSetById(id: string): InspectSet | null {
  if (id === "flip") return CARROT_INSPECTS;
  const s = INSPECT_SETS.find((x) => x.id === id);
  if (s) return s;
  for (const set of INSPECT_SETS) {
    const c = set.clips.find((x) => x.id === id);
    if (c) return inspectSet(c.id, [c]);
  }
  return null;
}

export type { InspectClip, InspectSet } from "./types";
