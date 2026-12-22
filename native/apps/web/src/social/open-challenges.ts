// Challenges waiting for you, first thing on your own profile (ui/profile.ts). The inbox read behind it only happens when
// there is something to find: this device saw an open challenge (it keeps when the last one ends) or the inbox has mail.

import { api, type RunCardMsg } from "../api";
import { inboxUnread } from "../inbox/state";
import { h } from "../ui/dom";
import { lastEnd, waiting } from "./card-text";
import { cardRow } from "./cards";

const KEY = "bunnyhop:challenges-until";
const seen = (me: string): number => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as { me: string; until: number } | null;
    return v?.me === me ? v.until : 0;
  } catch {
    return 0;
  }
};

/** The inbox was read, or a card arrived (`more`): remembers whether a challenge is waiting, and until when. */
export function noteChallenges(me: string, cards: readonly RunCardMsg[], more = false): void {
  const until = Math.max(lastEnd(cards), more ? seen(me) : 0);
  try {
    if (until) localStorage.setItem(KEY, JSON.stringify({ me, until }));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage off: the inbox still has them */
  }
}

/** The section, filled in when there is a challenge; an empty holder otherwise. */
export function openChallenges(me: string): HTMLElement | null {
  if (!inboxUnread() && seen(me) < Date.now()) return null;
  const box = h("section.pf-sec.pf-challenges", { hidden: true });
  void api.inbox().then(
    (v) => {
      const cards = v.cards ?? [];
      noteChallenges(me, cards);
      const open = cards.filter(waiting);
      if (!open.length) return box.remove();
      const list = h("div", { role: "list", "aria-label": "Challenges" }, ...open.map((c) => {
        const row = cardRow(c, { when: "", close: () => {}, remove: () => (row.remove(), list.childElementCount || box.remove()) });
        return row;
      }));
      box.replaceChildren(h("h3", null, "Challenges"), list);
      box.hidden = false;
    },
    () => box.remove(),
  );
  return box;
}
