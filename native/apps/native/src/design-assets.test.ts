import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { playerMaterials } from "./export-player-materials";
import { shellShaders } from "./export-shells";
import { designMetadata, metalMarks, metals } from "./export-designs";
import { GLOVE_STYLE_IDS } from "../../web/src/loadout";
import { GUNS } from "../../web/src/viewmodel/guns/index";
import { KNIVES } from "../../web/src/viewmodel/knives/index";

const assets = resolve(import.meta.dir, "../../../target/native-assets");
const models = JSON.parse(readFileSync(resolve(assets, "viewmodels.json"), "utf8"));

test("the packaged designs match the website (run bun run models after a sync)", () => {
  expect(models.designs).toEqual(designMetadata());
  expect(models.shells).toEqual(JSON.parse(JSON.stringify(shellShaders())));
  for (const { id } of KNIVES) expect(models.meshes["fpknife:" + id].extras.edgeDist).toBeNumber();
  for (const { id, silencer } of GUNS) {
    expect(models.meshes["fpgun:" + id].extras.edgeDist).toBeNumber();
    expect(models.meshes["tpgun:" + id + ":rgb"].indices).toBeGreaterThan(0);
    if (silencer) expect(models.meshes["tpsilencer:" + id + ":rgb"].indices).toBeGreaterThan(0);
  }
});

test("all shipped player shaders match the current website export", async () => {
  for (const [name, source] of await playerMaterials()) {
    const packaged = readFileSync(resolve(assets, name), "utf8");
    expect(packaged === source, "Run bun run models to refresh " + name).toBe(true);
  }
});

test("a Wireframe model drops only the parts replaced by lines", () => {
  const hands = models.meshes["hands:knit"];
  expect(hands.wire.cut).toBeGreaterThan(0);
  expect(hands.wire.cut).toBeLessThan(hands.indices);
  expect(hands.wire.other.instances.count).toBeGreaterThan(0);
  for (const { id } of GUNS) {
    for (const prefix of ["fpgun:", "tpgun:"]) {
      const gun = models.meshes[prefix + id];
      expect(gun.wire.cut).toEqual(gun.indices);
      expect(gun.wire.primary.instances.count).toBeGreaterThan(0);
    }
  }
  for (const { id } of KNIVES) {
    for (const prefix of ["fpknife:", "tpknife:"]) {
      const knife = models.meshes[prefix + id];
      expect(knife.wire.primary.instances.count).toBeGreaterThan(0);
      expect(knife.wire.cut).toBeGreaterThan(0);
    }
  }
});

test("Cubes include the side view, each glove fit, and shared flat third-person materials", () => {
  for (const { id } of KNIVES) {
    expect(models.meshes["fpknife:" + id].blocks.blade.instances.count).toBeGreaterThan(0);
    for (const design of ["rgb", "relief"])
      expect(models.meshes["tpknife:" + id + ":" + design].indices).toBeGreaterThan(0);
  }
  for (const { id } of GUNS) {
    expect(models.meshes["tpgun:" + id + ":relief"].indices).toBeGreaterThan(0);
    const blocks = models.meshes["fpgun:" + id].blocks;
    expect(blocks.side.instances.count).toBeGreaterThan(0);
    for (const glove of GLOVE_STYLE_IDS) {
      expect(blocks[glove].instances.count).toBeGreaterThan(0);
      expect(blocks[glove].clearance.count).toBeGreaterThan(0);
      expect(blocks[glove].clearance.count).toBeLessThanOrEqual(models.shells.blocks.limit);
    }
  }
});

test("metal marks, third-person castings and the four medal charms come from the website", () => {
  expect(metals).toHaveLength(3);
  for (const { id, finish, camo } of metals) {
    expect(models.finishes["fin-" + id]).toBe(finish);
    expect(models.camos["camo-" + id].kind).toBe(camo);
    for (const gun of GUNS) expect(models.meshes["tpgun:" + gun.id + ":" + id].extras.backfx).toBeNumber();
  }
  for (const id of ["bronze", "silver", "gold", "diamond"])
    expect(models.meshes["charm:charm-medal-" + id].indices).toBeGreaterThan(0);
  for (const { id, cosmeticId } of KNIVES) {
    expect(cosmeticId).toBe("knife-" + id);
    expect(models.meshes["fpknife:" + id].metal).toEqual(metalMarks("fpknife:" + id));
  }
  for (const { id } of GUNS) expect(models.meshes["fpgun:" + id].metal).toEqual(metalMarks("fpgun:" + id));
});

test("Diamond has every stone fit, the gloves, the coat, the moving chain and the trail", () => {
  expect(models.gloves["glove-diamond"].gem).toBe(true);
  expect(models.outfitPatterns["outfit-diamond"].kind[0]).toBe(7);
  expect(models.designs.diamond.dust.id).toBe("trail-diamond");
  expect(models.designs.diamond.motion).toHaveLength(11);
  const chain = models.worn.fits["wear-chain|bunny|classic|up|none"];
  expect(models.worn.bones[chain].map((b: { clear: unknown[] }) => b.clear.length)).toEqual([1, 3]);
  function check(mesh: string, fit: string) {
    const { stone, glint, origin } = models.meshes[mesh].stones[fit];
    expect(stone.instances.count).toBeGreaterThan(0);
    expect(stone.instances).toEqual(glint.instances);
    expect(origin).toHaveLength(4);
  }
  for (const { id } of KNIVES) {
    if (id === "sprouts") expect(models.meshes["fpknife:" + id].stones).toBeUndefined();
    else check("fpknife:" + id, "blade");
  }
  for (const { id } of GUNS) {
    expect(models.meshes["tpgun:" + id + ":diamond"].indices).toBeGreaterThan(0);
    for (const glove of GLOVE_STYLE_IDS) check("fpgun:" + id, glove);
  }
});
