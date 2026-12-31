// Build-time only: the website's player materials (player/materials.ts solid and ghost, viewmodel/guns/material.ts
// guns) as OpenGL 3.3 programs for the native renderer. The web sources are taken as three.js builds them, and only
// three.js's own chunks are swapped for native ones: GPU skinning from the native bone texture, the native projection,
// the first-person offset and mirror, and the player glow's aura pass. Everything else (garments, finishes, gloves,
// hats, wigs, guns) uses the website's GLSL in the website's Y-up world space.
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { ghostMaterial, playerUniforms, solidMaterial } from "../../web/src/player/materials";
import { gunMaterial } from "../../web/src/viewmodel/guns/material";
import { CAMO_STYLE, CAMO_KIND_CODE } from "../../web/src/camo";
import { NO_LOOK } from "../../web/src/viewmodel/finishes/shader";

/** Vertex attribute locations, matching NativeViewmodel's vertex layout. */
const ATTRIBUTE_LOCATIONS: Record<string, number> = {
  position: 0,
  normal: 1,
  partColor: 2,
  skinIndex: 3,
  skinWeight: 4,
  accent: 5,
  finishUV: 6,
  glowNormal: 7,
  headwear: 8,
  gunCamo: 9,
  // Only back items carry backfx and only sprung hair carries hairRoot, each in a buffer of its own; every other mesh
  // reads the zero the renderer sets as their constant value.
  hairRoot: 10,
  backfx: 11,
  edgeDist: 12,
};

export const VERTEX_PRELUDE = `
#define USE_SKINNING
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=3) in vec4 skinIndex;
layout(location=4) in vec4 skinWeight;
layout(location=7) in vec3 glowNormal;
uniform mat4 projection, model, modelMatrix, viewMatrix;
uniform vec3 cameraPosition, offset;
uniform float mirror, auraPass, auraSize, glowTime;
out float vGlowAlpha, vHalo;
out vec2 vAuraCoord;
out vec3 vGunCamo;
`;

export const FRAGMENT_PRELUDE = `
uniform mat4 viewMatrix;
uniform vec3 cameraPosition;
out vec4 fragColor;
#define gl_FragColor fragColor
vec3 nativeEncode(vec3 c) {
  c = max(c, vec3(0.0));
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}
// three.js colour-space functions the website's depth fog calls (depth-fog.ts). Native programs write sRGB, so the
// fog's output test sees an encoded target and mixes in sRGB, as the website does on screen.
vec4 linearToOutputTexel(vec4 c) { return vec4(nativeEncode(c.rgb), c.a); }
vec4 sRGBTransferOETF(vec4 c) { return vec4(nativeEncode(c.rgb), c.a); }
vec4 sRGBTransferEOTF(vec4 c) {
  vec3 low = c.rgb * 0.0773993808, high = pow(c.rgb * 0.9478672986 + vec3(0.0521327014), vec3(2.4));
  return vec4(mix(low, high, vec3(greaterThan(c.rgb, vec3(0.04045)))), c.a);
}
`;

const COMMON = `
#define PI 3.141592653589793
#define saturate(a) clamp(a, 0.0, 1.0)
`;

// three.js's bone names let the cape and the robe read the legs and the hips after skinning (VERTEX_PRELUDE says
// USE_SKINNING, before their declarations).
const SKINNING_PARS = `
uniform sampler2D boneMatrices;
mat4 nativeBone(float index) {
  int i = int(index + 0.5);
  vec4 a = texelFetch(boneMatrices, ivec2(0, i), 0);
  vec4 b = texelFetch(boneMatrices, ivec2(1, i), 0);
  vec4 c = texelFetch(boneMatrices, ivec2(2, i), 0);
  return transpose(mat4(a, b, c, vec4(0.0, 0.0, 0.0, 1.0)));
}
mat4 getBoneMatrix(const in float index) { return nativeBone(index); }
`;

// The glow's aura pass inflates the body along its smooth normals (glowNormal); the halo pass is instanced, one shell
// per instance, with rising flame tongues (player/glow.ts).
const BEGIN_NORMAL = `
  vec3 objectNormal = auraPass > 0.5 ? glowNormal : normal;
  vec3 nativeAuraNormal = normalize(objectNormal);
`;

const BEGIN_VERTEX = `
  vec3 transformed = vec3(position);
#if defined(GUN_CAMO) || defined(CAMO_TP)
  vGunCamo = gunCamo;
#else
  vGunCamo = vec3(0.0, 1.0, 1.0);
#endif
  vHalo = auraPass > 1.5 ? 1.0 : 0.0;
  vGlowAlpha = 1.5;
  vAuraCoord = vec2(transformed.x + transformed.y * 0.47, transformed.z);
  if (auraPass > 1.5) {
    float width = 0.85 + float(gl_InstanceID) * 0.52;
    vec2 flow = vAuraCoord * vec2(0.27, 0.13) - vec2(0.0, glowTime * 2.4);
    flow.x += sin(flow.y * 1.7 + glowTime * 0.9) * 0.32;
    float tongue = smoothstep(0.27, 0.78, auraFlow(flow));
    transformed += nativeAuraNormal * width * (0.5 + tongue * 0.75) * auraSize;
    transformed.z += width * (0.15 + tongue * 1.4) * auraSize;
    transformed.x += sin(flow.y * 2.1 + glowTime) * width * 0.16 * tongue * auraSize;
    vGlowAlpha = 0.08 * pow(1.0 - float(gl_InstanceID) / 8.0, 1.15);
  } else if (auraPass > 0.5) {
    transformed += nativeAuraNormal * 0.45 * auraSize;
  }
`;

export const VERTEX_CHUNKS: Record<string, string> = {
  common: COMMON,
  skinning_pars_vertex: SKINNING_PARS,
  beginnormal_vertex: BEGIN_NORMAL,
  skinbase_vertex: `
  mat4 skinMatrix = nativeBone(skinIndex.x);
  if (skinWeight.x != 1.0) {
    skinMatrix = skinMatrix * skinWeight.x + nativeBone(skinIndex.y) * skinWeight.y;
    if (skinWeight.z != 0.0) skinMatrix += nativeBone(skinIndex.z) * skinWeight.z;
    if (skinWeight.w != 0.0) skinMatrix += nativeBone(skinIndex.w) * skinWeight.w;
  }
`,
  skinnormal_vertex: `
  objectNormal = mat3(skinMatrix) * objectNormal;
  objectNormal.y *= mirror;
`,
  begin_vertex: BEGIN_VERTEX,
  // The offset and the mirror wait for the projection: code between the two (the cape's and the robe's) works in the
  // skinned model space, as on the website.
  skinning_vertex: `
  transformed = (skinMatrix * vec4(transformed, 1.0)).xyz;
`,
  project_vertex: `
  transformed += offset;
  transformed.y *= mirror;
  gl_Position = projection * model * vec4(transformed, 1.0);
`,
};

export const FRAGMENT_CHUNKS: Record<string, string> = {
  tonemapping_fragment: "",
  colorspace_fragment: "  fragColor.rgb = nativeEncode(fragColor.rgb);\n",
};

export function replaceChunks(source: string, chunks: Record<string, string>): string {
  return source.replace(/^[ \t]*#include <(\w+)>[ \t]*$/gm, (_line, name: string) => {
    const chunk = chunks[name];
    if (chunk === undefined) throw new Error(`No native replacement for three.js chunk <${name}>`);
    return chunk;
  });
}

export function nativeAttributes(source: string, locations: Record<string, number> = ATTRIBUTE_LOCATIONS): string {
  return source.replace(/^([ \t]*)attribute (\w+) (\w+);/gm, (_line, indent: string, type: string, name: string) => {
    const location = locations[name];
    if (location === undefined) throw new Error(`No native location for attribute ${name}`);
    return `${indent}layout(location=${location}) in ${type} ${name};`;
  });
}

export function glsl330(source: string, stage: "vertex" | "fragment"): string {
  return source
    .replace(/\bvarying\b/g, stage === "vertex" ? "out" : "in")
    .replace(/\btexture2D\b/g, "texture")
    .replace(/\btextureCube\b/g, "texture");
}

function insertAfter(source: string, anchor: string, addition: string): string {
  const at = source.indexOf(anchor);
  if (at < 0) throw new Error(`Native material anchor missing: ${anchor}`);
  return source.slice(0, at + anchor.length) + addition + source.slice(at + anchor.length);
}

function vertexShader(source: string, glowNoise: string): string {
  const prelude = VERTEX_PRELUDE + glowNoise;
  const tagged = source.includes("attribute vec3 gunCamo;") ? source : `attribute vec3 gunCamo;\n${source}`;
  // The back and robe also ask for the skin matrix. Reuse the same weighted sum, including
  // the fast path for rigid vertices, rather than reading all four bones again.
  const sum = "boneMatX * skinWeight.x + boneMatY * skinWeight.y + boneMatZ * skinWeight.z + boneMatW * skinWeight.w";
  const vertex = replaceChunks(tagged, VERTEX_CHUNKS).replaceAll(sum, "skinMatrix");
  if (/\bboneMat[XYZW]\b/.test(vertex)) throw new Error("Unexpected second skinning formula");
  return glsl330(prelude + nativeAttributes(vertex), "vertex");
}

/** The player glow (player/glow.ts auraFragment) as a function the solid program calls on its aura passes. */
function glowFunction(source: string, noise: string): string {
  const body = source.slice(source.indexOf("void main()"));
  const renames: [RegExp, string][] = [
    [/void main\(\)/, "vec4 glowShade()"],
    [/\buFinTime\b/g, "glowTime"],
    [/\buGlowStrength\b/g, "playerGlowIntensity"],
    [/\buOpacity\b/g, "glowOpacity"],
    [/\buGlowColor\b/g, "playerGlowColor"],
    [/\buAxisA\b/g, "glowAxisA"],
    [/\buAxisB\b/g, "glowAxisB"],
    [/\buNearFade\b/g, "glowNearFade"],
    // Glow is additive with depth writes disabled. Transparent black has the same effect as
    // discarding the pixel, and leaves the ordinary solid pass eligible for early depth tests.
    [/if\(alpha<0\.002\) discard;/g, "if(alpha<0.002) return vec4(0.0);"],
    [/gl_FragColor\s*=/g, "return "],
  ];
  let glow = body;
  for (const [from, to] of renames) glow = glow.replace(from, to);
  return `
uniform bool playerGlowEnabled;
uniform vec3 playerGlowColor, glowAxisA, glowAxisB;
uniform float playerGlowIntensity, glowOpacity, glowTime, uGlowDistance, auraPass;
uniform vec2 glowNearFade;
in float vGlowAlpha, vHalo;
in vec2 vAuraCoord;
${noise}
${glow}
`;
}

function solidFragment(source: string, glow: string): string {
  // Native handles the chase-camera cut outside the shader and never enables uSolidFade.
  // Fold that uniform to its actual value so hidden metal and crystal surfaces cost no shading.
  let fragment = replaceChunks(source, FRAGMENT_CHUNKS).replace("if (uSolidFade > 0.5)", "if (false)");
  // Web compiles separate material sources with/without camo; native caches both from this shared source.
  fragment = fragment.replace(
    "  vec3 camoAlb = gunCamoAlbedo();\n  if (vCamo.x > 0.5) albedo = camoAlb;",
    "#ifdef GUN_CAMO\n  vec3 camoAlb = gunCamoAlbedo();\n  if (vCamo.x > 0.5) albedo = camoAlb;\n#endif",
  );
  const colorInput = /((?:varying|in) vec3 vColor;)/;
  if (!colorInput.test(fragment)) throw new Error("Native material colour input missing");
  fragment = fragment.replace(colorInput, "$1\nvarying vec3 vGunCamo;\nuniform vec3 uCamoTp[3];");
  // The glow function reads vNormalW / vWorldPos, so it goes after the solid material's own declarations.
  fragment = fragment.replace("void main() {", `${glow}\nvoid main() {`);
  fragment = insertAfter(
    fragment,
    `${glow}\nvoid main() {`,
    "\n  if (playerGlowEnabled && auraPass > 0.5) {\n    fragColor = glowShade();\n    return;\n  }",
  );
  const mainAt = fragment.indexOf("void main() {");
  if (mainAt < 0) throw new Error("Native solid material main() missing");
  const main = fragment.slice(mainAt).replace(
    "void main() {",
    `void main() {
  vec3 nativePlayerColor = NATIVE_COLOR_INPUT;
#ifdef CAMO_TP
  float zone = floor(vGunCamo.x + 0.5);
  if (zone >= 1.0) {
    vec3 paint = uCamoTp[int(clamp(zone - 1.0, 0.0, 2.0))];
    float edge = clamp(vGunCamo.x - zone, 0.0, 0.5);
    float shade = vGunCamo.y * vGunCamo.z;
    nativePlayerColor = min(vec3(1.0), (paint + (vec3(1.0) - paint) * edge * 0.35 + paint * edge * 0.25) * shade);
  }
#endif`,
  );
  const opening = main.indexOf("{");
  let depth = 0,
    end = -1;
  for (let i = opening; i < main.length; i++) {
    if (main[i] === "{") depth++;
    else if (main[i] === "}" && --depth === 0) {
      end = i + 1;
      break;
    }
  }
  if (end < 0) throw new Error("Native solid material main() is unbalanced");
  const rewrittenMain = main
    .slice(0, end)
    .replace(/\bvColor\b/g, "nativePlayerColor")
    .replace("NATIVE_COLOR_INPUT", "vColor");
  return glsl330(
    FRAGMENT_PRELUDE + fragment.slice(0, mainAt) + rewrittenMain + fragment.slice(mainAt + end),
    "fragment",
  );
}

function ghostFragment(source: string): string {
  return glsl330(FRAGMENT_PRELUDE + replaceChunks(source, FRAGMENT_CHUNKS), "fragment");
}

async function glowSources(): Promise<{ noise: string; fragment: string }> {
  const source = await readFile(resolve(import.meta.dir, "../../web/src/player/glow.ts"), "utf8");
  const literal = (name: string) => {
    const found = source.match(new RegExp(`const ${name} = /\\* glsl \\*/ \x60([\\s\\S]*?)\x60;`))?.[1];
    if (!found) throw new Error(`Missing upstream glow shader ${name}`);
    return found;
  };
  const noise = literal("auraNoise");
  return { noise, fragment: literal("auraFragment").replace("${auraNoise}", "") };
}

export async function playerMaterials(): Promise<[string, string][]> {
  const uniforms = playerUniforms();
  const solid = solidMaterial(uniforms, NO_LOOK);
  // The knife's rest frame is constant, including in the inexpensive tiled version.
  const blade = uniforms.uChBlade.value
    .toArray()
    .map((v: number) => v.toFixed(9))
    .join(", ");
  solid.fragmentShader = solid.fragmentShader.replace(
    "uniform mat3 uChBlade;",
    "const mat3 uChBlade = mat3(" + blade + ");",
  );
  // A full room fits the shared bunny shader's budget when the coat changes to the site's
  // one-lamp facets a little sooner. Keep the close cut and the exact first-person transition.
  const transition = "smoothstep(0.05, 0.08, px)";
  if (!solid.fragmentShader.includes(transition)) throw new Error("Missing Diamond coat transition");
  solid.fragmentShader = solid.fragmentShader.replace(transition, transition.replace("px", "px * coatLod"));
  solid.fragmentShader = insertAfter(
    solid.fragmentShader,
    "bool gem = vGlow < -0.5, coat = uGarmPat.x > 6.5;",
    `
#ifdef VM_DETAIL
    const float coatLod = 1.0;
#else
    float coatLod = gem ? 1.0 : 2.0;
#endif`,
  );
  const ghost = ghostMaterial(uniforms, false);
  // Only the chase version includes the edge and block functions. Its final emissive pass belongs to
  // chase camos alone, while the rest of the program also serves ordinary and unpainted guns.
  const camo = CAMO_STYLE["camo-rgb"];
  if (!camo) throw new Error("Native camo shader catalogue is empty");
  const gun = gunMaterial(uniforms, NO_LOOK, { flash: true, camo });
  // The Diamond material inserts its crystal cut immediately before the common emissive pass.
  // Preserve that exact insertion and compile it only for the Diamond program.
  const diamond = gunMaterial(playerUniforms(), NO_LOOK, { flash: true, camo: CAMO_STYLE["camo-diamond"] });
  const emissive = "  if (vCamo.x > 0.5) gl_FragColor.rgb = gl_FragColor.rgb * CHASE_BODY + camoGlow;";
  if (!gun.fragmentShader.includes(emissive)) throw new Error("Missing chase camo lighting");
  const start = gun.fragmentShader.indexOf(emissive);
  const cut = diamond.fragmentShader.slice(start, diamond.fragmentShader.indexOf(emissive));
  if (!cut.includes("gemCut(") || diamond.fragmentShader.replace(cut, "") !== gun.fragmentShader)
    throw new Error("Unexpected Diamond lighting change");
  gun.fragmentShader = gun.fragmentShader.replace(
    emissive,
    `#if defined(GUN_CAMO) && GUN_CAMO == ${CAMO_KIND_CODE.diamond}\n${cut}\n#endif\n#ifdef CHASE_BODY\n${emissive}\n#endif`,
  );
  // The website inserts mtPrep and mtShade only when constructing a metal gun. Keep those
  // materials separate so the ordinary gun never has the metal varyings or their derivatives.
  const metal = gunMaterial(playerUniforms(), NO_LOOK, { flash: true, camo: CAMO_STYLE["camo-bronze"] });
  const glow = await glowSources();
  return [
    ["player-vertex.glsl", vertexShader(solid.vertexShader, glow.noise)],
    ["player-solid.glsl", solidFragment(solid.fragmentShader, glowFunction(glow.fragment, glow.noise))],
    ["player-ghost.glsl", ghostFragment(ghost.fragmentShader)],
    ["player-metal-vertex.glsl", vertexShader(metal.vertexShader, glow.noise)],
    ["player-metal.glsl", solidFragment(metal.fragmentShader, glowFunction(glow.fragment, glow.noise))],
    ["player-gun-vertex.glsl", vertexShader(gun.vertexShader, glow.noise)],
    ["player-gun.glsl", solidFragment(gun.fragmentShader, glowFunction(glow.fragment, glow.noise))],
  ];
}

export async function writePlayerMaterials(directory: string): Promise<void> {
  for (const [name, source] of await playerMaterials()) await writeFile(resolve(directory, name), source);
}
