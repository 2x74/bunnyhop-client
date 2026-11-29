import type * as THREE from "three";

/**
 * A view as the composer's cloud pass last prepared it: the camera, its two matrices and the viewport size. Compared
 * number by number, the way their joined strings compared before (equal strings: equal numbers, 0 and -0 alike, NaN
 * equal to NaN), without building the strings each view of each frame.
 */
export interface ViewKey { valid: boolean; uuid: string; world: number[]; projection: number[]; width: number; height: number }

export function viewKey(): ViewKey {
  return { valid: false, uuid: "", world: new Array<number>(16).fill(0), projection: new Array<number>(16).fill(0), width: 0, height: 0 };
}

const same = (a: number, b: number) => a === b || (a !== a && b !== b);

/** Whether `key` holds this view; if not, it does afterwards. */
export function sameView(key: ViewKey, view: THREE.Camera, viewport: THREE.Vector4): boolean {
  const w = view.matrixWorld.elements, p = view.projectionMatrix.elements;
  let match = key.valid && key.uuid === view.uuid && same(key.width, viewport.z) && same(key.height, viewport.w);
  for (let i = 0; i < 16 && match; i++) match = same(key.world[i], w[i]) && same(key.projection[i], p[i]);
  if (match) return true;
  key.valid = true;
  key.uuid = view.uuid;
  for (let i = 0; i < 16; i++) {
    key.world[i] = w[i];
    key.projection[i] = p[i];
  }
  key.width = viewport.z;
  key.height = viewport.w;
  return false;
}
