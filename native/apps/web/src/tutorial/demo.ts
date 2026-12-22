// "Show me": a lesson's demo replay (recorded by tools/tutorial/demos.ts) played as a ghost from the lesson start, in
// real time: once when you first enter a lesson, or looping when you ask for it (X). Re-simulated once on a separate
// physics-only core (like race ghosts), so it never touches the live run. Every lesson's is made while the map loads
// (tutorial/mode.ts prepareDemos): a lesson change only puts one in the scene.

import type * as THREE from "three";
import type { Core } from "../core";
import { Ghost } from "../ghost";
import { decodeReplay } from "../replay";
import { FRAME_STRIDE, simulate } from "../sim";
import { base64Bytes } from "./data";

const PAUSE_TICKS = 120;

export class DemoGhost {
  private t = 0;
  private loop = false;
  private constructor(
    readonly ghost: Ghost,
    private frames: number,
  ) {}

  /** `aux`: a physics-only core with the map loaded (the tutorial's, tutorial/mode.ts). Not in any scene yet. */
  static async create(o: { demo: string; aux: Core }): Promise<DemoGhost> {
    const replay = await decodeReplay(base64Bytes(o.demo));
    // A demo is shown even if a newer build simulates it slightly differently (checkpoints aren't required to match).
    const frames = simulate(o.aux, replay, replay.header.zones, { frames: true }).frames!;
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
    return new DemoGhost(ghost, n);
  }

  get tick(): number {
    return Math.min(Math.floor(this.t), this.frames - 1);
  }

  restart(): void {
    this.t = 0;
  }

  /** Into the scene, from the demo's start. */
  show(scene: THREE.Scene, loop: boolean): void {
    this.loop = loop;
    this.t = 0;
    scene.add(this.ghost.root);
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

  /** Out of the scene, its materials (and so three's programs) and buffers kept for the next time. */
  hide(): void {
    this.ghost.root.removeFromParent();
  }

  dispose(): void {
    this.hide();
    this.ghost.dispose();
  }
}
