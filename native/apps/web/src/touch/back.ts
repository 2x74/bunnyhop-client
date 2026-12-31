// Back on a phone, in a map: a gesture players make to shut whatever is open. A map is one page with no history of its
// own, so Back used to reload it or leave it, from the middle of a run too: a black screen, then "Tap to start". An entry
// pushed at the first play takes the gesture instead: it shuts the Controls panel, steps a menu back, or pauses. From the
// pause menu it leaves the map, as before.

export interface BackSteps {
  /** The Controls panel over the game: true when it was open. */
  closePanel(): boolean;
  /** A menu screen over the pause menu: true when there was one. */
  menuBack(): boolean;
  playing(): boolean;
  pause(): void;
}

/** State of the entry this pushes (a reload keeps it, so the page finds its own again). */
const MARK = "phoneGame";

export class PhoneBack {
  private up: boolean;

  constructor(
    private readonly steps: BackSteps,
    private readonly history: Pick<History, "state" | "pushState" | "back"> = window.history,
  ) {
    this.up = this.marked();
  }

  private marked(): boolean {
    return !!(this.history.state as Record<string, unknown> | null)?.[MARK];
  }

  /** Every time play starts: one entry at most. */
  arm(): void {
    if (this.up) return;
    this.history.pushState({ ...(this.history.state as object | null), [MARK]: true }, "");
    this.up = true;
  }

  /** The page's popstate: true when the Back was the game's. Still on the entry: something above it went, not this. */
  take(): boolean {
    if (!this.up || this.marked()) return false;
    this.up = false;
    if (this.steps.closePanel() || this.steps.menuBack()) this.arm();
    else if (this.steps.playing()) this.steps.pause(), this.arm();
    else this.history.back();
    return true;
  }
}

/**
 * What lies over the page goes before the page does: the dialog on top (Inbox, account), then the Friends panel. A
 * browser's Back shuts a dialog by itself; the app's asks here first (window.bunnyhopBack). True when something shut.
 */
export function closeOnTop(doc: Pick<Document, "querySelectorAll" | "querySelector"> = document): boolean {
  const dialog = [...doc.querySelectorAll<HTMLDialogElement>("dialog[open]")].filter((d) => d.matches(":modal")).at(-1);
  // "cancel" as Esc sends it: a dialog that has a say in it (unsent text) keeps it.
  if (dialog) {
    if (dialog.dispatchEvent(new Event("cancel", { cancelable: true }))) dialog.close();
    return true;
  }
  const cross = doc.querySelector<HTMLElement>(".fd-panel:not([hidden]) .fd-x");
  cross?.click();
  return !!cross;
}
