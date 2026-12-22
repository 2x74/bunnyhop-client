// The embedded WKWebView loads exactly this one menu document. No web-game
// entry point, Three module, renderer, WASM asset or network script is permitted.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve, relative } from "node:path";
import { parseArgs } from "node:util";
import { nativeMenuBoundary } from "./menu-boundary";

const root = resolve(import.meta.dir, "../..");
const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: { out: { type: "string", default: resolve(root, "target/native-menu/menu.html") } },
});
const out = resolve(values.out!);
const modules = new Set<string>();
const native = resolve(import.meta.dir, "ui");
const result = await Bun.build({
  entrypoints: [resolve(native, "main.ts")],
  target: "browser",
  format: "iife",
  splitting: false,
  minify: true,
  sourcemap: "none",
  define: {
    "import.meta.env.VITE_API_URL": JSON.stringify("/api"),
    "import.meta.env.DEV": "false",
    "import.meta.env": JSON.stringify({ VITE_API_URL: "/api", DEV: false }),
  },
  // Bun 1.4.3 supports dataurl; its Loader type omits this literal.
  loader: {
    ".svg": "dataurl" as Bun.Loader,
    ".png": "dataurl" as Bun.Loader,
    ".webp": "dataurl" as Bun.Loader,
    ".woff2": "dataurl" as Bun.Loader,
  },
  plugins: [await nativeMenuBoundary(modules)],
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
const scripts: string[] = [],
  styles: string[] = [];
for (const output of result.outputs) {
  if (output.path.endsWith(".js")) scripts.push(await output.text());
  else if (output.path.endsWith(".css")) styles.push(await output.text());
  else throw new Error(`Menu asset was not inlined: ${output.path}`);
}
if (scripts.length !== 1) throw new Error(`Expected one inline menu script; got ${scripts.length}`);
// Bun preserves CSS url() references. Embed the existing country flag SVGs too,
// rather than asking WKWebView to load a local directory or a network stylesheet.
const flagsRoot = resolve(dirname(Bun.resolveSync("flag-icons/package.json", root)), "css");
/** Plain text: a third smaller than base64, and it compresses in the download. */
const svgImage = async (file: string): Promise<string> => {
  const svg = await Bun.file(file).text();
  const escaped = (char: string) => `%${char.charCodeAt(0).toString(16).padStart(2, "0")}`;
  return `data:image/svg+xml,${svg.trim().replace(/[%#"()\\\r\n\t]/g, escaped)}`;
};
for (let index = 0; index < styles.length; index++) {
  // The square flags (`fis`) are drawn nowhere in the menu, and there are as many of them as of the wide ones.
  styles[index] = styles[index].replace(/\.fi-[\w-]+\.fis\s*\{[^}]*\}/g, "");
  const urls = [
    ...new Set([...styles[index].matchAll(/url\(["']?(\.\.\/flags\/[\w/.-]+\.svg)["']?\)/g)].map((match) => match[1])),
  ];
  const images = new Map(
    await Promise.all(urls.map(async (path) => [path, await svgImage(resolve(flagsRoot, path))] as const)),
  );
  styles[index] = styles[index].replace(
    /url\(["']?(\.\.\/flags\/[\w/.-]+\.svg)["']?\)/g,
    (_, path: string) => `url("${images.get(path)}")`,
  );
  // Supporter name fonts (web ui/name-fonts.css), the menu font and the wordmark (web ui/fonts.css), embedded like the
  // flags.
  const fonts = [
    ...new Set(
      [...styles[index].matchAll(/url\(["']?(\.\.\/assets\/(?:name-)?fonts\/[\w-]+\.woff2)["']?\)/g)].map(
        (match) => match[1],
      ),
    ),
  ];
  for (const path of fonts) {
    const bytes = await Bun.file(resolve(root, "apps/web/src/ui", path)).arrayBuffer();
    styles[index] = styles[index].replaceAll(path, `data:font/woff2;base64,${Buffer.from(bytes).toString("base64")}`);
  }
  // The mark behind the profile card (web ui/profile.css).
  const mark = await svgImage(resolve(root, "apps/web/src/brand/mark-white.svg"));
  styles[index] = styles[index].replace(/url\(["']?\.\.\/brand\/mark-white\.svg["']?\)/g, `url("${mark}")`);
  for (const match of styles[index].matchAll(/url\(([^)]*)\)/g)) {
    const url = match[1].trim().replace(/^["']|["']$/g, "");
    // (`%23` is the `#` of a reference inside an SVG that is itself a data URL.)
    if (!/^(?:data:|#|%23|https:)/.test(url)) throw new Error(`Menu stylesheet contains an external asset: ${url}`);
  }
}
// The shared screens write the address bar (/ranks, /gauntlets) for the website's sake. The native menu has no address
// bar and every screen lives in main.ts, so the document stays at the one address its host served it from.
const prelude = `history.pushState=history.replaceState=()=>{};window.__nativeMenuGraphics={contexts:0,attempts:0};(()=>{const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...args){if(/webgl|experimental-webgl/i.test(type)){window.__nativeMenuGraphics.attempts++;return null;}return original.call(this,type,...args);};})();`;
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base href="https://bunnyhop.lol/"><title>bunnyhop.lol</title><style>${styles.join("\n").replaceAll("</style", "<\\/style")}</style></head><body class="native-menu menu-open"><div id="native-backdrop" aria-hidden="true"></div><div id="overlay"><div id="menu" class="screen-home"></div></div><p id="native-status" role="status"></p><p id="native-notice" role="status"></p><script>${prelude}</script><script>${scripts[0].replaceAll("</script", "<\\/script")}</script></body></html>`;
await mkdir(dirname(out), { recursive: true });
await writeFile(out, html);
await writeFile(
  resolve(dirname(out), "menu-manifest.json"),
  JSON.stringify(
    {
      html: out,
      bytes: Buffer.byteLength(html),
      webGameEntry: false,
      three: false,
      modules: [...modules].sort().map((path) => relative(root, path)),
    },
    null,
    2,
  ) + "\n",
);
console.log(
  `Native menu: ${out} (${Buffer.byteLength(html).toLocaleString()} bytes, ${modules.size} source modules, no Three/game entry)`,
);
