import * as THREE from "three";

const SEAM = 1e-6;

/**
 * How far a ray gets through `meshes` (world matrices up to date), at most `max`: what THREE.Raycaster answers for plain
 * meshes, some thirty times faster on a map (it walks every triangle through a stack of small objects: 90 ms a ray on
 * the biggest ones). `dir` is a unit vector.
 */
export function rayDistance(meshes: readonly THREE.Mesh[], from: THREE.Vector3, dir: THREE.Vector3, max: number): number {
  let best = max;
  const inverse = new THREE.Matrix4();
  const o = new THREE.Vector3();
  const d = new THREE.Vector3();
  const sphere = new THREE.Sphere();
  for (const mesh of meshes) {
    const geometry = mesh.geometry;
    const position = geometry.attributes.position as THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined;
    if (!position) continue;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    sphere.copy(geometry.boundingSphere!).applyMatrix4(mesh.matrixWorld);
    // Passed by, behind, or further than what's been hit.
    const along = sphere.center.sub(from).dot(dir);
    if (sphere.center.lengthSq() - along * along > sphere.radius * sphere.radius || along < -sphere.radius || along - sphere.radius > best) continue;
    inverse.copy(mesh.matrixWorld).invert();
    o.copy(from).applyMatrix4(inverse);
    // (Not made a unit vector again: distances along it stay the world's.)
    const e = inverse.elements;
    d.set(e[0] * dir.x + e[4] * dir.y + e[8] * dir.z, e[1] * dir.x + e[5] * dir.y + e[9] * dir.z, e[2] * dir.x + e[6] * dir.y + e[10] * dir.z);
    const interleaved = (position as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute;
    const v = interleaved ? (position as THREE.InterleavedBufferAttribute).data.array : (position as THREE.BufferAttribute).array;
    const stride = interleaved ? (position as THREE.InterleavedBufferAttribute).data.stride : position.itemSize;
    const offset = interleaved ? (position as THREE.InterleavedBufferAttribute).offset : 0;
    const index = geometry.index?.array ?? null;
    const count = index ? index.length : position.count;
    const range = geometry.drawRange;
    const materials = mesh.material;
    const spans = Array.isArray(materials) ? geometry.groups.map((g) => ({ start: g.start, end: g.start + g.count, side: materials[g.materialIndex ?? 0]?.side })) : [{ start: 0, end: count, side: materials.side }];
    for (const { start, end, side } of spans) {
      if (side === undefined) continue;
      const last = Math.min(count, end, range.start + range.count) - 2;
      for (let i = Math.max(start, range.start); i < last; i += 3) {
        const a = (index ? index[i] : i) * stride + offset;
        const b = (index ? index[i + 1] : i + 1) * stride + offset;
        const c = (index ? index[i + 2] : i + 2) * stride + offset;
        const ax = v[a], ay = v[a + 1], az = v[a + 2];
        const ux = v[b] - ax, uy = v[b + 1] - ay, uz = v[b + 2] - az;
        const wx = v[c] - ax, wy = v[c + 1] - ay, wz = v[c + 2] - az;
        const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
        const facing = d.x * nx + d.y * ny + d.z * nz; // below 0: the ray meets the front
        if (facing === 0 || (side === THREE.FrontSide && facing > 0) || (side === THREE.BackSide && facing < 0)) continue;
        const qx = o.x - ax, qy = o.y - ay, qz = o.z - az;
        const t = -(qx * nx + qy * ny + qz * nz) / facing;
        if (!(t >= 0 && t < best)) continue;
        // Inside the triangle: both edge weights positive, together at most one (and a hair, or a ray along the map's axes
        // slips through the seam between two).
        const rx = d.y * qz - d.z * qy, ry = d.z * qx - d.x * qz, rz = d.x * qy - d.y * qx;
        const s = (wx * rx + wy * ry + wz * rz) / facing;
        const r = -(ux * rx + uy * ry + uz * rz) / facing;
        if (s >= -SEAM && r >= -SEAM && s + r <= 1 + SEAM) best = t;
      }
    }
  }
  return best;
}
