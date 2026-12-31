// DEV ONLY gun lab (gunlab.html, not a build input): the gun registry in first person (the real GunViewmodel over a
// simple test room, so the framing reads like in game), the world / dropped models and the bunny holding one.
//
//   ?mode=fp&cells=glock:right:idle,glock:right:reload:1.1      gun:hand:clip[:t[:dur]]   clips: idle draw fire reload
//                                                               reloadEmpty inspect pump shellStart shellInsert shellEnd
//                                                               silOn silOff (the USP's silencer) idleSil (idle, on)
//   ?mode=fp&live=1&gun=m3                                      live: click / hold = fire (at the gun's cycle; the
//                                                               Thumper bursts with B), R reload, F inspect, E dry fire,
//                                                               Q draw, 1-8 guns, H hand, W walk (bob), V silencer
//                                                               (USP: on / off over the core's 3.08 s; shots then
//                                                               silenced); &silenced=1 starts with it on
//   ?mode=world&cells=glock,usp,fiveseven,m3,xm1014,p90,ak47,awp  dropped models (turntable)
//   ?mode=tp&cells=ak47/side@run,ak47/front@hop                 the bunny holding it (third person; see thirdPerson)
//   ?mode=side&camos=camo-woodland,camo-paws&guns=glock,p90,ak47,awp  gun camos (camo.ts): the guns alone from the side,
//                                                               one row of guns per camo ("none" = no camo); &yaw=20
//   &camo=camo-woodland (every first-person cell) · &camos=a,b,... (per first-person cell) · &crop=x,y,w,h (first person:
//   that part of the screen, fractions) · &bench=1 (side / first person: frame time per camo, window.__gunlab.bench)
//   &room=dark (first person: a dark indoor map's light) · &wave=0 (the 3D camo's blocks stand still) · &wire=gloves,sleeves (hands as Wireframe's lines) ·
//   &cols=3 · &labels=0 · &cross=1 (crosshair) · &glove=sport · &outfit=outfit-... · &back=robe id (&tied=1)
// window.__gunlab: { vm, seek(cell, clip, t), fire(), ... } for scripted captures (tools/viewmodel/gun-shots.ts).

import * as THREE from "three";
import { prefs } from "../../ui/settings";
import { DEFAULT_LOADOUT } from "../../loadout";
import { GUNS, gunById } from "./index";
import { GunViewmodel } from "./viewmodel";
import { ARM, ELBOW } from "./pose";
import { clearGunHolds } from "./hold";
import type { BaseClip } from "./anim";
import type { GunDef } from "./types";
import { restOnFloor, worldGunGeometry, worldGunMaterial } from "./world";
import { silencerLength } from "./silencer";
import { GunImpacts } from "./impacts";
import { GunAlone } from "./alone";
import { gunModelGeometry } from "./meshes";
import { CAMO_STYLE } from "../../camo";
import type { PlayerPose } from "../../player/pose";
import type { ContentGroup } from "../../content/manifest";

const q = new URLSearchParams(location.search);
const canvas = document.getElementById("c") as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
const labels = document.getElementById("labels")!;
const info = document.getElementById("info")!;
const mode = q.get("mode") ?? "fp";
const showLabels = q.get("labels") !== "0";
/** &wire=gloves,sleeves: the hands as Wireframe's lines. */
const wired = (p: string) => !!q.get("wire")?.split(",").includes(p);
const loadout = { ...DEFAULT_LOADOUT, glove: q.get("glove") ? `glove-${q.get("glove")}` : wired("gloves") ? "glove-wireframe" : DEFAULT_LOADOUT.glove, ...(wired("sleeves") ? { wireSleeves: true as const } : {}), ...(q.get("camo") ? { camo: q.get("camo")! } : {}), ...(q.get("back") ? { back: q.get("back")! } : {}), ...(q.get("tied") === "1" ? { robeTied: true as const } : {}) };
const cellCamos = q.get("camos")?.split(",") ?? null;
const crop = q.get("crop")?.split(",").map(Number) ?? null;

interface Cell {
  label: string;
  draw(x: number, y: number, w: number, h: number, dt: number): void;
}
let cells: Cell[] = [];
let cols = 1;

function layout(): void {
  labels.innerHTML = "";
  if (!showLabels) return;
  const W = innerWidth, H = innerHeight;
  const rows = Math.ceil(cells.length / cols);
  cells.forEach((c, i) => {
    const s = document.createElement("span");
    s.style.left = `${(i % cols) * (W / cols) + 10}px`;
    s.style.top = `${Math.floor(i / cols) * (H / rows) + 8}px`;
    s.innerHTML = c.label;
    labels.appendChild(s);
  });
}

let last = performance.now();
function frame(): void {
  const now = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const W = innerWidth, H = innerHeight;
  renderer.setSize(W, H, false);
  const rows = Math.ceil(cells.length / cols);
  const cw = Math.floor(W / cols), ch = Math.floor(H / rows);
  renderer.setScissorTest(true);
  renderer.setViewport(0, 0, W, H);
  renderer.setScissor(0, 0, W, H);
  renderer.setClearColor(0x10131a, 1);
  renderer.clear();
  cells.forEach((c, i) => {
    const x = (i % cols) * cw, y = H - (Math.floor(i / cols) + 1) * ch;
    renderer.setViewport(x, y, cw, ch);
    renderer.setScissor(x, y, cw, ch);
    c.draw(x, y, cw, ch, dt);
  });
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------------------------------------
// A test room (world space, three.js Y-up): floor grid, a back wall, a few crates, so framing and effects read.

function testRoom(): { scene: THREE.Scene; impacts: GunImpacts } {
  const scene = new THREE.Scene();
  // &room=dark: an unlit indoor map (the light one is a bright outdoor one).
  const dark = q.get("room") === "dark";
  scene.background = new THREE.Color(dark ? 0x07090d : 0x6f8fb0);
  const tex = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d")!;
    g.fillStyle = "#8b8f95";
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = "#6c7076";
    g.lineWidth = 3;
    g.strokeRect(0, 0, 128, 128);
    g.fillStyle = "#979ba1";
    g.fillRect(6, 6, 54, 54);
    g.fillRect(68, 68, 54, 54);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const floorTex = tex.clone();
  floorTex.repeat.set(16, 16);
  floorTex.needsUpdate = true;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2048, 2048), new THREE.MeshBasicMaterial({ map: floorTex, color: dark ? 0x23262c : 0xb8b2a6 }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  const wallTex = tex.clone();
  wallTex.repeat.set(16, 4);
  wallTex.needsUpdate = true;
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(2048, 512), new THREE.MeshBasicMaterial({ map: wallTex, color: dark ? 0x1a1c22 : 0xd8d2c4 }));
  wall.position.set(0, 256, -420);
  scene.add(wall);
  for (const [x, z, s] of [[-120, -250, 64], [90, -300, 96], [200, -180, 48]] as const) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), new THREE.MeshBasicMaterial({ color: dark ? 0x2a2119 : 0xa8865a }));
    b.position.set(x, s / 2, z);
    scene.add(b);
  }
  const impacts = new GunImpacts();
  scene.add(impacts.root);
  return { scene, impacts };
}

function worldCamera(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(73.74, 16 / 9, 1, 4000);
  cam.position.set(0, 64, 0);
  return cam;
}

// ---------------------------------------------------------------------------------------------
// First person

type Spec = { gun: GunDef; hand: "right" | "left"; clip: string; t: number; dur?: number; id: string };

/**
 * Silencer clips asked of a gun without one (the M4A1 borrows the Furrow, and the core doesn't simulate its suppressor:
 * crates/core game/weapons.rs): the cell says so instead of quietly showing the plain gun.
 */
const SIL_CLIPS = /^(silOn|silOff|idleSil)$/;
const unsupported = (sp: Spec) => SIL_CLIPS.test(sp.clip) && !sp.gun.silencer;

function parseCell(s: string): Spec {
  const [id, hand = "right", clip = "idle", t = "0", dur] = s.split(":");
  return { gun: gunById(id) ?? GUNS[0], hand: hand === "left" ? "left" : "right", clip, t: Number(t), dur: dur ? Number(dur) : undefined, id };
}

function seekVm(vm: GunViewmodel, sp: Spec): void {
  vm.setGun(sp.gun);
  const a = vm.anim;
  if (sp.clip === "idle") a.seek("idle", 0);
  else if (sp.clip === "silOn" || sp.clip === "silOff") a.seek("silencer", sp.t, sp.dur, false, sp.clip === "silOn");
  else if (sp.clip === "idleSil") {
    a.seek("idle", 0);
    a.silenced = true;
  }
  else if (sp.clip === "fire") a.seek("fire", sp.t);
  else if (sp.clip === "reloadEmpty") a.seek("reload", sp.t, sp.dur ?? sp.gun.timing.reload, true);
  else a.seek(sp.clip as BaseClip, sp.t, sp.dur ?? (sp.clip === "pump" ? sp.gun.timing.pump?.dur : sp.clip.startsWith("shell") ? sp.gun.timing.shells?.each : undefined));
  vm.timeScale = 0;
  vm.update(0.0001);
  // A frozen shot keeps its muzzle flash (and throws a shell) for stills.
  if (sp.clip === "fire" && q.get("flash") !== "0") vm.fx.shot(sp.t < 0.03 ? 1 : 0);
}

/** Dev tuning: &frame=fx,fy,fz,p,y,r (all guns), &elbow=rx,ry,rz,lx,ly,lz, &armk=0.75, &rplace=t,d,upx,upz (Thumper-style). */
function applyTuning(): void {
  const n = (k: string) => q.get(k)?.split(",").map(Number) ?? null;
  const f = n("frame"), e = n("elbow"), k = q.get("armk");
  for (const g of GUNS) if (f) g.frame = { o: [f[0], f[1], f[2]], a: [f[3] ?? 0, f[4] ?? 0, f[5] ?? 0] };
  if (e) {
    (ELBOW.R = [e[0], e[1], e[2]]), (ELBOW.L = [e[3], e[4], e[5]]);
    for (const g of GUNS) g.elbows = { R: ELBOW.R, L: ELBOW.L };
  }
  if (k) ARM.anchor = Number(k);
  const ro = n("ro"), lo = n("lo"), rf = n("rfwd"), lu = n("lup"), lf = n("lfwd"), ru = n("rup");
  for (const g of GUNS) {
    if (ro) g.right.o = [ro[0], ro[1], ro[2]];
    if (rf) g.right.fwd = [rf[0], rf[1], rf[2]];
    if (ru) g.right.up = [ru[0], ru[1], ru[2]];
    if (lo) g.left.o = [lo[0], lo[1], lo[2]];
    if (lf) g.left.fwd = [lf[0], lf[1], lf[2]];
    if (lu) g.left.up = [lu[0], lu[1], lu[2]];
    // &pl_<place>=ox,oy,oz,upx,upy,upz,fx,fy,fz: a reload target (mag, rack, port, tail, bolt).
    for (const pn of ["mag", "rack", "port", "tail", "bolt"] as const) {
      const v = n(`pl_${pn}`);
      if (v && g.places[pn]) g.places[pn] = { o: [v[0], v[1], v[2]], up: [v[3], v[4], v[5]], fwd: [v[6], v[7], v[8]] };
    }
    // &lth=c1,c2,c3,spread[,1]: the support thumb (last 1: closed onto the gun by the solver).
    const th = n("lth");
    if (th) {
      g.left.thumb = { c: [th[0], th[1], th[2]], spread: th[3] };
      g.left.wrap = g.left.wrap.filter((f) => f !== "Thumb");
      if (th[4]) g.left.wrap.push("Thumb");
    }
    const we = n("work");
    if (we) g.workElbow = [we[0], we[1], we[2]];
  }
  clearGunHolds();
}

function firstPerson(): void {
  applyTuning();
  const room = testRoom();
  const cam = worldCamera();
  const live = q.get("live") === "1";
  const cross = q.get("cross") === "1";
  const specs = (q.get("cells") ?? `${q.get("gun") ?? "glock"}:right:idle`).split(",").map(parseCell);
  const orbit = q.get("orbit")?.split(",").map(Number) ?? null;
  const oc = new THREE.PerspectiveCamera(35, 1, 0.1, 500);
  cols = Number(q.get("cols") ?? Math.min(specs.length, 3));
  const vms: GunViewmodel[] = [];
  const crossScene = new THREE.Scene();
  const crossCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  {
    const m = new THREE.MeshBasicMaterial({ color: 0x7dff7d });
    for (const [w, h, x, y] of [[0.012, 0.002, 0.012, 0], [0.012, 0.002, -0.012, 0], [0.002, 0.02, 0, 0.022], [0.002, 0.02, 0, -0.022]]) {
      const b = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
      b.position.set(x, y, 0);
      crossScene.add(b);
    }
  }
  cells = specs.map((sp, i) => {
    const camo = cellCamos ? cellCamos[i % cellCamos.length] : null;
    const vm = new GunViewmodel({ loadout: camo ? (camo === "none" ? { ...loadout, camo: undefined } : { ...loadout, camo }) : loadout });
    vm.blocks.wave = q.get("wave") !== "0";
    vm.debugHide = (q.get("hide") as "R" | "L" | "RL" | null) ?? null;
    vms.push(vm);
    if (live) {
      vm.setGun(sp.gun);
      vm.setSilenced(q.get("silenced") === "1");
      vm.draw();
    } else seekVm(vm, sp);
    const cell: Cell = {
      label: `<b>${sp.gun.name}</b>${camo ? ` · ${camo}` : ""}${sp.id !== sp.gun.id ? ` (as ${sp.id})` : ""} · ${sp.gun.archetype} · ${sp.clip}${sp.clip === "idle" ? "" : " " + sp.t.toFixed(2)}${unsupported(sp) ? " · <b>unsupported</b>: this gun has no silencer (not simulated by the core)" : ""}`,
      draw: (_x, _y, w, h, dt) => {
        cam.aspect = w / h;
        if (crop) {
          const W0 = 1000 * (w / h), H0 = 1000;
          cam.setViewOffset(W0, H0, crop[0] * W0, crop[1] * H0, crop[2] * W0, crop[3] * H0);
          vm.camera.setViewOffset(W0, H0, crop[0] * W0, crop[1] * H0, crop[2] * W0, crop[3] * H0);
          cam.aspect = (crop[2] * W0) / (crop[3] * H0);
        }
        cam.updateProjectionMatrix();
        const hand = prefs.get().viewmodel.hand;
        if (hand !== sp.hand) prefs.update((p) => (p.viewmodel.hand = sp.hand));
        if (live) liveStep(vm, dt);
        else vm.update(0);
        room.impacts.update(dt);
        renderer.render(room.scene, cam);
        vm.render(renderer, cam);
        if (orbit) {
          // Debug: the same posed viewmodel from an orbit around the gun's grip (yaw, pitch, distance in Source units).
          const W = vm.bonesW, o = vm.partIndex("Gun") * 12, g = vm.def!.right.o;
          const c = new THREE.Vector3(W[o] * g[0] + W[o + 1] * g[1] + W[o + 2] * g[2] + W[o + 3], W[o + 4] * g[0] + W[o + 5] * g[1] + W[o + 6] * g[2] + W[o + 7], W[o + 8] * g[0] + W[o + 9] * g[1] + W[o + 10] * g[2] + W[o + 11]);
          c.add(new THREE.Vector3(orbit[3] ?? 0, orbit[4] ?? 0, orbit[5] ?? 0)).applyMatrix4(vm["root"].matrix);
          const yaw = (orbit[0] * Math.PI) / 180, pitch = (orbit[1] * Math.PI) / 180, d = orbit[2];
          // Around the camera's frame: yaw 0 = from the camera, 90 = from the left.
          const camQ = cam.quaternion;
          const off = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch) * -d, Math.sin(pitch) * d, Math.cos(yaw) * Math.cos(pitch) * d).applyQuaternion(camQ);
          oc.position.copy(c).add(off);
          oc.up.set(0, 1, 0).applyQuaternion(camQ);
          oc.lookAt(c);
          oc.aspect = w / h;
          oc.updateProjectionMatrix();
          renderer.setClearColor(0x3a4152, 1);
          renderer.clear();
          renderer.render(vm.scene, oc);
        }
        if (cross) {
          crossCam.left = -w / h;
          crossCam.right = w / h;
          crossCam.updateProjectionMatrix();
          renderer.autoClear = false;
          renderer.render(crossScene, crossCam);
          renderer.autoClear = true;
        }
      },
    };
    return cell;
  });
  layout();
  const lab = {
    vms,
    room,
    seek: (i: number, s: string) => seekVm(vms[i], parseCell(s)),
    fire: (i = 0) => fireOnce(vms[i]),
    reload: (i = 0, empty = false) => reload(vms[i], empty),
    inspect: (i = 0) => vms[i].inspect(),
    draw: (i = 0) => vms[i].draw(),
    dry: (i = 0) => vms[i].dryFire(),
    /** The silencer on / off over `dur` (default the core's 3.08 s), `at` seconds in; false: this gun has none. */
    silencer: (i: number, on: boolean, dur?: number, at = 0) => (vms[i].def?.silencer ? (vms[i].silencer(on, dur ?? silencerLength(vms[i].def!), at), true) : false),
    gun: (i: number, id: string) => {
      vms[i].setGun(gunById(id) ?? GUNS[0]);
      vms[i].draw();
    },
    hold: { fire: false },
    stats: () => vms.map((v) => v.lastUpdateMs),
  };
  Object.assign(window, { __gunlab: lab });
  if (live) installLive(vms[0], lab.hold);
}

// Live harness: fires at the gun's cycle while held, bursts, reloads, a shotgun's shells one by one, impacts on the wall.
let walk = false;
let fireHeld = false;
let burst = false;
let nextShot = 0;
let shellsLeft = 0;
let clip = 0;
let now = 0;
const burstQueue: number[] = [];

function fireOnce(vm: GunViewmodel): void {
  vm.fire(vm.anim.silenced);
  const room = (window as unknown as { __gunlab: { room: { impacts: GunImpacts } } }).__gunlab.room;
  // A hit on the floor ahead, around where the crosshair meets it (Source space: forward = +y here).
  const sx = (Math.random() - 0.5) * 16, sy = 150 + (Math.random() - 0.5) * 20;
  room.impacts.hit([sx, sy, 0], [0, 0, 1], Math.random() < 0.3 ? "metal" : "concrete", { from: [6, 18, 58], button: Math.random() < 0.2 });
}

function reload(vm: GunViewmodel, empty: boolean): void {
  const def = vm.def!;
  if (def.timing.shells) {
    vm.anim.shellStart();
    shellsLeft = Math.max(1, def.timing.ammo - clip);
    nextShell = def.timing.shells.start;
  } else vm.reload(def.timing.reload ?? 2, empty);
  clip = def.timing.ammo;
}
let nextShell = Infinity;

function liveStep(vm: GunViewmodel, dt: number): void {
  now += dt;
  const def = vm.def!;
  if (nextShell !== Infinity) {
    nextShell -= dt;
    if (nextShell <= 0) {
      if (shellsLeft > 0) {
        vm.anim.shellInsert();
        shellsLeft--;
        nextShell = def.timing.shells!.each;
      } else {
        vm.anim.shellEnd();
        nextShell = Infinity;
      }
    }
  }
  while (burstQueue.length && burstQueue[0] <= now) {
    burstQueue.shift();
    fireOnce(vm);
  }
  if (fireHeld && now >= nextShot && !vm.anim.busy) {
    if (burst && def.timing.burst) {
      for (let i = 0; i < def.timing.burst.n; i++) burstQueue.push(now + i * def.timing.burst.gap);
      nextShot = now + 0.5;
    } else {
      fireOnce(vm);
      nextShot = now + def.timing.cycle;
    }
    nextShell = Infinity;
    if (def.cls === "pistol") fireHeld = false;
  }
  vm.update(dt, walk ? walkFeel(now) : null);
}

function walkFeel(t: number): number[] {
  const b = Math.sin(t * 7.8);
  return [1, 0, 0, b * 0.25, 0, 1, 0, Math.cos(t * 3.9) * 0.35, 0, 0, 1, -Math.abs(b) * 0.4];
}

function installLive(vm: GunViewmodel, _hold: { fire: boolean }): void {
  addEventListener("mousedown", () => (fireHeld = true));
  addEventListener("mouseup", () => (fireHeld = false));
  addEventListener("keydown", (e) => {
    if (e.code === "KeyR") reload(vm, false);
    else if (e.code === "KeyF") vm.inspect();
    else if (e.code === "KeyE") vm.dryFire();
    else if (e.code === "KeyQ") vm.draw();
    else if (e.code === "KeyV" && !vm.anim.busy) {
      if (vm.def?.silencer) vm.silencer(!vm.anim.silenced, silencerLength(vm.def));
      else info.textContent = `${vm.def?.name ?? "This gun"} has no silencer (unsupported: the core doesn't simulate one)`;
    }
    else if (e.code === "KeyB") {
      burst = !burst;
      vm.anim.modeToggle();
    } else if (e.code === "KeyW") walk = !walk;
    else if (e.code === "KeyH") prefs.update((p) => (p.viewmodel.hand = p.viewmodel.hand === "left" ? "right" : "left"));
    else if (/^Digit[1-8]$/.test(e.code)) {
      vm.setGun(GUNS[Number(e.code.slice(5)) - 1] ?? GUNS[0]);
      vm.draw();
    }
  });
  Object.assign((window as unknown as { __gunlab: object }).__gunlab, {
    hold: (on: boolean) => (fireHeld = on),
    setBurst: (on: boolean) => (burst = on),
    reloadShells: (n: number) => {
      clip = vm.def!.timing.ammo - n;
      reload(vm, false);
    },
  });
  info.textContent = "click: fire · R reload · F inspect · E dry fire · Q draw · B burst · W walk · H hand · 1-6 guns";
}

// ---------------------------------------------------------------------------------------------
// World (dropped) models: a slow turntable on a floor tile.

function worldModels(): void {
  const ids = (q.get("cells") ?? GUNS.map((g) => g.id).join(",")).split(",");
  cols = Number(q.get("cols") ?? Math.min(ids.length, 3));
  const mat = worldGunMaterial();
  cells = ids.map((id) => {
    const def = gunById(id) ?? GUNS[0];
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x2a3140);
    const root = new THREE.Group();
    root.rotation.x = -Math.PI / 2; // Source Z-up
    scene.add(root);
    const m = new THREE.Mesh(worldGunGeometry(def), mat);
    // &held=1: upright (as held), else lying on the floor like a dropped weapon.
    if (q.get("held") === "1") m.position.set(0, 0, 4);
    else restOnFloor(m, def, [0, 0, 0], 0);
    root.add(m);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 32), new THREE.MeshBasicMaterial({ color: 0x3b4456 }));
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);
    const cam = new THREE.PerspectiveCamera(30, 1, 1, 1000);
    const yaw0 = Number(q.get("yaw") ?? 35);
    let t = 0;
    return {
      label: `<b>${def.name}</b> · ${def.archetype}`,
      draw: (_x, _y, w, h, dt) => {
        t += dt;
        const len = def.cls === "pistol" ? 9 : def.cls === "smg" ? 16 : 26;
        const yaw = ((yaw0 + (q.get("spin") === "1" ? t * 30 : 0)) * Math.PI) / 180;
        const d = len * 2.1;
        cam.position.set(Math.sin(yaw) * d * 0.6, d * 1.1, Math.cos(yaw) * d * 0.6);
        cam.lookAt(def.cls === "pistol" ? 2.5 : def.cls === "smg" ? 0 : 6, 0, 0);
        cam.aspect = w / h;
        cam.updateProjectionMatrix();
        renderer.render(scene, cam);
      },
    } satisfies Cell;
  });
  layout();
}

// ---------------------------------------------------------------------------------------------
// Camos: the guns alone (first-person detail, the viewmodel's material with the camo), from the left a little above.

function sideModels(): void {
  const camos = (q.get("camos") ?? "none").split(",");
  const guns = (q.get("guns") ?? "glock,p90,ak47,awp").split(",").map((id) => gunById(id) ?? GUNS[0]);
  cols = Number(q.get("cols") ?? guns.length);
  const yaw = (Number(q.get("yaw") ?? 18) * Math.PI) / 180;
  const pitch = (Number(q.get("pitch") ?? 12) * Math.PI) / 180;
  // (&swing=45: it rocks that far to both sides, once in 5 s.)
  const swing = () => (Number(q.get("swing") ?? 0) * Math.PI * Math.sin((performance.now() / 5000) * 2 * Math.PI)) / 180;
  const cam = new THREE.PerspectiveCamera(20, 1, 1, 2000);
  cells = camos.flatMap((camo) =>
    guns.map((def) => {
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x232833);
      const root = new THREE.Group();
      root.rotation.x = -Math.PI / 2; // Source Z-up
      scene.add(root);
      const geo = gunModelGeometry(def);
      const alone = new GunAlone({ cheap: q.get("potato") === "1" });
      alone.show(def, camo === "none" ? null : camo);
      root.add(alone.root);
      if (!geo.boundingBox) geo.computeBoundingBox();
      const b = geo.boundingBox!;
      const c = new THREE.Vector3((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2, -(b.min.y + b.max.y) / 2);
      const len = Math.max(b.max.x - b.min.x, (b.max.z - b.min.z) * 1.6);
      return {
        label: `<b>${def.name}</b> · ${camo}`,
        draw: (_x, _y, w, h) => {
          cam.aspect = w / h;
          const t = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
          const d = Math.max((len * 0.56) / (t * cam.aspect), ((b.max.z - b.min.z) * 0.75) / t);
          const y = yaw + swing();
          cam.position.set(c.x - Math.sin(y) * d * Math.cos(pitch), c.y + Math.sin(pitch) * d, c.z - Math.cos(y) * d * Math.cos(pitch));
          cam.lookAt(c);
          cam.updateProjectionMatrix();
          renderer.render(scene, cam);
        },
      } satisfies Cell;
    }),
  );
  layout();
}

// ---------------------------------------------------------------------------------------------
// Third person: the bunny holding the gun.

/** How the bunny moves in a third-person cell (Source units, seconds): what other players and ghosts are seen doing. */
const HOP = (2 * 301.993) / 800;
function tpPose(state: string, t: number): PlayerPose {
  const run = (speed: number, side = 0) => ({ position: [speed * t, side * t, 0], velocity: [speed, side, 0], yaw: 0, pitch: 0, crouched: false, grounded: true });
  if (state === "run") return { ...run(250), forwardmove: 450 };
  if (state === "side") return { ...run(0, 250), sidemove: -450 };
  if (state === "duck") return { ...run(0), crouched: true };
  if (state === "up") return { ...run(0), pitch: -40 };
  if (state === "down") return { ...run(0), pitch: 40 };
  if (state === "jump" || state === "hop") {
    // hop: bhops at 400 u/s with an air strafe per jump (the view turns with it).
    const u = t % HOP, n = Math.floor(t / HOP), v = state === "hop" ? 400 : 0, s = Math.PI / HOP;
    const yaw = state === "hop" ? 18 * Math.cos(t * s) : 0;
    const grounded = u < 1 / 66;
    return { position: [v * t, 0, grounded ? 0 : 301.993 * u - 400 * u * u], velocity: [v, 0, 301.993 - 800 * u], yaw, pitch: 4, crouched: false, grounded, sidemove: state === "hop" ? (n % 2 ? -450 : 450) : 0, jumped: u < 1 / 66 && t > 0 };
  }
  return run(0);
}

// &cells=ak47/side@run,ak47/front@hop,...   gun / view @ state; views front side back q (three-quarter) arms (close on the
//                                           gun); states idle run side jump hop duck up down
// &t=1.2 seconds of it before the still; &anim=1 plays on; &content=<manifest>.json: the CS:S animations from the dev
// content cache (else the procedural ones). window.__gunlab.step(dt) steps every cell (captures).
async function thirdPerson(): Promise<void> {
  const { PlayerModel } = await import("../../player/model");
  if (q.get("content")) {
    const { setPlayerContent } = await import("../../content/player");
    const { loadAnimRig } = await import("../../player/studio/loader");
    const m = (await (await fetch(`/content-manifests/${q.get("content")}`)).json()) as { optional?: { player?: ContentGroup } };
    if (m.optional?.player) setPlayerContent({ group: m.optional.player, base: "" });
    await loadAnimRig();
  }
  const specs = (q.get("cells") ?? "front,side,back").split(",").map((c) => {
    const [a, state = "idle"] = c.split("@"), [g, v] = a.includes("/") ? a.split("/") : [q.get("gun") ?? "glock", a];
    return { def: gunById(g) ?? GUNS[0], view: v, state };
  });
  cols = Number(q.get("cols") ?? specs.length);
  const steps: ((dt: number, extra?: Partial<PlayerPose>) => void)[] = [];
  const models: InstanceType<typeof PlayerModel>[] = [];
  const anim = q.get("anim") === "1";
  cells = specs.map(({ def, view: v, state }) => {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x4a5468);
    const floor = new THREE.GridHelper(4096, 128, 0x5b667c, 0x55607a);
    scene.add(floor);
    const m = new PlayerModel({ style: q.get("ghost") === "1" ? "ghost" : "solid", model: "bunny", loadout, outfit: q.get("outfit") ?? undefined });
    models.push(m);
    m.setGun(def.id);
    m.setGunSilencer(q.get("silenced") === "1");
    scene.add(m.root);
    let t = 0, first = true;
    const step = (dt: number, extra?: Partial<PlayerPose>) => {
      t += first ? 0 : dt;
      m.setState({ ...tpPose(state, t), ...extra });
      if (first) (m.snap(), (first = false));
      m.update(dt);
    };
    step(1 / 60);
    for (let k = Number(q.get("t") ?? 1.2); k > 0; k -= 1 / 60) step(1 / 60);
    steps.push(step);
    const cam = new THREE.PerspectiveCamera(24, 1, 1, 4000);
    // The model faces +x (three.js x): front looks back along it, side sees its right (gun) side.
    const yaw = { front: Math.PI / 2, side: 0, left: Math.PI, back: -Math.PI / 2, q: Math.PI * 0.2, arms: Math.PI * 0.12, armsl: Math.PI * 0.85, armsf: Math.PI / 2 }[v] ?? 0;
    const close = v.startsWith("arms");
    return {
      label: `<b>${def.name}</b> · ${v} · ${state}`,
      draw: (_x, _y, w, h, dt) => {
        if (anim) step(dt);
        const d = close ? 115 : 235, p = m.root.position, y = p.y, duck = state === "duck" ? -14 : 0;
        const x = p.x + (close ? 16 : 10);
        cam.position.set(x + Math.sin(yaw) * d, y + (close ? 58 : 50) + duck, p.z + Math.cos(yaw) * d);
        cam.lookAt(x, y + (close ? 52 : 40) + duck, p.z);
        cam.aspect = w / h;
        cam.updateProjectionMatrix();
        renderer.render(scene, cam);
      },
    } satisfies Cell;
  });
  Object.assign(window, { __gunlab: { models, step: (dt: number, extra?: Partial<PlayerPose>) => steps.forEach((s) => s(dt, extra)) } });
  layout();
}

// &bench=1: frame time of the first-person gun per camo (one per kind, and none), in game framing and zoomed in (the gun
// over most of the screen: the per-pixel worst case). CPU wall time of N frames each ended by a 1-pixel readback, so
// the GPU work is inside it. window.__gunlab.bench(n) -> { [camo]: { game, zoom } } in ms per frame.
if (q.get("bench") === "1")
  Object.assign(window, {
    __gunlab: {
      bench: async (n = 200) => {
        const kinds = new Map<string, string>();
        for (const [id, st] of Object.entries(CAMO_STYLE)) if (![...kinds.values()].includes(st.kind)) kinds.set(id, st.kind);
        const room = testRoom();
        const cam = worldCamera();
        renderer.setSize(1920, 1080, false);
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, 1920, 1080);
        cam.aspect = 16 / 9;
        const px = new Uint8Array(4);
        const gl = renderer.getContext();
        const out: Record<string, { kind: string; game: number; zoom: number }> = {};
        for (const id of ["none", ...kinds.keys()]) {
          const vm = new GunViewmodel({ loadout: { ...loadout, camo: id === "none" ? undefined : id } });
          vm.setGun(gunById("ak47")!);
          vm.anim.seek("idle", 0);
          const res = { kind: id === "none" ? "none" : kinds.get(id)!, game: 0, zoom: 0 };
          for (const zoom of [false, true]) {
            if (zoom) (cam.setViewOffset(1600, 900, 700, 420, 600, 338), vm.camera.setViewOffset(1600, 900, 700, 420, 600, 338));
            else (cam.clearViewOffset(), vm.camera.clearViewOffset());
            cam.updateProjectionMatrix();
            const frame = () => {
              vm.update(1 / 60);
              renderer.render(room.scene, cam);
              vm.render(renderer, cam);
              gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
            };
            for (let i = 0; i < 20; i++) frame();
            const t0 = performance.now();
            for (let i = 0; i < n; i++) frame();
            res[zoom ? "zoom" : "game"] = +((performance.now() - t0) / n).toFixed(3);
          }
          out[id] = res;
          vm.dispose();
        }
        return out;
      },
    },
  });
else if (mode === "side") sideModels();
else if (mode === "world") worldModels();
else if (mode === "tp") await thirdPerson();
else firstPerson();
addEventListener("resize", layout);
requestAnimationFrame(frame);
