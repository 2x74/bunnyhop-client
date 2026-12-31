// Extra draws on a skinned mesh. The shape and per-instance rows come directly from the website's builders.
// Native assigns attribute locations in the same order as the columns below.
import * as THREE from "three";
import { BlockShell, foldedTall, fpGunBlocks, knifeBlocks, modelBlocks } from "../../web/src/viewmodel/chase/blocks";
import { fpGunStones, knifeStones, noStones, StoneShell } from "../../web/src/viewmodel/chase/stones";
import { handBalls, Yield, YIELD_MAX } from "../../web/src/viewmodel/chase/clearance";
import { gunGeometry, gunRig } from "../../web/src/viewmodel/guns/rig";
import { GunPoser } from "../../web/src/viewmodel/guns/pose";
import { GUNS } from "../../web/src/viewmodel/guns";
import { vmRig } from "../../web/src/viewmodel/rig";
import { GLOVE_STYLE_IDS } from "../../web/src/loadout";
import { lineGeometry, skinnedLines, triangleParts, type WireOf } from "../../web/src/viewmodel/chase/wire";
import {
  FRAGMENT_CHUNKS,
  FRAGMENT_PRELUDE,
  glsl330,
  nativeAttributes,
  replaceChunks,
  VERTEX_CHUNKS,
} from "./export-player-materials";

type Store = (values: Float32Array, stride: number) => number;
const lines = ["wireA", "wireB", "wireBonesA", "wireBonesB", "wireWeightsA", "wireWeightsB"];

function rows(g: THREE.BufferGeometry, names: string[], count: number, put: Store) {
  const attrs = names.map((name) => g.getAttribute(name));
  const sizes = attrs.map((a) => a.itemSize);
  const stride = sizes.reduce((s, n) => s + n, 0);
  const data = new Float32Array(stride * count);
  let at = 0;
  for (let i = 0; i < count; i++)
    for (const a of attrs) {
      if (a.count !== count) throw new Error("Instance attribute length mismatch");
      for (let j = 0; j < a.itemSize; j++) data[at++] = a.array[i * a.itemSize + j];
    }
  return { offset: put(data, stride), count, sizes };
}

function instances(g: THREE.InstancedBufferGeometry, fields: string[], put: Store) {
  if (!g.instanceCount) return null;
  const base = g.getAttribute("normal") ? ["position", "normal"] : ["position"];
  if (g.hasAttribute("gem")) base.push("gem");
  const index = g.getIndex()?.array ?? Uint32Array.from({ length: g.getAttribute("position").count }, (_, i) => i);
  return {
    vertices: rows(g, base, g.getAttribute("position").count, put),
    indices: { offset: put(new Float32Array(Uint32Array.from(index).buffer), 1), count: index.length },
    instances: rows(g, fields, g.instanceCount, put),
  };
}

// A single cut in the existing index is enough. The glove comes before its sleeve, the knife before the
// grip, and on a bunny the back print still comes last so its shorter index remains valid.
export function wireData(name: string, g: THREE.BufferGeometry, indices: Uint32Array, put: Store) {
  const [kind, id, , glove] = name.split(":");
  let of: WireOf;
  if (kind === "body" && glove === "knit") of = "bunny";
  else if (kind === "hands" && id === "knit") of = "knife";
  else if (name.split(":").length !== 2) return;
  else if (kind === "fpknife") of = "knife";
  else if (kind === "tpknife") of = "bunny";
  else if (kind === "fpgun") of = "gun";
  else if (kind === "tpgun" || kind === "tpsilencer") of = "bunny gun";
  else return;
  const hand = kind === "body" || kind === "hands";
  const part = hand ? "gloves" : "item";
  const other = kind === "hands" ? "sleeves" : kind.endsWith("knife") ? "handle" : null;
  const roles = triangleParts(g, of);
  const front: number[] = [],
    back: number[] = [];
  for (let i = 0; i < roles.length; i++) {
    const to = roles[i] === (hand ? 1 : 0) ? front : back;
    to.push(indices[3 * i], indices[3 * i + 1], indices[3 * i + 2]);
  }
  indices.set(front);
  indices.set(back, front.length);
  return {
    cut: front.length,
    primary: instances(lineGeometry(g, of, part), lines, put),
    other: other && instances(lineGeometry(g, of, other), lines, put),
  };
}

function shader(m: THREE.ShaderMaterial, fields: string[]) {
  const locations = Object.fromEntries(fields.map((name, i) => [name, i + 2]));
  // Native poses are already skin matrices. The model matrix here includes the first-person mirror.
  const vertex =
    `
#define USE_SKINNING
#define bindMatrix mat4(1.0)
#define bindMatrixInverse mat4(1.0)
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
uniform mat4 modelViewMatrix, projectionMatrix, modelMatrix, viewMatrix;
uniform vec3 cameraPosition;
` + nativeAttributes(replaceChunks(m.vertexShader, VERTEX_CHUNKS), locations);
  return {
    vertex: glsl330(vertex, "vertex"),
    fragment: glsl330(FRAGMENT_PRELUDE + replaceChunks(m.fragmentShader, FRAGMENT_CHUNKS), "fragment"),
  };
}

const boxes = ["bkO", "bkU", "bkN", "bkH", "bkA", "bkB"];

// A knife's blade is independent of the hands. Gun blocks make room for the particular gloves at
// rest and for each travelling part throughout its clips. Share identical rows via putUnique.
export function blockData(name: string, mesh: THREE.BufferGeometry, put: Store) {
  if (name.startsWith("fpknife:")) return { blade: instances(knifeBlocks(mesh), boxes, put) };
  if (!name.startsWith("fpgun:")) return;
  const def = GUNS.find((d) => "fpgun:" + d.id === name)!;
  const hands = new Yield(new GunPoser());
  const sets = GLOVE_STYLE_IDS.map((glove) => {
    const g = gunGeometry(def, glove);
    const blocks = instances(fpGunBlocks(def, glove, g), boxes, put);
    hands.set(def, glove, g);
    const balls = handBalls(g);
    // Use the website's own rest sample in both gun and pump space. Only this static part of Yield
    // is private, so check its shape explicitly in case a later version changes it.
    const rest = (hands as unknown as { rest: Float32Array }).rest;
    const count = balls.length / 5;
    if (!blocks || !count || count > YIELD_MAX || rest?.length !== count * 6)
      throw new Error("Invalid hand clearance for " + name);
    const data = new Float32Array(count * 11);
    for (let i = 0; i < count; i++) {
      data.set(balls.subarray(i * 5, i * 5 + 5), i * 11);
      data.set(rest.subarray(i * 6, i * 6 + 6), i * 11 + 5);
    }
    return [glove, { ...blocks, clearance: { offset: put(data, 11), count } }];
  });
  return { side: instances(modelBlocks(mesh), boxes, put), ...Object.fromEntries(sets) };
}

function blockMaterial(of: "gun" | "knife") {
  const shell = new BlockShell(new THREE.Group(), new THREE.Skeleton(), {}, of);
  return (shell.sample() as THREE.Mesh).material as THREE.ShaderMaterial;
}
function axes(m: THREE.ShaderMaterial) {
  return ["uBkL", "uBkS", "uBkAlong"].map((name) => m.uniforms[name].value.toArray());
}

const cells = ["stO", "stU", "stN", "stH"];

function stoneShell(g: THREE.InstancedBufferGeometry) {
  const root = new THREE.Group();
  new StoneShell(root, new THREE.Skeleton(), {}).dress(g);
  const stones = root.children[0] as THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  return { stones, glints: stones.children[0] as typeof stones };
}

export function stoneData(name: string, mesh: THREE.BufferGeometry, put: Store) {
  function pave(g: THREE.InstancedBufferGeometry) {
    const { glints } = stoneShell(g);
    return {
      stone: instances(g, cells, put),
      glint: instances(glints.geometry, cells, put),
      origin: Array.from(g.getAttribute("stO").array.slice(0, 4)),
    };
  }
  if (name.startsWith("fpknife:")) {
    const g = knifeStones(mesh);
    // Twin Sprouts has no cell wide enough for a stone. Keep the website's white-gold bed.
    return g.instanceCount ? { blade: pave(g) } : undefined;
  }
  if (!name.startsWith("fpgun:")) return;
  const def = GUNS.find((d) => "fpgun:" + d.id === name)!;
  return Object.fromEntries(
    GLOVE_STYLE_IDS.map((glove) => [glove, pave(fpGunStones(def, glove, gunGeometry(def, glove)))]),
  );
}

export function shellShaders() {
  const { stones, glints } = stoneShell(noStones());
  const wire = skinnedLines(new THREE.Skeleton()).material as THREE.ShaderMaterial;
  const lineProgram = shader(wire, lines);
  // A rigid endpoint has one nonzero influence. The other three matrix reads would each cost
  // three texture fetches, at both ends of every line, four times per quad on every player.
  const skin = "q = getBoneMatrix(b.x) * q * w.x +";
  if (!lineProgram.vertex.includes(skin)) throw new Error("Missing wire skinning expression");
  lineProgram.vertex = lineProgram.vertex.replace(skin, "if (w.x == 1.0) q = getBoneMatrix(b.x) * q; else " + skin);
  const gun = blockMaterial("gun"),
    knife = blockMaterial("knife");
  // A uniform-dependent loop exit made the Radeon driver stall the first time the fingers moved.
  // Keep the site's bound and mask each contact instead. With zero contacts room stays at H.
  const blockProgram = shader(gun, boxes);
  for (const [before, after] of [
    ["if (uBkHands > 0) {", "{"],
    ["if (i >= uBkHands) break;", ""],
    ["if (r2 > 0.0", "if (i < uBkHands && r2 > 0.0"],
  ]) {
    if (!blockProgram.vertex.includes(before)) throw new Error("Missing block clearance expression " + before);
    blockProgram.vertex = blockProgram.vertex.replace(before, after);
  }
  return {
    stone: shader(stones.material, ["gem", ...cells]),
    glint: shader(glints.material, cells),
    wire: lineProgram,
    blocks: {
      ...blockProgram,
      gun: axes(gun),
      knife: axes(knife),
      limit: YIELD_MAX,
      moving: [gunRig().part("Gun"), gunRig().part("Pump")],
      hinge: ["Knife_Handle", "Bfly_Blade", "Bfly_Bite"].map((bone) => vmRig().bone(bone)),
      heights: Array.from({ length: 181 }, (_, angle) => foldedTall(angle)),
    },
  };
}
