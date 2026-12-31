// A phone's first visit, one screen: a name (the intro's own field: live checks, the dice, "Already play? Sign in"),
// the bunny's colour, then Learn (the tutorial, taught for thumbs) or Play (an easy map). ui/onboarding.ts decides when it shows and keeps
// the "seen it" marks; nothing here asks for a sensitivity or a DPI.

import type { User } from "../api";
import { api } from "../api";
import { isDefaultName, suggestName } from "../moderation/names";
import { toast } from "../notify";
import { getOutfit, knownOutfitUnlocks, setOutfit } from "../player/cosmetics";
import { accountChanged } from "../ui/account-state";
import { reloadWithToast } from "../ui/account-email";
import { nameField } from "../ui/account-name";
import { wordmark } from "../ui/brand";
import { arrowNav, h } from "../ui/dom";
import { signInWays } from "../ui/onboarding-signin";
import { outfitChoices } from "../ui/outfit-choices";
import { easyMap } from "./leave";
import "./welcome.css";

export interface WelcomeOptions {
  user: User | null;
  /** The tutorial is on (tutorial/flag.ts): Learn is offered. */
  tutorial: boolean;
  /** The screen is behind this browser: `steps` are the server's marks for what was answered. */
  done(steps: { name?: boolean; look?: boolean; map?: boolean; tutorial?: boolean }): void;
  play(map: string): void;
  learn(): void;
  closed(): void;
}

/** The colours a bunny can have from the start (and any this player has already): a tap wears it. */
function colours(): { el: HTMLElement; picked: () => string | null } {
  const unlocked = knownOutfitUnlocks();
  const list = outfitChoices(unlocked).filter((c) => c.unlock.kind === "free" || unlocked.has(c.id));
  let picked: string | null = null;
  const row = h("div.ph-wel-dots", { role: "radiogroup", "aria-label": "Bunny colour" });
  const paint = () => {
    const cur = getOutfit();
    for (const b of row.querySelectorAll<HTMLButtonElement>("button")) {
      const on = b.dataset.id === cur;
      b.classList.toggle("on", on);
      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on ? 0 : -1;
    }
  };
  row.append(...list.map((c) => h("button.ph-wel-dot", { type: "button", role: "radio", "data-id": c.id, "aria-label": c.name, style: `--sw:${c.color}`, onclick: () => (setOutfit((picked = c.id)), paint()) })));
  arrowNav(row, "button");
  paint();
  return { el: h("div.ph-wel-look", null, h("h3", null, "Bunny colour"), row), picked: () => picked };
}

export function openWelcome(o: WelcomeOptions): void {
  const d = h("dialog.ph-welcome", { "aria-label": "Welcome to bunnyhop.lol" }) as HTMLDialogElement;
  d.addEventListener("keydown", (e) => e.stopPropagation());
  // The phone's Back: seen, and on to the menu.
  d.addEventListener("cancel", (e) => {
    e.preventDefault();
    o.done({});
    d.close();
  });
  d.addEventListener("close", () => {
    d.remove();
    document.body.classList.remove("ob-open");
    o.closed();
  });

  const start = o.user && !isDefaultName(o.user.name) ? o.user.name : suggestName();
  // (Not focused as the screen opens, the heading is: the keyboard would cover the two buttons, and the name already
  // in the field is a fine one.)
  const nf = nameField({ initial: start, keepOnLimit: true, onSaved: (u) => accountChanged(u ?? undefined) });
  nf.input.setAttribute("aria-label", "Display name");
  nf.input.setAttribute("enterkeyhint", "done");
  // Enter puts the keyboard away: the buttons are under it.
  nf.input.addEventListener("keydown", (e) => e.key === "Enter" && nf.input.blur());

  const look = colours();
  const go = async (then: () => void, step: "map" | "tutorial"): Promise<void> => {
    for (const b of ways.querySelectorAll("button")) b.disabled = true;
    const saved = await nf.save();
    for (const b of ways.querySelectorAll("button")) b.disabled = false;
    if (!saved) return;
    // (After the name: the account it is kept on is there by now.)
    const outfit = look.picked();
    if (outfit && api.available()) void api.saveCosmetics({ outfit }).catch(() => undefined);
    o.done({ name: true, look: true, [step]: true });
    d.close();
    then();
  };
  const ways = h(
    "div.ph-wel-ways",
    null,
    o.tutorial ? h("button.ph-go", { type: "button", onclick: () => void go(() => o.learn(), "tutorial") }, "Learn to bhop") : null,
    h(`button.ph-go${o.tutorial ? ".ph-wel-play" : ""}`, { type: "button", onclick: () => void go(() => o.play(easyMap()), "map") }, "Play"),
  );

  const signIn = h("div.ph-wel-signin");
  const already = h(
    "button.ph-wel-already",
    {
      type: "button",
      onclick: async () => {
        already.remove();
        signIn.replaceChildren(
          ...(await signInWays((u, message) => {
            // A returning player: straight to the menu as them. An account that is new here: its name, and carry on.
            if (u.onboarded) {
              o.done({});
              d.close();
              return reloadWithToast(message);
            }
            accountChanged(u);
            nf.input.value = u.name;
            nf.input.dispatchEvent(new Event("input"));
            signIn.replaceChildren();
            toast(message);
          })),
        );
      },
    },
    "Already play? Sign in",
  );

  d.append(h("div.ph-wel", null, wordmark("lg"), h("h2", { tabindex: "-1", autofocus: "" }, "What should we call you?"), nf.el, look.el, ways, api.available() ? h("div.ph-wel-alt", null, already, signIn) : null));
  document.body.append(d);
  document.body.classList.add("ob-open");
  d.showModal();
}
