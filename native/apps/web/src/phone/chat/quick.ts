// Quick actions: a button over the game that opens a few commands to tap (quick-list.ts), and a place to add your own. It
// hangs from the top like the chat, so the keyboard never covers the line being typed. The game goes on under it: a thumb
// already on the stick or turning stays there.

import { chatCommands, type ChatCommand, type ChatWhere } from "../../chat-commands";
import type { TouchControls } from "../../touch/controls";
import { glyph } from "../../touch/glyphs";
import { clear, h } from "../../ui/dom";
import { icon } from "../../ui/icons";
import { bookGroups, phoneCommands, says } from "./commands";
import { LINE_MAX, lineNow, lineOf, NAME_MAX, nameFor, quickList, steps, type QuickAction } from "./quick-list";
import { rank } from "./suggest";
import { onTap } from "./tap";

export interface QuickInit {
  touch: TouchControls;
  where: ChatWhere;
  /** Runs one line as the chat would. */
  run(line: string): void;
}

/** Between two commands of one action: longer than the wait between two weapon commands (10 ticks). */
const STEP_MS = 150;

type View = "list" | "edit" | "add";

export class QuickActions {
  readonly button = h("button.tc-btn.phq-btn", { type: "button", "aria-label": "Quick actions" }, glyph("bolt"));
  private readonly body = h("div.phq-body");
  private readonly root: HTMLElement;
  private view: View = "list";

  constructor(private readonly o: QuickInit) {
    const out = h("button.phc-out", { type: "button", "aria-label": "Back to the game" }, h("span.tc-btn", null, icon("close")));
    onTap(out, () => this.close());
    this.root = h("div#phone-quick", { hidden: true, role: "dialog", "aria-label": "Quick actions" }, out, h("div.phc-panel", null, this.body));
    document.body.append(this.root);
    onTap(this.button, () => this.open());
    o.touch.closeQuick = () => this.back();
    document.addEventListener("pointerlockchange", () => !document.pointerLockElement && this.close());
  }

  private open(): void {
    this.root.hidden = false;
    this.show("list");
  }

  private close(): void {
    if (this.root.hidden) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.root.hidden = true;
  }

  /** The phone's Back: a step back, then away. */
  private back(): boolean {
    if (this.root.hidden) return false;
    if (this.view === "list") this.close();
    else this.show("list");
    return true;
  }

  private show(v: View): void {
    this.view = v;
    this.root.dataset.view = v;
    clear(this.body, ...(v === "add" ? this.adding() : this.list(v === "edit")));
  }

  private tap(cls: string, fn: () => void, ...kids: (Node | string | null)[]): HTMLButtonElement {
    const b = h(`button${cls}`, { type: "button" }, ...kids);
    onTap(b, fn);
    return b as HTMLButtonElement;
  }

  private list(editing: boolean): HTMLElement[] {
    const { where } = this.o;
    const tile = (a: QuickAction) => {
      const b = this.tap(".phq-act", () => (editing ? (quickList.remove(a), this.show("edit")) : this.run(a)), h("b", null, a.name), a.line === a.name ? null : h("small", null, a.line), editing ? icon("close", { size: "0.95rem" }) : null);
      if (editing) b.setAttribute("aria-label", `Remove ${a.name}`);
      else if (a.on) b.classList.toggle("lit", a.on()), b.setAttribute("aria-pressed", String(a.on()));
      return b;
    };
    return [
      h("header", null, h("h2", null, "Quick actions"), editing && quickList.changed() ? this.tap(".phq-word", () => (quickList.restore(), this.show("edit")), "Restore defaults") : null, this.tap(".phq-word", () => this.show(editing ? "list" : "edit"), editing ? "Done" : "Edit")),
      h("div.phq-grid", null, ...quickList.get(where).map(tile), editing || quickList.full() ? null : this.tap(".phq-act.phq-add", () => this.show("add"), glyph("plus"), h("b", null, "Add"))),
    ];
  }

  /** Closed first, as the chat is: the answer, a menu or a restart lands with the panel out of the way. */
  private run(a: QuickAction): void {
    const line = lineNow(a);
    this.close();
    // (A beat apart: a restart would take back a gun asked for in the same tick.)
    steps(line).forEach((s, i) => (i ? void setTimeout(() => document.pointerLockElement && this.o.run(s), i * STEP_MS) : this.o.run(s)));
  }

  /** Adding one: type a command, or tap it in the list, and name it if you like. */
  private adding(): HTMLElement[] {
    const { where } = this.o;
    const field = (label: string, max: number, last: boolean) =>
      h("input.phc-search", { type: "text", placeholder: label, "aria-label": label, autocomplete: "off", autocapitalize: "off", autocorrect: "off", spellcheck: false, maxlength: max, enterkeyhint: last ? "done" : "next" }) as HTMLInputElement;
    const line = field("Command", LINE_MAX, false);
    const name = field("Name", NAME_MAX, true);
    const add = () => {
      if (quickList.add(line.value, name.value)) this.show("list");
      else line.focus({ preventScroll: true });
    };
    const list = h("div.phc-cmds");
    const row = (c: ChatCommand) =>
      this.tap(".phc-cmd", () => {
        line.value = `!${c.name}${c.args ? " " : ""}`;
        draw();
        if (c.args) line.focus({ preventScroll: true });
      }, h("span", null, says(c)), h("b", null, `!${c.name}${c.args ? ` ${c.args}` : ""}`));
    const draw = () => {
      const typed = steps(line.value).at(-1) ?? "";
      const q = typed.toLowerCase().replace(/^[!/]/, "").split(/\s/)[0];
      name.placeholder = line.value.trim() ? nameFor(lineOf(line.value)) : "Name";
      list.scrollTop = 0;
      if (q) clear(list, ...rank(phoneCommands(chatCommands(), where), q, where).map(row));
      else clear(list, ...bookGroups(chatCommands(), where).flatMap((g) => [h("h3", null, g.label), ...g.commands.map(row)]));
    };
    line.addEventListener("input", draw);
    for (const f of [line, name])
      f.addEventListener("keydown", (e) => {
        e.stopPropagation(); // (typing is not game input)
        if (e.key !== "Enter") return;
        if (f === line) name.focus({ preventScroll: true });
        else add();
      });
    draw();
    const back = this.tap(".phc-back", () => this.show("list"), icon("chevronLeft", { size: "1.3rem" }));
    back.setAttribute("aria-label", "Back");
    return [h("header", null, back, line, name, this.tap(".phc-send", add, "Add")), list];
  }
}
