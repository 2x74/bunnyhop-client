// The site keeps these constants private to its material. Read them with the shader at build time, so a change
// to the wave period or the still frame also changes the native clock.
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { METAL_CODE, metalUniforms, setMetalMarks, setBladeMarks } from "../../web/src/viewmodel/metals/glsl";
import { CAMO_KIND_CODE, CAMO_STYLE } from "../../web/src/camo";
import { trailDust } from "../../web/src/medal-items";
import { COSMETICS } from "../../web/src/progression";
import { FINISH_CODE } from "../../web/src/viewmodel/finishes/shader";

const web = resolve(import.meta.dir, "../../web/src");
export const metals = Object.entries(CAMO_STYLE).flatMap(([id, style]) => {
  if (!Object.hasOwn(METAL_CODE, style.kind)) return [];
  const kind = style.kind as keyof typeof METAL_CODE;
  return [
    {
      id: id.slice(5),
      code: METAL_CODE[kind],
      camo: CAMO_KIND_CODE[kind],
      finish: FINISH_CODE[kind],
      color: style.colors[0],
    },
  ];
});

export function metalMarks(name: string) {
  const [part, id] = name.split(":");
  if (part !== "fpgun" && part !== "fpknife") return;
  const u = metalUniforms();
  if (part === "fpgun") setMetalMarks(u, id);
  else setBladeMarks(u, "knife-" + id);
  return { marks: u.uMtMark.value.flatMap((v) => v.toArray()), row: u.uMtRow.value.toArray() };
}

// StoneShell.tick and move keep the response times private. Capture the expressions by name,
// and refuse a new formula until the native animation has been checked against it.
function stoneMotion() {
  const source = readFileSync(resolve(web, "viewmodel/chase/stones.ts"), "utf8");
  function read(pattern: RegExp) {
    const values = source.match(pattern);
    if (!values) throw new Error("Missing stone response " + pattern);
    return values.slice(1).map(Number);
  }
  return [
    ...read(/\(-landed - ([\d.]+)\) \/ ([\d.]+)/),
    ...read(/\(turn - ([\d.]+)\) \/ ([\d.]+)/),
    ...read(/\(go - ([\d.]+)\) \/ ([\d.]+)/),
    ...read(/this.struck > ([\d.]+) .*?Math.exp\(-dt \/ ([\d.]+)\)/),
    ...read(/to > u.value \? ([\d.]+) : ([\d.]+)/),
    ...read(/u.value < ([\d.]+)\)/),
  ];
}

// Trail.specks is a CPU animation. Keep its coefficients beside the stone response.
function dustSettings() {
  const source = readFileSync(resolve(web, "player/trail.ts"), "utf8");
  const specks = source.slice(source.indexOf("private specks("), source.indexOf("private petals("));
  function coefficients(anchor: string, count: number) {
    const line = specks.split("\n").find((s) => s.includes(anchor));
    const values = line
      ?.split(anchor)[1]
      .match(/\b\d+\.\d+\b/g)
      ?.map(Number);
    if (values?.length !== count) throw new Error("Unexpected dust formula " + anchor);
    return values;
  }
  const id = COSMETICS.find((c) => trailDust(c.id))?.id;
  const base = Number(source.match(/const DUST_BASE = ([\d.]+)/)?.[1]);
  const far = Number(specks.match(/d > (\d+) \? 1/)?.[1]);
  if (!id || !base || !far) throw new Error("Missing Diamond Dust constants");
  return {
    id,
    base,
    far,
    spacing: coefficients("const m = Math.min", 1)[0],
    sizes: coefficients("const star = ", 8),
    spread: coefficients("const dx = ", 6),
    alpha: coefficients("const alpha = ", 3),
    mark: coefficients("drop, star ? ", 6),
    cross: coefficients("if (star) this.mark", 4)[0],
  };
}

export function designMetadata() {
  const shader = readFileSync(resolve(web, "viewmodel/finishes/shader.ts"), "utf8");
  function number(name: string) {
    const value = shader.match(new RegExp(`const ${name} = ([0-9.]+);`))?.[1];
    if (!value || !(Number(value) > 0)) throw new Error(`Missing finish constant ${name}`);
    return Number(value);
  }
  const players = readFileSync(resolve(web, "net/players.ts"), "utf8");
  const away = Number(players.match(/const AWAY = ([\d.]+);/)?.[1]);
  if (!away) throw new Error("Missing distant player cutoff");
  const inputs = [
    "camo.ts",
    "viewmodel/metals/glsl.ts",
    "viewmodel/charms/set/medals.ts",
    "viewmodel/charms/meshes.ts",
    "viewmodel/charms/hardware.ts",
    "loadout.ts",
    "player/materials.ts",
    "viewmodel/gloves/glsl.ts",
    "player/bunny/wear.ts",
    "player/trail.ts",
    "medal-items.ts",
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
    diamond: {
      away,
      dust: dustSettings(),
      motion: stoneMotion(),
      camo: CAMO_KIND_CODE.diamond,
      finish: FINISH_CODE.diamond,
    },
    metals,
    source: hash.digest("hex"),
    still: number("STILL_T"),
    period: number("CHASE_LOOP"),
    relief: { camo: CAMO_KIND_CODE.relief, finish: FINISH_CODE.relief },
    wire: { camo: CAMO_KIND_CODE.wire, finish: FINISH_CODE.wire },
    rgb: { camo: CAMO_KIND_CODE.rgb, finish: FINISH_CODE.rgb },
  };
}
