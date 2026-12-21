// Physics v32 probes on the two maps whose play changed (crates/core/tests/physics_v32.rs): the actual verifier against
// the built native ABI, tick for tick, at physics 31 and 32. Outputs stay local and nothing is submitted.
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { EVENT_TELEPORTED } from "../../web/src/core";
import { forward_speed, jump_button, place, runProbes, start, step, wander } from "./physics-probe";

const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    pym: { type: "string" },
    kotodama2: { type: "string" },
    output: { type: "string", default: "target/v32-probes" },
  },
});
if (!values.pym || !values.kotodama2)
  throw new Error("--pym bhop_pym.bsp --kotodama2 bhop_kotodama2.bsp [--output DIR]");

const versions = [31, 32];
const south_yaw_degrees = 270;
const west_yaw_degrees = 180;

// bhop_pym's start: before v32 the wall *65 sends everyone back; from v32 an unnamed player walks out.
async function pymStart(map: string, physics: number) {
  const probe = await start(map, physics);
  place(probe, [7472, 3360, 4434]);
  let teleports = 0;
  for (let tick = 0; tick < 200; tick++)
    if (step(probe, 0, forward_speed, south_yaw_degrees) & EVENT_TELEPORTED) teleports++;
  if (teleports !== (physics < 32 ? 1 : 0)) throw new Error(`pym start v${physics}: ${teleports} teleports`);
  return { probe, teleports };
}

// bhop_pym's stage 4 respawn: before v32 its gate *136 sends the player back; from v32 they walk on.
async function pymStage4(map: string, physics: number) {
  const probe = await start(map, physics);
  place(probe, [7024, -4416, -3632]);
  let teleports = 0;
  for (let tick = 0; tick < 300; tick++)
    if (step(probe, 0, forward_speed, west_yaw_degrees) & EVENT_TELEPORTED) teleports++;
  if (physics < 32 ? teleports === 0 : teleports > 0)
    throw new Error(`pym stage 4 v${physics}: ${teleports} teleports`);
  return { probe, teleports };
}

// bhop_kotodama2's bonus booster: before v32 the room *23 sends the player off before the pad; from v32 the first visit
// is thrown out and only the second is refused.
async function kotodama2(map: string, physics: number) {
  const probe = await start(map, physics);
  place(probe, [1900, 4000, -1000], [-100, -100, 0]);
  let sentBack = 0;
  for (let tick = 1; tick <= 600; tick++)
    if (step(probe, jump_button, 0, south_yaw_degrees) & EVENT_TELEPORTED) sentBack ||= tick;
  const early = sentBack > 0 && sentBack < 100;
  if (early !== physics < 32) throw new Error(`kotodama2 v${physics}: sent back at tick ${sentBack}`);
  return { probe, sentBack };
}

await runProbes(resolve(values.output!), [
  { map: "bhop_pym", path: values.pym, versions, play: pymStart },
  { map: "bhop_pym-stage4", path: values.pym, versions, play: pymStage4 },
  { map: "bhop_pym-wander", path: values.pym, versions: [32], play: wander },
  { map: "bhop_kotodama2", path: values.kotodama2, versions, play: kotodama2 },
]);
