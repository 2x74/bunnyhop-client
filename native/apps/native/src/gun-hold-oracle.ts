// The website's two-handed gun hold (player/bunny/gun-hold.ts) over a fixed stream of aims, shots, reloads, hops and a
// snap, for usp, m3, ak47 and awp, and once more for the ak47 with gestures simplified (Potato). gun_hold_tests.cpp
// replays the same stream on the C++ port and compares the arm bones, the gun's two bones and the muzzle frame by
// frame.
import { writeFile } from "node:fs/promises";
import { rig } from "../../web/src/player/bunny/rig";
import { fistFrames, GunHold } from "../../web/src/player/bunny/gun-hold";
import { bunnyHold } from "../../web/src/viewmodel/guns/meshes";
import { gunById } from "../../web/src/viewmodel/guns/index";
import { holdData } from "./gun-hold-data";

// Shots jitter their kick with Math.random; the port takes the same numbers as arguments.
const JITTER = 0.5;
Math.random = () => JITTER;
const FRAMES = 170;
const SHOT_FRAMES = new Set([6, 40, 41]);
const RELOAD_FRAME = 14;
const SNAP_FRAME = 70;
/** A bhop's vertical speed: up at the take-off, down by gravity until it is as fast the other way. */
const TAKE_OFF_SPEED = 290;
const GRAVITY = 800;
/** Frames before the first hop, and on the ground after the last landing. */
const FIRST_HOP_FRAME = 4;
const LAST_LANDING_FRAME = 140;

interface Event {
  shot: boolean;
  reload: boolean;
}

function eventAt(frame: number): Event {
  return { shot: SHOT_FRAMES.has(frame), reload: frame === RELOAD_FRAME };
}

function aimAt(frame: number) {
  return {
    yaw: 25 * Math.sin(frame / 9),
    pitch: -35 + frame * 0.9,
    dt: frame % 5 === 0 ? 1 / 30 : 1 / 144,
    snap: frame === SNAP_FRAME,
  };
}

/** The body's vertical motion over the same frames: hops touching the ground for one frame, then a stop. */
function hopsOver(frames: number) {
  const out: { vz: number; grounded: boolean }[] = [];
  let vz = 0;
  let grounded = true;
  for (let frame = 0; frame < frames; frame++) {
    const landing = !grounded && vz <= -TAKE_OFF_SPEED;
    const takeOff = grounded && frame >= FIRST_HOP_FRAME && frame < LAST_LANDING_FRAME;
    if (landing) {
      vz = 0;
      grounded = true;
    } else if (takeOff) {
      vz = TAKE_OFF_SPEED;
      grounded = false;
    } else if (!grounded) vz -= GRAVITY * aimAt(frame).dt;
    out.push({ vz, grounded });
  }
  return out;
}

const r = rig();
const hops = hopsOver(FRAMES);
const runs = [];
for (const [id, still] of [
  ["usp", false],
  ["m3", false],
  ["ak47", false],
  ["awp", false],
  ["ak47", true],
] as const) {
  const def = gunById(id)!;
  const data = bunnyHold(def);
  const hold = new GunHold(r);
  hold.setGun(data, true);
  hold.silenced = id === "usp";
  const frames = [];
  for (let frame = 0; frame < FRAMES; frame++) {
    // The rest pose every frame, as the animation hands the hold a fresh pose.
    const S = new Float32Array(r.names.length * 12);
    for (let b = 0; b < r.names.length; b++) S.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], b * 12);
    const event = eventAt(frame);
    if (event.shot) hold.shot();
    if (event.reload) {
      const shells = def.timing.shells;
      hold.reload(shells ? shells.each : (def.timing.reload ?? 2), !!shells, id === "ak47");
    }
    const aim = aimAt(frame);
    const hop = hops[frame]!;
    hold.apply(S, { ...aim, ...hop, crouched: false, speed: 0, still });
    frames.push({
      ...aim,
      ...hop,
      ...event,
      skinning: Array.from(S),
      skin: Array.from(hold.skin),
      muzzle: Array.from(hold.muzzle),
    });
  }
  runs.push({ id, still, hold: holdData(data), silenced: hold.silenced, frames });
}
const fists = fistFrames(r);
const out = {
  jitter: JITTER,
  rig: { names: r.names, parent: Array.from(r.parent), bind: Array.from(r.bind), csBones: r.csBones },
  fists: { R: Array.from(fists.R), L: Array.from(fists.L), Rinv: Array.from(fists.Rinv), Linv: Array.from(fists.Linv) },
  runs,
};
await writeFile(process.argv[2] ?? "gun-hold-oracle.json", JSON.stringify(out));
