// Mobile is a beta: Feedback and the Discord one tap away, on the front screen (with the word) and in the pause menu.
// And the server's word for phones being off (GET /config `phones`, apps/api src/phone-beta.ts).

import { api } from "../api";
import { openFeedback } from "../feedback/state";
import { showPhonesOff } from "../platform/touch";
import { communityConfig, discordLink } from "../ui/community";
import { h } from "../ui/dom";
import { icon } from "../ui/icons";

/** `word`: with "Mobile beta" in front. Feedback needs the server, the Discord link its invite: each hides without. */
export function betaLinks(word = false): HTMLElement {
  return h(
    "div.ph-beta",
    null,
    word ? h("span", null, "Mobile beta") : null,
    h("button.ph-btn", { type: "button", hidden: !api.available(), onclick: () => openFeedback() }, icon("message", { size: "1.1rem" }), "Feedback"),
    discordLink("ph-btn", "Discord"),
  );
}

/** Asked once per page load, as a phone starts. */
export function checkPhonesOn(): void {
  void communityConfig().then((c) => c.phones || showPhonesOff());
}
