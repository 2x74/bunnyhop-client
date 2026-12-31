// The chase designs' shading, shared by the gun camos (guns/camo.ts, kinds 13+) and the knife finishes
// (finishes/shader.ts, FINISH 38+): RGB (light along a black gun's edges) and the 3D one
// (cubes standing off the part). No textures, no loops over arrays, no array constructors (the Mali-G52 refuses those).
// CHASE_LOD: phones and Potato, fewer steps. CHASE_FLOOR: the item is only the dark floor under real blocks
// (chase/blocks.ts; finishes/shader.ts realBlocks). Places and hashes are highp: they don't fit a half float.
//
// Everything here works in the part's own space (gun-local units; pattern units on a blade), so the light, the lines and
// the blocks stay on the part while it moves, and the ray into it (`rd`) is the real one: the depth is true parallax.

/** Vertex: declarations, and what main() sets once the skinning is done (skinMatrix in scope when skinned). */
export const CHASE_VERTEX_PARS = /* glsl */ `
#ifdef CHASE_RGB
attribute vec4 edgeDist;
varying vec4 vEdge;
#endif
#ifdef CHASE_RELIEF
varying vec3 vChV;
varying vec3 vChL;
varying vec3 vChP;
#endif
`;

export const CHASE_VERTEX_MAIN = /* glsl */ `
#ifdef CHASE_RGB
  vEdge = 50.0 - edgeDist; // (edges.ts add(): EDGE_FAR less the distance; a mesh without the attribute: far from any)
#endif
#ifdef CHASE_RELIEF
  {
    // World to the part's own space: a turn (and a mirror, left-handed), so the transpose undoes it.
    mat3 chM = mat3(modelMatrix);
#ifdef USE_SKINNING
    chM = chM * mat3(skinMatrix);
#endif
    vChV = (cameraPosition - vWorldPos) * chM;
    vChL = vec3(0.42, 0.78, 0.46) * chM;
    vChP = position;
  }
#endif
`;

export const CHASE_FRAGMENT_PARS = /* glsl */ `
#ifdef CHASE_RGB
varying vec4 vEdge;
// How much each distance changes over a pixel. (Of the distance as interpolated, never of its abs(): that folds at the
// edge itself, where a pixel would see no change and lose the line.)
vec4 chPerPx(vec4 e) { vec4 dx = dFdx(e), dy = dFdy(e); return max(sqrt(dx * dx + dy * dy), vec4(1e-5)); }
#endif
#ifdef CHASE_RGB
// A lit strip's hue: the six colours of the wheel, each held a little, no dark stops between them.
vec3 chHue(float h) {
  vec3 c = clamp(abs(fract(h + vec3(0.0, 0.6667, 0.3333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
  c = c * c * (3.0 - 2.0 * c);
  // Even brightness round the wheel: blue lifted, yellow and cyan held back.
  return c * mix(1.3, 0.72, smoothstep(0.2, 0.8, dot(c, vec3(0.2126, 0.7152, 0.0722)))) + vec3(0.01, 0.02, 0.04);
}
// Light along the major edges: x the strip itself, y its glow on the body beside it. w: the strip's half width.
// px: chPerPx(e), taken where nothing branches.
vec2 chStrip(vec4 e, vec4 px, float w) {
  // (Under -64: from a line's loose end, edges.ts LOOSE. The strip ends round there.)
  vec4 loose = step(e, vec4(-32.0)), back = mix(vec4(50.0), -64.0 - e, loose), a = mix(max(e, 0.0), vec4(50.0), loose);
  float end = max(w - min(min(back.x, back.y), min(back.z, back.w)), 0.0);
  a = sqrt(a * a + end * end);
  vec4 hw = max(vec4(w), px * 0.8);
  vec4 l = 1.0 - smoothstep(hw - px * 0.6, hw + px * 0.6, a);
  float d = min(min(a.x, a.y), min(a.z, a.w));
  return vec2(max(max(l.x, l.y), max(l.z, l.w)), exp(-max(d - w, 0.0) * 26.0) * 0.22);
}
// A drawn groove, lit as a whole: its ends are round (edges.ts roundGrooves: x, y from its ends, z, w from its sides).
float chBar(vec4 e, vec4 px) {
  if (e.x > -32.0) return 1.0;
  float r = 0.5 * (e.z + e.w), x = max(r - min(-64.0 - e.x, -64.0 - e.y), 0.0), y = 0.5 * (e.z - e.w);
  return 1.0 - smoothstep(r - px.x * 0.6, r + px.x * 0.6, length(vec2(x, y)));
}
#endif
#ifdef CHASE_RELIEF
varying vec3 vChV;
varying vec3 vChL;
varying vec3 vChP;
#ifndef CHASE_FLOOR
highp float chHash3(highp vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
#ifdef CHASE_LOD
#define CH_REL_STEPS 5
#else
#define CH_REL_STEPS 9
#endif
float chLevel(highp vec2 c) { float h = chHash3(vec3(c, 3.7)); return h < 0.22 ? 0.0 : h < 0.55 ? 1.0 : h < 0.85 ? 2.0 : 3.0; }
// Cubes standing off the surface: q the point on the face, rd the ray (x, y along the face, z out of it), lit the light in
// the same axes. Each cell is a stack 0..3 cubes high; the ray walks the cells until it meets a top or a side.
// Returns (which colour 0..1, over 1 the rare one: only ever on a tallest stack; light, line).
vec3 chRelief(highp vec2 q, vec3 rd, vec3 L, float px, float scale) {
  float C = scale, H = 0.62;  // a cube's side; how tall a level is, in cubes
  highp vec2 p = q / C;
  highp vec2 d = rd.xy / max(-rd.z, 0.22) * H;            // cells travelled per level of depth
  // At a grazing look no further than the steps reach: three levels down always end on something.
  d *= min(1.0, float(CH_REL_STEPS - 2) / max(3.0 * (abs(d.x) + abs(d.y)), 1e-3));
  highp vec2 s = mix(vec2(-1.0), vec2(1.0), step(vec2(0.0), d)), inv = 1.0 / max(abs(d), vec2(1e-4));
  highp vec2 c = floor(p), t = (0.5 + 0.5 * s - s * (p - c)) * inv;
  highp float z = 0.0, top = 0.0;
  float axis = 0.0;
  for (int i = 0; i < CH_REL_STEPS; i++) {
    top = 3.0 - chLevel(c);
    if (z >= top) break;                             // came in below its top: a side
    float o = min(t.x, t.y);
    if (o >= top) { z = top; axis = 0.0; break; }     // reached its top first
    z = o;
    if (t.x < t.y) { c.x += s.x; t.x += inv.x; axis = 1.0; } else { c.y += s.y; t.y += inv.y; axis = 2.0; }
  }
  highp vec2 hit = p + d * z;
  vec2 f = fract(hit);
  float w = px / C;
  float lum, line;
  vec3 l = normalize(L);
  if (axis < 0.5) {
    // A top: its own light, darker beside a taller stack, a lit lip along its free edges.
    lum = 0.85 + 0.35 * max(l.z, 0.0);
    vec4 near = vec4(f.x, 1.0 - f.x, f.y, 1.0 - f.y);
    float me = 3.0 - top;
    vec4 up = vec4(chLevel(c + vec2(-1.0, 0.0)), chLevel(c + vec2(1.0, 0.0)), chLevel(c + vec2(0.0, -1.0)), chLevel(c + vec2(0.0, 1.0))) - me;
    vec4 ao = step(vec4(0.5), up) * (1.0 - smoothstep(vec4(0.0), vec4(0.55), near));
    lum *= 1.0 - 0.55 * max(max(ao.x, ao.y), max(ao.z, ao.w));
    vec4 lip = step(up, vec4(-0.5)) * (1.0 - smoothstep(vec4(0.035), vec4(0.035 + w * 1.5), near)) * 0.55;
    line = max(max(lip.x, lip.y), max(lip.z, lip.w));
    lum *= 1.0 - 0.17 * top;
  } else {
    // A side: lit by which way it faces, darker toward its foot, a seam between the cubes of a stack.
    vec3 sn = axis < 1.5 ? vec3(-s.x, 0.0, 0.0) : vec3(0.0, -s.y, 0.0);
    lum = 0.13 + 0.75 * max(dot(sn, l), 0.0);
    float dz = z - top;
    lum *= 1.0 - 0.18 * dz;
    float fz = fract(dz);
    float seam = 1.0 - smoothstep(0.03, 0.03 + w * 2.0, min(fz, 1.0 - fz));
    line = -seam * step(0.5, dz);
  }
  float hue = chHash3(vec3(c, 9.1));
  return vec3(chLevel(c) > 2.5 && hue > 0.62 ? 2.0 : hue, lum, line);
}
#endif
#endif
`;
