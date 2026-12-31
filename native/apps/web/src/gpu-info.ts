// The GPU behind the game's WebGL context (feedback reports' "Attach game info", device fingerprints: device.ts).
// UNMASKED_RENDERER / UNMASKED_VENDOR when the browser exposes them, else the masked strings.

export interface GpuInfo {
  renderer: string;
  vendor: string;
  version: string;
  maxTexture: number;
}

/** One context's own renderer string. */
export function contextGpu(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
}

/** The last good answer: a lost context names its card "null" (gl-loss.ts), just when a report needs the name. */
let known: GpuInfo | null = null;

let game: WebGL2RenderingContext | null = null;
/**
 * The renderer's context, once there is one (main.ts). Nothing here ever asks the game's canvas for it: the first
 * getContext on a canvas makes the context, with the browser's own attributes, and the renderer then gets that one. (Until
 * v0.1.2 the menu asked for an Android phone's chip that way, so all of them drew with 4x antialiasing, whatever was set.)
 */
export function useGameContext(gl: WebGLRenderingContext | WebGL2RenderingContext): void {
  game = gl as WebGL2RenderingContext;
}

interface Read {
  info: GpuInfo;
  extensions: string[];
  caps: string;
}
let probed: Read | null | undefined;
/** Everything asked below, once per page from a throwaway context: for when the game has none yet. null without WebGL. */
function probe(): Read | null {
  if (probed !== undefined) return probed;
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) return (probed = null);
  probed = { info: infoOf(gl), extensions: gl.getSupportedExtensions() ?? [], caps: capsOf(gl) };
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return probed;
}

const infoOf = (gl: WebGL2RenderingContext): GpuInfo => {
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  return {
    renderer: String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
    vendor: String(gl.getParameter(ext ? ext.UNMASKED_VENDOR_WEBGL : gl.VENDOR)),
    version: String(gl.getParameter(gl.VERSION)),
    maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
  };
};

const capsOf = (gl: WebGL2RenderingContext): string => {
  const p = [gl.MAX_RENDERBUFFER_SIZE, gl.MAX_VERTEX_ATTRIBS, gl.MAX_VARYING_VECTORS, gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS, gl.MAX_SAMPLES].map((x) => String(gl.getParameter(x)));
  return [...(gl.getSupportedExtensions() ?? [])].sort().join(",") + "|" + p.join(",");
};

/**
 * What the game's context says of the card (the last good answer while it is lost), or a throwaway one's when `fallback`
 * and the game has none yet. null without WebGL.
 */
export function gpuInfo(fallback = false): GpuInfo | null {
  try {
    if (!game) return fallback ? (probe()?.info ?? null) : null;
    return game.isContextLost() ? known : (known = infoOf(game));
  } catch {
    return null;
  }
}

/**
 * The chip's name alone, for a crash report: "ANGLE (Imagination Technologies, PowerVR D-Series DXT-48-1536, OpenGL ES
 * 3.2)" gives "PowerVR D Series DXT 48 1536". No hyphens: the report's cleaning takes long words with digits for ids.
 */
export function gpuLabel(renderer: string): string {
  const inner = /^ANGLE \((.*)\)$/.exec(renderer.trim())?.[1].split(",") ?? [];
  return (inner[1] ?? renderer).replace(/\(0x[0-9a-f]+\)|Direct3D.*$/gi, "").replace(/[^\w. ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40) || "unknown";
}

/** What the game's context supports, or a throwaway one's; empty without WebGL. */
export function glExtensions(): string[] {
  try {
    return (game ? game.getSupportedExtensions() : probe()?.extensions) ?? [];
  } catch {
    return [];
  }
}

/** WebGL capabilities as one string (extensions + a few limits): part of the device fingerprint. */
export function glCaps(): string {
  try {
    return game ? capsOf(game) : (probe()?.caps ?? "");
  } catch {
    return "";
  }
}
