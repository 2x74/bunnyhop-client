// Watching a run from a phone menu: every run row has Watch (phone/board.ts, phone/you.ts). A run of the map that is
// loaded opens over it, the attempt held, and closing the viewer shows the pause menu again. A run of another map
// loads that map: from a running map it asks first when that would end a long attempt (ui/end-run-ask.ts, as leaving
// does), and Close in the phone viewer (phone/viewer.ts) goes back to where Watch was tapped.

import { appLocation } from "../platform/navigation";
import { askEndRun } from "../ui/end-run-ask";
import { h } from "../ui/dom";
import { icon } from "../ui/icons";
import { openReplayViewer, type ReplayTarget } from "../viewer/request";

const RETURN_KEY = "bunnyhop:phone-watch-return";

/** The page is a viewer's own (viewer/request.ts viewerUrl): it was loaded to watch a run. */
const onViewerPage = (): boolean => {
  const here = appLocation();
  return here.pathname.startsWith("/replay/") || here.searchParams.has("replay");
};

export async function watchRun(target: ReplayTarget, map: string): Promise<void> {
  const here = appLocation();
  const loaded = here.searchParams.get("map");
  if (loaded !== map && loaded && !(await askEndRun("menuLeave"))) return;
  try {
    // (A run of the loaded map opens in place: a note left by an earlier watch must not send its Close elsewhere.)
    if (loaded === map) sessionStorage.removeItem(RETURN_KEY);
    else sessionStorage.setItem(RETURN_KEY, here.pathname + here.search);
  } catch {
    /* storage blocked: Close stays on the run's map */
  }
  openReplayViewer(target);
}

/** Where Close goes after a run watched on a page of its own; null: the viewer closes in place. Asked once. */
export function takeWatchReturn(): string | null {
  try {
    const to = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    return to && onViewerPage() ? to : null;
  } catch {
    return null;
  }
}

/** A row's Watch: the play mark, named for the run. */
export const watchButton = (who: string, target: ReplayTarget, map: string): HTMLElement =>
  h("button.ph-watch", { type: "button", "aria-label": `Watch ${who} run`, onclick: (e: Event) => (e.stopPropagation(), void watchRun(target, map)) }, icon("play", { size: "1.05rem" }), h("span", null, "Watch"));
