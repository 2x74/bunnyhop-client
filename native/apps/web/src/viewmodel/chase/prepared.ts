// What the chase designs need beyond a model's own mesh (RGB's edge distances, Wireframe's lines, Cubes' blocks, Diamond's stones), made
// ahead in the prebuild worker (player/bunny/prebuild.ts prepareChase): 2 to 500 ms a gun, too long for the page.
//
//   prepare(g, parts)   null when every part is there or has to be made here; else it resolves once the worker has them
//   isReady(g, part)    whether a part can be drawn now without making it here
//   take(g, part)       what the worker made (the modules that own a part call it before they build one themselves)
//
// A model is known by its name (`userData.model`, models.ts), so nothing waits for the page's own copy of its mesh.
// Without a worker, and for a picture that must be right in its first frame (video export, avatars), parts are made on
// the spot as they always were. No imports of the builders here: every module of a design reads this one.

import type * as THREE from "three";

/** RGB's `edgeDist`; Cubes' blocks, and the spheres they give way to; a bunny's blade in either (tp-blade.ts); Diamond's stones; Wireframe's lines for one part of a model or all of it. */
export type ChasePart = "edges" | "blocks" | "stones" | "hands" | `blade:${"rgb" | "relief"}` | `lines:${"item" | "handle" | "gloves" | "sleeves" | "all"}`;

/** An instanced geometry's own data, without the shape every instance shares. */
export interface Instances {
  count: number;
  attributes: Record<string, { array: Float32Array | Uint16Array; itemSize: number }>;
}
export type Prepared = Instances | Float32Array;

export interface ChaseJob {
  model: string;
  parts: ChasePart[];
}

/** The prebuild worker's end (prebuild.ts). */
export interface ChaseMaker {
  /** Null when there is no worker. `now`: ahead of what is only prepared in advance. */
  make(jobs: readonly ChaseJob[], now: boolean): Promise<void> | null;
  /** This model is on screen: its jobs go first. */
  first(model: string): void;
}
let maker: ChaseMaker | null = null;
export const setChaseMaker = (m: ChaseMaker | null): void => void (maker = m);

const store = new Map<string, Prepared>();
/** Asked for once already: whatever isn't there by then is made here. */
const asked = new Map<string, Promise<void> | null>();
/** The parts a mesh has. */
const made = new WeakMap<THREE.BufferGeometry, Set<ChasePart>>();

let still = (): boolean => false;
/** `fn`: whether a picture is being taken frame by frame (finishes/shader.ts): everything is made on the spot then. */
export const chaseAtOnce = (fn: () => boolean): void => void (still = fn);
export const atOnce = (): boolean => still();

export const nameModel = <T extends THREE.BufferGeometry>(g: T, name: string): T => ((g.userData.model = name), g);
const modelName = (g: THREE.BufferGeometry): string | undefined => g.userData.model as string | undefined;

const id = (model: string, part: ChasePart) => `${model}/${part}`;

export function keep(model: string, part: ChasePart, p: Prepared): void {
  store.set(id(model, part), p);
}

/** The worker's part of `g`, once: its module keeps what it makes of it (or makes itself), so `g` has the part now. */
export function take(g: THREE.BufferGeometry, part: ChasePart): Prepared | undefined {
  let s = made.get(g);
  if (!s) made.set(g, (s = new Set()));
  s.add(part);
  const m = modelName(g);
  if (m === undefined) return undefined;
  const k = id(m, part), p = store.get(k);
  if (p) store.delete(k);
  return p;
}

const has = (g: THREE.BufferGeometry, part: ChasePart): boolean => {
  const m = modelName(g);
  return !!made.get(g)?.has(part) || (m !== undefined && store.has(id(m, part)));
};

/** Whether `part` of `g` can be drawn now. False only while the worker is at it. */
export function isReady(g: THREE.BufferGeometry, part: ChasePart): boolean {
  const m = modelName(g);
  return has(g, part) || !maker || atOnce() || m === undefined || !asked.get(id(m, part));
}

/** Asks the worker for parts of models (by name), those never asked for before. Null: nothing to wait for. */
export function prepareModels(jobs: readonly ChaseJob[], now = false): Promise<void> | null {
  if (!maker || atOnce()) return null;
  const waits: Promise<void>[] = [], need: ChaseJob[] = [];
  for (const j of jobs) {
    let late = false;
    const parts = j.parts.filter((p) => {
      const a = asked.get(id(j.model, p));
      if (a) waits.push(a), (late = true);
      return a === undefined;
    });
    if (late && now) maker.first(j.model);
    if (parts.length) need.push({ model: j.model, parts });
  }
  if (need.length) {
    const going = maker.make(need, now);
    if (going) {
      const keys = need.flatMap((j) => j.parts.map((p) => id(j.model, p)));
      const done = going.catch(() => {}).then(() => keys.forEach((k) => asked.set(k, null)));
      for (const k of keys) asked.set(k, done);
      waits.push(done);
    }
  }
  return waits.length ? Promise.all(waits).then(() => {}) : null;
}

/** prepareModels for what one mesh on screen lacks. */
export function prepare(g: THREE.BufferGeometry, parts: readonly ChasePart[]): Promise<void> | null {
  const model = modelName(g);
  if (model === undefined) return null;
  const need = parts.filter((p) => !has(g, p));
  return need.length ? prepareModels([{ model, parts: need }], true) : null;
}

/** The instanced attributes of `g`, for the trip out of the worker. */
export function instancesOf(g: THREE.InstancedBufferGeometry): Instances {
  const attributes: Instances["attributes"] = {};
  for (const [name, a] of Object.entries(g.attributes) as [string, THREE.InstancedBufferAttribute][]) if (a.isInstancedBufferAttribute) attributes[name] = { array: a.array as Float32Array, itemSize: a.itemSize };
  return { count: g.instanceCount, attributes };
}
