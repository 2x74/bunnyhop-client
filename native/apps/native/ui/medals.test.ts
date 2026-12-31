// The map medals the game draws (src/medal_sheet.hpp, medals.bin.z from src/export-medals.ts).
import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { MEDAL_CELL, MEDAL_COLUMNS, medalSheetPixels, medalSheetSvg } from "../src/export-medals";
import { startResvg } from "../src/resvg";

const web = new URL("../../web/src/medals.ts", import.meta.url);

test("each medal has its own colour, the outline is faint, and nothing touches a neighbour", async () => {
  const pixels = medalSheetPixels(await startResvg());
  const width = MEDAL_CELL * MEDAL_COLUMNS;
  const at = (cell: number, x: number, y: number) => {
    const left = (cell % MEDAL_COLUMNS) * MEDAL_CELL;
    const top = Math.floor(cell / MEDAL_COLUMNS) * MEDAL_CELL;
    const from = ((top + y) * width + left + x) * 4;
    return [...pixels.subarray(from, from + 4)];
  };
  // The thick part of the carrot.
  const middles = [0, 1, 2, 3].map((cell) => at(cell, 118, 138));
  for (const [, , , alpha] of middles) expect(alpha).toBe(255);
  expect(new Set(middles.map(String)).size).toBe(4);
  expect(at(4, 118, 138)[3]).toBe(0);
  let strongest = 0;
  for (let i = 0; i < MEDAL_CELL; i++) {
    for (let cell = 0; cell < 6; cell++) {
      for (const edge of [at(cell, i, 0), at(cell, i, 255), at(cell, 0, i), at(cell, 255, i)]) expect(edge[3]).toBe(0);
    }
    for (let x = 0; x < MEDAL_CELL; x++) strongest = Math.max(strongest, at(4, x, i)[3]);
  }
  expect(strongest).toBeGreaterThan(60);
  expect(strongest).toBeLessThan(160);
});

// (Older copies of the website have no medals.)
test.skipIf(!existsSync(web))("the drawings are the website's", async () => {
  const { MEDAL_IDS, medalSvg } = await import(web.href);
  const ours = medalSheetSvg();
  const paths = (svg: string): string[] => [...svg.matchAll(/ d="([^"]+)"/g)].map((match) => match[1]);
  const drawn = paths(ours);
  for (const medal of [...MEDAL_IDS, null]) {
    const svg: string = medalSvg(medal, { crown: true });
    for (const path of paths(svg)) expect(drawn).toContain(path);
    for (const [colour] of svg.matchAll(/#[0-9a-f]{6}/g)) expect(ours).toContain(colour);
  }
});

test("a medal the website added after this build is drawn as none, and its map times are left out", async () => {
  const { medalSvg } = await import("../../web/src/medals");
  const { noteMedals, readMedalTimes } = await import("../../web/src/api");
  expect(medalSvg("platinum" as never)).toBe(medalSvg(null));
  const note = (medals: unknown) => noteMedals({ name: "bhop_eazy", medals } as never, "autohop");
  note([null, 37_040, 51_860, 84_330]);
  expect(readMedalTimes.get("autohop")?.get("bhop_eazy")?.gold).toBe(37_040);
  for (const odd of [[1, 2, 3, 4, 5], [null, "37.04", 51_860, 84_330], "none", undefined]) {
    note(odd);
    expect(readMedalTimes.get("autohop")?.has("bhop_eazy")).toBe(false);
  }
});
