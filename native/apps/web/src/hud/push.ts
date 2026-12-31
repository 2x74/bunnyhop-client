// A small push of the picture as a medal lands (hud/medal.ts): the camera's field of view closes a little and eases back
// (main.ts multiplies it in each frame). Not a CSS transform: the game's canvas goes to the screen directly (low latency),
// and a transform would take that away. Only while a result is up, so it's never in a run. DOM-free.

let zoom = 1, from = -1, ms = 0;

/** `z`: how much bigger the picture gets at the peak (1.018), `length` in ms, `in` ms from now. */
export function pushView(z: number, length: number, delay = 0, now = performance.now()): void {
  [zoom, from, ms] = [z, now + delay, length];
}
export function stopPush(): void {
  from = -1;
}

/** The peak comes at 18% of the length; the way back is the longer one. */
export function pushAt(u: number, z: number): number {
  if (u <= 0 || u >= 1) return 1;
  const k = u < 0.18 ? Math.sin((u / 0.18) * (Math.PI / 2)) : (1 - (u - 0.18) / 0.82) ** 3;
  return 1 + (z - 1) * k;
}

/** The vertical field of view with the push in it; `fov` itself when there is none. */
export function pushedFov(fov: number, now: number): number {
  if (from < 0) return fov;
  const u = (now - from) / ms;
  if (u >= 1) from = -1;
  const z = pushAt(u, zoom);
  return z === 1 ? fov : (Math.atan(Math.tan((fov * Math.PI) / 360) / z) * 360) / Math.PI;
}
