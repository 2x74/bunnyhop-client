// Typecheck the same account/audio/tutorial/race adapters the menu bundler uses.
// A temporary mirror keeps ordinary relative imports intact without publishing
// unused browser renderer modules merely to follow their type-only imports.
import { readFile, readdir, mkdir, writeFile, rm, copyFile } from "node:fs/promises";
import { resolve, join, dirname, relative } from "node:path";
import { menuAdapters } from "./menu-adapters";
const root = resolve(import.meta.dir, "../.."),
  output = join(root, "target/native-typecheck");
function browserGlobalTypes(file: string, source: string): string {
  if (file.endsWith("apps/web/src/platform/jar.ts")) {
    // Bun adds fetch.preconnect to globalThis. This assignment runs in a browser;
    // use the DOM Window type in the temporary check mirror.
    return source.replace("window.fetch = async", "(window as Window).fetch = async");
  }
  if (file.endsWith("apps/web/src/ui/changelog.ts")) {
    // Vite's query for the notes as a file of their own: the same module, as in menu-boundary.ts.
    return source.replace('import("../version?notes")', 'import("../version")');
  }
  if (file.endsWith("apps/web/src/ui/hover-card.ts")) {
    // Bun types the global addEventListener's events as plain Event; in a browser it is window's (KeyboardEvent).
    return source.replace('addEventListener("keydown", (e) =>', 'window.addEventListener("keydown", (e) =>');
  }
  return source;
}
await rm(output, { recursive: true, force: true });
// The menu build's own list of adapters (menu-adapters.ts), without the extension for the mirrored imports.
const adapters: Record<string, string> = Object.fromEntries(
  Object.entries(menuAdapters).map(([webModule, adapter]) => [webModule, adapter.replace(/\.ts$/, "")]),
);
// The files the menu bundles (bun run menu writes the list) see the adapters, as in the build. Everything else (the
// rest of the website, the exporters and parity tools, the Bun tests) runs on the real web modules.
const menuManifest = join(root, "target/native-menu/menu-manifest.json");
const menuModules = new Set<string>(
  JSON.parse(
    await readFile(menuManifest, "utf8").catch(() => {
      throw new Error(`${menuManifest} is missing: run bun run menu first`);
    }),
  ).modules,
);
const seesAdapters = (file: string) => menuModules.has(relative(root, file));
async function walk(path: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const file = join(path, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(file)));
    else if (file.endsWith(".ts")) out.push(file);
  }
  return out;
}
const tools = [...(await walk(join(root, "apps/native"))), ...(await walk(join(root, "tools/tutorial")))].filter(
  (path) => !path.includes("/apps/native/ui/") && !path.endsWith("/typecheck.ts") && !path.endsWith(".test.ts"),
);
const files = [...(await walk(join(root, "apps/native/ui"))), ...(await walk(join(root, "apps/web/src"))), ...tools];
for (const file of files) {
  let text = await readFile(file, "utf8");
  text = browserGlobalTypes(file, text);
  text = text.replace(/(\bfrom\s*|\bimport\s*\(\s*)(["'])([^"']+)\2/g, (all, prefix, quote, specifier) => {
    if (!specifier.startsWith(".") || !seesAdapters(file)) return all;
    const base = resolve(dirname(file), specifier),
      key = relative(join(root, "apps/web/src"), base).replace(/\.ts$/, "");
    if (file.endsWith("apps/native/src/copy-start-oracle.ts") && key === "copy-start") return all;
    if (!adapters[key]) return all;
    const target = join(root, "apps/native/ui", adapters[key]);
    // An adapter that wraps its web module imports the module itself, as in the menu build.
    if (file === target + ".ts") return all;
    let path = relative(dirname(file), target).replaceAll("\\", "/");
    if (!path.startsWith(".")) path = "./" + path;
    return prefix + quote + path + quote;
  });
  if (file.endsWith("apps/native/ui/gpu-info.ts")) {
    text = `import type {GpuInfo} from "../../web/src/gpu-info";\n` + text.replace("): null", "): GpuInfo | null");
  }
  const dest = join(output, relative(root, file));
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, text);
}
await copyFile(join(root, "upstream-wasm.json"), join(output, "upstream-wasm.json"));
await copyFile(join(root, "upstream-manifest.json"), join(output, "upstream-manifest.json"));
for (const path of [
  "apps/web/src/player/bunny/skeleton.json",
  "apps/web/src/viewmodel/skeleton.json",
  "apps/web/src/map-effects/crash-particles.json",
  "apps/native/ui/authored-previews.json",
]) {
  await mkdir(dirname(join(output, path)), { recursive: true });
  await copyFile(join(root, path), join(output, path));
}
await writeFile(
  join(output, "globals.d.ts"),
  `declare module "*.css";interface ImportMeta{env:{VITE_API_URL?:string;VITE_WAVEDASH?:string;DEV:boolean};glob<T=unknown>(pattern:string,options:{eager?:boolean;import?:string;query?:string}):Record<string,T>}\n`,
);
await writeFile(
  join(output, "wasm-url.d.ts"),
  `declare module "*.wasm?url" {
    const url: string;
    export default url;
  }
`,
);
const options = {
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  target: "ES2022",
  module: "ESNext",
  moduleResolution: "bundler",
  resolveJsonModule: true,
  allowSyntheticDefaultImports: true,
  lib: ["ES2022", "DOM", "DOM.Iterable"],
};
for (const mode of ["menu", "tests", "tools"]) {
  const tests = mode !== "menu";
  const config = join(output, mode + ".json");
  await writeFile(
    config,
    JSON.stringify(
      {
        compilerOptions: { ...options, types: tests ? ["bun"] : [] },
        files: [
          "globals.d.ts",
          "wasm-url.d.ts",
          ...(mode === "tools"
            ? tools
            : files.filter(
                (path) =>
                  path.includes("/apps/native/ui/") &&
                  !path.endsWith("/smoke.ts") &&
                  path.endsWith(".test.ts") === tests,
              )
          ).map((path) => relative(root, path)),
        ],
      },
      null,
      2,
    ),
  );
  const child = Bun.spawn([join(root, "node_modules/.bin/tsc"), "-p", config], {
    cwd: root,
    stdout: "inherit",
    stderr: "inherit",
  });
  const code = await child.exited;
  if (code) {
    await rm(output, { recursive: true, force: true });
    process.exit(code);
  }
}
await rm(output, { recursive: true, force: true });
console.log("Native menu adapters, exporters, packaging helpers, parity tools and offline test types passed");
