import * as THREE from "three";

export interface WaterCaptureQuality {
  reflectionScale: number;
  refractionScale: number;
  maxReflectionPlanes: number;
}
interface Surface { material: THREE.ShaderMaterial; height: number | null; bounds: THREE.Box3 }

/**
 * Surfaces are kept per grid cell (Source units, xz): one material's water spread over a whole map (canals, a moat) is
 * many small boxes, so the frustum and distance tests see only the water that is really near the view.
 */
const CELL = 1024;
/**
 * Like CS:S's cheap water (r_cheapwaterend / $cheapwaterenddistance): the reflect / refract passes only run while water
 * is this close (Source units to its nearest point); farther water draws the plain surface. Each pass draws the whole
 * scene again, which more than halved the frame rate on big water maps (bhop_lost_world, 2026-10-29). The margin keeps
 * it from switching every frame at the edge.
 */
const CAPTURE_DISTANCE = 1536;
const CAPTURE_MARGIN = 256;

const REFLECTION_UNIFORMS = [
  { texture: "uReflection", matrix: "uReflectionMatrix", ready: "uReflectionReady" },
  { texture: "uReflectionB", matrix: "uReflectionMatrixB", ready: "uReflectionReadyB" },
] as const;

const isWaterSurface = (m: THREE.Material): m is THREE.ShaderMaterial => m instanceof THREE.ShaderMaterial && !!m.userData.waterSurface;
/** Whether `root` has a surface WaterCapture would capture for (cached per root). */
const waterIn = new WeakMap<THREE.Object3D, boolean>();
export function hasWaterSurfaces(root: THREE.Object3D): boolean {
  let found = waterIn.get(root);
  if (found === undefined) {
    found = false;
    root.traverse((o) => {
      if (!found && o instanceof THREE.Mesh) found = (Array.isArray(o.material) ? o.material : [o.material]).some(isWaterSurface);
    });
    waterIn.set(root, found);
  }
  return found;
}

/** Bounded, non-recursive captures. Shared coplanar surfaces use one reflection pass. */
export class WaterCapture {
  private surfaces: Surface[] = [];
  private color = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: true });
  private reflections: THREE.WebGLRenderTarget[] = [];
  /** The mirrored view (tagged: what the scene sees from it isn't the player's view, e.g. for glow visibility). */
  private camera = Object.assign(new THREE.PerspectiveCamera(), { userData: { mirror: true } });
  private rendering = false;
  private captureType: THREE.TextureDataType = THREE.UnsignedByteType;
  /** Captured last frame (CAPTURE_MARGIN applies). */
  private near = false;
  // Per-frame scratch (render() never runs nested: `rendering`).
  private size = new THREE.Vector2();
  private frustum = new THREE.Frustum();
  private viewProjection = new THREE.Matrix4();
  private eye = new THREE.Vector3();
  private visible: Surface[] = [];
  private shown: boolean[] = [];
  private viewport = new THREE.Vector4();
  private scissor = new THREE.Vector4();
  private groups = new Map<number, Surface[]>();
  private groupPool: Surface[][] = [];
  private heights: number[] = [];
  private sortY = 0;
  private byPlaneDistance = (a: number, b: number) => Math.abs(this.sortY - a) - Math.abs(this.sortY - b);
  private mirrored = new THREE.Vector3();
  private forward = new THREE.Vector3();
  private lookAt = new THREE.Vector3();
  private up = new THREE.Vector3();
  private plane = new THREE.Plane();
  private clip = new THREE.Vector4();
  private q = new THREE.Vector4();
  private reflectionMatrix = new THREE.Matrix4();
  constructor(private scene: THREE.Scene) {
    this.color.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.scene.updateMatrixWorld(true);
    const found = new Map<string, Surface>();
    scene.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      const geometry = object.geometry as THREE.BufferGeometry;
      const positions = geometry.getAttribute("position"), normals = geometry.getAttribute("normal");
      if (!positions) return;
      const groups = geometry.groups.length ? geometry.groups : [{ start: 0, count: geometry.index?.count ?? positions.count, materialIndex: 0 }];
      const corner = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], centre = new THREE.Vector3(), normal = new THREE.Vector3();
      const normalMatrix = new THREE.Matrix3().getNormalMatrix(object.matrixWorld);
      for (const group of groups) {
        const material = materials[group.materialIndex ?? 0];
        if (!material || !isWaterSurface(material)) continue;
        // Whole triangles, each in the cell of its centre (a big face's box spans the cells it covers).
        for (let i = group.start; i + 2 < group.start + group.count; i += 3) {
          const first = geometry.index?.getX(i) ?? i;
          for (let k = 0; k < 3; k++) corner[k].fromBufferAttribute(positions, geometry.index?.getX(i + k) ?? i + k).applyMatrix4(object.matrixWorld);
          centre.copy(corner[0]).add(corner[1]).add(corner[2]).divideScalar(3);
          if (normals) normal.fromBufferAttribute(normals, first).applyMatrix3(normalMatrix).normalize();
          const height = normals && normal.y > 0.99 ? Math.round(centre.y * 10) / 10 : null;
          const key = `${material.uuid}:${height}:${Math.floor(centre.x / CELL)}:${Math.floor(centre.z / CELL)}`;
          let surface = found.get(key);
          if (!surface) { surface = { material, height, bounds: new THREE.Box3() }; found.set(key, surface); }
          for (const p of corner) surface.bounds.expandByPoint(p);
        }
      }
    });
    this.surfaces = [...found.values()];
  }
  private resize(target: THREE.WebGLRenderTarget, size: THREE.Vector2, scale: number): void {
    const width = Math.max(1, Math.min(2048, Math.round(size.x * scale)));
    const height = Math.max(1, Math.min(2048, Math.round(size.y * scale)));
    if (target.width !== width || target.height !== height) target.setSize(width, height);
  }
  render(renderer: THREE.WebGLRenderer, camera: THREE.Camera, quality: WaterCaptureQuality): void {
    for (const { material } of this.surfaces) {
      material.uniforms.uCaptureReady.value = 0;
      material.uniforms.uReflectionReady.value = 0;
      material.uniforms.uReflectionReadyB.value = 0;
    }
    if (this.rendering || !this.surfaces.length || !(camera instanceof THREE.PerspectiveCamera) || quality.refractionScale <= 0) return void (this.near = false);
    const type = renderer.extensions?.has("EXT_color_buffer_float") ? THREE.HalfFloatType : THREE.UnsignedByteType;
    if (type !== this.captureType) {
      this.captureType = type;
      for (const target of [this.color, ...this.reflections]) { target.dispose(); target.texture.type = type; target.texture.needsUpdate = true; }
    }
    const size = renderer.getDrawingBufferSize(this.size);
    const frustum = this.frustum.setFromProjectionMatrix(this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    // Water in view, close enough, and seen from above (the surface seen from below never reads the captures).
    const eye = camera.getWorldPosition(this.eye);
    const limit = CAPTURE_DISTANCE + (this.near ? CAPTURE_MARGIN : 0);
    const visible = this.visible;
    visible.length = 0;
    for (const s of this.surfaces) if ((s.height === null || eye.y > s.height) && s.bounds.distanceToPoint(eye) <= limit && frustum.intersectsBox(s.bounds)) visible.push(s);
    this.near = visible.length > 0;
    if (!visible.length) return;
    const target = renderer.getRenderTarget(), viewport = renderer.getViewport(this.viewport), scissor = renderer.getScissor(this.scissor);
    const scissorTest = renderer.getScissorTest(), autoClear = renderer.autoClear, xr = renderer.xr.enabled;
    const surfaces = this.surfaces, shown = this.shown;
    shown.length = surfaces.length;
    for (let k = 0; k < surfaces.length; k++) shown[k] = surfaces[k].material.visible;
    this.rendering = true;
    try {
      for (const s of surfaces) s.material.visible = false;
      renderer.xr.enabled = false;
      renderer.autoClear = true;
      renderer.setScissorTest(false);
      this.resize(this.color, size, quality.refractionScale);
      renderer.setRenderTarget(this.color);
      renderer.clear();
      // Tagged for the culler (cull.ts): blended prop runs whole in captures.
      camera.userData.waterCapture = true;
      renderer.render(this.scene, camera);
      for (const { material } of visible) {
        material.uniforms.uSceneColor.value = this.color.texture;
        material.uniforms.uSceneDepth.value = this.color.depthTexture;
        material.uniforms.uCameraNearFar.value.set(camera.near, camera.far);
        material.uniforms.uCaptureReady.value = 1;
      }
      // Planes by height, nearest to the eye first (a stable sort: ties keep the order the heights were first seen).
      const groups = this.groups, heights = this.heights;
      groups.clear();
      heights.length = 0;
      for (const surface of visible) {
        if (surface.height === null || !Number.isFinite(surface.height) || camera.position.y <= surface.height + 0.1) continue;
        const key = Math.round(surface.height * 10) / 10;
        let group = groups.get(key);
        if (!group) {
          group = this.groupPool[heights.length] ??= [];
          group.length = 0;
          groups.set(key, group);
          heights.push(key === 0 ? 0 : key); // as the Map keeps it: -0 as 0
        }
        group.push(surface);
      }
      this.sortY = camera.position.y;
      heights.sort(this.byPlaneDistance);
      const planes = Math.min(heights.length, 2, Math.max(0, quality.maxReflectionPlanes));
      for (let i = 0; i < planes && quality.reflectionScale > 0; i++) {
        const height = heights[i], group = groups.get(height)!;
        const reflection = this.reflections[i] ?? (this.reflections[i] = new THREE.WebGLRenderTarget(1, 1, { type: this.captureType }));
        this.resize(reflection, size, quality.reflectionScale);
        this.camera.copy(camera);
        this.camera.userData.waterCapture = true;
        const mirrored = this.mirrored.copy(eye); mirrored.y = 2 * height - mirrored.y;
        const forward = camera.getWorldDirection(this.forward); forward.y *= -1;
        this.camera.position.copy(mirrored);
        this.camera.up.copy(camera.up).transformDirection(camera.matrixWorld); this.camera.up.y *= -1;
        this.camera.lookAt(this.lookAt.copy(mirrored).add(forward)); this.camera.updateMatrixWorld(true);
        // Oblique near plane removes geometry beneath the reflecting plane (no scene mutations).
        const plane = this.plane.set(this.up.set(0, 1, 0), -height).applyMatrix4(this.camera.matrixWorldInverse);
        const clip = this.clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
        const projection = this.camera.projectionMatrix.elements;
        const q = this.q.set((Math.sign(clip.x) + projection[8]) / projection[0], (Math.sign(clip.y) + projection[9]) / projection[5], -1, (1 + projection[10]) / projection[14]);
        const denominator = clip.dot(q);
        if (Math.abs(denominator) < 1e-6) continue;
        clip.multiplyScalar(2 / denominator);
        projection[2] = clip.x; projection[6] = clip.y; projection[10] = clip.z + 1; projection[14] = clip.w;
        this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
        renderer.setRenderTarget(reflection); renderer.clear(); renderer.render(this.scene, this.camera);
        const matrix = this.reflectionMatrix.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
        const names = REFLECTION_UNIFORMS[i === 0 ? 0 : 1];
        for (const { material } of group) {
          material.uniforms[names.texture].value = reflection.texture;
          material.uniforms[names.matrix].value.copy(matrix);
          material.uniforms[names.ready].value = 1;
          material.uniforms.uReflectionHeight.value.setComponent(i, height);
        }
      }
    } catch {
      // Failed or lost-context captures use the procedural surface until the next frame.
      for (const { material } of this.surfaces) {
        material.uniforms.uCaptureReady.value = 0;
        material.uniforms.uReflectionReady.value = 0;
        material.uniforms.uReflectionReadyB.value = 0;
      }
    } finally {
      camera.userData.waterCapture = false;
      for (let k = 0; k < surfaces.length; k++) surfaces[k].material.visible = shown[k];
      renderer.setRenderTarget(target); renderer.setViewport(viewport); renderer.setScissor(scissor);
      renderer.setScissorTest(scissorTest); renderer.autoClear = autoClear; renderer.xr.enabled = xr;
      this.rendering = false;
    }
  }
  dispose(): void {
    this.color.dispose(); this.reflections.forEach(target => target.dispose());
    for (const { material } of this.surfaces) {
      material.uniforms.uCaptureReady.value = 0; material.uniforms.uReflectionReady.value = 0; material.uniforms.uReflectionReadyB.value = 0;
      material.uniforms.uSceneColor.value = null; material.uniforms.uSceneDepth.value = null; material.uniforms.uReflection.value = null; material.uniforms.uReflectionB.value = null;
    }
    this.surfaces = [];
  }
}
