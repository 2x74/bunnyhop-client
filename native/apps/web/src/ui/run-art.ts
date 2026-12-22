// A map's picture beside a run (inbox cards, a player's best runs, the send dialog): the map index's card render, by name.
// The index is fetched once for the page (ui/maps.ts), so a row drawn before it arrives fills in its picture then.

import { h } from "./dom";
import { mapArt, observeThumbs } from "./thumbs";
import "./run-art.css";

export function runArt(map: string, cls = ""): HTMLElement {
  const box = h(`span.run-art${cls ? `.${cls}` : ""}`, { "aria-hidden": "true" });
  // (Loaded when asked: ui/maps.ts brings the boards and menus along, and hover cards are drawn everywhere.)
  void import("./maps").then((m) => m.fetchMapIndex()).then(() => {
    box.replaceChildren(mapArt(map, null));
    // After it's attached: the picture loads as its row comes near the view.
    requestAnimationFrame(() => observeThumbs(box));
  });
  return box;
}
