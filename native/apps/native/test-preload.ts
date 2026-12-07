// Menu tests load the website's modules as they are, without the menu build's adapters (menu-adapters.ts), except
// the play lock: the website's imports the whole web game (menu.ts, the renderer, voice capture), which the menu
// build never bundles. The tests get the native stand-in, as the shipped menu does.
import { plugin } from "bun";
import { resolve } from "node:path";
import { menuAdapters } from "./menu-adapters";

const nativePlayLock = resolve(import.meta.dir, "ui", menuAdapters["play-lock"]);
const webPlayLock = /[\\/]apps[\\/]web[\\/]src[\\/]play-lock\.ts$/;

plugin({
  name: "native menu play lock",
  setup(build) {
    build.onLoad({ filter: webPlayLock }, () => ({
      contents: `export * from ${JSON.stringify(nativePlayLock)};`,
      loader: "ts",
    }));
  },
});
