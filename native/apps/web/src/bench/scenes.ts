// The benchmark's scenes: the same for every player. Each is a recorded run on one of the game's own maps (made for
// bunnyhop.lol, CC0; maps/index.json), on a pinned build of it (downloaded by its sha256, so a map update or a new
// leaderboard never changes a scene), played in first person through the game's renderer at the player's settings.
// The runs were re-simulated once and are shipped as per-tick positions and view angles (bench/scene-frames.json, made
// by tools/bench/bake.ts), so a later physics change can't move the camera either.
//
//   corridors   Backrooms, levels 0-2: a typical map's load (41k triangles, rooms culled behind walls)
//   players     the same 20 s with 12 players running the route ahead of you (other players cost the most GPU time
//               in rooms: ~11k triangles each, research in ~/bh-archive/v0045-perf/audit2/web-frame.md)
//   meadow      Meadow: open terrain to the horizon (190k displacement triangles), then its bonus
//   lagoon      Aero: Source water (reflection and refraction passes) in a lagoon, waterfalls, pools

import type { BenchSceneDef } from "./types";

/** A scene and the stretch of a baked route it plays: `from` is the route tick at scene time 0. */
export interface BenchScenePlan extends BenchSceneDef {
  route: string;
  from: number;
}

export const BENCH_SCENES: readonly BenchScenePlan[] = [
  {
    id: "corridors",
    title: "Corridors",
    what: "A typical map: rooms and corridors, most of the map culled behind walls.",
    map: "bhop_lol_backrooms",
    mapSha256: "aaffd1e4f0967febbb2445d7849bd9124022a0794a70c84a4fa1a4913ffe2a0f",
    seconds: 20,
    runners: 0,
    route: "backrooms",
    from: 0,
  },
  {
    id: "players",
    title: "Corridors, 12 players",
    what: "The same 20 seconds with 12 players running the route ahead of you, as in a busy room.",
    map: "bhop_lol_backrooms",
    mapSha256: "aaffd1e4f0967febbb2445d7849bd9124022a0794a70c84a4fa1a4913ffe2a0f",
    seconds: 20,
    runners: 12,
    route: "backrooms",
    from: 0,
  },
  {
    id: "meadow",
    title: "Open terrain",
    what: "A big outdoor map seen to the horizon: the most triangles on screen.",
    map: "bhop_lol_meadow",
    mapSha256: "b04ee5974c34706b26f85c2803b1f02d22f9483a01387c297d41bc9f80619c28",
    seconds: 22,
    runners: 0,
    route: "meadow",
    from: 0,
  },
  {
    id: "lagoon",
    title: "Water",
    what: "Water that reflects and refracts the map: the scene is drawn up to three times a frame near it.",
    map: "bhop_lol_aero",
    mapSha256: "0fa71a0efb653a56b32b66fb9d27204ac8be38b83ce341eb95929c7fd0a3b00e",
    seconds: 22,
    runners: 0,
    route: "aero",
    from: 0,
  },
];

/** How far apart (s of the route) the players in a `runners` scene run, ahead of the camera. */
export const RUNNER_GAP = 0.3;

/** The baked routes (bench/scene-frames.json). */
export interface BenchRoute {
  map: string;
  mapSha256: string;
  tickInterval: number;
  /** Per-tick frames (sim.ts FRAME_STRIDE floats: x, y, z, flags, yaw, pitch), little-endian Float32, base64. */
  frames: string;
  /** Who recorded the run(s), for the credits line. */
  credit: string;
}
export interface BenchSceneFrames {
  version: 1;
  /** The WASM the runs were re-simulated on (sha256, first 12). */
  wasm: string;
  routes: Record<string, BenchRoute>;
}

/** Route ticks a scene needs: its span, the players ahead of it, and one to interpolate into. */
export function routeTicksNeeded(s: Pick<BenchScenePlan, "seconds" | "runners" | "from">, tickInterval: number): number {
  return s.from + Math.ceil((s.seconds + s.runners * RUNNER_GAP) / tickInterval) + 2;
}

/** Decodes a route's frames. */
export function routeFrames(r: BenchRoute): Float32Array {
  const bin = atob(r.frames);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  const out = new Float32Array(bytes.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = view.getFloat32(i * 4, true);
  return out;
}

/** The shipped frames (a chunk of its own: loaded when a benchmark starts). */
export async function loadSceneFrames(): Promise<BenchSceneFrames> {
  return (await import("./scene-frames.json")).default as BenchSceneFrames;
}
