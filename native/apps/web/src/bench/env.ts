// The browser and GPU a benchmark ran on, as the game already reports them (gpu-info.ts; the feedback form's words).

import { gpuInfo } from "../gpu-info";

/** "Chrome 142 on macOS", "Firefox 140 on Windows", "Desktop app 0.2.6 on Windows". */
export function browserLabel(ua: string): string {
  const os = /Windows/.test(ua) ? "Windows" : /CrOS/.test(ua) ? "ChromeOS" : /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  const v = (re: RegExp) => ua.match(re)?.[1] ?? "";
  const app = v(/BunnyhopClient\/([\d.]+)/);
  const name = app
    ? `Desktop app ${app}`
    : /Edg\//.test(ua)
      ? `Edge ${v(/Edg\/(\d+)/)}`
      : /OPR\//.test(ua)
        ? `Opera ${v(/OPR\/(\d+)/)}`
        : /Firefox\//.test(ua)
          ? `Firefox ${v(/Firefox\/(\d+)/)}`
          : /Chrome\//.test(ua)
            ? `Chrome ${v(/Chrome\/(\d+)/)}`
            : /Safari\//.test(ua)
              ? `Safari ${v(/Version\/(\d+)/)}`
              : "Browser";
  return `${name.trim()}${os ? ` on ${os}` : ""}`;
}

/** "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002487) Direct3D11 vs_5_0 ps_5_0, D3D11)" -> "NVIDIA GeForce RTX 3060". */
export function gpuLabel(renderer: string): string {
  let s = renderer.trim();
  const angle = s.match(/^ANGLE \((.*)\)$/);
  if (angle) {
    const parts = angle[1].split(", ");
    s = (parts.length >= 2 ? parts.slice(1, -1).join(", ") || parts[1] : parts[0]) ?? s;
  }
  return s
    .replace(/^ANGLE Metal Renderer: /, "")
    .replace(/\s*\(0x[0-9a-f]+\)/gi, "")
    .replace(/\s+Direct3D\d+.*$/i, "")
    .replace(/,?\s*Unspecified Version$/i, "")
    .replace(/\s*\(TM\)|\(R\)/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The GPU and browser of this page. */
export function describeHere(): { gpu: string; browser: string } {
  return { gpu: gpuInfo(true)?.renderer ?? "", browser: browserLabel(navigator.userAgent) };
}
