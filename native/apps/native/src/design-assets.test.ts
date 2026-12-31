import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { designMetadata } from "./export-designs";
import { GUNS } from "../../web/src/viewmodel/guns/index";
import { KNIVES } from "../../web/src/viewmodel/knives/index";

const assets = resolve(import.meta.dir, "../../../target/native-assets");
const models = JSON.parse(readFileSync(resolve(assets, "viewmodels.json"), "utf8"));

test("the packaged designs match the website (run bun run models after a sync)", () => {
  expect(models.designs).toEqual(designMetadata());
  for (const { id } of KNIVES) expect(models.meshes["fpknife:" + id].extras.edgeDist).toBeNumber();
  for (const { id, silencer } of GUNS) {
    expect(models.meshes["fpgun:" + id].extras.edgeDist).toBeNumber();
    expect(models.meshes["tpgun:" + id + ":rgb"].indices).toBeGreaterThan(0);
    if (silencer) expect(models.meshes["tpsilencer:" + id + ":rgb"].indices).toBeGreaterThan(0);
  }
});
