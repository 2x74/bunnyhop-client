// The TAS style's chat commands (the console takes them too). They set what the TAS tools read and nothing else: in
// another style there are no tools to read it (tas/run.ts). !timescale sets the speed there (practice-mode/timescale.ts).

import { registerChatCommand } from "../chat-commands";
import { isOpenStyle } from "../styles";
import { prefs } from "../ui/settings";
import { isStraferMode, STRAFER_NAMES, type StraferMode } from "./modes";

/** A typed mode: "max", "gain", "keys", "off". */
export function straferArg(arg: string): StraferMode | null {
  const a = arg.trim().toLowerCase();
  if (isStraferMode(a)) return a;
  if (/^(max ?gain|gain|on)$/.test(a)) return "max";
  return /^keys ?only$/.test(a) ? "keys" : null;
}

export function registerTasCommands(): void {
  if (!isOpenStyle("tas")) return;
  registerChatCommand({
    name: "strafer", args: "[max|keys|off]", help: "the TAS strafer",
    about: "what strafes for you in TAS. max gains the most speed there is and turns with you where you look, keys presses A and D as Auto-strafe does, off leaves it to you. Only in TAS.",
    group: "practice", panelOnly: true, where: "both", key: "tasStrafer",
    run: (ctx, arg) => {
      if (!arg.trim()) return ctx.reply(`Strafer in TAS: ${STRAFER_NAMES[prefs.get().tas.strafer]}. Type !strafer max, keys or off.`);
      const mode = straferArg(arg);
      if (!mode) return ctx.reply("Use !strafer max, !strafer keys or !strafer off");
      prefs.update((p) => (p.tas.strafer = mode));
      ctx.reply(`Strafer in TAS: ${STRAFER_NAMES[mode]}.`);
    },
  });
  registerChatCommand({
    name: "taspanel", help: "show / hide the TAS panel",
    about: "shows or hides the panel with the TAS keys. F2 moves it.",
    group: "practice", panelOnly: true, where: "both",
    run: (ctx) => {
      let on = false;
      prefs.update((p) => (on = p.hud.layout.tas.on = !p.hud.layout.tas.on));
      ctx.reply(on ? "TAS panel on." : "TAS panel hidden. Type !taspanel to bring it back.");
    },
  });
}
