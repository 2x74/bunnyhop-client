// "Show me": a lesson's demo replay (recorded by tools/tutorial/demos.ts) played as a ghost from the lesson start, in
// real time: once when you first enter a lesson, or looping when you ask for it (X). Re-simulated once on a separate
// physics-only core (like race ghosts), so it never touches the live run.

import type * as THREE from "three";
import type { Core } from "../core";
import { Ghost } from "../ghost";
import { decodeReplay } from "../replay";
import { FRAME_STRIDE, simulate } from "../sim";
import { base64Bytes } from "./data";

const PAUSE_TICKS = 120;

export class DemoGhost {
  private t = 0;
  private constructor(
    readonly ghost: Ghost,
    private frames: number,
    private scene: THREE.Scene,
    readonly loop: boolean,
  ) {}

  /**
   * `aux`: a physics-only core with the map loaded (the tutorial's, tutorial/mode.ts). `prepare`: compiles the ghost's
   * programs (it is in the scene, hidden, meanwhile), so its first frame links nothing; it shows once that resolves.
   */
  static async create(o: { scene: THREE.Scene; demo: string; aux: Core; loop?: boolean; prepare?: (root: THREE.Object3D) => Promise<void> }): Promise<DemoGhost> {
    const replay = await decodeReplay(base64Bytes(o.demo));
    const core = o.aux;
    // A demo is shown even if a newer build simulates it slightly differently (checkpoints aren't required to match).
    const sim = simulate(core, replay, replay.header.zones, { frames: true });
    const frames = sim.frames!;
    const n = frames.length / FRAME_STRIDE;
    const ghost = new Ghost({
      kind: "custom",
      track: 0,
      style: "*",
      name: "Demo",
      frames,
      startTick: 0,
      endTick: n - 1,
      tickInterval: Math.fround(replay.header.settings.tickInterval),
      side: replay.side,
      forward: replay.forward,
    });
    const d = new DemoGhost(ghost, n, o.scene, o.loop ?? true);
    ghost.root.visible = false;
    o.scene.add(ghost.root);
    try {
      await o.prepare?.(ghost.root);
    } catch (e) {
      console.warn("tutorial demo warm-up:", e);
    }
    ghost.root.visible = true;
    return d;
  }

  get tick(): number {
    return Math.min(Math.floor(this.t), this.frames - 1);
  }

  restart(): void {
    this.t = 0;
  }

  /** A one-shot demo has played to the end. */
  get ended(): boolean {
    return !this.loop && this.t > this.frames - 1 + PAUSE_TICKS / 2;
  }

  frame(dt: number, camera: THREE.Vector3): void {
    this.t += dt * 100;
    if (this.loop && this.t > this.frames - 1 + PAUSE_TICKS) this.t = 0;
    const t = Math.min(this.t, this.frames - 1);
    this.ghost.showAt(t, t < this.frames - 1, dt, camera, { opacity: 0.7, trail: true, nearFade: true, tag: true });
  }

  /** Out of the scene, its materials (and so three's programs) kept for the next demo (tutorial/mode.ts retire). */
  hide(): void {
    this.scene.remove(this.ghost.root);
  }

  dispose(): void {
    this.scene.remove(this.ghost.root);
    this.ghost.dispose();
  }
}
