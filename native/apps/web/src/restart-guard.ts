// Hold to confirm (Settings → Keys; restart-hold.ts has the state machine, run-guard.ts the long run guard rule).
// main.ts routes every key that ends or taints a run through RestartGuard.press(): the restart keys as before, and
// since 0.0.46 the style, practice, noclip and checkpoint teleport keys once a timed run is past "Protect runs longer
// than". Only *when* the existing action fires changes: the action itself (and what the replay records) is untouched.
// Typed commands ask with "type it again" instead (chat-game.ts).

import type { Input } from "./input";
import { isTextField } from "./input";
import { RestartRing } from "./hud/restart-ring";
import { RestartHold } from "./restart-hold";
import type { GuardAction } from "./run-guard";
import { keyLabel, prefs, type Action } from "./ui/settings";

/** The keys that can ask for the hold (run-guard.ts GUARD_TABLE, ask "hold"). */
export type HeldAction = Extract<GuardAction, Action>;
export type GuardedAction = "restart" | "restartBonus" | "restartMain";
const HELD: readonly HeldAction[] = ["restart", "restartBonus", "restartMain", "cycleStyle", "practice", "noclip", "cpTeleport", "cpPrev", "cpNext"];
const VERB: Record<HeldAction, string> = {
  restart: "restart",
  restartBonus: "switch track",
  restartMain: "go to the main track",
  cycleStyle: "switch style",
  practice: "turn on practice",
  noclip: "noclip",
  cpTeleport: "teleport",
  cpPrev: "teleport",
  cpNext: "teleport",
};
export const isHeldAction = (a: string): a is HeldAction => (HELD as readonly string[]).includes(a);

/** Label of the first holdable key bound to `a` ("R"). */
function bindLabel(a: Action): string {
  const codes = prefs.get().binds[a] ?? [];
  const code = codes.find((c) => !c.startsWith("MWheel") && c !== "MouseWheel") ?? codes[0];
  return code ? keyLabel(code) : "the key";
}

export class RestartGuard {
  private hold = new RestartHold<HeldAction>();
  /** The key code that started the hold (passed back to fire). */
  private code = "";
  /** The ring around the crosshair (also leave-confirm.ts's hold to leave). */
  readonly ring: RestartRing;

  constructor(
    private o: {
      input: Input;
      /** Runs the action now (the hold completed). */
      fire: (a: HeldAction, code: string) => void;
      /** Whether a press of `a` needs the hold right now (run-guard.ts guardNeeded, and the action would act). */
      needs: (a: HeldAction) => boolean;
    },
  ) {
    this.ring = new RestartRing(document.getElementById("hud")!);
  }

  /** input.onAction for the guarded keys: true if a hold started (it fires later), false to run it now as before. */
  press(a: Action, code = ""): boolean {
    if (!isHeldAction(a) || !this.o.needs(a)) return false;
    // A press that can't be held (a wheel bind: no key stays down) acts right away.
    if (!this.o.input.actionHeld(a)) return false;
    const now = performance.now();
    this.hold.begin(a, now);
    this.code = code;
    this.ring.show(this.hold.progress(now));
    return true;
  }

  /** Every frame. `suspended`: the replay viewer is open (the run is paused). */
  frame(now: number, suspended: boolean): void {
    const a = this.hold.active;
    if (!a) return;
    const input = this.o.input;
    // Pause menu / focus loss (pointer lock released), chat or another text field, the replay viewer: cancel.
    if (suspended || !input.locked || isTextField(document.activeElement)) {
      this.hold.cancel();
      this.ring.hide();
      return;
    }
    const r = this.hold.update(now, input.actionHeld(a));
    if (r?.result === "fire") {
      this.ring.hide();
      this.o.fire(r.action, this.code);
    } else if (r?.result === "tap") this.ring.flash(`Hold ${bindLabel(r.action)} to ${VERB[r.action]}`);
    else this.ring.show(this.hold.progress(now));
  }
}
