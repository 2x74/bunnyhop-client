// A gun alone (meshes.ts gunModelGeometry, first-person detail) in any camo: the Loadout's side view, the camo tiles and
// unlock cards, the gun lab's model sheets. The camo's material on it, and what a chase design adds (viewmodel/chase/):
// RGB's edges, Wireframe's lines in place of the gun, Cubes' blocks. Those are made in the prebuild worker
// (chase/prepared.ts); until they are there the gun shows without.

import * as THREE from "three";
import { camoIsMetal, camoNeedsEdges, camoStyle } from "../../camo";
import { playerUniforms } from "../../player/materials";
import { BlockShell, modelBlocks, noBlocks } from "../chase/blocks";
import { ensureGunEdges } from "../chase/edges";
import { isReady, prepare, prepareModels, type ChasePart } from "../chase/prepared";
import { allLines, wireMesh } from "../chase/wire";
import { NO_LOOK, realBlocks } from "../finishes/shader";
import { setMetalMarks } from "../metals/glsl";
import { gunMaterial, type GunMaterialOptions } from "./material";
import { gunModelGeometry } from "./meshes";
import type { GunDef } from "./types";

/** What a camo needs of a gun beyond its mesh: in the hands (viewmodel.ts), or alone. */
export function camoParts(camo: string | null | undefined, blocks: boolean, inHands: boolean): ChasePart[] {
  const s = camoStyle(camo);
  if (camoNeedsEdges(s)) return ["edges"];
  if (s?.kind === "wire") return [inHands ? "lines:item" : "lines:all"];
  if (s?.kind === "diamond") return blocks && inHands ? ["stones"] : [];
  return s?.kind === "relief" && blocks ? (inHands ? ["blocks", "hands"] : ["blocks"]) : [];
}

/** Has a gun's parts for a camo made ahead, for a picture that must be whole the first time it is drawn. */
export const prepareAlone = (def: GunDef, camo: string | null | undefined, now = false): Promise<void> =>
  prepareModels([{ model: `gun:${def.id}`, parts: camoParts(camo, realBlocks(), false) }], now) ?? Promise.resolve();

export class GunAlone {
  /** Gun-local (x forward, y left, z up), the gun's origin at its own. */
  readonly root = new THREE.Group();
  private mesh = new THREE.Mesh();
  private lines: THREE.Mesh | null = null;
  private blocks = new BlockShell(this.root, null, playerUniforms(), "gun");
  /** Kept per camo while this lives: a disposed one released its program, and hovering back linked it again. */
  private mats = new Map<string, THREE.ShaderMaterial>();
  private def: GunDef | null = null;
  private camo: string | null = null;
  private dressing: object | null = null;

  constructor(private o: GunMaterialOptions = {}) {
    this.mesh.frustumCulled = false;
    this.root.add(this.mesh);
  }

  /** Whether all that the camo draws is there. */
  get dressed(): boolean {
    return !this.dressing;
  }

  show(def: GunDef, camo: string | null): void {
    this.def = def;
    this.camo = camoStyle(camo) ? camo : null;
    this.dress();
  }

  private dress(): void {
    this.dressing = null;
    if (!this.def) return;
    const g = gunModelGeometry(this.def), s = camoStyle(this.camo), boxes = s?.kind === "relief" && !this.o.cheap && realBlocks();
    const wait = prepare(g, camoParts(this.camo, boxes, false));
    if (wait) {
      const now = (this.dressing = {});
      void wait.then(() => this.dressing === now && this.dress());
    }
    if (camoNeedsEdges(s) && isReady(g, "edges")) ensureGunEdges(g);
    const wire = s?.kind === "wire", key = `${this.camo}|${boxes}`;
    let m = this.mats.get(key);
    if (!m) this.mats.set(key, (m = gunMaterial(playerUniforms(), NO_LOOK, { ...this.o, camo: s, blocks: boxes })));
    if (camoIsMetal(s)) setMetalMarks(m.uniforms, this.def.id);
    this.mesh.geometry = g;
    this.mesh.material = m;
    if (wire && !this.lines) this.root.add((this.lines = wireMesh(g)));
    if (this.lines) {
      this.lines.visible = wire;
      if (wire) this.lines.geometry = allLines(g);
    }
    this.mesh.visible = !wire || !isReady(g, "lines:all");
    this.blocks.dress(!boxes ? null : isReady(g, "blocks") ? modelBlocks(g) : noBlocks());
  }

  dispose(): void {
    this.def = this.dressing = null;
    for (const m of this.mats.values()) m.dispose();
    this.mats.clear();
    this.blocks.dispose();
  }
}
