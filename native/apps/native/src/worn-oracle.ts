// What else the website's bunny wears (player/bunny/wear.ts): which mesh each loadout draws and where (prebuild-parts.ts
// bunnyParts), and the hanging parts' springs over a scripted run (WearMotion). worn_tests.cpp picks and swings the same.
import { writeFile } from "node:fs/promises";
import { loadoutFor, packLoadoutExt } from "../../web/src/loadout";
import { bunnyParts } from "../../web/src/player/bunny/prebuild-parts";
import { rig as bunnyRig } from "../../web/src/player/bunny/rig";
import { WEAR_IDS, wearFor, WearMotion, type WearFit } from "../../web/src/player/bunny/wear";
import { wornDigest, writeWorn } from "./export-worn";

// (Read by the website's motionScale each time it is asked.)
const reduced = { matches: false };
Object.defineProperty(globalThis, "matchMedia", { value: () => reduced });

const rig = bunnyRig();
const rigBones = rig.names.length;
const floats = (a: Float32Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString("base64");

const exported = writeWorn(() => {});
// By what it looks like: the website keeps a key per build even where an outfit wears one for both.
const meshOf = new Map(
  Object.entries(exported.fits).map(([key, mesh]) => {
    const [id, look, body, hood, over] = key.split("|");
    return [wornDigest(wearFor([id], { look, body, hood, over } as WearFit)!), mesh];
  }),
);
const OUTFITS = ["outfit-cream", "outfit-tek", "outfit-plush", "outfit-bune"];
const HATS = [undefined, "hat-ponytail", "hat-long"];
const BACKS = [undefined, "back-buoy", "back-robe", "back-medal"];

/** Every loadout that changes what is drawn, with what the website draws on it. */
function looks() {
  const out = [];
  for (const outfit of OUTFITS)
    for (const body of ["body-a", "body-b"])
      for (const hat of HATS)
        for (const back of BACKS)
          for (const worn of [undefined, ...WEAR_IDS]) {
            const loadout = loadoutFor({ body, hat, back, worn });
            const parts = bunnyParts(outfit, loadout);
            out.push({
              continuation: packLoadoutExt(loadout),
              worn: worn ?? "",
              look: parts.look,
              body: parts.body,
              hoodDown: parts.hood === "down",
              back: back ?? "",
              mesh: parts.wear ? meshOf.get(wornDigest(wearFor([parts.wear.id], parts.wear.fit)!))! : null,
            });
          }
  return out;
}

/** A small turn about each axis in time and a drift, a bone at its own pace: a posed body's skinning matrices. */
function body(time: number): Float32Array {
  const S = new Float32Array(rigBones * 12);
  for (let bone = 0; bone < rigBones; bone++) {
    const a = 0.35 * Math.sin(time * (2 + (bone % 5) * 0.7) + bone),
      b = 0.25 * Math.sin(time * 3.1 + bone * 1.7);
    const ca = Math.cos(a),
      sa = Math.sin(a),
      cb = Math.cos(b),
      sb = Math.sin(b);
    S.set([cb, -sb * ca, sb * sa, 0.6 * a, sb, cb * ca, -cb * sa, 0.4 * b, 0, sa, ca, 1.5 * a * b], bone * 12);
  }
  return S;
}

interface Frame {
  dt: number;
  snap: boolean;
  still: boolean;
  reduced: boolean;
  grounded: boolean;
  yaw: number;
  velocity: [number, number, number];
  time: number;
}

/** Hops with strafes, a long fall, a stand, a snap, reduced motion and Potato's stillness, at mixed frame rates. */
function script(): Frame[] {
  const frames: Frame[] = [];
  let time = 3,
    vz = 0,
    yaw = 20;
  for (let i = 0; i < 520; i++) {
    const dt = i === 0 ? 0 : [1 / 60, 1 / 144, 1 / 240, 1 / 30][Math.floor(i / 40) % 4];
    time += dt;
    const standing = i > 330 && i < 380;
    const hop = (time * 1.5) % 1;
    const falling = i > 250 && i <= 330;
    vz = standing ? 0 : falling ? vz - 800 * dt : 301.993 - 604 * hop;
    yaw += 90 * Math.sin(time * 4) * dt;
    const speed = standing ? 0 : 320 + i * 2.4;
    const heading = ((yaw + 12) * Math.PI) / 180;
    frames.push({
      dt,
      snap: i === 0 || i === 200,
      still: i > 440 && i < 450,
      reduced: i > 460,
      grounded: standing || (!falling && hop < 0.03),
      yaw,
      velocity: [Math.cos(heading) * speed, Math.sin(heading) * speed, vz],
      time,
    });
  }
  return frames;
}

const frames = script();
const bodies = frames.map((frame) => body(frame.time));
const runs = Object.entries(exported.bones)
  .filter(([, bones]) => bones.length)
  .map(([mesh]) => {
    const [id, look, build, hood, over] = mesh.slice("worn:".length).split("|");
    const worn = wearFor([id], { look, body: build, hood, over } as WearFit)!;
    const motion = new WearMotion(worn.bones, rigBones);
    const skins = new Float32Array(frames.length * worn.bones.length * 12);
    frames.forEach((frame, i) => {
      reduced.matches = frame.reduced;
      motion.update({
        dt: frame.dt,
        snap: frame.snap,
        still: frame.still,
        S: bodies[i],
        yaw: (frame.yaw * Math.PI) / 180,
        vel: frame.velocity,
        grounded: frame.grounded,
        time: frame.time,
      });
      skins.set(motion.M, i * motion.M.length);
    });
    return { mesh, skins: floats(skins) };
  });

const allBodies = new Float32Array(frames.length * rigBones * 12);
bodies.forEach((S, i) => allBodies.set(S, i * S.length));
await writeFile(
  process.argv[2],
  JSON.stringify({ rigBones, worn: exported, looks: looks(), frames, bodies: floats(allBodies), runs }),
);
console.log(`worn: ${WEAR_IDS.length} items, ${runs.length} with hanging parts over ${frames.length} frames`);
