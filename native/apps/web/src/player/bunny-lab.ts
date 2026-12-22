// Dev lab for the bunny's items and third-person motion: /bunnylab.html (vite dev server only). Unlike player.html its
// bunnies travel through the world like in a run (the ears, capes and legs read position as well as velocity), at the
// game's tick rate, from scenes with a fixed clock, so a frame at time t is always the same picture.
//   ?scene=idle|run|hop|fast|jump|drop|duck|...   ?view=front|side|back|chase...   ?hat= ?back= ?wear= ?outfit=   ?motion=old
//   window.lab: cell() / sheet() draw frames to a canvas for the contact sheets (tools/cosmetics/bunny-sheets.ts).

import * as THREE from "three";
import { PlayerModel, type PlayerPose } from "./model";
import { discoverPlayerContent, sha256Hex } from "../content";
import { loadAnimRig } from "./studio/loader";
import { DEFAULT_LOADOUT, type CosmeticLoadout } from "../loadout";
import { GHOST_COLORS } from "./colors";
import { BACK_KIND } from "./bunny/backs";
import { hatKeys } from "./bunny/hats";
import { COLOURWAYS } from "./bunny/palettes";
import { decodeReplay } from "../replay";
import { setCosmeticsStill } from "../viewmodel/finishes/shader";
import type { RunData } from "../viewer/player";

const q = new URLSearchParams(location.search);
export const TICK = 0.01;
const D2R = Math.PI / 180;
const JUMP = 301.993, GRAV = 800, HOP = (2 * JUMP) / GRAV;

/** A scene: the pose at every tick from 0, worked out by stepping (positions are integrated). */
interface Scene {
  len: number;
  poses(): PlayerPose[];
}
type Step = (t: number, s: { z: number; vz: number; g: boolean }) => { speed: number; dir: number; yaw: number; pitch?: number; side?: number; fwd?: number; duck?: boolean; jump?: boolean };

/** Steps a scene: gravity, jumps from the ground (one ground tick between bhops), the velocity along `dir`. */
function stepped(len: number, fn: Step, z0 = 0): Scene {
  let out: PlayerPose[] | null = null;
  return {
    len,
    poses() {
      if (out) return out;
      out = [];
      let x = 0, y = 0;
      const s = { z: z0, vz: 0, g: z0 <= 0 };
      for (let i = 0; i <= Math.round(len / TICK); i++) {
        const t = i * TICK, w = fn(t, s);
        if (s.g && w.jump) (s.vz = JUMP), (s.g = false);
        else if (!s.g) {
          const v0 = s.vz;
          s.vz -= GRAV * TICK;
          s.z += (v0 + s.vz) * 0.5 * TICK;
          if (s.z <= 0 && s.vz < 0) (s.z = 0), (s.vz = 0), (s.g = true);
        }
        const vx = Math.cos(w.dir * D2R) * w.speed, vy = Math.sin(w.dir * D2R) * w.speed;
        (x += vx * TICK), (y += vy * TICK);
        out.push({ visualTime: t, position: [x, y, s.z], velocity: [vx, vy, s.vz], yaw: w.yaw, pitch: w.pitch ?? 5, crouched: !!w.duck, grounded: s.g, forwardmove: w.fwd ?? 0, sidemove: w.side ?? 0 });
      }
      return out;
    },
  };
}
/** Alternating strafes: `amp` degrees of view swing either way, one strafe a `half` seconds. */
const strafing = (speed: number, amp: number, half: number, from = 0): Step => (t) => {
  const a = ((t - from) / half) * Math.PI, sw = t < from ? 0 : 1;
  const yaw = amp * Math.sin(a - Math.PI / 2) * sw, turning = Math.cos(a - Math.PI / 2) * sw;
  return { speed, dir: yaw * 0.7, yaw, jump: true, side: sw ? (turning > 0 ? -450 : 450) : 0 };
};
export const SCENES: Record<string, Scene> = {
  idle: stepped(12, () => ({ speed: 0, dir: 0, yaw: 0, pitch: 0 })),
  run: stepped(4, () => ({ speed: 250, dir: 0, yaw: 0, fwd: 450 })),
  walk: stepped(4, () => ({ speed: 120, dir: 0, yaw: 0, fwd: 450 })),
  hop: stepped(8, strafing(400, 14, HOP)),
  fast: stepped(8, strafing(800, 24, HOP / 2)),
  /** One long left strafe after another: the view turns 200 degrees a second for a hop, then back. */
  carve: stepped(8, (t) => {
    const T = HOP * 2, u = (t % (2 * T)) / T, left = u < 1;
    const yaw = 75 * (1 - Math.cos(u * Math.PI));
    return { speed: 650, dir: yaw - (left ? 12 : -12) * Math.sin((u % 1) * Math.PI), yaw, jump: true, side: left ? -450 : 450 };
  }),
  /** Standing, a jump, a landing, standing. */
  jump: stepped(4, (t) => ({ speed: 0, dir: 0, yaw: 0, pitch: 0, jump: t > 0.995 && t < 1.005 })),
  /** Running, a jump, a landing back into the run. */
  runjump: stepped(4, (t) => ({ speed: 250, dir: 0, yaw: 0, fwd: 450, jump: t > 0.995 && t < 1.005 })),
  /** Hops, then stops on the last landing. */
  stop: stepped(5, (t) => ({ speed: t < 3 * HOP ? 420 : 420 * Math.max(0, 1 - (t - 3 * HOP) / 0.45), dir: 0, yaw: 0, jump: t < 2.5 * HOP })),
  /** A fall of 256 units onto the ground, forward speed kept. */
  drop: stepped(4, (t) => ({ speed: t < 1 ? 250 : Math.max(0, 250 - (t - 1) * 600), dir: 0, yaw: 0, pitch: 10 }), 256),
  duck: stepped(4, () => ({ speed: 0, dir: 0, yaw: 0, duck: true, pitch: 6 })),
  duckhop: stepped(6, (t, s) => ({ ...strafing(400, 14, HOP)(t, s), duck: !s.g })),
  turn: stepped(6, (t) => ({ speed: 0, dir: 0, yaw: 130 * Math.sin(t * 1.4), pitch: 0 })),
  look: stepped(4, () => ({ speed: 0, dir: 0, yaw: 0, pitch: -35 })),
  down: stepped(4, () => ({ speed: 0, dir: 0, yaw: 0, pitch: 60 })),
};

/** Views: around the bunny relative to the way it faces (deg: 0 behind it, 90 its right side, 180 its front), up, distance. */
export const VIEWS: Record<string, { az: number; el: number; d: number; aim?: number; fov?: number }> = {
  back: { az: 0, el: 8, d: 215 },
  back3: { az: 35, el: 10, d: 215 },
  back3l: { az: -35, el: 10, d: 215 },
  side: { az: 90, el: 4, d: 215 },
  sidel: { az: -90, el: 4, d: 215 },
  front: { az: 180, el: 2, d: 215 },
  front3: { az: 145, el: 4, d: 215 },
  front3l: { az: -145, el: 4, d: 215 },
  top: { az: 15, el: 55, d: 215 },
  head: { az: 150, el: 6, d: 80, aim: 66 },
  headback: { az: 25, el: 14, d: 80, aim: 66 },
  headside: { az: 90, el: 4, d: 80, aim: 66 },
  torso: { az: 150, el: 4, d: 95, aim: 50 },
  torsoback: { az: 20, el: 8, d: 95, aim: 50 },
  feet: { az: 130, el: 12, d: 80, aim: 10 },
  feetback: { az: 40, el: 12, d: 80, aim: 10 },
  /** The game's own camera (90 degrees across at 4:3), this far behind. */
  chase: { az: 0, el: 14, d: 130, aim: 45, fov: 73.74 },
  far300: { az: 20, el: 10, d: 300, aim: 38, fov: 73.74 },
  far600: { az: 20, el: 10, d: 600, aim: 38, fov: 73.74 },
};

export interface Spec {
  outfit?: string;
  loadout?: Partial<CosmeticLoadout>;
  body?: "b";
  ghost?: boolean;
  still?: boolean;
  /** The motion of v0.0.46, for the before / after strips. */
  old?: boolean;
  hidden?: boolean;
  seed?: number;
  /** A held gun (a core weapon id). */
  gun?: string;
  /** Extra pose fields from a time on, for that tick: an inspect, an attack, a shot, a reload. */
  acts?: [number, Partial<PlayerPose>][];
}
export interface Cell {
  spec: Spec;
  scene: string;
  t: number;
  view: string | { az: number; el: number; d: number; aim?: number; fov?: number };
  label?: string;
  /** "light" | "dark" | "sky" | a hex colour. */
  bg?: string;
  /** Hold the camera to the ground track (the bunny rises in frame) instead of following it up. */
  ground?: boolean;
  /** Drawn at its own pixels (no supersampling), as the game draws it. */
  raw?: boolean;
  /** Drawn at 1 / zoom of the cell's size and shown enlarged, pixels and all. */
  zoom?: number;
}

const canvas = document.getElementById("c") as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 1, 6000);
const floorU = { uBase: { value: new THREE.Color() }, uLine: { value: new THREE.Color() } };
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2),
  new THREE.ShaderMaterial({
    uniforms: floorU,
    vertexShader: `varying vec3 w; void main(){ w = (modelMatrix*vec4(position,1.)).xyz; gl_Position = projectionMatrix*viewMatrix*vec4(w,1.); }`,
    fragmentShader: `uniform vec3 uBase, uLine; varying vec3 w; void main(){ vec2 g = abs(fract(w.xz/32.0-0.5)-0.5)/fwidth(w.xz/32.0); float l = 1.0-min(min(g.x,g.y),1.0);
      gl_FragColor = vec4(mix(uBase, uLine, l * exp(-length(w.xz - cameraPosition.xz)/500.0)),1.0);
      #include <colorspace_fragment>
    }`,
  }),
);
scene.add(floor);
const BGS: Record<string, [number, number, number]> = { light: [0xe9e2d2, 0xddd5c3, 0xc3b9a4], dark: [0x1b1d23, 0x17191e, 0x2c2f38], sky: [0x9cc4e4, 0xb9b3a2, 0xa39c8b] };
function backdrop(name: string): void {
  const [bg, base, line] = BGS[name] ?? BGS.light;
  scene.background = new THREE.Color(bg);
  floorU.uBase.value.set(base);
  floorU.uLine.value.set(line);
}

export function build(s: Spec): PlayerModel {
  const outfit = s.outfit ?? "outfit-cream";
  const loadout: CosmeticLoadout = { ...DEFAULT_LOADOUT, ...(s.body === "b" ? { body: "body-b" as const } : {}), ...s.loadout };
  const m = new PlayerModel({ playerGlow: null, style: s.ghost ? "ghost" : "solid", color: s.ghost ? GHOST_COLORS.pb : undefined, outfit, loadout, seed: s.seed ?? 0.37 });
  m.setNearFade(0, 0);
  m.setOpacity(0.7);
  if (s.hidden) m.setHeldHidden(true);
  if (s.gun) m.setGun(s.gun);
  tweak(m, s);
  return m;
}
/** Item and motion switches newer than the model's own options go here, so the lab also runs on older builds. */
function tweak(m: PlayerModel, s: Spec): void {
  const b = m.bunnyModel as unknown as { motion?: { on: boolean } };
  if (s.old && b.motion) b.motion.on = false;
}

/** One model walking through a scene tick by tick (going back starts over). */
class Runner {
  model: PlayerModel;
  k = -1;
  constructor(readonly spec: Spec, readonly poses: PlayerPose[]) {
    this.model = build(spec);
  }
  at(t: number): PlayerPose {
    const want = Math.max(0, Math.min(this.poses.length - 1, Math.round(t / TICK)));
    setCosmeticsStill(!!this.spec.still);
    if (want < this.k) (this.k = -1), this.model.snap();
    while (this.k < want) {
      this.k++;
      if (this.k === 0) this.model.snap();
      const acts = this.spec.acts?.filter(([t]) => Math.round(t / TICK) === this.k).map(([, a]) => a);
      this.model.setState(acts?.length ? Object.assign({}, this.poses[this.k], ...acts) : this.poses[this.k]);
      this.model.update(this.k === 0 ? 0 : TICK);
    }
    return this.poses[want];
  }
  dispose(): void {
    this.model.dispose();
  }
}

/** The replay in ?replay= (a .bhr url) over its map, as scenes "replay@<from>:<seconds>". */
let run: { d: RunData; pose(k: number): PlayerPose } | null = null;
const replayScenes = new Map<string, Scene>();
export function sceneOf(name: string): Scene {
  if (!name.startsWith("replay@")) return SCENES[name] ?? SCENES.idle;
  let s = replayScenes.get(name);
  if (!s) {
    const [from, len] = name.slice(7).split(":").map(Number);
    const r = run!;
    const k0 = Math.round(from / r.d.interval), n = Math.round(len / r.d.interval);
    s = { len, poses: () => (cached ??= Array.from({ length: n + 1 }, (_, i) => ({ ...r.pose(Math.min(r.d.n, k0 + i)), visualTime: i * r.d.interval }))) };
    let cached: PlayerPose[] | null = null;
    replayScenes.set(name, s);
  }
  return s;
}

function aim(p: PlayerPose, v: Cell["view"], w: number, h: number, ground = false): void {
  const c = typeof v === "string" ? (VIEWS[v] ?? VIEWS.back3) : v;
  camera.fov = c.fov ?? 26;
  camera.aspect = w / h;
  const yaw = (p.yaw + 180 + c.az) * D2R, el = c.el * D2R;
  const z = (ground ? 0 : p.position[2]) + (c.aim ?? 39);
  const tx = p.position[0], ty = p.position[1];
  // Source -> three: (x, z, -y).
  camera.position.set(tx + Math.cos(yaw) * Math.cos(el) * c.d, z + Math.sin(el) * c.d, -(ty + Math.sin(yaw) * Math.cos(el) * c.d));
  camera.lookAt(tx, z, -ty);
  camera.updateProjectionMatrix();
}

let content: Promise<void> | null = null;
export function ready(): Promise<void> {
  return (content ??= (async () => {
    const map = q.get("map") ?? "bhop_eazy";
    const bsp = new Uint8Array(await (await fetch(`/${map}.bsp`)).arrayBuffer());
    if (!(await discoverPlayerContent(await sha256Hex(bsp)))) console.warn("bunny lab: no player content");
    await loadAnimRig().catch(() => null);
    if (q.has("world") || q.has("replay")) {
      const [{ Core }, { default: wasmUrl }] = await Promise.all([import("../core"), import("../wasm/bunnyhop_core.wasm?url")]);
      const core = await Core.create(new Uint8Array(await (await fetch(wasmUrl)).arrayBuffer()));
      core.loadMap(bsp);
      if (q.has("world")) {
        const { buildWorld } = await import("../render");
        const world = await buildWorld(core, renderer, { bsp });
        scene.add(world.root);
        scene.remove(floor);
      }
      if (q.has("replay")) {
        const { ReplayPlayer, tickPose } = await import("../viewer/player");
        const r = await decodeReplay(new Uint8Array(await (await fetch(q.get("replay")!)).arrayBuffer()));
        const d = new ReplayPlayer(core, r).data;
        run = { d, pose: (k) => tickPose(d, k) };
      }
    }
  })());
}

const runners = new Map<string, Runner>();
/** The runner for a spec and scene (kept: strips ask for one time after another). */
function runner(spec: Spec, sceneName: string): Runner {
  const key = JSON.stringify([spec, sceneName]);
  let r = runners.get(key);
  if (!r) {
    if (runners.size > 24) {
      const [k0, old] = runners.entries().next().value!;
      old.dispose();
      runners.delete(k0);
    }
    runners.set(key, (r = new Runner(spec, sceneOf(sceneName).poses())));
  }
  return r;
}

/** Draws one cell into the page's canvas at w x h. */
export function cell(c: Cell, w: number, h: number): HTMLCanvasElement {
  live = false;
  renderer.setSize(w, h, false);
  backdrop(c.bg ?? "light");
  const r = runner(c.spec, c.scene);
  const p = r.at(c.t);
  scene.add(r.model.root);
  aim(p, c.view, w, h, c.ground);
  floor.position.set(p.position[0], 0, -p.position[1]);
  renderer.render(scene, camera);
  scene.remove(r.model.root);
  return canvas;
}

/** A contact sheet: cells in rows, a caption under each, as a PNG data url. */
export function sheet(rows: Cell[][], o: { w?: number; h?: number; title?: string; ss?: number; rowLabels?: string[] } = {}): string {
  const w = o.w ?? 260, h = o.h ?? 340, ss = o.ss ?? 2, cap = 22, head = o.title ? 44 : 8, left = o.rowLabels ? 92 : 8;
  const cols = Math.max(...rows.map((r) => r.length));
  const out = document.createElement("canvas");
  out.width = left + cols * (w + 6) + 2;
  out.height = head + rows.length * (h + cap + 4) + 4;
  const g = out.getContext("2d")!;
  (g.fillStyle = "#f6f0e2"), g.fillRect(0, 0, out.width, out.height);
  g.fillStyle = "#1d1a16";
  if (o.title) (g.font = "600 21px system-ui"), g.fillText(o.title, 10, 29);
  g.imageSmoothingQuality = "high";
  rows.forEach((row, j) => {
    const y = head + j * (h + cap + 4);
    if (o.rowLabels) {
      g.font = "600 14px system-ui";
      (o.rowLabels[j] ?? "").split("\n").forEach((l, i) => g.fillText(l, 10, y + 20 + i * 18));
    }
    row.forEach((c, i) => {
      const x = left + i * (w + 6);
      // (The far views are shown at the pixels the game draws: no supersampling.)
      const k = c.zoom ? 1 / c.zoom : c.raw || (typeof c.view === "string" && c.view.startsWith("far")) ? 1 : ss;
      const cv = cell(c, w * k, h * k);
      g.imageSmoothingEnabled = !c.zoom;
      g.drawImage(cv, x, y, w, h);
      g.font = "13px system-ui";
      g.fillText(c.label ?? "", x + 3, y + h + 16);
    });
  });
  return out.toDataURL("image/png");
}

/** Triangles, vertices and draw calls a spec's worn meshes add (each worn mesh is one draw call). */
export function costs(spec: Spec): { name: string; triangles: number; vertices: number }[] {
  const m = build(spec);
  const out: { name: string; triangles: number; vertices: number }[] = [];
  m.root.traverse((o) => {
    const s = o as THREE.SkinnedMesh;
    if (s.isSkinnedMesh && s.visible) out.push({ name: s.name, triangles: (s.geometry.index?.count ?? s.geometry.getAttribute("position").count) / 3, vertices: s.geometry.getAttribute("position").count });
  });
  m.dispose();
  return out;
}

// ---- The live page --------------------------------------------------------------------------------------------------
let live = true;
const ui = document.getElementById("ui") as HTMLFormElement;
const EXTRA: Record<string, string[]> = { wear: ((await import("./bunny/wear").catch(() => null)) as { WEAR_IDS?: string[] } | null)?.WEAR_IDS ?? [] };
const state = { scene: q.get("scene") ?? "hop", view: q.get("view") ?? "back3", hat: q.get("hat") ?? "", back: q.get("back") ?? "", wear: q.get("wear") ?? "", outfit: q.get("outfit") ?? "outfit-cream", motion: q.get("motion") ?? "new", bg: q.get("bg") ?? "light", speed: q.get("speed") ?? "1" };
const OPTIONS: Record<keyof typeof state, string[]> = {
  scene: [...Object.keys(SCENES)],
  view: Object.keys(VIEWS),
  hat: ["", ...hatKeys().filter((k) => !k.includes("@"))],
  back: ["", ...Object.keys(BACK_KIND)],
  wear: ["", ...EXTRA.wear],
  outfit: Object.keys(COLOURWAYS),
  motion: ["new", "old"],
  bg: Object.keys(BGS),
  speed: ["1", "0.5", "0.25"],
};
let shown: Runner | null = null;
let clock = 0;
function rebuild(): void {
  shown?.model.root.removeFromParent();
  shown?.dispose();
  shown = new Runner({ outfit: state.outfit, loadout: { ...(state.hat ? { hat: state.hat } : {}), ...(state.back ? { back: state.back } : {}), ...(state.wear ? { worn: state.wear } : {}) }, old: state.motion === "old" }, sceneOf(state.scene).poses());
  scene.add(shown.model.root);
  clock = 0;
}
for (const [k, opts] of Object.entries(OPTIONS) as [keyof typeof state, string[]][]) {
  const l = document.createElement("label"), s = document.createElement("select");
  (l.textContent = k), (l.htmlFor = s.id = `ui-${k}`);
  for (const o of opts) s.add(new Option(o || "none", o, false, o === state[k]));
  s.onchange = () => ((state[k] = s.value), k === "view" || k === "bg" || k === "speed" || rebuild());
  ui.append(l, s);
}
let last = performance.now();
function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!live || !shown) return;
  renderer.setSize(innerWidth, innerHeight, false);
  clock = (clock + dt * Number(state.speed)) % sceneOf(state.scene).len;
  const p = shown.at(clock);
  backdrop(state.bg);
  floor.position.set(p.position[0], 0, -p.position[1]);
  aim(p, state.view, innerWidth, innerHeight, true);
  renderer.render(scene, camera);
}
Object.assign(window, { lab: { ready, cell, sheet, costs, build, SCENES, VIEWS, TICK, sceneOf, get run() { return run; }, scene, camera, renderer } });
void ready().then(() => {
  if (!q.has("headless")) rebuild(), requestAnimationFrame(frame);
  (window as unknown as { labReady: boolean }).labReady = true;
});
