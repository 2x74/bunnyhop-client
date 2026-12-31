// The site keeps these constants private to its material. Read them with the shader at build time, so a change
// to the wave period or the still frame also changes the native clock.
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { CAMO_KIND_CODE } from "../../web/src/camo";
import { FINISH_CODE } from "../../web/src/viewmodel/finishes/shader";

const web = resolve(import.meta.dir, "../../web/src");
export function designMetadata() {
  const shader = readFileSync(resolve(web, "viewmodel/finishes/shader.ts"), "utf8");
  function number(name: string) {
    const value = shader.match(new RegExp(`const ${name} = ([0-9.]+);`))?.[1];
    if (!value || !(Number(value) > 0)) throw new Error(`Missing finish constant ${name}`);
    return Number(value);
  }
  const inputs = [
    "camo.ts",
    "loadout.ts",
    "player/materials.ts",
    "viewmodel/finishes/shader.ts",
    "viewmodel/guns/camo.ts",
    "viewmodel/guns/material.ts",
    ...readdirSync(resolve(web, "viewmodel/chase"))
      .sort()
      .map((file) => "viewmodel/chase/" + file),
  ];
  const hash = new Bun.CryptoHasher("sha256");
  for (const file of inputs) hash.update(readFileSync(resolve(web, file), "utf8").replaceAll("\r\n", "\n"));
  return {
    source: hash.digest("hex"),
    still: number("STILL_T"),
    period: number("CHASE_LOOP"),
    relief: { camo: CAMO_KIND_CODE.relief, finish: FINISH_CODE.relief },
    wire: { camo: CAMO_KIND_CODE.wire, finish: FINISH_CODE.wire },
    rgb: { camo: CAMO_KIND_CODE.rgb, finish: FINISH_CODE.rgb },
  };
}
