// The models the chase designs are drawn on, by name (prepared.ts nameModel), and the making of their parts: what the
// prebuild worker runs. The same builders as on the page, so a part made here is the one the page would have made.
//
//   fpgun:<gun>|<glove style>   hands and gun (guns/rig.ts)        gun:<gun>       the gun alone (guns/meshes.ts)
//   vm:<knife>|<glove style>    hands and knife (mesh.ts)          knife:<knife>   the knife alone (mesh.ts)
//   bunny:<its key>             a bunny (player/bunny/mesh.ts)     tpgun:<gun>[|sil]  the gun it holds, its silencer

import type * as THREE from "three";
import type { GloveStyleId } from "../../loadout";
import { bunnyGeometryOf } from "../../player/bunny/mesh";
import { ensureBunnyLayout, ensureViewmodelLayout } from "../finishes/layout";
import { gunById } from "../guns/index";
import { bunnyGunGeometry, bunnySilencerGeometry, gunModelGeometry } from "../guns/meshes";
import { gunGeometry } from "../guns/rig";
import { knifeById } from "../knives/index";
import { knifeAloneGeometry, viewmodelGeometry } from "../mesh";
import { fpGunBlocks, knifeBlocks, modelBlocks } from "./blocks";
import { handBalls } from "./clearance";
import { ensureBladeEdges, ensureGunEdges } from "./edges";
import { instancesOf, type ChasePart, type Prepared } from "./prepared";
import { fpGunStones, knifeStones } from "./stones";
import { bladeFaces, type BladeDesign } from "./tp-blade";
import { lineGeometry } from "./wire";

export function makePart(model: string, part: ChasePart): Prepared {
  const [kind, rest] = model.split(":"), [id, style] = rest.split("|"), glove = style as GloveStyleId;
  if (kind === "bunny") {
    const g = bunnyGeometryOf(rest, knifeById(id) ?? null);
    ensureBunnyLayout(g);
    if (part.startsWith("blade:")) return bladeFaces(g, part.slice(6) as BladeDesign, knifeById(id)!);
    return instancesOf(lineGeometry(g, "bunny", part.slice(6) as "item"));
  }
  if (kind === "tpgun") {
    const def = gunById(id)!;
    return instancesOf(lineGeometry(style === "sil" ? bunnySilencerGeometry(def)! : bunnyGunGeometry(def), "bunny gun", "item"));
  }
  const gun = kind === "gun" || kind === "fpgun" ? gunById(id) : undefined, knife = gun ? undefined : knifeById(id);
  if (!gun && !knife) throw new Error(`no model ${model}`);
  let g: THREE.BufferGeometry;
  if (gun) g = kind === "gun" ? gunModelGeometry(gun) : gunGeometry(gun, glove);
  else if (kind === "knife") g = knifeAloneGeometry(knife!);
  else ensureViewmodelLayout((g = viewmodelGeometry(knife, glove)));
  if (part === "edges") {
    if (gun) ensureGunEdges(g);
    else ensureBladeEdges(g);
    return g.getAttribute("edgeDist").array as Float32Array;
  }
  if (part === "hands") return handBalls(g);
  if (part === "stones") return instancesOf(gun ? fpGunStones(gun, glove, g) : knifeStones(g));
  if (part === "blocks") return instancesOf(!gun ? knifeBlocks(g, kind === "knife") : kind === "gun" ? modelBlocks(g) : fpGunBlocks(gun, glove, g));
  return instancesOf(lineGeometry(g, gun ? "gun" : "knife", part.slice(6) as "all"));
}
