// Who runs the benchmark on this page. The main-menu page registers the web runner (main.ts: bench/web-runner.ts); a
// host with its own renderer (the desktop client) registers its runner with setBenchRunner and is used first, on any
// page. A map page has no runner of its own: Start goes to the main menu first (bench/view.ts), so a benchmark never
// shares a page with a run, a room or a replay being recorded.

import type { BenchRunner } from "./types";

let host: BenchRunner | null = null;
let web: BenchRunner | null = null;

/** A host's own runner (the desktop client's native renderer). null takes it away. */
export function setBenchRunner(r: BenchRunner | null): void {
  host = r;
}

/** The web runner, on the main-menu page (main.ts). */
export function setWebBenchRunner(r: BenchRunner | null): void {
  web = r;
}

/** The runner to use now, or null on a page that has to go to the main menu first. */
export function benchRunner(): BenchRunner | null {
  return host ?? web;
}

/** What leaving this page for the benchmark would end (a map page tells; the menu page leaves it empty). */
export interface BenchLeave {
  /** In a room or lobby. */
  room: boolean;
  /** A timed run is going. */
  run: boolean;
}
let leave: (() => BenchLeave) | null = null;
/** A map page: what Start would end. */
export function setBenchLeave(f: (() => BenchLeave) | null): void {
  leave = f;
}
export function benchLeave(): BenchLeave | null {
  return leave?.() ?? null;
}

/**
 * The main-menu address that starts the benchmark when it loads (?benchmark=1, &keep=1 keeps the FPS limit), from the
 * page's own address (`href`: appHref, so the Wavedash build stays on its own path). A replay or gauntlet path goes too.
 */
export function benchUrl(href: string, keepFpsLimit: boolean): string {
  const u = new URL(href);
  u.search = "";
  u.hash = "";
  if (/^\/(replay|h2h|g)\//.test(u.pathname)) u.pathname = "/";
  u.searchParams.set("benchmark", "1");
  if (keepFpsLimit) u.searchParams.set("keep", "1");
  return u.toString();
}

/** Read and drop ?benchmark from the address (main.ts on the menu page): whether to start, and with which option. */
export function takeBenchParam(loc: URL): { keepFpsLimit: boolean } | null {
  if (loc.searchParams.get("benchmark") !== "1") return null;
  return { keepFpsLimit: loc.searchParams.get("keep") === "1" };
}
