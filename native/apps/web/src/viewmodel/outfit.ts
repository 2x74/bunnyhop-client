// Shared by both first-person rigs, including replay arms. Only the garment
// faces read the print. Long glove cuffs and glove-owned arms keep their fit.
import { colourway, paletteOf } from "../player/bunny/palettes";
import { setGarmentPattern } from "../player/fabric";
import type { PlayerUniforms } from "../player/materials";

export function setViewmodelOutfit(u: PlayerUniforms, id: string | null | undefined): void {
  const c = colourway(id);
  const pal = paletteOf(c);
  u.uPalette.value.forEach((col, i) => col.set(pal[i]));
  u.uAccent.value.set(c.accent);
  setGarmentPattern(u, c.pattern);
  // Scale the print to the narrower sleeve (sleeve.ts vs bunny/mesh.ts).
  // Leave stitch spacing and the ribbed cuff alone.
  if (c.pattern) u.uGarmPat.value.y *= 1.7 / 2.9;
  u.uFabric.value = id === "outfit-plush" ? 1 : 0;
  u.uSleeve.value = id === "outfit-bune" ? 1 : 0;
}

/** Relay (the accessory): its red and cream knit on your own cuffs too. Not on Bun-E's shell. After setViewmodelOutfit. */
export function setViewmodelSleeve(u: PlayerUniforms, worn: string | null | undefined): void {
  if (u.uSleeve.value !== 1) u.uSleeve.value = worn === "wear-relay" ? 2 : 0;
}
