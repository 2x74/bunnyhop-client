// Diamond: what a cut stone does with light, shared by everything in the Diamond set (stones.ts on guns, knives and gloves,
// the bunny's coat, the chain's pendant). No textures, no clock: the light stands still in the world and the stones turn
// under it, so a facet flares because the hand, the view or the bunny moved, and nothing changes while all of them rest.
//
// A diamond is not a mirror and not glass. Light goes in through a facet of its crown, is thrown back by the two sides of
// its pavilion below, and comes out somewhere else entirely, so facets side by side show lamps far apart: one white, the
// next dark, and they trade places as it turns. That is worked out for real (refraction 2.42, a 40.75 degree pavilion),
// one ray a facet; the light itself is a made-up jeweller's room of soft lamps, a sum of sines.

/** gemLight(d): the room, seen along d. Dark and bright in about equal parts, a touch of colour where the two meet. */
export const GEM_LIGHT = /* glsl */ `
const vec3 GEM_DARK = vec3(0.062, 0.138, 0.285), GEM_LIT = vec3(0.68, 0.82, 0.96);
// How near a lamp d looks (about 0.1 its edge, 0.7 its middle), and to which side red leaves it.
#ifdef GEM_LITE
// (On other players: the same room with half the sines.)
float gemLamp(highp vec3 d, out float side) {
  highp vec3 a = sin(d * vec3(5.3, 4.1, 4.7) + d.yzx * vec3(1.9, -2.3, 1.1) + vec3(0.7, 2.1, 4.4));
  side = a.z;
  return a.x * a.y + 0.75 * a.z * (1.0 - 2.0 * a.y * a.y) + 0.22 * d.y;
}
#else
float gemLamp(highp vec3 d, out float side) {
  highp vec3 a = sin(d * vec3(5.3, 4.1, 4.7) + d.yzx * vec3(1.9, -2.3, 1.1) + vec3(0.7, 2.1, 4.4));
  highp vec3 b = sin(d.zxy * vec3(7.9, 6.7, 8.7) + vec3(1.2, 3.9, 0.3));
  side = a.z;
  return a.x * a.y + 0.7 * a.z * b.x + 0.35 * b.y * b.z + 0.22 * d.y;
}
#endif
vec3 gemLight(highp vec3 d) {
  float side, v = gemLamp(d, side);
  // Red leaves a lamp on one side, blue on the other.
  vec3 w = v + vec3(-0.075, 0.0, 0.075) * side;
  return mix(GEM_DARK, GEM_LIT, smoothstep(vec3(-0.04), vec3(0.20), w)) + smoothstep(vec3(0.62), vec3(0.86), w) * 1.25;
}
`;

/** gemBack(v, nf, p, back): the way out for an eye along v (off the stone) through a facet nf, thrown back by the
 * pavilion's side p (its horizontal way out), all in the stone's own axes (z out of the setting). */
export const GEM_TRACE = /* glsl */ `
vec3 gemBack(vec3 v, vec3 nf, vec2 p) {
  vec3 t = refract(-v, nf, 0.4132);
  vec3 a = vec3(p * 0.6528, -0.7576), b = vec3(-p * 0.6528, -0.7576);
  t -= 2.0 * dot(t, a) * a;
  t -= 2.0 * dot(t, b) * b;
  // Out through the table: bent away 2.42 times (all along the setting where it would not get out).
  vec2 o = t.xy * 2.42;
  o /= max(1.0, length(o));
  return vec3(o, sqrt(max(0.0, 1.0 - dot(o, o))));
}
`;

/**
 * A surface that is one big stone, in the item's own bind space so the cuts stay on it; the two spaces are matched through
 * the screen derivatives of the same point in both (P, dPx, dPy bind; dWx, dWy world; taken where nothing branches).
 *
 *   gemFace(.., f, ..)  a facet the geometry has: f its way out (bind space)
 *   gemCut(..)          facets on a smooth surface: where the way out, rounded to steps, is the same. A round part becomes
 *                       a many-sided one, a flat one is broken by long straight cuts.
 *
 * Behind either, the pavilion's sides show through and slide under it as the view moves. N, V: the smooth normal and the
 * way to the eye (world). s: a facet's size (bind units).
 */
export const GEM_CUT = /* glsl */ `
#ifndef GEM_CUT
#define GEM_CUT 1
${GEM_LIGHT}${GEM_TRACE}
float gemHash(highp vec3 c) {
  highp vec3 p = fract(c * vec3(0.1031, 0.1130, 0.0973) + 0.37);
  p += dot(p, p.yzx + 19.19);
  return fract((p.x + p.y) * p.z);
}
// The flat face under this pixel, in both spaces: along, across, out.
void gemFrames(highp vec3 dPx, highp vec3 dPy, highp vec3 dWx, highp vec3 dWy, vec3 V, out highp mat3 B, out highp mat3 W) {
  highp vec3 b1 = dPx / max(length(dPx), 1e-9), w1 = dWx / max(length(dWx), 1e-9);
  highp vec3 b2 = dPy - b1 * dot(dPy, b1), w2 = dWy - w1 * dot(dWy, w1);
  b2 /= max(length(b2), 1e-9); w2 /= max(length(w2), 1e-9);
  highp vec3 bn = cross(b1, b2), wn = cross(w1, w2);
  float side = dot(wn, V) < 0.0 ? -1.0 : 1.0;
  B = mat3(b1, b2, bn * side); W = mat3(w1, w2, wn * side);
}
// What an eye along v (bind space) sees in a facet f at q (in facets): the light through it and off it.
vec3 gemFacet(highp vec3 q, vec3 f, vec3 v, float id, highp mat3 B, highp mat3 W) {
  vec3 t = refract(-v, f, 0.4132);
  highp vec3 e = q * 1.15 + t * 1.1;
  // The pavilion's side behind it, by the cell the bent ray reaches.
  highp vec3 c = floor(vec3(dot(e, vec3(0.8, 0.36, -0.48)), dot(e, vec3(-0.6, 0.48, -0.64)), dot(e, vec3(0.0, 0.8, 0.6))));
  float h = gemHash(c + id) * 6.2832;
  vec3 x = normalize(cross(f, vec3(0.36, 0.48, 0.8))), y = cross(f, x);
  mat3 S = mat3(x, y, f);
  vec3 vs = v * S;
  float g = 1.0 - clamp(vs.z, 0.0, 1.0), F = 0.17 + 0.83 * g * g * g * g * g;
  vec3 o = W * ((S * gemBack(vs, vec3(0.0, 0.0, 1.0), vec2(cos(h), sin(h)))) * B);
  vec3 r = W * ((S * vec3(-vs.xy, vs.z)) * B);
#ifdef GEM_LITE
  return gemLight(o) * (1.0 - F) + mix(GEM_DARK, GEM_LIT, smoothstep(-0.4, 0.7, r.y)) * F;
#else
  return gemLight(o) * (1.0 - F) + gemLight(r) * F;
#endif
}
// Far off, where a facet is a pixel or two: what they come to together.
vec3 gemBody(vec3 N) { return mix(vec3(0.13, 0.24, 0.42), vec3(0.60, 0.78, 0.97), smoothstep(-0.7, 0.9, N.y)); }
vec3 gemFar(vec3 N, vec3 V) { return gemBody(N) + gemLight(reflect(-V, N)) * 0.25; }
// A few steps off, on somebody else: facets by where they sit alone (P bind space, s their size), each one lamp and no way
// through the stone. px: a pixel in facets; they melt into gemFar's light where they would be one or two pixels wide.
vec3 gemStep(highp vec3 P, vec3 N, vec3 V, float s, float px) {
  const mat3 K = mat3(0.88, -1.20, 0.37, 1.34, 0.48, -0.83, 0.34, 1.03, 1.45);
  highp vec3 c = fract(floor(K * (P / s)) * vec3(0.1031, 0.1130, 0.0973) + 0.37);
  c += dot(c, c.yzx + 19.19);
  vec3 h = fract((c.xxy + c.yzz) * c.zyx) - 0.5;
  float w = 1.0 - smoothstep(0.3, 0.75, px);
  return mix(gemBody(N), gemLight(reflect(-V, normalize(N + h * 1.3 * w))), 0.22 + 0.5 * w);
}
vec3 gemFace(highp vec3 P, highp vec3 dPx, highp vec3 dPy, highp vec3 dWx, highp vec3 dWy, vec3 N, vec3 V, float s) {
  highp mat3 B, W;
  float far = smoothstep(0.3, 0.9, length(abs(dPx) + abs(dPy)) / s);
  vec3 away = far > 0.0 ? gemFar(N, V) : vec3(0.0);
  if (far >= 1.0) return away;
  gemFrames(dPx, dPy, dWx, dWy, V, B, W);
  return mix(gemFacet(P / s, B[2], B * (V * W), 0.0, B, W), away, far);
}
// (Nb: the smooth normal in the bind space, for a mesh that has it. dN: how far the normal turns in a pixel.)
vec3 gemCutBy(highp vec3 P, highp vec3 dPx, highp vec3 dPy, highp mat3 B, highp mat3 W, highp vec3 nb, float dN, vec3 N, vec3 V, float s) {
  highp vec3 v = B * (V * W), q = P / s;
  const mat3 K = mat3(0.31, -0.42, 0.13, 0.47, 0.17, -0.29, 0.12, 0.36, 0.51);
  // (By the smooth normal, so a facet runs over the mesh's own triangles.)
  highp vec3 k = K * q, m = (nb + (abs(fract(k) - 0.5) - 0.25) * 1.5) * 1.9 + 0.5;
  vec3 f = normalize(floor(m) / 1.9 + nb * 0.35);
  f = normalize(f + v * max(0.0, 0.12 - dot(f, v)));
  vec3 col = gemFacet(q, f, v, dot(floor(m), vec3(3.0, 5.0, 7.0)), B, W);
  // Cuts catch the light: a thin bright line where two facets meet.
  highp vec3 fw = max(abs(K * (dPx / s)) + abs(K * (dPy / s)), vec3(1e-5)) * 2.85 + dN * 1.9, l = (0.5 - abs(fract(m) - 0.5)) / fw;
  col = mix(col, vec3(0.70, 0.84, 0.97), (1.0 - smoothstep(0.4, 1.3, min(l.x, min(l.y, l.z)))) * 0.45);
  // (In a fold the facets crowd into a pixel too.)
  float far = max(smoothstep(0.16, 0.5, length(abs(dPx) + abs(dPy)) / s), smoothstep(0.12, 0.4, dN));
  return far > 0.0 ? mix(col, gemFar(N, V), far) : col;
}
vec3 gemCut(highp vec3 P, highp vec3 dPx, highp vec3 dPy, highp vec3 dWx, highp vec3 dWy, vec3 N, vec3 V, float s) {
  highp mat3 B, W;
  gemFrames(dPx, dPy, dWx, dWy, V, B, W);
  return gemCutBy(P, dPx, dPy, B, W, normalize(B * (N * W)), length(fwidth(N)), N, V, s);
}
#endif
`;
