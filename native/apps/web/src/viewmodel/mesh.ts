// First-person viewmodel mesh: the bunny's gloved hands in hoodie sleeves (colourway palette slots, so they match the
// third-person bunny: hoodie sleeves, trim cuffs, gloves) holding the carrot blade. Built in code (no external assets)
// in the bind pose of the CS:S knife viewmodel skeleton (rig.ts), with skin weights on its bones: the sleeves on the
// forearm + wrist twist bones, the palm on the hand, each finger segment on its finger bone, the carrot on
// Knife_Handle. ~9k vertices, one draw call, the player materials (player/materials.ts). The hands come in the equipped
// glove style (gloves/fp.ts, one geometry per knife + glove style); the knife from the registry (knives/<id>.ts, built
// through knives/ctx.ts); the carrot and the knit glove are the defaults.

import * as THREE from "three";
import { Builder } from "../player/bunny/builder";
import type { GloveStyleId } from "../loadout";
import { buildFpHands } from "./gloves/fp";
import { carrot } from "./knives/carrot";
import { fpCtx } from "./knives/ctx";
import type { KnifeDef } from "./knives/types";
import { KnifeCtx } from "./knives/ctx";
import { vmRig } from "./rig";
import { nameModel } from "./chase/prepared";

export function buildViewmodelGeometry(knife: KnifeDef = carrot, glove: GloveStyleId = "knit"): THREE.BufferGeometry {
  const b = new Builder();
  // --- Sleeves + gloved hands in the glove style (gloves/fp.ts; knit = the original glove).
  buildFpHands(b, glove);

  // --- The knife on Knife_Handle (+ its extra bones): knives/<id>.ts, the carrot by default.
  const k = fpCtx(b);
  knife.build(k);
  knife.tris ??= k.tris;

  const g = b.geometry();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -10, 0), 40);
  return g;
}

const cached = new Map<string, THREE.BufferGeometry>();

/**
 * The shared viewmodel geometry for a knife in a glove style (hands + knife, built once per pair, ~10 ms; the carrot
 * and the knit glove by default).
 */
export function viewmodelGeometry(knife: KnifeDef = carrot, glove: GloveStyleId = "knit"): THREE.BufferGeometry {
  const id = `${knife.id}|${glove}`;
  let g = cached.get(id);
  if (!g) cached.set(id, (g = nameModel(buildViewmodelGeometry(knife, glove), `vm:${id}`)));
  return g;
}

/** Whether the pair's geometry is built (or seeded) already. */
export function hasViewmodelGeometry(knifeId: string, glove: GloveStyleId): boolean {
  return cached.has(`${knifeId}|${glove}`);
}

/** A pair's geometry built elsewhere (the prebuild worker, player/bunny/prebuild.ts): what viewmodelGeometry returns from now on. */
export function seedViewmodelGeometry(knifeId: string, glove: GloveStyleId, g: THREE.BufferGeometry): void {
  const id = `${knifeId}|${glove}`;
  if (!cached.has(id)) cached.set(id, nameModel(g, `vm:${id}`));
}

const alone = new Map<string, THREE.BufferGeometry>();

/** A knife without hands in its own frame, on Knife_Handle and its extra bones (knives/showcase.ts): built once. */
export function knifeAloneGeometry(knife: KnifeDef): THREE.BufferGeometry {
  let g = alone.get(knife.id);
  if (g) return g;
  const r = vmRig(), kb = r.bone("Knife_Handle"), b = new Builder();
  knife.build(new KnifeCtx(b, "fp", (p) => [p[0], p[1], p[2]], (bone) => [[bone ? r.bone(bone) : kb, 1]]));
  alone.set(knife.id, (g = nameModel(b.geometry(), `knife:${knife.id}`)));
  return g;
}
