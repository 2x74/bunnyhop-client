import * as THREE from "three";

// View-frustum culling for the world (research/PERF-0.0.22.md). three.js culls per object, but the map is a few big
// meshes over shared vertex buffers (every brush model's mesh, and one mesh for all static props), so their bounding
// spheres would be the whole map: they were drawn in full every frame. Two fixes:
//
// * `boundObject`: a mesh's real bounds (the triangles its groups draw), so three culls small brush models (bhop
//   blocks, doors) by itself.
// * `CellCuller`: a big mesh's triangles are sorted into CELL-unit cells of space, cell by cell within each draw group;
//   before each render (scene.onBeforeRender), each geometry's groups are rewritten to the ranges of the cells in view,
//   adjacent ones merged. Same materials, same order between materials; only the triangles off screen are skipped.
//   Off-screen triangles cost vertex work everywhere and a lot on PCs drawing without a GPU.
//
// Both keep the geometry's vertex buffers; a culled geometry gets its own (cell-sorted) index buffer.
//
// Blended groups keep their triangle order (it is their blend order), so they are not sorted by cell. On a mesh
// registered with `orderedBlend` (the static props: each prop's triangles are contiguous), a blended group is cut into
// runs where the cell of the triangles' centres changes, in order, each run with its own bounds; a run off screen is
// skipped and the rest keep their order, so the picture is the same (research/v0.0.45 web-frame #6, lane props-cull).
// Not for double-sided blended materials: three draws those in two passes per range (back faces, then front faces),
// so more ranges would interleave the passes differently; their groups stay whole. Nor for blend modes other than
// plain alpha blending (additive groups changed by 1/255 when cut, in the proof). In the water captures they are
// drawn whole, and in Potato mode (`blendWholeIn`).

/** Cell size, Source units. */
const CELL = 1024;
/** Added to every blended run's bounding radius (Source units) before the frustum test: the GPU transforms in float32,
 * so a triangle the exact test puts a hair outside the view can still light an edge pixel (seen with small prop runs).
 * Drawing that little more never changes the picture. */
const RUN_MARGIN = 1;
/** Meshes with fewer triangles are bounded (`boundObject`) instead of split into cells. */
export const CELL_MIN_TRIANGLES = 4096;

const v = new THREE.Vector3();

/** Work that can stop now and then (every `yield`), for CellCuller.prepare; `all` does it in one go. */
type InSteps<T> = Generator<void, T, void>;
/** Corners or triangles between two stops: well under a millisecond. */
const STEP = 4096;
function all<T>(work: InSteps<T>): T {
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}

/** Bounding box and sphere of the triangles `geo`'s groups draw (local space), set on the geometry. */
export function boundGeometry(geo: THREE.BufferGeometry): void {
  all(boundInSteps(geo));
}

function* boundInSteps(geo: THREE.BufferGeometry): InSteps<void> {
  const pos = geo.getAttribute("position");
  const index = geo.getIndex();
  if (!pos || !index) return;
  const box = new THREE.Box3();
  const idx = index.array;
  const ranges = geo.groups.length ? geo.groups : [{ start: 0, count: idx.length }];
  let steps = 0;
  for (const g of ranges)
    for (let k = g.start; k < g.start + g.count; k++) {
      box.expandByPoint(v.fromBufferAttribute(pos, idx[k]));
      if (++steps % STEP === 0) yield;
    }
  if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3());
  geo.boundingBox = box;
  geo.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
}

/** A small mesh culled by three itself: real bounds, frustum culling on. */
export function boundObject(mesh: THREE.Mesh): void {
  boundGeometry(mesh.geometry);
  mesh.frustumCulled = true;
}

interface Cell {
  /** Local-space bounds. */
  sphere: THREE.Sphere;
  visible: boolean;
  /** A run of an ordered blended group (cut by cell, kept in order). */
  ordered?: boolean;
}

interface Run {
  cell: number;
  start: number;
  count: number;
}

interface Culled {
  cells: Cell[];
  /** Per original group: its material and its cells' index ranges, in cell order. */
  groups: { materialIndex: number; runs: Run[] }[];
  /** The draw-group objects cull() hands the geometry, reused render after render. */
  pool?: { start: number; count: number; materialIndex: number }[];
}

/** Writes draw group `n` of `pool` (made the first time); returns n + 1. */
function putGroup(pool: NonNullable<Culled["pool"]>, n: number, start: number, count: number, materialIndex: number): number {
  const gr = (pool[n] ??= { start: 0, count: 0, materialIndex: 0 });
  gr.start = start;
  gr.count = count;
  gr.materialIndex = materialIndex;
  return n + 1;
}

const frustum = new THREE.Frustum();
const m4 = new THREE.Matrix4();
const sphere = new THREE.Sphere();

/** Morton-ish order of a cell key so that neighbouring cells sit next to each other in the index buffer. */
function cellOrder(x: number, y: number, z: number): number {
  let o = 0;
  for (let b = 0; b < 10; b++) o += (((x >> b) & 1) << (3 * b)) + (((y >> b) & 1) << (3 * b + 1)) + (((z >> b) & 1) << (3 * b + 2));
  return o;
}

/**
 * Splits `geo` into cells (in place: new index buffer, groups rewritten every cull). Groups whose material blends
 * (`keep`) keep their triangle order (it's their blend order) and are always drawn, unless `orderedBlend` says the
 * group may be cut into in-order runs (see the top).
 */
function* split(geo: THREE.BufferGeometry, keep: (materialIndex: number) => boolean, orderedBlend: false | ((materialIndex: number) => boolean) = false): InSteps<Culled> {
  const pos = geo.getAttribute("position");
  const src = geo.getIndex()!.array;
  const box = new THREE.Box3();
  let steps = 0;
  for (const g of geo.groups)
    for (let k = g.start; k < g.start + g.count; k++) {
      box.expandByPoint(v.fromBufferAttribute(pos, src[k]));
      if (++steps % STEP === 0) yield;
    }
  const min = box.min;
  const cellOf = new Map<number, number>();
  const cellBoxes: THREE.Box3[] = [];
  const keys: number[] = [];
  /** The cells that are in-order runs of blended groups. */
  const ordered: number[] = [];
  const total = geo.groups.reduce((n, g) => n + g.count, 0);
  const out = new Uint32Array(total);
  let at = 0;
  const groups: Culled["groups"] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const g of geo.groups) {
    if (keep(g.materialIndex ?? 0) && !(orderedBlend && orderedBlend(g.materialIndex ?? 0))) {
      out.set(src.subarray(g.start, g.start + g.count), at);
      groups.push({ materialIndex: g.materialIndex ?? 0, runs: [{ cell: -1, start: at, count: g.count }] });
      at += g.count;
      continue;
    }
    if (keep(g.materialIndex ?? 0)) {
      // In order: a new run (with its own bounds) wherever the cell of the triangle's centre changes.
      const runs: Run[] = [];
      let last = 0;
      for (let t = g.start; t + 2 < g.start + g.count; t += 3) {
        a.fromBufferAttribute(pos, src[t]);
        b.fromBufferAttribute(pos, src[t + 1]);
        c.fromBufferAttribute(pos, src[t + 2]);
        const key = cellOrder(Math.floor(((a.x + b.x + c.x) / 3 - min.x) / CELL), Math.floor(((a.y + b.y + c.y) / 3 - min.y) / CELL), Math.floor(((a.z + b.z + c.z) / 3 - min.z) / CELL));
        if (!runs.length || key !== last) {
          runs.push({ cell: cellBoxes.length, start: at, count: 0 });
          cellBoxes.push(new THREE.Box3());
          keys.push(key);
          ordered.push(cellBoxes.length - 1);
          last = key;
        }
        const r = runs[runs.length - 1];
        cellBoxes[r.cell].expandByPoint(a).expandByPoint(b).expandByPoint(c);
        r.count += 3;
        out[at++] = src[t];
        out[at++] = src[t + 1];
        out[at++] = src[t + 2];
        if (++steps % STEP === 0) yield;
      }
      groups.push({ materialIndex: g.materialIndex ?? 0, runs });
      continue;
    }
    const tris: { cell: number; t: number }[] = [];
    for (let t = g.start; t + 2 < g.start + g.count; t += 3) {
      a.fromBufferAttribute(pos, src[t]);
      b.fromBufferAttribute(pos, src[t + 1]);
      c.fromBufferAttribute(pos, src[t + 2]);
      const cx = Math.floor(((a.x + b.x + c.x) / 3 - min.x) / CELL);
      const cy = Math.floor(((a.y + b.y + c.y) / 3 - min.y) / CELL);
      const cz = Math.floor(((a.z + b.z + c.z) / 3 - min.z) / CELL);
      const key = cellOrder(cx, cy, cz);
      let cell = cellOf.get(key);
      if (cell === undefined) {
        cellOf.set(key, (cell = cellBoxes.length));
        cellBoxes.push(new THREE.Box3());
        keys.push(key);
      }
      cellBoxes[cell].expandByPoint(a).expandByPoint(b).expandByPoint(c);
      tris.push({ cell, t });
      if (++steps % STEP === 0) yield;
    }
    yield;
    tris.sort((p, q) => keys[p.cell] - keys[q.cell] || p.t - q.t);
    const runs: Run[] = [];
    for (const { cell, t } of tris) {
      const last = runs[runs.length - 1];
      if (last && last.cell === cell) last.count += 3;
      else runs.push({ cell, start: at, count: 3 });
      out[at++] = src[t];
      out[at++] = src[t + 1];
      out[at++] = src[t + 2];
      if (++steps % STEP === 0) yield;
    }
    groups.push({ materialIndex: g.materialIndex ?? 0, runs });
  }
  geo.setIndex(new THREE.BufferAttribute(out, 1));
  yield* boundInSteps(geo);
  const cells: Cell[] = cellBoxes.map((bx) => ({ sphere: bx.getBoundingSphere(new THREE.Sphere()), visible: true }));
  for (const i of ordered) cells[i].ordered = true;
  return { cells, groups };
}

/** The big meshes of a world, culled per cell before each render of a scene that holds them. */
export class CellCuller {
  /** @internal the split data (tests, tools/perf/props-cull-ab.ts). */
  readonly data = new WeakMap<THREE.BufferGeometry, Culled>();
  private meshes: THREE.Mesh[] = [];

  private anyOrder = new WeakSet<THREE.Mesh>();
  private orderedBlend = new WeakSet<THREE.Mesh>();
  private wholeBlend = new WeakSet<THREE.BufferGeometry>();
  /** Developer comparisons: draw ordered blended runs whole, as v0.0.44 and earlier did. */
  blendWhole = false;

  /**
   * `geo`'s blended groups are never cut, on any mesh (Potato mode's props geometry: there, drawing a group in
   * fewer ranges moved a few alpha-tested foliage pixels in the proof although no triangle on screen was skipped).
   */
  blendWholeIn(geo: THREE.BufferGeometry): void {
    this.wholeBlend.add(geo);
  }

  /**
   * Culls `mesh` per cell (whatever geometry it has at render time: Potato mode swaps them). `anyOrder`: its blended
   * groups may be split by cell too: the order between a group's own triangles doesn't show (the map's overlays and
   * decals, one material per group, which seldom overlap). `orderedBlend`: its blended groups are cut into in-order
   * runs culled one by one (the static props; see the top).
   */
  add(mesh: THREE.Mesh, anyOrder = false, orderedBlend = false): void {
    mesh.frustumCulled = false; // the cells do it
    this.meshes.push(mesh);
    if (anyOrder) this.anyOrder.add(mesh);
    if (orderedBlend) this.orderedBlend.add(mesh);
  }

  private splitOf(mesh: THREE.Mesh, geo: THREE.BufferGeometry): InSteps<Culled> {
    const mats = mesh.material;
    const anyOrder = this.anyOrder.has(mesh);
    const mat = (i: number) => (Array.isArray(mats) ? mats[i] : mats);
    // A double-sided blended material is drawn in two passes per draw range (three: all its back faces, then all
    // its front faces), so cutting its group would change the blend order: those groups stay whole.
    // Only plain alpha blending is cut: the proof saw 1/255 differences from cutting an additive group (draw
    // boundaries change the GPU's rounding there), so other blend modes stay whole too.
    const cuttable = (i: number) => (mat(i)?.side !== THREE.DoubleSide || !!mat(i)?.forceSinglePass) && mat(i)?.blending === THREE.NormalBlending;
    return split(geo, (i) => !anyOrder && !!mat(i)?.transparent, this.orderedBlend.has(mesh) && !this.wholeBlend.has(geo) && cuttable);
  }

  /** Sorts the meshes into their cells ahead of the first `cull`, in short steps with `pace` between them. */
  async prepare(pace: () => Promise<void>): Promise<void> {
    for (const mesh of this.meshes) {
      const geo = mesh.geometry;
      if (this.data.has(geo) || !geo.getIndex() || !geo.groups.length) continue;
      const work = this.splitOf(mesh, geo);
      for (let step = work.next(); ; step = work.next()) {
        if (step.done) {
          this.data.set(geo, step.value);
          break;
        }
        await pace();
      }
    }
  }

  /** Rewrites each mesh's groups to the cells `camera` sees. Call before projecting (scene.onBeforeRender). */
  cull(camera: THREE.Camera): void {
    frustum.setFromProjectionMatrix(m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    // The water captures (refraction, reflection: `userData.waterCapture`, water-capture.ts) draw blended runs whole:
    // cutting them there moved 2 pixels by 1/255 in the proof (the water samples a capture a little past what its own
    // frustum holds).
    const whole = this.blendWhole || !!camera.userData.waterCapture;
    for (const mesh of this.meshes) {
      const geo = mesh.geometry;
      let d = this.data.get(geo);
      if (!d) {
        if (!geo.getIndex() || !geo.groups.length) continue;
        this.data.set(geo, (d = all(this.splitOf(mesh, geo))));
      }
      if (!mesh.visible) continue;
      mesh.updateWorldMatrix(true, false);
      for (const cell of d.cells) {
        if (!cell.ordered) cell.visible = frustum.intersectsSphere(sphere.copy(cell.sphere).applyMatrix4(mesh.matrixWorld));
        else if (whole) cell.visible = true;
        else {
          sphere.copy(cell.sphere).applyMatrix4(mesh.matrixWorld).radius += RUN_MARGIN;
          cell.visible = frustum.intersectsSphere(sphere);
        }
      }
      // The groups are rewritten for every render (water captures too), so their objects are reused, not reallocated.
      const pool = (d.pool ??= []);
      let n = 0;
      for (const g of d.groups) {
        let start = -1;
        let end = -1;
        for (const r of g.runs) {
          if (r.cell >= 0 && !d.cells[r.cell].visible) continue;
          if (r.start === end) end += r.count;
          else {
            if (start >= 0) n = putGroup(pool, n, start, end - start, g.materialIndex);
            start = r.start;
            end = r.start + r.count;
          }
        }
        if (start >= 0) n = putGroup(pool, n, start, end - start, g.materialIndex);
        // An ordered blended group with every run out of view keeps an empty range: v0.0.44 always drew the group, and
        // graphics/depth-scene.ts (contact shading, atmosphere) takes a different path for a mesh without blended
        // groups, which changed the picture in the proof (Cinematic). Three issues it as a draw of 0 triangles.
        else if (g.runs.length && d.cells[g.runs[0].cell]?.ordered) n = putGroup(pool, n, g.runs[0].start, 0, g.materialIndex);
      }
      const groups = geo.groups;
      groups.length = n;
      for (let i = 0; i < n; i++) groups[i] = pool[i];
    }
  }

  /** Draw everything again (no camera to cull for: e.g. a cube-map or an orthographic overview). */
  uncull(): void {
    for (const mesh of this.meshes) {
      const d = this.data.get(mesh.geometry);
      if (!d) continue;
      mesh.geometry.clearGroups();
      for (const g of d.groups) for (const r of g.runs) mesh.geometry.addGroup(r.start, r.count, g.materialIndex);
    }
  }
}
