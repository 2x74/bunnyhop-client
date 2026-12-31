// Prebuild worker (prebuild.ts): builds a remote player's bunny geometry (mesh.ts bunnyGeometry, ~11k triangles, tens of
// ms, several times that on slow PCs) and headwear off the main thread, so a player joining never stalls the game.
// The same code as on the main thread; the attribute arrays (and index) are transferred back and seeded into the caches.
//
// In:  { id, outfit, loadout, body, hat, crown }   the flags: which parts the main thread still needs
// Out: { id, key, body, hat, crown } (geometries as PlainGeometry, null when not asked for) | { id, error }
// Also the first-person viewmodel's hands + knife (viewmodel/mesh.ts, ~10 ms a pair, several times that on slow PCs),
// for the Loadout's previews and thumbnails (prebuildViewmodels):
// In:  { id, vm: [knife id, glove style][], clouds: knife id[] }
// Out: { id, vm: { knife, glove, geometry, tris }[], clouds: { knife, p, grip, n }[] } | { id, error }
// (clouds: the knives' point clouds for the grip solver, knives/hold.ts knifeCloud.)
// And what the chase designs add to a model (viewmodel/chase/prepared.ts):
// In:  { id, chase: { model, parts } }
// Out: { id, chase: model, parts: [part, its data][] } | { id, error }

import type * as THREE from "three";
import { ensureHeadwear } from "../hat-detail";
import { shellGeometry } from "../glow-geometry";
import { dressedGunGeometry, dressedGunKey, bunnyHold } from "../../viewmodel/guns/meshes";
import { gunById } from "../../viewmodel/guns";
import type { CosmeticLoadout } from "../../loadout";
import { ensureBunnyLayout, ensureViewmodelLayout } from "../../viewmodel/finishes/layout";
import { carrot } from "../../viewmodel/knives/carrot";
import { knifeById } from "../../viewmodel/knives/index";
import { viewmodelGeometry } from "../../viewmodel/mesh";
import { knifeCloud } from "../../viewmodel/knives/hold";
import type { GloveStyleId } from "../../loadout";
import { crownGeometry } from "./crown";
import { hatGeometry } from "./hats";
import { backGeometry, backRigOf } from "./backs";
import { wearFor } from "./wear";
import { bunnyGeometry } from "./mesh";
import { bunnyParts } from "./prebuild-parts";
import type { PlainGeometry } from "./prebuild";
import { makePart } from "../../viewmodel/chase/models";
import type { ChaseJob } from "../../viewmodel/chase/prepared";

type InMsg = { id: number; outfit: string | null; loadout: CosmeticLoadout; body: boolean; hat: boolean; crown: boolean; back?: boolean; wear?: boolean; glow: boolean } | { id: number; gunId: string; camo?: string | null } | { id: number; vm: [string, GloveStyleId][]; clouds: string[]; glow?: boolean } | { id: number; chase: ChaseJob };
const ctx = self as unknown as { onmessage: ((e: MessageEvent<InMsg>) => void) | null; postMessage(m: unknown, transfer: Transferable[]): void };

function plain(g: THREE.BufferGeometry, transfer: Transferable[], glow = false): PlainGeometry {
  const attributes: PlainGeometry["attributes"] = {};
  for (const [name, a] of Object.entries(g.attributes) as [string, THREE.BufferAttribute][]) {
    // Copies: the worker's caches keep theirs (a later build here reuses them), the copies are transferred.
    const array = a.array.slice() as PlainGeometry["attributes"][string]["array"];
    transfer.push(array.buffer);
    attributes[name] = { array, itemSize: a.itemSize, normalized: a.normalized };
  }
  // The index too (the bunny body is indexed, mesh.ts): without it the vertices would be drawn as a triangle list.
  let index: PlainGeometry["index"];
  if (g.index) {
    index = g.index.array.slice() as NonNullable<PlainGeometry["index"]>;
    transfer.push(index.buffer);
  }
  const b = g.boundingBox, s = g.boundingSphere;
  let glowNormals: Float32Array | undefined;
  if (glow) {
    glowNormals = (shellGeometry(g).getAttribute("glowNormal").array as Float32Array).slice();
    transfer.push(glowNormals.buffer);
  }
  return {
    glowNormals,
    attributes,
    index,
    box: b ? [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z] : null,
    sphere: s ? [s.center.x, s.center.y, s.center.z, s.radius] : null,
  };
}

ctx.onmessage = (e) => {
  const m = e.data;
  if ("chase" in m) {
    try {
      const { model, parts } = m.chase, transfer: Transferable[] = [];
      // Copies, like plain()'s: the parts stay with the worker's meshes.
      const copy = <T extends Float32Array | Uint16Array>(a: T): T => {
        const c = a.slice() as T;
        transfer.push(c.buffer);
        return c;
      };
      const made = parts.map((part) => {
        const p = makePart(model, part);
        return [part, p instanceof Float32Array ? copy(p) : { count: p.count, attributes: Object.fromEntries(Object.entries(p.attributes).map(([k, a]) => [k, { ...a, array: copy(a.array) }])) }];
      });
      ctx.postMessage({ id: m.id, chase: model, parts: made }, transfer);
    } catch (err) { ctx.postMessage({ id: m.id, error: String(err) }, []); }
    return;
  }
  if ("gunId" in m) {
    try {
      const def = gunById(m.gunId);
      if (!def) throw new Error(`unknown gun ${m.gunId}`);
      const transfer: Transferable[] = [];
      const dressed = dressedGunGeometry(def, m.camo);
      const { def: _, ...hold } = bunnyHold(def);
      ctx.postMessage({ id: m.id, gunKey: dressedGunKey(m.gunId, m.camo), gunId: m.gunId, gun: plain(dressed.gun, transfer), silencer: dressed.silencer && plain(dressed.silencer, transfer), hold }, transfer);
    } catch (err) { ctx.postMessage({ id: m.id, error: String(err) }, []); }
    return;
  }
  if ("vm" in m) {
    try {
      const transfer: Transferable[] = [];
      const vm = m.vm.map(([id, glove]) => {
        const knife = knifeById(id) ?? carrot;
        const g = viewmodelGeometry(knife, glove);
        ensureViewmodelLayout(g); // the Loadout's sampleOf / the Viewmodel do this on the main thread; done here it's a no-op there
        return { knife: knife.id, glove, geometry: plain(g, transfer, m.glow), tris: knife.tris ?? null };
      });
      const clouds = m.clouds.map((id) => {
        const c = knifeCloud(knifeById(id) ?? carrot);
        const p = c.p.slice(), grip = c.grip.slice();
        transfer.push(p.buffer, grip.buffer);
        return { knife: id, p, grip, n: c.n };
      });
      ctx.postMessage({ id: m.id, vm, clouds }, transfer);
    } catch (err) {
      ctx.postMessage({ id: m.id, error: String(err) }, []);
    }
    return;
  }
  try {
    const p = bunnyParts(m.outfit, m.loadout);
    const transfer: Transferable[] = [];
    let body: PlainGeometry | null = null;
    if (m.body) {
      const g = bunnyGeometry(p.knife, p.glove, p.look, p.body, p.hood, p.print);
      ensureBunnyLayout(g); // BunnyModel.applyLook does this on the main thread; done here it's a no-op there
      body = plain(g, transfer, m.glow);
    }
    const hat = m.hat && p.hat ? hatGeometry(p.hat) : null;
    const crown = m.crown && p.crown ? crownGeometry(p.crown) : null;
    if (hat) ensureHeadwear(hat);
    if (crown) ensureHeadwear(crown);
    const back = m.back && p.back ? backGeometry(p.back.id, p.back.fit) : null;
    const wear = m.wear && p.wear ? wearFor([p.wear.id], p.wear.fit) : null;
    ctx.postMessage({ id: m.id, key: p.key, body, hat: hat && plain(hat, transfer, m.glow), crown: crown && plain(crown, transfer, m.glow), back: back && plain(back, transfer, m.glow), backRig: back && backRigOf(back), wear: wear && plain(wear.geo, transfer, m.glow), wearBones: wear && wear.bones }, transfer);
  } catch (err) {
    ctx.postMessage({ id: m.id, error: String(err) }, []);
  }
};
