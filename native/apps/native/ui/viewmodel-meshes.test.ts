// The bunny meshes the host draws (viewmodels.json from src/export-viewmodels.ts, written by build.ts) against the
// website's builds. The website draws the body, crowns and hats from indexed geometry; the export must still carry
// every triangle as built, so a mesh's index count is the corner count of its non-indexed build.
import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { buildBunnyTriangles } from "../../web/src/player/bunny/mesh";
import { crownTriangles } from "../../web/src/player/bunny/crown";
import { hatTriangles } from "../../web/src/player/bunny/hats";
import { KNIVES } from "../../web/src/viewmodel/knives/index";

interface ExportedMesh {
  indices: number;
}
interface Exported {
  meshes: Record<string, ExportedMesh>;
  hats: Record<string, Record<string, string>>;
}

const exported = readFile(new URL("../../../target/native-assets/viewmodels.json", import.meta.url), "utf8").then(
  (text) => JSON.parse(text) as Exported,
);
const knifeFree = { ...KNIVES[0], build: () => {} };

test("bodies keep every triangle of the website's build", async () => {
  const { meshes } = await exported;
  for (const look of ["bunny", "tek", "plush", "bune"] as const) {
    const corners = buildBunnyTriangles(knifeFree, "knit", look).getAttribute("position").count;
    expect([look, meshes[`body:${look}:classic:knit`].indices]).toEqual([look, corners]);
  }
  const hoodDown = buildBunnyTriangles(knifeFree, "knit", "bunny", "classic", "down").getAttribute("position").count;
  expect(meshes["body:bunny:classic:knit:down"].indices).toBe(hoodDown);
});

test("crowns and hats keep every triangle of the website's build", async () => {
  const { meshes, hats } = await exported;
  for (const tier of [1, 2, 3] as const)
    expect(meshes[`crown:${tier}`].indices).toBe(crownTriangles(tier).getAttribute("position").count);
  const keys = new Set(Object.values(hats).flatMap((looks) => Object.values(looks)));
  expect(keys.size).toBeGreaterThan(0);
  for (const key of keys) {
    const built = hatTriangles(key);
    expect([key, meshes[key].indices]).toEqual([key, built!.getAttribute("position").count]);
  }
}, 60_000);
