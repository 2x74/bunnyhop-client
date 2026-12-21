// Physics v31 probes on the three maps whose play changed (crates/core/tests/physics_v31.rs): the actual verifier
// against the built native ABI, tick for tick, at physics 30 and 31. Outputs stay local and nothing is submitted.
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { EVENT_TELEPORTED } from "../../web/src/core";
import { forward_speed, height, jump_button, place, runProbes, start, step, wander } from "./physics-probe";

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

const west_yaw_degrees = 180;
const versions = [30, 31];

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

const minimum = [31];
await runProbes(output, [
  { map: "bhop_edge_re", path: values["edge-re"], versions, play: edgeRe },
  { map: "bhop_floccidrift", path: values.floccidrift, versions, play: floccidrift },
  { map: "bhop_eosin", path: values.eosin, versions, play: eosin },
  { map: "bhop_cluster_fix", path: values["cluster-fix"], versions: minimum, play: wander },
  { map: "bhop_doms", path: values.doms, versions: minimum, play: wander },
  { map: "bhop_grid_tf2", path: values["grid-tf2"], versions: minimum, play: wander },
  { map: "bhop_oldhoppers2", path: values.oldhoppers2, versions: minimum, play: wander },
  { map: "bhop_enlightened", path: values.enlightened, versions: minimum, play: wander },
]);
