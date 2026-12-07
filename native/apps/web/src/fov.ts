// Field of view conversions shared by the settings and the first-person viewmodel (kept out of ui/settings.ts so the
// viewmodel's drawing code doesn't depend on the settings module: build/thumb-look.ts).

/** Vertical FOV (degrees) for a CS:S fov_desired (horizontal at 4:3). Source is Hor+. */
export function verticalFov(fovDesired: number): number {
  const half = (fovDesired * Math.PI) / 360;
  return (2 * Math.atan(Math.tan(half) * 0.75) * 180) / Math.PI;
}
