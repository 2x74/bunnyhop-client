// Build-time only: compile the site's original meshes, material recipes and procedural pose clips.
// Runtime gameplay uses C++/OpenGL and Rust; this compiler is never embedded in the application.
import { mkdir, writeFile, rm } from "node:fs/promises";
import * as THREE from "three";
import { deflateSync } from "node:zlib";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { Builder } from "../../web/src/player/bunny/builder";
import { concat, rig as bunnyRig } from "../../web/src/player/bunny/rig";
import { BunnyProcedural } from "../../web/src/player/bunny/procedural";
import {
  CAPE_ITEM,
  CAPE_LENGTH,
  COSMETICS,
  HAIR_HATS,
  HAIR_LENGTH,
  LENGTH_HATS,
  MEDAL_CODES,
  MEDAL_ITEM,
  ROBE_ITEM,
} from "../../web/src/progression";
import { COLOURWAYS } from "../../web/src/player/bunny/palettes";
import { garmentPatternUniforms, setGarmentPattern } from "../../web/src/player/fabric";
import { hatGeometry, headwearKey } from "../../web/src/player/bunny/hats";
import { hatFit } from "../../web/src/player/bunny/hat-fit";
import { HAIR_RANGE, SPRUNG_HATS } from "../../web/src/player/hair-fx";
import { ensureHeadwear } from "../../web/src/player/hat-detail";
import { BACK_KIND, backGeometry, backKey, backRigOf, type BackFit } from "../../web/src/player/bunny/backs";
import type { BackRig } from "../../web/src/player/back-fx";
import { sleeveAnchor } from "../../web/src/player/bunny/robe";
import { fpRobeGeometry, fpRobeUniform } from "../../web/src/viewmodel/robe-sleeves";
import { dressedBody } from "../../web/src/viewmodel/chase/tp-blade";
import { blockData, shellShaders, wireData, stoneData } from "./export-shells";
import { designMetadata, metals, metalMarks } from "./export-designs";
import { ensureBladeEdges, ensureGunEdges } from "../../web/src/viewmodel/chase/edges";
import { bakeGunAO } from "../../web/src/viewmodel/guns/ao";
import { writePlayerMaterials } from "./export-player-materials";
import { writeHopEffects } from "./export-hop-effects";
import { assertPortableDirectory } from "./glsl-portable";
import { writeCharms } from "./export-charms";
import { knifeRigData } from "./knife-rig-data";
import { heldStill, knifeGrip, knifeRest } from "./export-knife-rests";
import { BODY_FITS, bodyWithMarkLast, writeSmallPrints, writeWorn } from "./export-worn";
import { crownGeometry } from "../../web/src/player/bunny/crown";
import { vmRig } from "../../web/src/viewmodel/rig";
import { baseAction, VmProcedural, PROC_DURATION, type VmAction } from "../../web/src/viewmodel/procedural";
import { buildFpHands } from "../../web/src/viewmodel/gloves/fp";
import { fpCtx, tpCtx } from "../../web/src/viewmodel/knives/ctx";
import { inspectSetFor } from "../../web/src/viewmodel/inspects/index";
import { Arm } from "../../web/src/viewmodel/inspects/kit";
import { quietCheck } from "../../web/src/viewmodel/inspects/quiet";
import type { InspectClip } from "../../web/src/viewmodel/inspects/types";
import type { KnifeDef } from "../../web/src/viewmodel/knives/types";
import { silencerLength } from "../../web/src/viewmodel/guns/silencer";
import { KnifeHold } from "../../web/src/viewmodel/knives/hold";
import { KNIVES } from "../../web/src/viewmodel/knives/index";
import { gunFpCtx, gunRig } from "../../web/src/viewmodel/guns/rig";
import { GunPoser } from "../../web/src/viewmodel/guns/pose";
import { HOLSTER_TIME, type GunAnimator } from "../../web/src/viewmodel/guns/anim";
import { GUNS, gunById } from "../../web/src/viewmodel/guns/index";
import type { GunDef } from "../../web/src/viewmodel/guns/types";
import {
  bunnyGunGeometry,
  bunnyHold,
  dressedGunGeometry,
  bunnySilencerGeometry,
  worldGunGeometry,
} from "../../web/src/viewmodel/guns/meshes";
import { fistFrames } from "../../web/src/player/bunny/gun-hold";
import { holdData } from "./gun-hold-data";
import { FINISH_STYLE, GLOVE_STYLE, GLOVE_STYLE_IDS, HAIR_DEFAULT, HILT_SKIN } from "../../web/src/loadout";
import { FINISH_CODE, setFinishShape } from "../../web/src/viewmodel/finishes/shader";
import { HILT_KIND_CODE } from "../../web/src/viewmodel/hilts/glsl";
import { camoZoneColor } from "../../web/src/viewmodel/guns/camo";
import { CAMO_KIND_CODE, CAMO_STAMP_CODE, CAMO_STYLE } from "../../web/src/camo";
import { clampFingers } from "../../web/src/viewmodel/fingers";
import { WHIRL_FLICK } from "../../web/src/viewmodel/knives/whirligig";
// The knives' wall-clock motion (the bayonets' idle sway, the Whirligig's thumb flicks) reads performance.now(). Freeze
// it so the baked clips don't depend on when they were built; native adds the spinner's flicks at runtime.
Object.defineProperty(performance, "now", { value: () => 0, configurable: true });
const directory = resolve(process.argv[2] ?? "target/native-assets");
/** A switch away from a gun lowers it out of view over this long (guns/presenter.ts GUN_LOWER). */
const GUN_LOWER_SECONDS = HOLSTER_TIME;
/** The dry fire's twitch and trigger squeeze (guns/anim.ts overlays). */
const DRY_FIRE_SECONDS = 0.5;
/**
 * The grip idle's poses at full strength (guns/anim.ts overlays): the trigger finger eased off the trigger, the support
 * fingers relaxed. Native blends toward them by how far the idle has them.
 */
const GRIP_INDEX_OFF = 0.28;
const GRIP_LEFT_OPEN = 0.3;
// The camo codes' bits in the client's player program key (player_program_key.hpp): kinds plus one in 5 bits, stamps
// in 3. A code past its field would compile another camo's program, so the export stops instead.
const PROGRAM_CAMO_KINDS = 31;
const PROGRAM_CAMO_STAMPS = 8;
for (const [name, code] of Object.entries(CAMO_KIND_CODE))
  if (code >= PROGRAM_CAMO_KINDS) throw new Error(`Camo kind ${name} (${code}) needs a wider program key`);
for (const [name, code] of Object.entries(CAMO_STAMP_CODE))
  if (code >= PROGRAM_CAMO_STAMPS) throw new Error(`Camo stamp ${name} (${code}) needs a wider program key`);
// Floats per vertex: position 3, normal 3, partColor 3, skinIndex 4, skinWeight 4, accent 1, finishUV 4, headwear 1.
const STRIDE = 26;
/** Four-float attributes only some meshes carry, each exported as a buffer of its own (NativeViewmodel extra_location). */
/** The Cape lengths native carries (percent steps from the shortest); the website builds every 5. */
const NATIVE_CAPE_STEP = 20;
const EXTRA_ATTRIBUTES = ["backfx", "hairRoot", "edgeDist"] as const;
const meshes: Record<string, any> = {},
  entries: Record<string, any> = {};
/** Each distinct array once: [floats, floats in a row or 0, compressed bytes], in file order (native_model_data.hpp). */
const pieces: [number, number, number][] = [];
const packed: Buffer[] = [];
const blobs = new Map<string, number>();
let byteOffset = 0;
/**
 * The rows as planes: per column the four bytes of each value in a plane of their own, each value the difference from
 * the row above. Lossless, and a quarter smaller than the rows compressed as they are.
 */
function packPlanes(v: Float32Array, stride: number): Uint8Array {
  const words = new Uint32Array(v.buffer, v.byteOffset, v.length);
  const rows = v.length / stride;
  const planes = new Uint8Array(v.byteLength);
  for (let column = 0; column < stride; column++) {
    const at = column * 4 * rows;
    for (let row = 0; row < rows; row++) {
      const above = row ? words[(row - 1) * stride + column] : 0;
      const value = (words[row * stride + column] - above) >>> 0;
      planes[at + row] = value & 255;
      planes[at + rows + row] = (value >>> 8) & 255;
      planes[at + rows * 2 + row] = (value >>> 16) & 255;
      planes[at + rows * 3 + row] = value >>> 24;
    }
  }
  return planes;
}
/** Adds the array unless it is there already, and returns its byte offset in the unpacked bundle. */
const putUnique = (v: Float32Array, stride = 0) => {
  if (!v.length) return 0;
  const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  const key = createHash("sha256").update(bytes).digest("hex");
  const at = blobs.get(key);
  if (at !== undefined) return at;
  const compressed = deflateSync(stride ? packPlanes(v, stride) : bytes, { level: 9 });
  const offset = byteOffset;
  pieces.push([v.length, stride, compressed.length]);
  packed.push(compressed);
  byteOffset += v.byteLength;
  blobs.set(key, offset);
  return offset;
};
// The triangular working arrays are large, especially for the hundreds of back fits. Let Bun release
// the scratch space between groups instead of keeping it through the last fit on large build hosts.
let meshCount = 0;
function geometry(name: string, source: any) {
  if (++meshCount % 32 === 0) Bun.gc(true);
  // The website indexes the bunny, its headwear and back items (builder.ts indexExact); expanding the index gives back
  // the triangle soup they were built as, which the indexing below expects.
  const g = source.index ? source.toNonIndexed() : source;
  const p = g.getAttribute("position"),
    n = g.getAttribute("normal"),
    c = g.getAttribute("partColor"),
    a = g.getAttribute("accent"),
    ids = g.getAttribute("skinIndex"),
    weights = g.getAttribute("skinWeight"),
    finish = g.getAttribute("finishUV"),
    headwear = g.getAttribute("headwear"),
    gunCamo = g.getAttribute("gunCamo");
  const extras = EXTRA_ATTRIBUTES.filter((attribute) => g.getAttribute(attribute));
  // Body meshes are weapon-free: selected TP weapons render as separate parts.
  if (name.startsWith("body:")) {
    const knifeBone = bunnyRig().index("bunny.Knife");
    for (let i = 0; i < p.count; i++)
      for (let j = 0; j < 4; j++)
        if (ids.array[i * 4 + j] === knifeBone && weights.array[i * 4 + j] > 0)
          throw new Error("Embedded default knife in body: " + name);
  }
  const vertices = new Float32Array(p.count * STRIDE);
  for (let i = 0; i < p.count; i++) {
    const at = i * STRIDE;
    vertices.set(
      [p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), c.getX(i), c.getY(i), c.getZ(i)],
      at,
    );
    for (let j = 0; j < 4; j++) {
      vertices[at + 9 + j] = ids.array[i * 4 + j];
      vertices[at + 13 + j] = weights.array[i * 4 + j];
      vertices[at + 18 + j] = finish?.array[i * 4 + j] ?? 0;
    }
    vertices[at + 17] = a.getX(i);
    vertices[at + 22] = headwear?.getX(i) ?? 0;
    vertices[at + 23] = gunCamo?.array[i * 3] ?? 0;
    vertices[at + 24] = gunCamo?.array[i * 3 + 1] ?? 1;
    vertices[at + 25] = gunCamo?.array[i * 3 + 2] ?? 1;
  }
  // Index identical vertices; source builders intentionally emit triangle soup.
  const unique: number[] = [],
    uniqueExtras: number[][] = extras.map(() => []),
    indices = new Uint32Array(p.count),
    seen = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    const view = new Uint8Array(vertices.buffer, i * STRIDE * 4, STRIDE * 4);
    const extraValues = extras.map((attribute) => Array.from(g.getAttribute(attribute).array.slice(i * 4, i * 4 + 4)));
    const key = Buffer.from(view).toString("base64") + extraValues.join(";");
    let at = seen.get(key);
    if (at === undefined) {
      at = unique.length / STRIDE;
      seen.set(key, at);
      for (let j = 0; j < STRIDE; j++) unique.push(vertices[i * STRIDE + j]);
      extraValues.forEach((values, k) => uniqueExtras[k].push(...(values as number[])));
    }
    indices[i] = at;
  }
  const sums = new Map<string, [number, number, number]>();
  const keys: string[] = [];
  for (let i = 0; i < p.count; i++) {
    const key = [
      p.getX(i).toFixed(4),
      p.getY(i).toFixed(4),
      p.getZ(i).toFixed(4),
      ...Array.from(ids.array.slice(i * 4, i * 4 + 4)),
    ].join(",");
    keys.push(key);
    const sum = sums.get(key) ?? [0, 0, 0];
    sum[0] += n.getX(i);
    sum[1] += n.getY(i);
    sum[2] += n.getZ(i);
    sums.set(key, sum);
  }
  const smooth = new Float32Array((unique.length / STRIDE) * 3);
  for (let i = 0; i < p.count; i++) {
    const normal = sums.get(keys[i])!;
    const length = Math.hypot(...normal) || 1;
    smooth.set(
      normal.map((value) => value / length),
      indices[i] * 3,
    );
  }
  const wire = wireData(name, g, indices, putUnique);
  meshes[name] = {
    wire,
    metal: metalMarks(name),
    stones: stoneData(name, g, putUnique),
    blocks: blockData(name, g, putUnique),
    glowOffset: putUnique(smooth),
    offset: putUnique(new Float32Array(unique), STRIDE),
    vertices: unique.length / STRIDE,
    indexOffset: putUnique(new Float32Array(indices.buffer), 1),
    indices: indices.length,
    ...(extras.length
      ? {
          extras: Object.fromEntries(
            extras.map((attribute, k) => [attribute, putUnique(new Float32Array(uniqueExtras[k]))]),
          ),
        }
      : {}),
  };
  g.dispose();
}
/**
 * The website places a bunny's gun each frame with its two-handed hold (player/bunny/gun-hold.ts); its mesh is baked
 * with the grip in the right fist's bind pose and skinned to its own two bones, the gun and the magazine. Native
 * appends those two bones after the rig's (gun_hold.hpp writes them), so the mesh keeps both.
 */
function onGunBones(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = source.clone();
  const first = bunnyRig().names.length;
  const ids = g.getAttribute("skinIndex"),
    weights = g.getAttribute("skinWeight");
  for (let i = 0; i < ids.count; i++) {
    ids.setXYZW(i, first + (ids.getX(i) === 1 ? 1 : 0), 0, 0, 0);
    weights.setXYZW(i, 1, 0, 0, 0);
  }
  return g;
}
const vr = vmRig(),
  gr = gunRig(),
  br = bunnyRig();
/**
 * The website's last steps on a knife pose (viewmodel.ts pose): the extra bones and state.local follow the hold (the
 * balisong's halves, the Whirligig's spinner, the Karrotbit's draw twirl), then no finger bends past its range.
 */
function finishPose(hold: KnifeHold, W: Float32Array): void {
  hold.solve(W);
  clampFingers(W, vr);
}
/**
 * The Whirligig's spinner bone: its axle in bind space (the bone's local x through its origin) and the idle flicks, so
 * native turns it on the wall clock like the website (knives/whirligig.ts whirlIdle).
 */
function spinner() {
  const bone = vr.bone("Whirl_Spin"),
    at = bone * 12;
  const axis = [vr.bind[at], vr.bind[at + 4], vr.bind[at + 8]];
  const pivot = [vr.bind[at + 3], vr.bind[at + 7], vr.bind[at + 11]];
  const knives = KNIVES.filter((def) => def.joints?.includes("Whirl_Spin")).map((def) => def.id);
  return { bone, axis, pivot, knives, ...WHIRL_FLICK };
}
/** One inspect clip baked at 60 samples a second, on the knife's idle with its hold, as the gameplay chain plays it. */
function bakeInspect(
  c: InspectClip,
  name: string,
  def: KnifeDef,
  proc: VmProcedural,
  hold: KnifeHold,
  arm: Arm,
  W: Float32Array,
  S: Float32Array,
) {
  const frames = Math.ceil(c.len * 60) + 1,
    baked = new Float32Array(frames * S.length);
  const jointBones = (def.joints ?? []).map((name) => vr.bone(name));
  const angles = new Float32Array(frames * jointBones.length);
  for (let f = 0; f < frames; f++) {
    const t = Math.min(c.len, f / 60);
    proc.pose("idle", 0, W);
    hold.state.show = c.show?.(t) ?? 0;
    hold.apply(W, "idle", 0, "procedural");
    c.apply(W, t, { arm, knife: def, state: hold.state });
    finishPose(hold, W);
    angles.set(hold.state.angles, f * jointBones.length);
    for (let i = 0; i < vr.names.length; i++) concat(W, i * 12, vr.inv, i * 12, S, i * 12);
    baked.set(S, f * S.length);
  }
  return {
    name,
    duration: c.len,
    frames,
    offset: putUnique(baked, S.length),
    jointBones,
    angleOffset: putUnique(angles),
  };
}
/**
 * Poses the gun's idle with one grip-idle field held at `value` (the animator writes its pose each update; this sets
 * the field after it, before the hands are solved).
 */
function holdGrip(poser: GunPoser, field: "indexOff" | "leftOpen", value: number) {
  const anim = poser.anim;
  const update = anim.update.bind(anim);
  anim.update = (dt: number) => {
    update(dt);
    anim.pose[field] = Math.max(anim.pose[field], value);
  };
}
/** How long each baked gun clip runs (s); idle and the grip poses are single frames. */
function gunClipSeconds(def: GunDef, action: string): number {
  if (action === "idle" || action.startsWith("grip")) return 0;
  if (action.startsWith("reload")) return def.timing.reload ?? 2.5;
  if (action.startsWith("silencer")) return silencerLength(def);
  const seconds: Record<string, number> = {
    fire: 0.8,
    dryFire: DRY_FIRE_SECONDS,
    inspect: 2.4,
    shellStart: def.timing.shells?.start ?? 0.45,
    shellInsert: def.timing.shells?.each ?? 0.5,
    shellEnd: def.timing.shells?.end ?? 0.6,
    holster: GUN_LOWER_SECONDS,
  };
  return seconds[action] ?? Math.min(def.timing.draw, 1) * 0.85;
}
/**
 * A shot or a dry fire without its recoil kick: native runs the recoil springs itself (gun_recoil.hpp), so rapid fire
 * builds up as on the website. The clip keeps what the shot does to the gun's parts (slide, bolt, trigger, pump).
 */
function withoutRecoil(anim: GunAnimator) {
  (anim as unknown as { rv: Float64Array }).rv.fill(0);
}
for (const glove of GLOVE_STYLE_IDS) {
  const b = new Builder();
  buildFpHands(b, glove);
  geometry(`hands:${glove}`, b.geometry());
}
const knifeStages: Record<string, { center: number[]; size: number[]; hiltCenter: number[]; hiltSize: number[] }> = {};
for (const def of KNIVES) {
  const b = new Builder();
  def.build(fpCtx(b));
  const shape = b.geometry();
  const positions = shape.getAttribute("position"),
    finish = shape.getAttribute("finishUV");
  const box = new THREE.Box3(),
    hilt = new THREE.Box3();
  const point = new THREE.Vector3(),
    inv = vr.inv.subarray(vr.bone("Knife_Handle") * 12);
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i),
      y = positions.getY(i),
      z = positions.getZ(i);
    point.set(
      inv[0] * x + inv[1] * y + inv[2] * z + inv[3],
      inv[4] * x + inv[5] * y + inv[6] * z + inv[7],
      inv[8] * x + inv[9] * y + inv[10] * z + inv[11],
    );
    box.expandByPoint(point);
    if (finish && finish.getZ(i) >= 1.5 && finish.getX(i) >= 0.5) hilt.expandByPoint(point);
  }
  if (hilt.isEmpty()) hilt.copy(box);
  knifeStages[def.id] = {
    center: box.getCenter(new THREE.Vector3()).toArray(),
    size: box.getSize(new THREE.Vector3()).toArray(),
    hiltCenter: hilt.getCenter(new THREE.Vector3()).toArray(),
    hiltSize: hilt.getSize(new THREE.Vector3()).toArray(),
  };
  ensureBladeEdges(shape);
  geometry(`fpknife:${def.id}`, shape);
  const tp = new Builder();
  def.build(tpCtx(tp, def.tp));
  const blade = tp.geometry();
  if (!blade.index) blade.setIndex(Array.from({ length: blade.getAttribute("position").count }, (_, i) => i));
  for (const kind of ["rgb", "relief"] as const) geometry(`tpknife:${def.id}:${kind}`, dressedBody(blade, kind, def));
  geometry(`tpknife:${def.id}`, blade);
}
const gunStages: Record<string, { center: number[]; radius: number; size: number[] }> = {};
for (const def of GUNS) {
  const b = new Builder();
  const ctx = gunFpCtx(b);
  def.build(ctx);
  def.silencer?.build(ctx);
  // The website bakes soft occlusion into the gun's recesses (guns/ao.ts); hands neither give nor take it.
  const gun = b.geometry();
  bakeGunAO(gun);
  gun.computeBoundingBox();
  gunStages[def.id] = {
    center: gun.boundingBox!.getCenter(new THREE.Vector3()).toArray(),
    radius: gun.boundingBox!.getSize(new THREE.Vector3()).length() / 2,
    size: gun.boundingBox!.getSize(new THREE.Vector3()).toArray(),
  };
  ensureGunEdges(gun);
  geometry(`fpgun:${def.id}`, gun);
  geometry(`tpgun:${def.id}`, onGunBones(bunnyGunGeometry(def)));
  geometry(`worldgun:${def.id}`, worldGunGeometry(def).clone());
  const sil = bunnySilencerGeometry(def);
  if (sil) geometry(`tpsilencer:${def.id}`, onGunBones(sil));
  // The site's dressed mesh already carries the paint. Do not paint its strips again at draw time.
  for (const kind of ["rgb", "relief", "diamond", ...metals.map((metal) => metal.id)]) {
    const { gun, silencer } = dressedGunGeometry(def, "camo-" + kind);
    geometry(`tpgun:${def.id}:${kind}`, onGunBones(gun).deleteAttribute("gunCamo"));
    if (silencer) geometry(`tpsilencer:${def.id}:${kind}`, onGunBones(silencer).deleteAttribute("gunCamo"));
  }
}
/** The broad blades' half widths at the guard and the tip, which the finish shader spreads a pattern over. */
function finishShapes(): Record<string, [number, number]> {
  const uFinHalf = { value: new THREE.Vector2() };
  const shapes: Record<string, [number, number]> = {};
  for (const def of KNIVES) {
    setFinishShape({ uFinHalf } as unknown as Parameters<typeof setFinishShape>[0], def.cosmeticId);
    if (uFinHalf.value.x) shapes[def.id] = [uFinHalf.value.x, uFinHalf.value.y];
  }
  return shapes;
}
/** Samples a second of a knife's swings and draws. */
const KNIFE_CLIP_RATE = 60;
const knifeRests: Record<string, ReturnType<typeof knifeRest>> = {};
const knifeGrips: Record<string, ReturnType<typeof knifeGrip>> = {};
for (const glove of GLOVE_STYLE_IDS) {
  for (const def of KNIVES) {
    const proc = new VmProcedural(vr),
      hold = new KnifeHold(def, vr, glove),
      W = new Float32Array(vr.names.length * 12),
      S = new Float32Array(W.length),
      clips = [];
    for (const action of ["idle", "draw", "slash1", "slash2", "stab"] as VmAction[]) {
      const duration = action === "idle" ? 0 : PROC_DURATION[action],
        frames = duration ? Math.ceil(duration * KNIFE_CLIP_RATE) + 1 : 1,
        baked = new Float32Array(frames * S.length);
      for (let f = 0; f < frames; f++) {
        const t = Math.min(duration, f / KNIFE_CLIP_RATE);
        proc.pose(baseAction(action, def), t, W);
        hold.state.time = t;
        hold.apply(W, action, t, "procedural");
        finishPose(hold, W);
        for (let i = 0; i < vr.names.length; i++) concat(W, i * 12, vr.inv, i * 12, S, i * 12);
        baked.set(S, f * S.length);
      }
      clips.push({ name: action, duration, frames, offset: putUnique(baked, S.length) });
    }
    // The hold with nothing added, which knife_play.hpp moves: the sway, the habits, a draw cut short.
    proc.pose("idle", 0, W);
    heldStill(hold, W);
    finishPose(hold, W);
    for (let i = 0; i < vr.names.length; i++) concat(W, i * 12, vr.inv, i * 12, S, i * 12);
    clips.push({ name: "held", duration: 0, frames: 1, offset: putUnique(S.slice(), S.length) });
    knifeGrips[`knife:${def.id}:${glove}`] = knifeGrip(hold);
    knifeRests[def.id] ??= knifeRest(def, hold, vr, W);
    // Every inspect is posed at one moment of the sway, so gloves share the frames where their fingers agree.
    hold.state.time = 0;
    const inspect = inspectSetFor(def),
      arm = new Arm(vr);
    inspect.clips.forEach((c, j) => clips.push(bakeInspect(c, `inspect${j}`, def, proc, hold, arm, W, S)));
    // The quiet style's blade check (inspects/quiet.ts), played before the knife's own chain.
    clips.push(bakeInspect(quietCheck, "inspectQuiet", def, proc, hold, arm, W, S));
    entries[`knife:${def.id}:${glove}`] = {
      bones: vr.names.length,
      meshes: [`hands:${glove}`, `fpknife:${def.id}`],
      clips,
    };
  }
  for (const def of GUNS) {
    const clips = [];
    const actions = [
      "idle",
      "draw",
      "fire",
      "reload",
      "reloadEmpty",
      "inspect",
      "dryFire",
      ...(def.timing.shells ? ["shellStart", "shellInsert", "shellEnd"] : []),
      ...(def.silencer ? ["silencerOn", "silencerOff"] : []),
      "holster",
      "gripIndex",
      "gripOpen",
    ];
    for (const action of actions)
      for (const silenced of def.silencer && !action.startsWith("silencer") ? [false, true] : [false]) {
        const poser = new GunPoser();
        poser.setGun(def, glove);
        poser.anim.silenced = silenced;
        const duration = gunClipSeconds(def, action);
        if (action === "draw") poser.draw();
        else if (action === "fire") {
          poser.anim.fire();
          withoutRecoil(poser.anim);
        } else if (action === "dryFire") {
          poser.anim.dryFire();
          withoutRecoil(poser.anim);
        } else if (action.startsWith("reload")) poser.anim.reload(duration, action === "reloadEmpty");
        else if (action === "inspect") poser.anim.inspect();
        else if (action === "shellStart") poser.anim.shellStart(duration);
        else if (action === "shellInsert") poser.anim.shellInsert(duration);
        else if (action === "shellEnd") poser.anim.shellEnd(duration);
        else if (action.startsWith("silencer")) poser.anim.silencer(action === "silencerOn", duration);
        else if (action === "holster") poser.anim.holster(duration);
        else if (action === "gripIndex") holdGrip(poser, "indexOff", GRIP_INDEX_OFF);
        else if (action === "gripOpen") holdGrip(poser, "leftOpen", GRIP_LEFT_OPEN);
        // Thirty pose samples/sec with interpolation retain the authored motion while bounding expanded gun assets.
        const frames = duration ? Math.ceil(duration * 30) + 1 : 1,
          matrix = new Float32Array(gr.count * 12),
          baked = new Float32Array(frames * matrix.length);
        for (let f = 0; f < frames; f++) {
          poser.update(f ? 1 / 30 : 0);
          matrix.set(poser.bonesW);
          for (let i = 0; i < gr.hands.names.length; i++)
            concat(poser.bonesW, i * 12, gr.hands.inv, i * 12, matrix, i * 12);
          baked.set(matrix, f * matrix.length);
        }
        const offset = putUnique(baked, matrix.length);
        clips.push({ name: action + (silenced ? ":silenced" : ""), duration, frames, offset });
      }
    entries[`gun:${def.id}:${glove}`] = { bones: gr.count, meshes: [`hands:${glove}`, `fpgun:${def.id}`], clips };
  }
  console.log(`native assets: original knives/guns and ${glove} hands`);
}
for (const fit of BODY_FITS)
  for (const glove of GLOVE_STYLE_IDS) {
    const name = `body:${fit.look}:${fit.body}:${glove}${fit.hood === "down" ? ":down" : ""}`;
    const { geometry: bunny, markCorners } = bodyWithMarkLast(glove, fit);
    geometry(name, bunny);
    // Behind the Life Ring: the same buffers without the big mark on the back, whose triangles come last.
    if (markCorners) meshes[`${name}:bare`] = { ...meshes[name], indices: meshes[name].indices - markCorners };
  }
writeSmallPrints(geometry);
const worn = writeWorn(geometry);
const headwearMesh = (name: string, g: THREE.BufferGeometry) => {
  const copy = g.clone();
  ensureHeadwear(copy);
  geometry(name, copy);
};
for (const tier of [1, 2, 3] as const) headwearMesh(`crown:${tier}`, crownGeometry(tier));
const HAT_IDS = COSMETICS.filter((c) => c.slot === "hat").map((c) => c.id);
const BODY_LOOKS = ["bunny", "tek", "plush", "bune"] as const;
const hatMeshes: Record<string, Record<string, string>> = {};
// The hats with a second way to wear them (the Kitsune Mask over the face: hats.ts headwearKey with maskOn).
const hatFaceMeshes: Record<string, Record<string, string>> = {};
const headwearOf = (key: string) => {
  const g = hatGeometry(key);
  if (g && !meshes[key]) headwearMesh(key, g);
  return g ? key : null;
};
for (const id of HAT_IDS) {
  hatMeshes[id] = {};
  for (const look of BODY_LOOKS) {
    const key = headwearOf(headwearKey(id, look));
    if (key) hatMeshes[id][look] = key;
    const faceKey = headwearKey(id, look, { maskOn: true });
    if (faceKey === key || !headwearOf(faceKey)) continue;
    (hatFaceMeshes[id] ??= {})[look] = faceKey;
  }
}
/**
 * Back items (backs.ts) at every fit a body gives them: the build's torso profile, the hood, a ponytail from a raised
 * hood, the Robe tied or open, the Daily Medal's looks, and the Cape at NATIVE_CAPE_LENGTHS (each length is its own geometry; a worn length
 * draws at the nearest of these). The client rebuilds the same key with backKey's rules (back_slot.hpp).
 */
const NATIVE_CAPE_LENGTHS = Array.from(
  { length: (CAPE_LENGTH.max - CAPE_LENGTH.min) / NATIVE_CAPE_STEP + 1 },
  (_, i) => CAPE_LENGTH.min + i * NATIVE_CAPE_STEP,
);
const BACK_FIT_PLACES: Omit<BackFit, "len" | "tied">[] = [
  { profile: "a", hood: "up" },
  { profile: "a", hood: "down" },
  { profile: "a", hood: "up", tail: true },
  { profile: "b", hood: "up" },
  { profile: "b", hood: "down" },
  { profile: "b", hood: "up", tail: true },
  { profile: "plush", hood: "up" },
  { profile: "plush", hood: "up", tail: true },
];
const backRigs: Record<string, BackRig> = {};
function backVariants(id: string): BackFit[] {
  if (id === CAPE_ITEM)
    return BACK_FIT_PLACES.flatMap((place) =>
      NATIVE_CAPE_LENGTHS.map((len) => (len === CAPE_LENGTH.default ? place : { ...place, len })),
    );
  if (id === ROBE_ITEM) return BACK_FIT_PLACES.flatMap((place) => [place, { ...place, tied: true as const }]);
  // The Daily Medal at each metal and count step, plus the plain key a loadout without its code draws.
  if (id === MEDAL_ITEM)
    return BACK_FIT_PLACES.flatMap((place) => [
      place,
      ...Array.from({ length: MEDAL_CODES }, (_, medal) => ({ ...place, medal })),
    ]);
  return BACK_FIT_PLACES;
}
for (const id of Object.keys(BACK_KIND))
  for (const fit of backVariants(id)) {
    const g = backGeometry(id, fit);
    if (!g) throw new Error(`Back item without geometry: ${id}`);
    const name = "back:" + backKey(id, fit);
    const rig = backRigOf(g);
    if (!rig) throw new Error(`Back item without a rig: ${name}`);
    backRigs[name] = rig;
    geometry(name, g.clone());
  }
// The Robe's sleeves on the first-person forearms (viewmodel/robe-sleeves.ts), drawn only while it is worn.
geometry("fprobe", fpRobeGeometry().clone());
const hatFits = Object.fromEntries(
  BODY_LOOKS.map((look) => [look, Object.fromEntries(["", ...HAT_IDS].map((id) => [id, hatFit(look, id || null)]))]),
);
{
  const clips = [];
  for (const action of ["idle", "run", "crouch", "air", "fall"])
    for (const pitch of [-60, 0, 60]) {
      const random = Math.random;
      Math.random = () => 0;
      const actor = new BunnyProcedural();
      Math.random = random;
      const velocity =
        action === "run"
          ? [250, 0, 0]
          : action === "air"
            ? [100, 0, 200]
            : action === "fall"
              ? [100, 0, -300]
              : [0, 0, 0];
      const state = {
        position: [0, 0, 0],
        velocity,
        yaw: 0,
        pitch,
        crouched: action === "crouch",
        grounded: action !== "air" && action !== "fall",
      };
      const duration = action === "run" ? 115 / 250 : 2,
        frames = Math.ceil(duration * 60) + 1,
        skin = new Float32Array(br.names.length * 12),
        baked = new Float32Array(frames * skin.length);
      for (let f = 0; f < frames; f++) {
        actor.update(f ? 1 / 60 : 0, state, velocity, f === 0, false, skin);
        for (let i = br.csBones; i < br.names.length; i++) {
          const parent = br.parent[i];
          if (parent >= 0) skin.copyWithin(i * 12, parent * 12, parent * 12 + 12);
        }
        baked.set(skin, f * skin.length);
      }
      clips.push({ name: `${action}:${pitch}`, duration, frames, offset: putUnique(baked, skin.length) });
    }
  entries.bunny = { bones: br.names.length, meshes: [], clips };
}
const ids = [
  "",
  "knife",
  "glock",
  "usp",
  "p228",
  "deagle",
  "elite",
  "fiveseven",
  "m3",
  "xm1014",
  "mac10",
  "tmp",
  "mp5navy",
  "ump45",
  "p90",
  "galil",
  "famas",
  "ak47",
  "m4a1",
  "sg552",
  "aug",
  "scout",
  "awp",
  "g3sg1",
  "sg550",
  "m249",
];

/** Each patterned colourway's uniforms as the website sets them (fabric.ts setGarmentPattern), linear colours. */
function outfitPatterns(): Record<string, { kind: number[]; shape: number[]; colors: number[] }> {
  const out: Record<string, { kind: number[]; shape: number[]; colors: number[] }> = {};
  for (const [id, colourway] of Object.entries(COLOURWAYS)) {
    if (!colourway.pattern) continue;
    const uniforms = garmentPatternUniforms();
    setGarmentPattern(uniforms, colourway.pattern);
    out[id] = {
      kind: uniforms.uGarmPat.value.toArray(),
      shape: uniforms.uGarmPatP.value.toArray(),
      colors: uniforms.uGarmPatC.value.flatMap((color) => color.toArray()),
    };
  }
  return out;
}

// The charms' meshes go in the same blob as everything else.
const charms = writeCharms(geometry);
await mkdir(directory, { recursive: true });
await writeFile(resolve(directory, "viewmodels.bin.z"), Buffer.concat(packed));
await rm(resolve(directory, "viewmodels.bin"), { force: true });
await writeFile(
  resolve(directory, "viewmodels.json"),
  JSON.stringify({
    version: 4,
    designs: designMetadata(),
    shells: shellShaders(),
    stride: STRIDE,
    pieces,
    weapons: ids.map((id) => (id === "knife" ? id : (gunById(id)?.id ?? ""))),
    meshes,
    entries,
    gunMuzzles: Object.fromEntries(
      GUNS.map((d) => [
        d.id,
        {
          point: d.muzzle,
          part: gr.part(d.cls === "pistol" ? "Slide" : "Gun"),
          ...(d.silencer ? { silPoint: d.silencer.tip, silPart: gr.part("Sil") } : {}),
        },
      ]),
    ),
    ghostColors: Object.fromEntries(
      COSMETICS.filter((c) => c.slot === "ghost" || c.slot === "trail").map((c) => [
        c.id,
        [c.color, c.color2 ?? c.color],
      ]),
    ),
    actorRig: { names: br.names, parent: Array.from(br.parent), bind: Array.from(br.bind), csBones: br.csBones },
    gunStages,
    knifeStages,
    gunHolds: Object.fromEntries(GUNS.map((def) => [def.id, holdData(bunnyHold(def))])),
    fists: Object.fromEntries(Object.entries(fistFrames(br)).map(([key, m]) => [key, Array.from(m)])),
    outfits: COLOURWAYS,
    outfitPatterns: outfitPatterns(),
    hats: hatMeshes,
    hatFaces: hatFaceMeshes,
    hatFits,
    backs: {
      kinds: BACK_KIND,
      capeLengths: NATIVE_CAPE_LENGTHS,
      rigs: backRigs,
      sleeveAnchor: sleeveAnchor().at,
      firstPersonRobe: fpRobeUniform(0),
    },
    worn,
    charms,
    hair: {
      hats: HAIR_HATS,
      lengthHats: LENGTH_HATS,
      length: HAIR_LENGTH,
      defaultColor: HAIR_DEFAULT,
      sprung: SPRUNG_HATS,
      ranges: HAIR_RANGE,
    },
    gloves: GLOVE_STYLE,
    inspects: Object.fromEntries(
      KNIVES.map((def) => [
        def.id,
        inspectSetFor(def).clips.map((c) => ({
          duration: c.len,
          enter: c.enter,
          exit: c.exit,
          open: c.open,
          loop: c.loop,
          cues: (c.cues ?? []).map((cue) => [cue.t, cue.type]),
        })),
      ]),
    ),
    spinner: spinner(),
    quietInspect: {
      duration: quietCheck.len,
      enter: quietCheck.enter,
      exit: quietCheck.exit,
      open: quietCheck.open,
      loop: null,
      cues: [],
    },
    knifeRig: knifeRigData(),
    knifeRests,
    knifeGrips,
    gunMotion: Object.fromEntries(
      GUNS.map((d) => [
        d.id,
        {
          cls: d.cls,
          part: gr.part("Gun"),
          pivot: Array.from(d.right.o),
          recoil: { kick: d.recoil.kick, back: d.recoil.back, roll: d.recoil.roll, settle: d.recoil.settle },
        },
      ]),
    ),
    gunLowerSeconds: GUN_LOWER_SECONDS,
    gripIdle: { indexOff: GRIP_INDEX_OFF, leftOpen: GRIP_LEFT_OPEN },
    finishes: Object.fromEntries(Object.entries(FINISH_STYLE).map(([id, spec]) => [id, FINISH_CODE[spec.kind]])),
    finishShapes: finishShapes(),
    hilts: Object.fromEntries(
      Object.entries(HILT_SKIN).map(([id, skin]) => [
        id,
        skin &&
          Object.fromEntries(
            (["grip", "guard", "pommel"] as const).map((role) => {
              const layer = skin[role];
              return [role, { kind: HILT_KIND_CODE[layer.kind], color: layer.color, alt: layer.alt }];
            }),
          ),
      ]),
    ),
    camos: Object.fromEntries(
      Object.entries(CAMO_STYLE).map(([id, style]) => [
        id,
        {
          kind: CAMO_KIND_CODE[style.kind],
          stamp: CAMO_STAMP_CODE[style.stamp ?? "carrot"],
          sheen: style.sheen === "coat" ? 0 : style.sheen === "metal" ? 1 : 2,
          colors: style.colors,
          tpColors: [1, 2, 3].map((zone) => camoZoneColor(style, zone)),
          p: style.p ?? [0, 0, 0, 0],
          scale: style.scale,
        },
      ]),
    ),
  }),
);
await writePlayerMaterials(directory);
await writeHopEffects(directory);
// Shader pieces older builds compiled from; the player materials above replace them.
for (const name of [
  "cosmetic-vertex-pars",
  "cosmetic-vertex-main",
  "cosmetic-fragment-pars",
  "cosmetic-fragment-albedo",
  "cosmetic-fragment-light",
  "hat-vertex-pars",
  "hat-vertex-normal",
  "hat-vertex-position",
  "hat-fragment-pars",
  "hat-fragment-solid",
  "glow-noise",
  "glow-fragment",
])
  await rm(resolve(directory, name + ".glsl"), { force: true });
await assertPortableDirectory(directory);
const packedBytes = packed.reduce((sum, piece) => sum + piece.length, 0);
console.log(
  `native original meshes/poses/cosmetics: ${(byteOffset / 1048576).toFixed(1)} MiB native data, ${(packedBytes / 1048576).toFixed(1)} MiB packaged -> ${directory}`,
);

// Hosted actor clips share the pinned verifier decoder; package no procedural-only release.
const actorExport = Bun.spawnSync(
  [process.execPath, resolve(import.meta.dir, "export-actor-animations.ts"), directory],
  { stdout: "inherit", stderr: "inherit" },
);
if (actorExport.exitCode) throw new Error("Hosted actor animation export failed");

const gestureExport = Bun.spawnSync([process.execPath, resolve(import.meta.dir, "export-tp-inspects.ts"), directory], {
  stdout: "inherit",
  stderr: "inherit",
});
if (gestureExport.exitCode) throw new Error("Third-person inspect export failed");

const liveHiltExport = Bun.spawnSync([process.execPath, resolve(import.meta.dir, "export-live-hilts.ts"), directory], {
  stdout: "inherit",
  stderr: "inherit",
});
if (liveHiltExport.exitCode) throw new Error("Living hilt export failed");

const avatarExport = Bun.spawnSync([process.execPath, resolve(import.meta.dir, "export-avatar.ts"), directory], {
  stdout: "inherit",
  stderr: "inherit",
});
if (avatarExport.exitCode) throw new Error("Avatar pose export failed");
