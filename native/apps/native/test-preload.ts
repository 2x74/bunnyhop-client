// Menu tests load the website's modules as they are, without the menu build's adapters (menu-adapters.ts), except the
// ones below: the website's play lock imports the whole web game (menu.ts, the renderer, voice capture), and its audio
// reads its files through a Vite glob. The tests get the native stand-ins, as the shipped menu does.
import { plugin } from "bun";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { menuAdapters } from "./menu-adapters";

const STAND_INS = ["play-lock", "audio/index", "audio/ui"] as const;

const standInFor = (path: string): string => {
  const module = path
    .replaceAll("\\", "/")
    .replace(/^.*\/apps\/web\/src\//, "")
    .replace(/\.ts$/, "");
  return resolve(import.meta.dir, "ui", menuAdapters[module]);
};

plugin({
  name: "native menu stand-ins",
  setup(build) {
    const modules = STAND_INS.map((module) => module.replace("/", "[\\\\/]")).join("|");
    build.onLoad({ filter: new RegExp(`[\\\\/]apps[\\\\/]web[\\\\/]src[\\\\/](${modules})\\.ts$`) }, ({ path }) => ({
      contents: `export * from ${JSON.stringify(standInFor(path))};`,
      loader: "ts",
    }));
    // The likes watch the account as they load, which wants a page; most menu tests have none.
    build.onLoad({ filter: /[\\/]apps[\\/]web[\\/]src[\\/]social[\\/]likes\.ts$/ }, async ({ path }) => ({
      contents: (await readFile(path, "utf8")).replace(
        "\nonAccountChange(document.documentElement",
        '\nif (typeof document !== "undefined") onAccountChange(document.documentElement',
      ),
      loader: "ts",
    }));
  },
});
