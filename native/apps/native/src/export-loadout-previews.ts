// Explicit regeneration tool. Uses the native OpenGL renderer offline; the generated PNG catalog is browser-safe.
// --missing renders only the items the catalog lacks (new cosmetics after a re-sync) and keeps every other picture
// byte for byte; without it, everything is rendered again.
import { existsSync } from "node:fs";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { deflateSync } from "node:zlib";
import { COSMETICS, staffItem } from "../../web/src/progression";
const missingOnly = process.argv.includes("--missing");
const args = process.argv.slice(2).filter((arg) => arg !== "--missing");
const executable = args[0] ?? "/tmp/bunnyhop-export-previews",
  assets = resolve(args[1] ?? "target/native-assets"),
  output = resolve(args[2] ?? "apps/native/ui/authored-previews.json"),
  temp = resolve(args[3] ?? "target/preview-export");
await mkdir(temp, { recursive: true });
const metadata = JSON.parse(await readFile(resolve(assets, "viewmodels.json"), "utf8"));
const kept: Record<string, string> =
  missingOnly && existsSync(output) ? JSON.parse(await readFile(output, "utf8")).images : {};
const jobs: CJob[] = [];
interface CJob {
  id: string;
  kind: string;
  outfit: string;
  loadout: string;
  weapon?: number;
}
for (const c of COSMETICS) {
  if (staffItem(c)) continue;
  if (!["knife", "finish", "hilt", "camo", "glove", "outfit", "hat", "body", "ghost"].includes(c.slot)) continue;
  if (c.slot === "knife" && !metadata.meshes["fpknife:" + c.id.replace(/^knife-/, "")]) continue;
  if (c.slot === "hat" && !metadata.hats[c.id]) continue;
  if (Object.hasOwn(kept, c.id)) continue;
  const outfit = c.slot === "outfit" ? c.id : "outfit-cream",
    knife = c.slot === "knife" ? c.id : "knife-carrot",
    finish = c.slot === "finish" ? c.id : "fin-garden",
    glove = c.slot === "glove" ? c.id : "glove-knit",
    hat = c.slot === "hat" ? c.id : "";
  jobs.push({
    id: c.id,
    kind:
      c.slot === "hilt"
        ? "hilt"
        : c.slot === "camo"
          ? "gunside"
          : c.slot === "ghost"
            ? "ghost"
            : c.slot === "hat"
              ? "hat"
              : c.slot === "outfit" || c.slot === "body"
                ? "actor"
                : "fp",
    outfit,
    loadout: `2;${knife};${finish};${glove};;${hat};${c.slot === "body" ? c.id : "body-a"};;;;${c.slot === "hilt" ? c.id : ""};${c.slot === "camo" ? c.id : ""}`,
    weapon: c.slot === "camo" ? 17 : 1,
  });
}
await writeFile(resolve(temp, "jobs.json"), JSON.stringify(jobs));
const child = Bun.spawn([executable, assets, resolve(temp, "jobs.json"), temp], {
  stdout: "inherit",
  stderr: "inherit",
});
if ((await child.exited) !== 0) throw Error("Native preview renderer failed");
const crc = (bytes: Uint8Array) => {
  let n = 0xffffffff;
  for (const b of bytes) {
    n ^= b;
    for (let j = 0; j < 8; j++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  }
  return (n ^ 0xffffffff) >>> 0;
};
const chunk = (type: string, data: Uint8Array) => {
  const t = Buffer.from(type),
    n = Buffer.alloc(4),
    tail = Buffer.alloc(4);
  n.writeUInt32BE(data.length);
  tail.writeUInt32BE(crc(Buffer.concat([t, data])));
  return Buffer.concat([n, t, data, tail]);
};
const paeth = (left: number, up: number, upLeft: number): number => {
  const p = left + up - upLeft;
  const toLeft = Math.abs(p - left),
    toUp = Math.abs(p - up),
    toUpLeft = Math.abs(p - upLeft);
  if (toLeft <= toUp && toLeft <= toUpLeft) return left;
  return toUp <= toUpLeft ? up : upLeft;
};

/** One row under PNG filter `type` (0 none, 1 sub, 2 up, 3 average, 4 Paeth) into `out` at `at`. */
function filterRow(type: number, row: Buffer, above: Buffer | null, out: Buffer, at: number): void {
  out[at] = type;
  for (let i = 0; i < row.length; i++) {
    const left = i >= 4 ? row[i - 4] : 0,
      up = above ? above[i] : 0,
      upLeft = above && i >= 4 ? above[i - 4] : 0;
    const predicted = [0, left, up, (left + up) >> 1, paeth(left, up, upLeft)][type];
    out[at + 1 + i] = (row[i] - predicted) & 255;
  }
}

/** Scanlines with each row's filter chosen by the smallest sum of signed residuals (the PNG spec's heuristic). */
function filterRows(pixels: Buffer, width: number, height: number): Buffer {
  const stride = width * 4;
  const scan = Buffer.alloc(height * (stride + 1));
  const trial = Buffer.alloc(stride + 1);
  for (let y = 0; y < height; y++) {
    const row = pixels.subarray(y * stride, (y + 1) * stride);
    const above = y ? pixels.subarray((y - 1) * stride, y * stride) : null;
    let best = Infinity;
    for (let type = 0; type < 5; type++) {
      filterRow(type, row, above, trial, 0);
      let cost = 0;
      for (let i = 1; i < trial.length; i++) cost += trial[i] < 128 ? trial[i] : 256 - trial[i];
      if (cost < best) {
        best = cost;
        trial.copy(scan, y * (stride + 1));
      }
    }
  }
  return scan;
}

/** What the pictures may add to the menu page. */
const CATALOG_BYTES = 4.5 * 1024 * 1024;
const images: Record<string, string> = {};
let pngBytes = 0;
// Kept pictures stay in the catalog's order, still for items the website has; new ones follow.
const shipped = new Set(COSMETICS.filter((c) => !staffItem(c)).map((c) => c.id));
for (const [id, image] of Object.entries(kept)) {
  if (!shipped.has(id)) continue;
  images[id] = image;
  pngBytes += Buffer.from(image.split(",")[1], "base64").length;
}
for (const job of jobs) {
  let raw = await readFile(resolve(temp, job.id + ".rgba"));
  let w = 1024,
    h = 768;
  // Keep high resolution where the original character crops were only ~70px wide.
  if (job.kind !== "actor") {
    // Catalogue additions are occasional. Keep their thumbnails smaller than the original hand-tuned catalog so
    // Contributor and future role items fit CATALOG_BYTES without dropping previews.
    const scale = missingOnly ? 8 : job.kind === "gunside" || job.loadout.split(";")[10] ? 4 : 2,
      outW = 1024 / scale,
      outH = 768 / scale;
    const small = Buffer.alloc(outW * outH * 4);
    for (let y = 0; y < outH; y++)
      for (let x = 0; x < outW; x++)
        for (let c = 0; c < 4; c++) {
          let sum = 0;
          for (let dy = 0; dy < scale; dy++)
            for (let dx = 0; dx < scale; dx++) sum += raw[((y * scale + dy) * 1024 + x * scale + dx) * 4 + c];
          small[(y * outW + x) * 4 + c] = Math.round(sum / (scale * scale));
        }
    raw = small;
    w = outW;
    h = outH;
  }
  let x0 = w,
    y0 = h,
    x1 = 0,
    y1 = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (raw[(y * w + x) * 4 + 3] > 5) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
  if (x0 > x1) throw Error("Blank authored preview: " + job.id);
  x0 = Math.max(0, x0 - 8);
  x1 = Math.min(w - 1, x1 + 8);
  y0 = Math.max(0, y0 - 8);
  y1 = Math.min(h - 1, y1 + 8);
  const width = x1 - x0 + 1,
    height = y1 - y0 + 1,
    pixels = Buffer.alloc(height * width * 4);
  for (let y = 0; y < height; y++)
    raw.copy(pixels, y * width * 4, ((y0 + y) * w + x0) * 4, ((y0 + y) * w + x1 + 1) * 4);
  const scan = filterRows(pixels, width, height);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(scan, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  pngBytes += png.length;
  images[job.id] = "data:image/png;base64," + png.toString("base64");
}
if (pngBytes > CATALOG_BYTES) throw Error("The Loadout pictures exceed what the menu page may carry");
await writeFile(
  output,
  JSON.stringify({
    version: 1,
    width: 1024,
    height: 768,
    source: "native original meshes/poses/cosmetic shaders",
    pngBytes,
    images,
  }),
);
console.log(
  `Authored preview catalog: ${Object.keys(images).length} images (${jobs.length} rendered), ` +
    `${(pngBytes / 1024).toFixed(1)} KiB PNG -> ${output}`,
);
