// Shared by the per-version physics probes: drives the actual verifier and writes the same input for the built native
// runner, then requires identical states. Outputs stay local and nothing is submitted.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Core, DEFAULT_SETTINGS, EVENT_TELEPORTED, setPosition } from "../../web/src/core";
import { setVelocity } from "../../web/src/sim";
import { ensureCanonicalWasm } from "../ensure-wasm";
import { row, same, type Row } from "./parity-gate";

const wasm = readFileSync(await ensureCanonicalWasm());
const runner = resolve(import.meta.dir, "../build/bunnyhop-native-runner");

type Vec3 = [number, number, number];

export const jump_button = 1 << 1;
export const forward_speed = 400;

export interface Probe {
  map: string;
  lines: string[];
  expected: Row[];
  core: Core;
}

export async function start(map: string, physics: number): Promise<Probe> {
  const core = await Core.create(wasm);
  core.loadMapPhysics(readFileSync(map));
  const settings = { ...DEFAULT_SETTINGS, physics };
  core.setSettings(settings);
  core.reset();
  const header = [
    settings.tickInterval,
    settings.airAccelerate,
    settings.accelerate,
    settings.friction,
    settings.stopSpeed,
    settings.gravity,
    settings.maxSpeed,
    +settings.autohop,
    physics,
    +(settings.stamina ?? false),
  ];
  return { map, core, lines: [`settings ${header.join(" ")}`, "reset"], expected: [] };
}

export function step(probe: Probe, buttons = 0, forward = 0, yaw = 0): number {
  probe.lines.push(`cmd ${forward} 0 ${yaw} 0 ${buttons}`, "state");
  const events = probe.core.step(forward, 0, yaw, 0, buttons);
  probe.expected.push(row(probe.core.state(), events));
  return events;
}

export function place(probe: Probe, position: Vec3, velocity: Vec3 = [0, 0, 0]) {
  setPosition(probe.core, ...position, 0);
  setVelocity(probe.core, velocity);
  probe.lines.push(`position ${position.join(" ")} 0`, `velocity ${velocity.join(" ")}`);
}

export const height = (probe: Probe) => probe.core.state().position[2];

// Maps the server refuses below a physics version (apps/api runs.ts MAP_MIN_PHYSICS): play each from its spawn, running
// and jumping in a slow circle so it crosses the map's triggers.
const wander_ticks = 1500;
const wander_turn_degrees_per_tick = 0.6;
export async function wander(map: string, physics: number) {
  const probe = await start(map, physics);
  let teleports = 0;
  for (let tick = 0; tick < wander_ticks; tick++) {
    const yaw = (tick * wander_turn_degrees_per_tick) % 360;
    if (step(probe, tick % 2 ? jump_button : 0, forward_speed, yaw) & EVENT_TELEPORTED) teleports++;
  }
  return { probe, teleports, end: probe.core.state().position.map((v) => Math.round(v)) };
}

function compare(output: string, name: string, probe: Probe) {
  mkdirSync(output, { recursive: true });
  const prefix = join(output, name);
  writeFileSync(`${prefix}.commands`, probe.lines.join("\n") + "\n");
  const native = Bun.spawnSync([runner, "--map", probe.map, "--commands", `${prefix}.commands`]);
  if (native.exitCode) throw new Error(native.stderr.toString());
  const actual = native.stdout
    .toString()
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Row);
  writeFileSync(`${prefix}.native.jsonl`, native.stdout);
  const mismatch = probe.expected.findIndex((state, i) => !same(state, actual[i]));
  if (actual.length !== probe.expected.length || mismatch >= 0)
    throw new Error(`${name}: native differs from the verifier at state ${mismatch}`);
  return probe.expected.length;
}

export interface ProbeRun {
  map: string;
  path: string | undefined;
  versions: readonly number[];
  play: (map: string, physics: number) => Promise<{ probe: Probe }>;
}

/** Runs every probe whose map was given, on each of its versions, and writes report.json. */
export async function runProbes(output: string, runs: readonly ProbeRun[]): Promise<void> {
  const results: unknown[] = [];
  for (const { map, path, versions, play } of runs) {
    if (!path) continue;
    const mapPath = resolve(path);
    const sha256 = new Bun.CryptoHasher("sha256").update(readFileSync(mapPath)).digest("hex");
    for (const physics of versions) {
      const { probe, ...behavior } = await play(mapPath, physics);
      const states = compare(output, `${map}-v${physics}`, probe);
      const summary = { map, sha256, physics, states, ...behavior };
      results.push(summary);
      console.log(summary);
    }
  }
  writeFileSync(join(output, "report.json"), JSON.stringify(results, null, 2) + "\n");
}
