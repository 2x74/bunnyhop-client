// What a remote player's bunny is built from (prebuild.ts), worked out the same way BunnyModel does it: the body
// geometry's knife / glove style / look / build (mesh.ts bunnyGeometry), the headwear (hats.ts headwear) and the back
// item (backs.ts) and what else it wears (wear.ts). Shared by
// the main thread and the prebuild worker so both agree on the cache keys.

import type { CosmeticLoadout } from "../../loadout";
import { gloveStyle, isWig } from "../../loadout";
import { knifeById } from "../../viewmodel/knives/index";
import type { KnifeDef } from "../../viewmodel/knives/types";
import { bunnyGeometryKey, type BunnyHood } from "./mesh";
import { headwearKey, isHat } from "./hats";
import { lookOf } from "./look";
import { BACK_FITS, backFit, backKey, isBack, type BackFit } from "./backs";
import { wearFit, wearKey, type WearFit } from "./wear";

export interface BunnyParts {
  key: string;
  knife: KnifeDef | null;
  glove: ReturnType<typeof gloveStyle>["style"];
  look: ReturnType<typeof lookOf>;
  body: "classic" | "feminine";
  /** Down while a wig is on the standard bunny (mesh.ts). */
  hood: BunnyHood;
  /** Where the back's mark is printed small (printOf), or 0. */
  print: number;
  /** Headwear: a hat geometry key (hats.ts headwearKey), else a crown tier, else neither (Tek wears none). */
  hat: string | null;
  crown: 1 | 2 | 3 | null;
  /** The back item: its id, fit and geometry key (backs.ts backKey), or null. */
  back: { id: string; fit: BackFit; key: string } | null;
  /** What else it wears: its id, fit and key (wear.ts wearKey), or null. */
  wear: { id: string; fit: WearFit; key: string } | null;
}

export function bunnyParts(outfit: string | null | undefined, l: CosmeticLoadout): BunnyParts {
  const k = knifeById(l.knife);
  const knife = k && k.id !== "carrot" ? k : null; // equip.ts knifeOf
  const glove = gloveStyle(l.glove).style;
  const look = lookOf(outfit);
  const body = l.body === "body-b" ? "feminine" : "classic";
  const hood: BunnyHood = hoodOf(look, l.hat);
  const hat = look !== "tek" && isHat(l.hat) ? headwearKey(l.hat!, look, l) : null;
  const crown = look !== "tek" && !hat && l.crown ? l.crown : null;
  const fit = backFit(look, body, hood, l.hat, l.capeLength, l.robeTied, l.medal);
  const back = isBack(l.back) ? { id: l.back!, fit, key: backKey(l.back!, fit) } : null;
  const wfit = wearFit(look, hood, l), wkey = l.worn ? wearKey([l.worn], wfit) : null;
  const wear = wkey ? { id: l.worn!, fit: wfit, key: wkey } : null;
  const print = printOf(look, hood, l);
  return { key: bunnyGeometryKey(knife, glove, look, body, hood, print), knife, glove, look, body, hood, print, hat, crown, back, wear };
}

/** The Life Ring frames the hoodie's mark: the height of the small print in its hole, 0 without the ring or the mark. */
export function printOf(look: ReturnType<typeof lookOf>, hood: BunnyHood, l: Pick<CosmeticLoadout, "back" | "hat"> | null | undefined): number {
  if (l?.back !== "back-buoy" || look === "bune" || look === "tek") return 0;
  const f = BACK_FITS["back-buoy"], fit = backFit(look, "classic", hood, l.hat);
  return ((fit.tail && f.tail) || (hood === "down" && f.down) || f.up).at[1];
}

/** The hood for a look and hat: down for a wig on the standard bunny (Plush / Bun-E / Tek keep their own heads). */
export function hoodOf(look: ReturnType<typeof lookOf>, hat: string | null | undefined): BunnyHood {
  return look === "bunny" && isWig(hat) ? "down" : "up";
}
