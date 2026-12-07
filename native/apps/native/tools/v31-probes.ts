// Physics v31 probes on the three maps whose play changed (crates/core/tests/physics_v31.rs): the actual verifier
// against the built native ABI, tick for tick, at physics 30 and 31. Outputs stay local and nothing is submitted.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { Core, DEFAULT_SETTINGS, EVENT_TELEPORTED, setPosition } from "../../web/src/core";
import { setVelocity } from "../../web/src/sim";
import { ensureCanonicalWasm } from "../ensure-wasm";
import { row, same, type Row } from "./parity-gate";

const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    "edge-re": { type: "string" },
    floccidrift: { type: "string" },
    eosin: { type: "string" },
    // Optional: the maps the server refuses below physics 31 (apps/api runs.ts MAP_MIN_PHYSICS).
    "cluster-fix": { type: "string" },
    doms: { type: "string" },
    "grid-tf2": { type: "string" },
    oldhoppers2: { type: "string" },
    enlightened: { type: "string" },
    output: { type: "string", default: "target/v31-probes" },
  },
});
if (!values["edge-re"] || !values.floccidrift || !values.eosin)
  throw new Error(
    "--edge-re bhop_edge_re.bsp --floccidrift bhop_floccidrift.bsp --eosin bhop_eosin.bsp [--output DIR]",
  );
const output = resolve(values.output!);
mkdirSync(output, { recursive: true });
const wasm = readFileSync(await ensureCanonicalWasm());
const runner = resolve(import.meta.dir, "../build/bunnyhop-native-runner");

const jump_button = 1 << 1;
const forward_speed = 400;
const west_yaw_degrees = 180;
const versions = [30, 31];

interface Probe {
  map: string;
  lines: string[];
  expected: Row[];
  core: Core;
}

async function start(map: string, physics: number): Promise<Probe> {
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

function step(probe: Probe, buttons = 0, forward = 0, yaw = 0): number {
  probe.lines.push(`cmd ${forward} 0 ${yaw} 0 ${buttons}`, "state");
  const events = probe.core.step(forward, 0, yaw, 0, buttons);
  probe.expected.push(row(probe.core.state(), events));
  return events;
}

function place(probe: Probe, position: [number, number, number]) {
  setPosition(probe.core, ...position, 0);
  setVelocity(probe.core, [0, 0, 0]);
  probe.lines.push(`position ${position.join(" ")} 0`, "velocity 0 0 0");
}

const height = (probe: Probe) => probe.core.state().position[2];

// bhop_edge_re's stage 2 fail trigger *27: v30 sends the player into itself (a teleport every tick), v31 to tele_lvl2.
async function edgeRe(map: string, physics: number) {
  const probe = await start(map, physics);
  place(probe, [-1408, 4096, 300]);
  const first = step(probe);
  if (!(first & EVENT_TELEPORTED)) throw new Error(`edge_re v${physics}: did not touch *27`);
  let again = 0;
  for (let tick = 0; tick < 20; tick++) if (step(probe) & EVENT_TELEPORTED) again++;
  const [x, y] = probe.core.state().position;
  const loops = again > 10;
  const landed = Math.abs(x + 560) < 0.01 && Math.abs(y - 4096) < 0.01;
  if (physics < 31 ? !loops : loops || !landed)
    throw new Error(`edge_re v${physics}: ${again} more teleports, at ${x} ${y}`);
  return { probe, teleportsAfter: again };
}

// bhop_floccidrift's booster *7: `gravity -0.4.5` is -0.4 by atof from v31; v30 kept gravity 1.
async function floccidrift(map: string, physics: number) {
  const probe = await start(map, physics);
  place(probe, [-9823, -8784, 7090]);
  for (let tick = 0; tick < 20; tick++) step(probe);
  if (!probe.core.state().grounded) throw new Error(`floccidrift v${physics}: not standing on the booster`);
  const floor = height(probe);
  step(probe, jump_button);
  let peak = floor;
  for (let tick = 0; tick < 100; tick++) {
    step(probe);
    peak = Math.max(peak, height(probe));
  }
  const rise = peak - floor;
  if (physics < 31 ? rise >= 60 : rise <= 300)
    throw new Error(`floccidrift v${physics}: peak ${rise} above the booster`);
  return { probe, rise };
}

// bhop_eosin: trigger_proximity *335 breaks the door west of the purple stage's ledge from v31; then walk west.
async function eosin(map: string, physics: number) {
  const probe = await start(map, physics);
  place(probe, [-600, 7896, 5330]);
  for (let tick = 0; tick < 80; tick++) step(probe);
  let west = probe.core.state().position[0];
  for (let tick = 0; tick < 150; tick++) {
    step(probe, 0, forward_speed, west_yaw_degrees);
    west = Math.min(west, probe.core.state().position[0]);
  }
  const through = west < -704;
  if (through !== physics >= 31) throw new Error(`eosin v${physics}: westmost x ${west}`);
  return { probe, westmost: west };
}

// Maps that need physics 31 to submit: play each from its spawn, running and jumping in a slow circle so it crosses
// the map's triggers, and require native and the verifier to agree tick for tick at physics 31.
const wander_ticks = 1500;
const wander_turn_degrees_per_tick = 0.6;
async function wander(map: string, physics: number) {
  const probe = await start(map, physics);
  let teleports = 0;
  for (let tick = 0; tick < wander_ticks; tick++) {
    const yaw = (tick * wander_turn_degrees_per_tick) % 360;
    if (step(probe, tick % 2 ? jump_button : 0, forward_speed, yaw) & EVENT_TELEPORTED) teleports++;
  }
  if (physics < 31) throw new Error(`${map}: the wander probe runs at physics 31 only`);
  return { probe, teleports, end: probe.core.state().position.map((v) => Math.round(v)) };
}

function compare(name: string, probe: Probe) {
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

const probes = [
  ["bhop_edge_re", values["edge-re"], edgeRe],
  ["bhop_floccidrift", values.floccidrift, floccidrift],
  ["bhop_eosin", values.eosin, eosin],
] as const;
const results: unknown[] = [];
const minimumPhysicsMaps = [
  ["bhop_cluster_fix", values["cluster-fix"], wander],
  ["bhop_doms", values.doms, wander],
  ["bhop_grid_tf2", values["grid-tf2"], wander],
  ["bhop_oldhoppers2", values.oldhoppers2, wander],
  ["bhop_enlightened", values.enlightened, wander],
] as const;
for (const [map, path, probe] of [...probes, ...minimumPhysicsMaps]) {
  if (!path) continue;
  const mapPath = resolve(path);
  const sha256 = new Bun.CryptoHasher("sha256").update(readFileSync(mapPath)).digest("hex");
  for (const physics of probe === wander ? [31] : versions) {
    const { probe: run, ...behavior } = await probe(mapPath, physics);
    const states = compare(`${map}-v${physics}`, run);
    const summary = { map, sha256, physics, states, ...behavior };
    results.push(summary);
    console.log(summary);
  }
}
writeFileSync(join(output, "report.json"), JSON.stringify(results, null, 2) + "\n");
