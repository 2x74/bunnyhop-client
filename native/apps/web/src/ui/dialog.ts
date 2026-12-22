// One dialog, the same everywhere: a title, a close button in the same corner, Esc and a press outside to close, focus
// inside while it's open and back on the opener after. A dialog with pages (the inbox's letters) gives `back`: the arrow
// shows while it returns true, and Esc goes back first. On a phone it fills the width and the header stays in view.
//
//   const d = openDialog({ cls: "sr-dialog", title: "Challenge", body: [...] });  d.title("Sent");  d.close();

import { h } from "./dom";
import { icon } from "./icons";
import { modal } from "./account-panel";

export interface DialogOpts {
  cls: string;
  title: string;
  body: (Node | string | null)[];
  onClose?: () => void;
  /** Something to refuse closing for (a payment on its way). */
  busy?: () => boolean;
}

export interface OpenDialog {
  el: HTMLDialogElement;
  body: HTMLElement;
  title: (text: string) => void;
  close: () => void;
}

export function openDialog(o: DialogOpts): OpenDialog {
  const opener = document.activeElement as HTMLElement | null;
  const d = modal(`acct-dialog ${o.cls}`, o.title, () => {
    o.onClose?.();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  });
  const close = () => void (o.busy?.() || d.close());
  const title = h("h2", null, o.title);
  const body = h("div.acct-body", null, ...o.body);
  d.addEventListener("cancel", (e) => o.busy?.() && e.preventDefault());
  d.append(dialogHead(title, close), body);
  d.showModal();
  return { el: d, body, title: (t) => ((title.textContent = t), d.setAttribute("aria-label", t)), close };
}

/** The header on its own, for dialogs that build themselves (ui/gifting.ts, social/people.ts). */
export const dialogHead = (title: Node | string, close: () => void, before: Node | null = null): HTMLElement =>
  h("header.acct-head", null, before, typeof title === "string" ? h("h2", null, title) : title, h("button.acct-close", { type: "button", "aria-label": "Close", onclick: close }, icon("close")));
