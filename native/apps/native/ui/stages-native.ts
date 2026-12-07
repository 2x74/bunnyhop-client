// !s <n> / !stage <n> and !stages on the desktop client: the website's stages.ts decides (numbering, the long run
// "type it again", the lines), the host does the practice teleport (stage_zones.hpp, PracticeController::teleport_to).
// The host lists the map's stage zones in its state; the PB's splits come from the shared PB store.

import { getPB } from "../../web/src/pb";
import {
  STAGE_CONFIRM_MS,
  stageLine,
  stagePlan,
  stagePoint,
  stagesLine,
  stagesOf,
  type Stage,
} from "../../web/src/stages";
import type { StyleId } from "../../web/src/styles";
import type { Zone } from "../../web/src/zones";

/** A stage zone as the host publishes it (`state.stages`). */
export interface HostStageZone {
  track: number;
  index: number;
  mins: [number, number, number];
  maxs: [number, number, number];
}

/** Ranked runs tick at 100 Hz: PB splits are in ticks since the start. */
const RANKED_TICK_SECONDS = 0.01;

/** !zones: the zone editor (and sending stages to staff) is on the website only. */
export const ZONE_EDITOR_WEBSITE_ONLY = "The zone editor is on the website. Open this map there to zone its stages";

export interface StageView {
  map: string | null;
  style: StyleId;
  track: number;
  zones: readonly HostStageZone[];
  /** Why practice can't be used here (the host's practice.unavailable), or null. */
  unavailable: string | null;
  /** A real timed run, from the long run guard's clock; null when none. */
  timedRun: { seconds: number; run: number } | null;
  hold: { always: boolean; afterMin: number };
  restartKey: string | null;
}

export type StageRequest = { type: "practice"; action: "stage"; position: [number, number, number]; line: string };

function zonesOf(view: StageView): Zone[] {
  return view.zones.map((z) => ({ kind: "stage", track: z.track, index: z.index, mins: z.mins, maxs: z.maxs }));
}

export function hostStages(view: StageView): Stage[] {
  return stagesOf(zonesOf(view), view.track);
}

/** The host's `stages` list, kept to well-formed boxes. */
export function parseHostStages(value: unknown): HostStageZone[] {
  if (!Array.isArray(value)) return [];
  const vector = (v: unknown): v is [number, number, number] =>
    Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === "number" && Number.isFinite(x));
  const out: HostStageZone[] = [];
  for (const z of value.slice(0, 256)) {
    if (!z || typeof z !== "object") continue;
    const { track, index, mins, maxs } = z as Record<string, unknown>;
    if (!Number.isSafeInteger(track) || !Number.isSafeInteger(index) || !vector(mins) || !vector(maxs)) continue;
    out.push({ track: Number(track), index: Number(index), mins, maxs });
  }
  return out;
}

export class NativeStages {
  /** The stage a long run's "type it again" is armed for (as chat-game.ts). */
  private armed: { n: number; at: number; run: number } | null = null;

  constructor(private readonly now: () => number = Date.now) {}

  list(view: StageView): string {
    const pb = view.map ? getPB(view.map, view.style, view.track) : null;
    return stagesLine(hostStages(view), pb?.splits, RANKED_TICK_SECONDS);
  }

  /** "restart" for !s 1; otherwise replies or sends the host the teleport. */
  go(arg: string, view: StageView, reply: (text: string) => void, send: (r: StageRequest) => void): "restart" | void {
    const stages = hostStages(view);
    const run = view.timedRun;
    const want = Number(arg.trim());
    const now = this.now();
    const armed = this.armed;
    const confirmed =
      !!armed && armed.n === want && armed.run === (run?.run ?? -1) && now - armed.at < STAGE_CONFIRM_MS;
    this.armed = null;
    const plan = stagePlan({
      arg,
      stages,
      unavailable: view.unavailable,
      timedRun: run !== null,
      runSeconds: run?.seconds ?? 0,
      holdAlways: view.hold.always,
      holdAfterMin: view.hold.afterMin,
      confirmed,
    });
    if (plan.do === "restart") return "restart";
    if (plan.do === "say") return reply(plan.text);
    if (plan.do === "confirm") {
      this.armed = { n: plan.n, at: now, run: run?.run ?? -1 };
      return reply(plan.text);
    }
    const line = stageLine(plan.stage.n, stages.length + 1, view.restartKey);
    send({ type: "practice", action: "stage", position: stagePoint(plan.stage.zone), line });
  }
}
