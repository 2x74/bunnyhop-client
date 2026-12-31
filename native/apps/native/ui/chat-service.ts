import {
  protocolChatText,
  ChatStyleSwitch,
  ChatSuggestionFence,
  cycleSpectator,
  resolveRaceCommand,
} from "./chat-input";
import { dispatchNativeChat } from "./chat-routing";
import { NativeCopyStart } from "./copy-start";
import { openRoom, roomFromLink } from "./lobby-links";
import { keyLabel, prefs } from "../../web/src/ui/settings";
import { api } from "../../web/src/api";
import {
  findChatCommand,
  normalizeChatLine,
  suggestChat,
  registerChatCommand,
  type ChatContext,
  type ReplyOpts,
} from "../../web/src/chat-commands";
import { registerSocialCommands } from "../../web/src/social/commands";
import { weaponByName } from "../../web/src/weapon-rules";
import { getPB } from "../../web/src/pb";
import { formatTime } from "../../web/src/timer";
import { jhudSpeedLines } from "../../web/src/ssj/jhud";
import { copyLobbyInvite } from "../../web/src/net/lobby";
import { state, send } from "./bridge";
import { openGiftDialog } from "../../web/src/ui/gifting";
import { openReport } from "./report";
import { setNativeChatSink } from "./chat-hud";
import { registerTasCommands } from "../../web/src/tas/commands";
import { parseTimescale } from "../../web/src/practice-mode/timescale";
import { registerStrafeTrainerCommand } from "./chat-features";
import { registerMapLookCommands } from "./map-looks";
import type { NativeRoomService } from "./room-service";
import type { NativeRunGuard } from "./run-guard-native";
import { styleDeviceProblem, styleLabel, type StyleId } from "../../web/src/styles";
import { NativeStages, ZONE_EDITOR_WEBSITE_ONLY, type StageView } from "./stages-native";

/** No slide stops a practice landing outside the simulation; the desktop client has no such practice hook yet. */
export const NO_SLIDE_WEBSITE_ONLY = "No slide is on the website only.";

// Kept explicit so the host can validate actions without accepting arbitrary
// console commands or JS. The native host remains authoritative for all rules.
export type ChatAction =
  | {
      type: "chatAction";
      action:
        | "restart"
        | "restartBonus"
        | "setStart"
        | "clearStart"
        | "weapon"
        | "scores"
        | "openRoom"
        | "jumpStats"
        | "showTriggers"
        | "showClips"
        | "freecam"
        | "spectateMenu"
        | "raceMenu"
        | "copyStartMenu"
        | "lookMenu";
      track?: number;
      weapon?: string;
      weaponId?: number;
    }
  /** Features the host lists in `capabilities` (chat-features.ts). `on` absent: toggle. */
  | {
      type: "chatAction";
      action: "paint" | "clearPaint" | "paintOptions" | "measure" | "clearMeasure" | "lastLj" | "triggerMenu";
    }
  | { type: "chatAction"; action: "movementStat"; stat: "offsets" | "fjt" | "lj" | "jhud"; on?: boolean }
  /** !timescale (the host keeps the scale and its practice-only rule, practice_timescale.hpp); no value: the status. */
  | { type: "chatAction"; action: "timescale"; value?: number }
  /** The jump stats chat line on or off, and the least gain (0-100 %) a jump needs for a line. */
  | { type: "chatAction"; action: "ssjChat"; on: boolean; minGain?: number };
export interface NativeChatLine {
  type: "chatLine";
  text: string;
  name?: string;
  kind?: string;
  ms?: number;
  [key: string]: unknown;
}
export type NativeChatMessage =
  ChatAction | NativeChatLine | { type: "chatSuggestions"; items: string[]; request: number; input: string };
const emit = (value: NativeChatMessage) => send(value as unknown as Parameters<typeof send>[0]);

export type SsjCommand =
  { open: true } | { action: Extract<ChatAction, { action: "ssjChat" }>; reply: string } | { error: string };

/**
 * `!ssj [on|off|gain %]`, as the website's (ssj/index.ts): alone it opens the jump stats settings, on / off switch the
 * chat line, and a number turns the line on for jumps with at least that gain.
 */
export function ssjCommand(arg: string): SsjCommand {
  const value = arg.trim().toLowerCase().replace(/%$/, "");
  if (!value) return { open: true };
  if (value === "on" || value === "off") {
    const on = value === "on";
    return {
      action: { type: "chatAction", action: "ssjChat", on },
      reply: on ? "Jump stats on in chat." : "Jump stats off in chat.",
    };
  }
  const gain = Number(value);
  if (!/^\d+(\.\d+)?$/.test(value) || !(gain >= 0 && gain <= 100))
    return { error: "Usage: !ssj [on|off|gain %], e.g. !ssj 80" };
  const minGain = Math.round(gain);
  return {
    action: { type: "chatAction", action: "ssjChat", on: true, minGain },
    reply:
      minGain > 0 ? `Jump stats in chat: only jumps with ${minGain}% gain or more.` : "Jump stats in chat: every jump.",
  };
}

let registered = false;
export class NativeChatService {
  private accountEpoch = 0;
  private stages = new NativeStages();
  readonly copyStart: NativeCopyStart;
  private suggestions = new ChatSuggestionFence();
  constructor(
    private room: NativeRoomService,
    private openRoom: () => void,
    /** Long run guard for typed commands (run-guard-native.ts); none: they act at once. */
    private guard: NativeRunGuard | null = null,
  ) {
    this.copyStart = new NativeCopyStart({
      context: () => ({ map: state.map, style: state.style, track: state.track, loading: !!state.loading }),
      room,
      send,
      reply: (text) => this.reply(text),
    });
    this.copyStart.update();
    setNativeChatSink((text) => this.reply(text));
    if (!registered) {
      registered = true;
      registerSocialCommands();
      registerStrafeTrainerCommand();
      registerTasCommands();
      registerMapLookCommands(
        () => state.map,
        () => emit({ type: "chatAction", action: "lookMenu" }),
      );
      for (const weapon of ["usp", "glock", "knife"])
        registerChatCommand({
          name: weapon,
          where: "both",
          group: "guns",
          help: `get the ${weapon}`,
          run: (ctx) => {
            if (!ctx.room?.spectating())
              emit({ type: "chatAction", action: "weapon", weapon, weaponId: weaponByName(weapon) });
          },
        });
      registerChatCommand({
        name: "timescale",
        aliases: ["ts"],
        args: "[0.1-1]",
        help: "slow motion in practice",
        about:
          "slows the game down in practice mode, from 0.1 to 1. The timer shows game time. It goes back to 1 when you leave practice.",
        group: "practice",
        where: "both",
        // Like the other practice commands, a room keeps it in its chat log ("log").
        run: (ctx, arg) => {
          const value = arg.trim() ? parseTimescale(arg) : undefined;
          if (value === null) ctx.reply("Use !timescale 0.1 to 1, like !timescale 0.5");
          else emit({ type: "chatAction", action: "timescale", ...(value === undefined ? {} : { value }) });
          return "log";
        },
      });
      registerChatCommand({
        name: "gun",
        aliases: ["give", "guns", "weapons"],
        where: "both",
        group: "guns",
        help: "get a weapon",
        args: "[name]",
        run: (ctx, arg) => {
          if (!arg) {
            emit({ type: "chatAction", action: "weapon", weapon: "menu" });
            return;
          }
          if (!weaponByName(arg)) return ctx.reply(`Unknown weapon "${arg}".`);
          if (!ctx.room?.spectating())
            emit({ type: "chatAction", action: "weapon", weapon: arg.slice(0, 64), weaponId: weaponByName(arg) });
        },
      });
      registerChatCommand({
        name: "ssj",
        args: "[on|off|gain %]",
        where: "both",
        group: "more",
        help: "jump stats",
        about:
          "speed, gain and sync on your 6th jump, as a chat line. !ssj opens its settings; !ssj on or off switches the line; !ssj 80 shows only jumps with 80% gain or more, !ssj 0 every jump.",
        run: (ctx, arg) => {
          const command = ssjCommand(arg);
          if ("open" in command) return emit({ type: "chatAction", action: "jumpStats" });
          if ("error" in command) return ctx.reply(command.error);
          emit(command.action);
          ctx.reply(command.reply);
        },
      });
      registerChatCommand({
        name: "jhud",
        args: "[on|off|speeds]",
        where: "both",
        group: "more",
        help: "jump hud",
        about:
          "speed and gain of every jump near the crosshair, coloured by how it went. !jhud opens its settings; !jhud on or off just switches it; !jhud speeds lists the speed each colour starts at, for each jump.",
        run: (ctx, arg) => {
          const value = arg.toLowerCase();
          if (!value) {
            emit({ type: "chatAction", action: "jumpStats" });
            return;
          }
          if (value === "speeds" || value === "speed") {
            for (const line of jhudSpeedLines(prefs.get().hud.jhud)) ctx.reply(line);
            return;
          }
          if (value !== "on" && value !== "off") return ctx.reply("Usage: !jhud [on|off|speeds]");
          emit({ type: "chatAction", action: "movementStat", stat: "jhud", on: value === "on" });
          ctx.reply(`JHUD ${value}. !jhud for its settings; Edit layout moves it.`);
        },
      });
      registerChatCommand({
        name: "showtriggers",
        aliases: ["showtrigger"],
        where: "both",
        group: "more",
        help: "show / hide triggers",
        about: "teleports, boosters, gravity and other triggers. Drawn only: runs with them on count as usual.",
        run: () => emit({ type: "chatAction", action: "showTriggers" }),
      });
      registerChatCommand({
        name: "showclips",
        aliases: ["showclip", "showplayerclips"],
        where: "both",
        group: "more",
        help: "show / hide player clips",
        about: "player clips and invisible walls. Drawn only: runs with them on count as usual.",
        run: () => emit({ type: "chatAction", action: "showClips" }),
      });
    }
  }
  resetAccount(): void {
    this.accountEpoch++;
    this.room.leave();
  }
  reply(text: string, opts?: ReplyOpts): void {
    emit({
      type: "chatLine",
      kind: "local",
      text: (opts?.label ? opts.label + ": " : "") + text,
      ...(opts?.long ? { ms: 30000 } : {}),
    });
  }
  suggest(value: unknown): void {
    this.room.chatOpened();
    const query = this.suggestions.take(value);
    if (query)
      emit({ type: "chatSuggestions", ...query, items: suggestChat(query.input, this.room.view.id ? "room" : "solo") });
  }
  submit(value: unknown): void {
    if (typeof value !== "string") return;
    const text = protocolChatText(value.trim());
    if (!text) return;
    // A friend's lobby link, playing alone: joined, with the menu open (a long run is asked about first there).
    const linked = this.room.view.id ? null : roomFromLink(text);
    if (linked) {
      void openRoom(linked, (said) => this.reply(said), this.openRoom);
      return;
    }
    if (!this.room.view.id && /^[!/]report(?:\s|$)/i.test(normalizeChatLine(text))) this.openRoom();
    const epoch = this.accountEpoch,
      reply = (text: string, opts?: ReplyOpts) => {
        if (epoch === this.accountEpoch) this.reply(text, opts);
      };
    // The host refuses a style during a gauntlet or while a map loads (and says why).
    const styleSwitch = new ChatStyleSwitch(
      () => state.style,
      (id) => {
        send({ type: "style", id });
        return !state.gauntlet.id && !state.loading;
      },
    );
    // A style switch ends the run: a long one wants the command typed again (web chat-game.ts setStyle).
    const setStyle = (id: StyleId): boolean => {
      const device = styleDeviceProblem(id, false);
      if (device) {
        reply(device);
        return false;
      }
      if (this.guard && !this.guard.typed(`style:${id}`, "typedStyle", null, `switch to ${styleLabel(id)}`, reply))
        return false;
      styleSwitch.set(id);
      return true;
    };
    const player = (query: string) => {
      const q = query.trim().toLowerCase();
      return (
        this.room.view.players.find((p) => `#${p.slot}` === q || p.name.toLowerCase() === q) ??
        this.room.view.players.find((p) => p.name.toLowerCase().startsWith(q))
      );
    };
    const ctx: ChatContext = {
      where: this.room.view.id ? "room" : "solo",
      reply,
      restart: (track) => emit({ type: "chatAction", action: "restart", ...(track === undefined ? {} : { track }) }),
      restartBonus: () => emit({ type: "chatAction", action: "restartBonus" }),
      setStartPoint: () => emit({ type: "chatAction", action: "setStart" }),
      clearStartPoint: () => emit({ type: "chatAction", action: "clearStart" }),
      game: {
        landfix: (enabled) => {
          prefs.update((p) => (p.landfix = enabled ?? !p.landfix));
          return prefs.get().landfix;
        },
        // The recording keeps the rate it began with (recording_input.hpp), so a change counts from the next restart.
        turnSpeed: (degPerSec) => {
          if (degPerSec !== undefined) prefs.update((p) => (p.yawSpeed = degPerSec));
          return prefs.get().yawSpeed;
        },
        keepReplay: (reply) => reply("The desktop client doesn't keep practice replays yet."),
        noSlide: () => reply(NO_SLIDE_WEBSITE_ONLY),
        stages: (answer) => answer(this.stages.list(this.stageView())),
        stage: (arg, answer) => this.stages.go(arg, this.stageView(), answer, (request) => send(request)),
        zones: (answer) => answer(ZONE_EDITOR_WEBSITE_ONLY),
        // The host holds the last practice finish that counts for Segmented (practice_segmented.hpp) and answers.
        submitSegmented: () => send({ type: "submitSegmented" }),
        key: (action) => state.settings.binds[action]?.[0] ?? null,
        copyStart: (arg, answer) => {
          void this.copyStart.command(arg, answer);
        },
        style: () => styleSwitch.style(),
        setStyle,
        practice: (action, answer) => {
          if (this.guard && !this.guard.typedPractice(action, answer)) return;
          send({ type: "practice", action });
        },
        // The website's !freecam / !fc / !freelook: the host flies the camera (freecam.hpp), or free look while watching.
        freecam: () => send({ type: "chatAction", action: "freecam" }),
        record: (kind, answer) => {
          if (!state.map) return answer("Load a map first.");
          if (kind === "pb") {
            const pb = getPB(state.map, state.style, state.track);
            answer(pb ? `Your PB: ${formatTime(pb.time)}` : "No PB yet.");
          } else
            void api.leaderboard(state.map, state.style, { track: state.track, limit: 1 }).then(
              (board) => {
                if (epoch !== this.accountEpoch) return;
                const top = board.entries[0];
                answer(top ? `WR: ${formatTime(top.time)} by ${top.player.name}` : "No record yet.");
              },
              () => answer("Couldn't load the leaderboard."),
            );
        },
      },
      room: this.room.view.id
        ? {
            spectating: () => this.room.view.players.find((p) => p.slot === this.room.view.you)?.spec != null,
            stopSpectating: () => {
              this.room.command({ t: "spec", target: null });
            },
            spectate: (query) => {
              if (!query) {
                emit({ type: "chatAction", action: "spectateMenu" });
                return;
              }
              const p = player(query);
              if (!p || p.slot === this.room.view.you) return reply(`No player "${query}".`);
              const watching = this.room.view.players.find((q) => q.slot === this.room.view.you)?.spec != null;
              if (!watching && this.guard && !this.guard.spectate(reply)) return;
              this.room.command({ t: "spec", target: p.slot });
            },
            hidePlayers: (toggle) => {
              prefs.update((p) => (p.showPlayers = toggle ? !p.showPlayers : true));
            },
            toggleScores: () => emit({ type: "chatAction", action: "scores" }),
            openNominateMenu: () => this.openRoom(),
            invite: () => {
              if (!this.room.view.room?.private) return reply("Create a private lobby to copy an invite link.");
              void copyLobbyInvite(this.room.view.id!).then((ok) =>
                reply(ok ? "Invite link copied." : "Couldn't copy invite link."),
              );
            },
            copyStart: (arg) => this.copyStart.roomCommand(arg, reply),
            race: (arg) => {
              // No name: the host's pick menus, as for a plain "!race" it catches itself.
              if (!arg) return emit({ type: "chatAction", action: "raceMenu" });
              const resolved = resolveRaceCommand(
                arg,
                this.room.view.players,
                this.room.view.you,
                state.style,
                state.bonusTracks,
              );
              if ("error" in resolved) return reply(resolved.error);
              this.room.command({ t: "chat", text: resolved.text });
            },
            report: (query) => {
              const p = query ? player(query) : null;
              this.openRoom();
              openReport(p ? { id: p.id, name: p.name } : query ? { name: query } : undefined);
            },
            gift: (arg) => {
              const p = arg ? player(arg) : null;
              if (arg && !p) return reply(`No player "${arg}".`);
              this.openRoom();
              openGiftDialog({
                roomId: this.room.view.id!,
                ...(p ? { recipientId: p.id, recipientName: p.name } : {}),
              });
            },
          }
        : null,
    };
    dispatchNativeChat(text, ctx, (message) => this.room.command(message));
  }
  private stageView(): StageView {
    const p = prefs.get();
    const restart = state.settings.binds.restart?.[0];
    return {
      map: state.map,
      style: state.style,
      track: state.track,
      zones: state.stages ?? [],
      unavailable: state.practice.unavailable,
      timedRun: this.guard?.timedRun ?? null,
      hold: { always: p.holdRestart, afterMin: p.holdRestartAfter },
      restartKey: restart ? keyLabel(restart) : null,
    };
  }
  control(value: unknown): void {
    if (!value || typeof value !== "object") return;
    const { action, option } = value as { action: string; option?: number };
    if (action === "stop") {
      this.room.command({ t: "spec", target: null });
      return;
    }
    if (action === "vote" && Number.isInteger(option)) {
      this.room.command({ t: "vote", option });
      return;
    }
    if (action !== "next" && action !== "previous") return;
    const current = this.room.view.players.find((p) => p.slot === this.room.view.you)?.spec;
    const target = cycleSpectator(this.room.view.players, this.room.view.you, current, action === "next" ? 1 : -1);
    if (target !== null) this.room.command({ t: "spec", target });
  }
}
