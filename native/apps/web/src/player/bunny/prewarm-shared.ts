import * as THREE from "three";
import { DEFAULT_LOADOUT } from "../../loadout";
import { DEFAULT_COSMETICS } from "../../progression";
import { PlayerModel } from "../model";
import { NameTag } from "../tag";
import { warmModelPrograms, prebuildBunny, prebuildGun, stageModelTextures } from "./prebuild";

const prepared = new WeakMap<THREE.WebGLRenderer, Promise<void>>();

/**
 * Rooms: the shared body and tag programs behind the map's loading screen. Until v0.1.2 only without
 * KHR_parallel_shader_compile; with it the first player to join still held the page once, 0.23 s on D3D11 with nothing
 * cached. Every look that has no program of its own (Diamond) joins without one from then on. The glow's programs too
 * without KHR; with it they link off the page when somebody wears one.
 */
export function prewarmSharedPlayers(renderer: THREE.WebGLRenderer, scene: THREE.Scene): Promise<void> {
  const previous = prepared.get(renderer);
  if (previous) return previous;
  const glow = !renderer.extensions.has("KHR_parallel_shader_compile");
  const work = (async () => {
    // Include headwear so both body and headwear vertex layouts of the shared glow programs are ready.
    const loadout = { ...DEFAULT_LOADOUT, crown: 1 as const };
    await Promise.all([
      prebuildBunny(DEFAULT_COSMETICS.outfit, loadout, glow),
      prebuildGun("p90"),
    ]);
    const model = new PlayerModel({
      style: "solid", outfit: DEFAULT_COSMETICS.outfit!, loadout, previewGlow: glow,
      playerGlow: glow ? { enabled: true, aura: true, color: "violet", intensity: 0.7 } : null,
    });
    const tag = new NameTag("#4fa8ff");
    const root = new THREE.Group();
    root.add(model.root, tag.sprite);
    const camera = new THREE.PerspectiveCamera(60, 1, 1, 1000);
    camera.position.set(100, 55, 115);
    camera.lookAt(0, 34, 0);
    camera.updateMatrixWorld(true);
    try {
      // Holding a gun also creates the shared two-sided flash material; its links must not land on the first gun join.
      model.setGun("p90");
      model.setState({ position: [0, 0, 0], yaw: 0, pitch: 0, grounded: true, crouched: false });
      model.update(0);
      tag.set("player", "", null, false);
      tag.place(new THREE.Vector3(0, 76, 0), camera.position, 1);
      await stageModelTextures(renderer, root);
      // Includes tiny, separate draws: shader completion does not cover SwiftShader's first raster pipeline.
      await warmModelPrograms(renderer, root, camera, scene);
    } finally {
      model.dispose();
      tag.dispose();
    }
  })();
  prepared.set(renderer, work);
  return work;
}
