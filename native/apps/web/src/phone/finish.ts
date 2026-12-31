// The end of a run on a phone. The result itself is the HUD's (hud/result.ts); a phone has no R or Enter, so two buttons
// come up under the thumbs with it: Again, and the next map (phone/logic.ts nextPick). Over them, where the time would
// stand on the Mobile board, from one board read (shared-reads.ts placeBoard, board-place.ts), until the server's own
// answer is on the result.

import { api } from "../api";
import { formatPlace, placeBoardFrom, placeFor } from "../board-place";
import { openMap } from "../menu";
import { getPB } from "../pb";
import { allowLeave } from "../play-lock";
import { tooShort } from "../run-limits";
import type { RunSession } from "../session";
import { placeBoard } from "../shared-reads";
import { styleLabel } from "../styles";
import { PHONE_MAPS, PHONE_STYLE } from "../touch/mode";
import { openAccount } from "../ui/account-state";
import { h } from "../ui/dom";
import { leaveUploads } from "../upload-leave";
import { uploadStore } from "../upload-store";
import { nextPick } from "./logic";
import { askStart } from "./start";

export function startPhoneFinish(o: { session: RunSession; map: string; restart: () => void }): void {
  const s = o.session;
  const place = h("p.pf-place", { role: "status" });
  const again = h("button.pf-again", { type: "button", onclick: () => o.restart() }, "Again");
  const next = h("button.pf-next", { type: "button" });
  // The run just finished, in the viewer (session.ts watchLast, V on a computer): it opens over the map and closes back here.
  const see = h("button.pf-watch", { type: "button", onclick: () => s.watchLast() }, "Watch");
  // A guest's new best (ui/keep-run.ts, the result's "Keep this run" line): Sign in keeps it, on a computer too.
  const keep = h("button.pf-keep", { type: "button", hidden: true, onclick: () => openAccount("save") }, "Sign in", h("small", null, "to keep it"));
  const bar = h("div#phone-finish", { hidden: true }, place, h("div.pf-btns", null, keep, see, again, next));
  document.body.append(bar);
  // Its own touches: the game's touch layer is under it.
  for (const type of ["pointerdown", "touchstart"] as const) bar.addEventListener(type, (e) => e.stopPropagation());

  let leaving = false;
  async function leave(map: string): Promise<void> {
    if (leaving) return;
    leaving = true;
    next.disabled = true;
    // (A few milliseconds: the run is stored as it ends. next-map-mode.ts waits the same way.)
    await leaveUploads(uploadStore);
    leaving = false;
    next.disabled = false;
    if (bar.hidden) return; // restarted meanwhile: stays here
    allowLeave();
    askStart(map);
    openMap(map);
  }

  let seq = 0;
  function show(card: HTMLElement): void {
    const mine = ++seq;
    const to = nextPick(PHONE_MAPS, o.map, (n) => !!getPB(n, PHONE_STYLE));
    next.hidden = !to || s.multiplayer;
    if (to) {
      next.replaceChildren("Next map", h("small", null, to));
      next.onclick = () => void leave(to);
    }
    place.textContent = "";
    // (The run's replay is kept as the result goes up: asked again a moment later.)
    see.hidden = !s.lastRun;
    setTimeout(() => mine === seq && (see.hidden = !s.lastRun), 400);
    bar.hidden = false;
    const track = s.timer.track;
    const time = s.timer.time();
    // Only a run that goes to the board has a place on it (not practice, not a finish too short to count).
    if (!api.available() || s.runStyle !== PHONE_STYLE || s.timer.status !== "finished" || s.unranked || tooShort(s.timer.endTick - s.timer.startTick)) return;
    void placeBoard(o.map, PHONE_STYLE, track).then(
      (lb) => {
        // The server's own place is on the result by now, or the result has gone: nothing to add.
        if (mine !== seq || bar.hidden || card.querySelector(".ec-rank")) return;
        const p = placeFor(placeBoardFrom(lb), time);
        place.textContent = `${formatPlace(p, false)} of ${p.of.toLocaleString("en-US")} on the ${styleLabel(PHONE_STYLE)} board`;
      },
      () => {},
    );
  }

  /** Follows the result: up while it is, gone with it; the place line goes once the result says the verified one. */
  function watch(card: HTMLElement): void {
    const sync = () => {
      if (card.hidden === bar.hidden) {
        if (!card.hidden && card.querySelector(".ec-rank")) place.textContent = "";
        keep.hidden = card.hidden || !card.querySelector(".ec-keep:not([hidden])");
        return;
      }
      if (card.hidden) {
        seq++;
        keep.hidden = true;
        bar.hidden = true;
      } else show(card);
    };
    new MutationObserver(sync).observe(card, { attributes: true, attributeFilter: ["hidden"], childList: true, subtree: true });
    sync();
  }
  const find = (n: number): void => {
    const card = document.getElementById("hud-endcard");
    if (card) watch(card);
    else if (n) setTimeout(() => find(n - 1), 500);
  };
  find(20);
}
