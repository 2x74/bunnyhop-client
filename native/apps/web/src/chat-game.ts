// The live game behind the chat commands (chat-commands.ts ChatGame): the player's keys, practice mode, styles and
// records. main.ts builds one and hands it to solo chat and room chat alike.

import { api, ApiError } from "./api";
import type { ChatGame, PracticeCommand } from "./chat-commands";
import { boardRunFor, copyRunStart } from "./copy-start-request";
import { getPB } from "./pb";
import { worldRecord } from "./shared-reads";
import type { Practice } from "./practice-mode/controller";
import type { PracticeTool } from "./practice-mode/rules";
import { AskAgain, againLine, type GuardAction } from "./run-guard";
import type { RunSession } from "./session";
import { styleDeviceProblem, styleLabel } from "./styles";
import { TOUCH_PLAY } from "./touch/mode";
import { formatTime } from "./timer";
import { keyLabel, prefs, type Action } from "./ui/settings";
import { trackName } from "./zones";
import { STAGE_CONFIRM_MS, stageLine, stagePlan, stagePoint, stagesLine, stagesOf } from "./stages";

/** A typed practice command the long run guard asks about (run-guard.ts), with what to say. */
const TYPED_GUARD: Partial<Record<PracticeCommand, { action: GuardAction; tool: PracticeTool | "practice"; command: string; verb: string }>> = {
  toggle: { action: "typedPractice", tool: "practice", command: "!practice", verb: "turn on practice" },
  on: { action: "typedPractice", tool: "practice", command: "!practice on", verb: "turn on practice" },
  noclip: { action: "typedNoclip", tool: "noclip", command: "!noclip", verb: "noclip" },
  tele: { action: "typedTeleport", tool: "cpTeleport", command: "!tele", verb: "teleport" },
  prev: { action: "typedTeleport", tool: "cpPrev", command: "!prevcp", verb: "teleport" },
  next: { action: "typedTeleport", tool: "cpNext", command: "!nextcp", verb: "teleport" },
};

export function chatGame(o: {
  map: string;
  session: RunSession;
  practice: Practice;
  freecam?: () => void;
  /** Whether `a` asks first now (run-guard.ts guardNeeded with the player's settings). */
  guardAsks?: (a: GuardAction) => boolean;
}): ChatGame {
  const { map, session, practice } = o;
  /** Long run guard: "type it again" for practice commands and style switches (run-guard.ts). */
  const again = new AskAgain();
  const runSeconds = () => (session.timer.status === "running" ? session.timer.time() : 0);
  /** True: go ahead. False: the first ask on a long run, answered with "type it again". */
  const typedOk = (a: GuardAction, key: string, command: string | null, verb: string, reply: (t: string) => void): boolean => {
    if (!o.guardAsks?.(a)) return true;
    if (again.confirm(key, session.runKey, Date.now())) return true;
    reply(againLine(runSeconds(), command, verb));
    return false;
  };
  /** The stage a long run's "type it again" is armed for (stages.ts stagePlan "confirm"). */
  let armed: { n: number; at: number; run: string } | null = null;
  const restartKey = () => {
    const c = prefs.get().binds.restart?.[0];
    return c ? keyLabel(c) : null;
  };
  const stagesHere = () => stagesOf(session.zones?.zones ?? [], session.timer.track);
  return {
    stages: (reply) => {
      const t = session.timer;
      reply(stagesLine(stagesHere(), getPB(map, session.runStyle, t.track)?.splits, t.tickInterval));
    },
    stage: (arg, reply) => {
      const t = session.timer;
      const stages = stagesHere();
      const timedRun = t.status === "running" && !session.practicing;
      const p = prefs.get();
      const want = Number(arg.trim());
      const now = Date.now();
      const confirmed = !!armed && armed.n === want && armed.run === session.runKey && now - armed.at < STAGE_CONFIRM_MS;
      armed = null;
      const plan = stagePlan({ arg, stages, unavailable: practice.unavailable, timedRun, runSeconds: timedRun ? t.time() : 0, holdAlways: p.holdRestart, holdAfterMin: p.holdRestartAfter, confirmed });
      if (plan.do === "restart") return "restart";
      if (plan.do === "say") return reply(plan.text);
      if (plan.do === "confirm") {
        armed = { n: plan.n, at: now, run: session.runKey };
        return reply(plan.text);
      }
      const why = practice.stage(stagePoint(plan.stage.zone), stageLine(plan.stage.n, stages.length + 1, restartKey()));
      if (why) reply(why);
    },
    zones: (reply) => {
      if (session.editor?.active) return session.stageEditor(async () => "");
      if (practice.unavailable) return reply(practice.unavailable);
      void api
        .zoneAccess(map)
        .then((a) => {
          if (!a.allowed) return reply(a.reason ?? "The zone editor is for Contributors");
          if (a.sha256 !== session.mapSha256) return reply("This map was updated. Reload it to zone the new build");
          // Practice mode while zoning: flying around to place boxes never counts as a run. A long timed run asks first,
          // like !practice (run-guard.ts typedZones), and the editor opens only once practice mode is really on.
          if (!practice.on) {
            if (practice.wouldTaint("practice", true) && !typedOk("typedZones", "zones", "!zones", "turn on practice and zone", reply)) return;
            practice.command("on", reply);
            if (!practice.on) return;
          }
          session.stageEditor(async (set) => {
            const stages = set.zones.filter((z) => z.kind === "stage");
            try {
              const r = await api.proposeStages({ map, sha256: session.mapSha256, base: a.base ?? null, stages });
              return `Sent ${r.stages === 1 ? "1 stage" : `${r.stages} stages`} to staff, thanks. A copy was downloaded too`;
            } catch (e) {
              return e instanceof ApiError ? e.message : "Couldn't reach the server. Your stages were downloaded, press 5 to try again";
            }
          });
        })
        .catch(() => reply("Couldn't reach the server. Try again in a moment"));
    },
    freecam: o.freecam,
    landfix: (enabled) => {
      prefs.update((p) => (p.landfix = enabled ?? !p.landfix));
      return prefs.get().landfix;
    },
    turnSpeed: (degPerSec) => {
      if (degPerSec !== undefined) prefs.update((p) => (p.yawSpeed = degPerSec));
      return prefs.get().yawSpeed;
    },
    key: (action) => {
      if (TOUCH_PLAY) return null; // (no keys: the answers name the command)
      const code = prefs.get().binds[action as Action]?.[0];
      return code ? keyLabel(code) : null;
    },
    noSlide: (on) => practice.setNoSlide(on),
    practice: (cmd, reply) => {
      const g = TYPED_GUARD[cmd];
      if (g && practice.wouldTaint(g.tool, true) && !typedOk(g.action, cmd, g.command, g.verb, reply)) return;
      practice.command(cmd, reply);
    },
    style: () => session.selectedStyle,
    setStyle: (id, reply) => {
      const device = styleDeviceProblem(id, TOUCH_PLAY);
      if (device) return reply?.(device), false;
      if (reply && !typedOk("typedStyle", `style:${id}`, null, `switch to ${styleLabel(id)}`, reply)) return false;
      void session.setStyle(id);
      return true;
    },
    record: (kind, reply) => {
      const track = session.timer.track;
      const style = session.runStyle;
      const where = [track ? trackName(track) : null, style !== "autohop" ? styleLabel(style) : null].filter(Boolean).join(", ");
      const on = where ? ` (${where})` : "";
      if (kind === "pb") {
        const pb = getPB(map, style, track);
        return reply(pb ? `Your PB${on}: ${formatTime(pb.time)}` : `No PB yet${on}.`);
      }
      if (!api.available()) return reply("Leaderboards are offline.");
      worldRecord(map, style, track)
        .then((top) => {
          reply(top ? `WR${on}: ${formatTime(top.time)} by ${top.player.name}` : `No record yet${on}. Finish it to set one.`);
        })
        .catch(() => reply("Couldn't load the leaderboard."));
    },
    keepReplay: (reply) => void session.keepAttempt().then(reply),
    submitSegmented: (reply) => void session.submitSegmented().then(reply),
    copyStart: (arg, reply) => {
      // The board !wr reads: the track you're on, in its style.
      void boardRunFor(map, session.runStyle, session.timer.track, arg).then((r) =>
        "error" in r ? reply(r.error) : copyRunStart(r.entry.runId, r.who, (replay, who) => session.copyStartPoint(replay, who, reply), reply),
      );
    },
  };
}
