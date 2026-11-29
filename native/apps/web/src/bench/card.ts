// The benchmark's result card: a 1200x630 PNG to save or copy, in the house style of the Last jump card
// (movement-stats/card.ts: the dark wash, the wordmark, heavy numbers). The average FPS is the hero; under it the lows
// and stutters; on the right each scene; at the bottom what it ran on. All local: nothing is uploaded.

import { backdrop, C, CARD_H, CARD_W, font, wordmark } from "../movement-stats/card";
import { gpuLabel } from "./env";
import type { BenchRun } from "./types";

const fps = (n: number) => Math.round(n).toLocaleString("en-US");

/** "1920×1080 · Source look · High · MSAA 4× · vsync". */
export function settingsLine(run: BenchRun): string {
  const e = run.env;
  const look = e.potato ? "Potato mode" : `${{ source: "Source", classic: "Plain", enhanced: "Enhanced", cinematic: "Cinematic" }[e.look] ?? e.look} look`;
  const quality = e.quality === "custom" ? "Custom" : e.quality ? e.quality[0].toUpperCase() + e.quality.slice(1) : "";
  const aa = e.msaa ? `MSAA ${e.msaa}×` : "No MSAA";
  const pace = e.pacing === "uncapped" ? "Exceed monitor FPS" : e.pacing === "browser" ? "Whole browser uncapped" : "Display-synced";
  return [`${e.width}×${e.height}`, look, quality, aa, pace, e.fpsLimit ? `${e.fpsLimit} FPS limit` : ""].filter(Boolean).join(" · ");
}

export function drawBenchCard(run: BenchRun): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = CARD_W;
  c.height = CARD_H;
  const x = c.getContext("2d")!;
  backdrop(x, null);
  wordmark(x, 72, 96, 34);
  x.fillStyle = C.dim;
  x.font = font(650, 26);
  x.fillText("Benchmark", 72, 158);

  // The hero: average FPS.
  x.fillStyle = C.accent;
  x.font = font(850, 150);
  x.letterSpacing = "-5px";
  const hero = fps(run.overall.avgFps);
  x.fillText(hero, 66, 318);
  const heroW = x.measureText(hero).width;
  x.letterSpacing = "0px";
  x.fillStyle = C.text;
  x.font = font(700, 30);
  x.fillText("FPS average", 76 + heroW + 8, 318);

  // The lows and stutters.
  const figs: [string, string][] = [
    [fps(run.overall.low1Fps), "1% low"],
    [fps(run.overall.low01Fps), "0.1% low"],
    [String(run.overall.stutters.count), run.overall.stutters.count === 1 ? "stutter" : "stutters"],
  ];
  let fx = 72;
  for (const [v, label] of figs) {
    x.fillStyle = C.text;
    x.font = font(800, 46);
    x.fillText(v, fx, 400);
    const w = x.measureText(v).width;
    x.fillStyle = C.dim;
    x.font = font(600, 20);
    x.fillText(label, fx, 430);
    fx += Math.max(w, x.measureText(label).width) + 48;
  }

  // Each scene: its average, its 1% low, a bar against the fastest.
  const top = Math.max(1, ...run.scenes.map((s) => s.avgFps));
  const left = 730;
  const width = CARD_W - left - 72;
  run.scenes.forEach((s, i) => {
    const y = 118 + i * 82;
    x.fillStyle = C.text;
    x.font = font(650, 22);
    x.fillText(s.title, left, y);
    x.textAlign = "right";
    x.font = font(800, 26);
    x.fillText(fps(s.avgFps), CARD_W - 72, y);
    x.fillStyle = C.dim;
    x.font = font(600, 17);
    x.fillText(`1% low ${fps(s.low1Fps)}`, CARD_W - 72, y + 46);
    x.textAlign = "left";
    x.fillStyle = "rgba(255, 255, 255, 0.12)";
    x.beginPath();
    x.roundRect(left, y + 16, width, 8, 4);
    x.fill();
    x.fillStyle = C.accent;
    x.beginPath();
    x.roundRect(left, y + 16, Math.max(8, (s.avgFps / top) * width), 8, 4);
    x.fill();
  });

  // What it ran on.
  x.fillStyle = C.text;
  x.font = font(650, 22);
  x.fillText(gpuLabel(run.env.gpu) || "Unknown GPU", 72, 530);
  x.fillStyle = C.dim;
  x.font = font(550, 19);
  x.fillText(`${settingsLine(run)}`, 72, 562);
  x.fillStyle = C.faint;
  x.font = font(550, 17);
  x.fillText(`${run.env.browser} · ${new Date(run.at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`, 72, 590);
  return c;
}
