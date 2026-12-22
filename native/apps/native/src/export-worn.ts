// Build-time only: what else the bunny wears (web player/bunny/wear.ts) at every fit a loadout gives it, with the bones
// its loose parts hang from, and the small back print that the Life Ring frames (mesh.ts, prebuild-parts.ts printOf).
// The client picks by wearKey's rules and runs the springs itself (worn.hpp).
import { createHash } from "node:crypto";
import * as THREE from "three";
import type { GloveStyleId } from "../../web/src/loadout";
import type { BunnyLook } from "../../web/src/player/bunny/look";
import { buildBunnyGeometry, type BunnyBody, type BunnyHood } from "../../web/src/player/bunny/mesh";
import { printOf } from "../../web/src/player/bunny/prebuild-parts";
import { rig as bunnyRig } from "../../web/src/player/bunny/rig";
import {
  WEAR_IDS,
  wearFor,
  wearKey,
  type Dangle,
  type Wear,
  type WearFit,
  type WearOver,
} from "../../web/src/player/bunny/wear";
import { KNIVES } from "../../web/src/viewmodel/knives/index";

type AddMesh = (name: string, geometry: THREE.BufferGeometry) => void;

/** The gun mesh's two bones come after the bunny's rig in a native pose (gun_hold.hpp); the hanging ones after those. */
const GUN_BONES = 2;
const OVER: readonly WearOver[] = ["none", "back", "robe", "medal"];

export interface BodyFit {
  look: BunnyLook;
  body: BunnyBody;
  hood: BunnyHood;
}

/** Every body the client draws: the standard bunny in both builds, hood up or down; the outfits as they come. */
export const BODY_FITS: readonly BodyFit[] = [
  { look: "bunny", body: "classic", hood: "up" },
  { look: "bunny", body: "classic", hood: "down" },
  { look: "bunny", body: "feminine", hood: "up" },
  { look: "bunny", body: "feminine", hood: "down" },
  { look: "tek", body: "classic", hood: "up" },
  { look: "plush", body: "classic", hood: "up" },
  { look: "bune", body: "classic", hood: "up" },
];

export interface WornExport {
  firstBone: number;
  /** By mesh name: its hanging bones. */
  bones: Record<string, Dangle[]>;
  /** By wearKey: the mesh drawn there. Fits that look the same share one. */
  fits: Record<string, string>;
}

export function writeWorn(addMesh: AddMesh): WornExport {
  const rigBones = bunnyRig().names.length;
  const out: WornExport = { firstBone: rigBones + GUN_BONES, bones: {}, fits: {} };
  const names = new Map<string, string>();
  for (const id of WEAR_IDS)
    for (const body of BODY_FITS)
      for (const over of OVER) {
        const fit: WearFit = { ...body, over };
        const key = wearKey([id], fit);
        const worn = key && wearFor([id], fit);
        if (!worn) continue;
        const digest = wornDigest(worn);
        let name = names.get(digest);
        if (!name) {
          name = `worn:${key}`;
          names.set(digest, name);
          addMesh(name, withNativeBones(worn.geo, rigBones));
          out.bones[name] = worn.bones;
        }
        out.fits[key] = name;
      }
  return out;
}

/** Two fits with one digest look and hang the same. */
export function wornDigest(worn: Wear): string {
  const hash = createHash("sha256").update(JSON.stringify(worn.bones));
  for (const { array } of Object.values(worn.geo.attributes))
    hash.update(new Uint8Array(array.buffer, array.byteOffset, array.byteLength));
  return hash.digest("hex");
}

/** A copy whose vertices name the hanging bones where the native pose has them. */
function withNativeBones(source: THREE.BufferGeometry, rigBones: number): THREE.BufferGeometry {
  const geometry = source.clone();
  const bones = geometry.getAttribute("skinIndex");
  const moved = Array.from(bones.array, (bone) => (bone >= rigBones ? bone + GUN_BONES : bone));
  geometry.setAttribute("skinIndex", new THREE.Float32BufferAttribute(moved, bones.itemSize));
  return geometry;
}

/** A bunny's triangles with the back's mark last, and how many corners the mark has (0 on a body without one). */
export function bodyWithMarkLast(
  glove: GloveStyleId,
  fit: BodyFit,
): { geometry: THREE.BufferGeometry; markCorners: number } {
  const plain = triangles(glove, fit, 0);
  const height = printOf(fit.look, fit.hood, { back: "back-buoy" });
  if (!height) return { geometry: plain, markCorners: 0 };
  const [from, to] = markRange(plain, triangles(glove, fit, height));
  const order = [...range(0, from), ...range(to, plain.getAttribute("position").count), ...range(from, to)];
  return { geometry: corners(plain, order), markCorners: to - from };
}

/** The small prints the Life Ring frames, one per place the ring sits. */
export function writeSmallPrints(addMesh: AddMesh): void {
  for (const fit of BODY_FITS)
    for (const hat of fit.hood === "up" ? [undefined, "hat-ponytail"] : [undefined]) {
      const height = printOf(fit.look, fit.hood, { back: "back-buoy", hat });
      if (!height) continue;
      const small = triangles("knit", fit, height);
      const [from, to] = markRange(triangles("knit", fit, 0), small);
      const place = hat ? "tail" : fit.hood;
      addMesh(`print:${fit.look}:${fit.body}:${place}`, corners(small, range(from, to)));
    }
}

function triangles(glove: GloveStyleId, fit: BodyFit, print: number): THREE.BufferGeometry {
  // The knife is a mesh of its own (tpknife).
  const noKnife = { ...KNIVES[0], build: () => {} };
  return buildBunnyGeometry(noKnife, glove, fit.look, fit.body, fit.hood, print).toNonIndexed();
}

const range = (from: number, to: number): number[] => Array.from({ length: to - from }, (_, i) => from + i);

/** The corners [from, to) where two builds of one bunny differ: the back's mark, big in one and small in the other. */
function markRange(a: THREE.BufferGeometry, b: THREE.BufferGeometry): [number, number] {
  const p = a.getAttribute("position"),
    q = b.getAttribute("position");
  if (p.count !== q.count) throw new Error("The bunny's back print changed more than its place");
  const same = (i: number) => p.getX(i) === q.getX(i) && p.getY(i) === q.getY(i) && p.getZ(i) === q.getZ(i);
  let from = 0,
    to = p.count;
  while (from < to && same(from)) from++;
  while (to > from && same(to - 1)) to--;
  // Whole triangles, whatever corners two marks happen to share.
  return [Math.floor(from / 3) * 3, Math.ceil(to / 3) * 3];
}

function corners(source: THREE.BufferGeometry, order: readonly number[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) {
    const size = attribute.itemSize;
    const values = new Float32Array(order.length * size);
    order.forEach((corner, i) => values.set(attribute.array.subarray(corner * size, (corner + 1) * size), i * size));
    out.setAttribute(name, new THREE.BufferAttribute(values, size));
  }
  return out;
}
