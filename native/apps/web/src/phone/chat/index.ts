// Chat, players, commands, spectating and voice on a phone, over the game (main.ts loads this on phones only). The chat
// is the game's own (net/hud.ts ChatBox): its log and its input move into this panel while it is open, and back over the
// game when it closes. The panel hangs from the top middle with the line you type on first, so a phone's keyboard, which
// takes over half the screen, never covers it. The rest of the screen is the way back to the game.
//
//   Chat       the log, and the line to type on. "!" offers commands under it (suggest.ts)
//   Players    who is here, and what you can do about each (players.ts); in rooms
//   Quick      commands to tap, and your own, behind a button of their own (quick.ts)
//   the book   every command a phone can use, searchable (book.ts)

import { lastKnownMe } from "../../api";
import { chatCommands, parseChatLine, type ChatWhere } from "../../chat-commands";
import type { Input } from "../../input";
import { type ChatBox, NumberMenu } from "../../net/hud";
import { friendsView } from "../../social/state";
import type { TouchControls } from "../../touch/controls";
import { clear, h } from "../../ui/dom";
import { icon } from "../../ui/icons";
import { bookSign, commandBook } from "./book";
import { paintPhoneMenu } from "./menu";
import { MicButton } from "./mic";
import { PlayerList } from "./players";
import type { PhoneRoom } from "./room";
import { QuickActions } from "./quick";
import { suggest, type Known } from "./suggest";
import { onTap } from "./tap";
import { WatchBar } from "./watch";
import "./chat.css";

// Before any numbered menu opens: rows to tap instead of number keys.
NumberMenu.painter = paintPhoneMenu;

type View = "chat" | "players" | "book";

export interface PhoneChatInit {
  touch: TouchControls;
  input: Input;
  chat: ChatBox;
  where: ChatWhere;
  /** Opens the game's chat, with the thumbs let go (what the chat key does). */
  open(): void;
  room: PhoneRoom | null;
}

export class PhoneChat {
  private view: View = "chat";
  private readonly dot = h("i.phc-new", { hidden: true });
  private readonly button = h("button.tc-btn.phc-btn", { type: "button", "aria-label": "Chat" }, icon("message"), this.dot);
  private readonly log = h("div.phc-log");
  private readonly rows = h("div.phc-sugs", { role: "listbox", "aria-label": "Commands", hidden: true });
  private readonly body = h("div.phc-body");
  private readonly words = h("div.phc-words", { role: "tablist" });
  private readonly line = h("div.phc-line");
  private readonly root: HTMLElement;
  private readonly players: PlayerList | null;
  private readonly chat: ChatBox;

  constructor(private readonly o: PhoneChatInit) {
    const chat = (this.chat = o.chat);
    this.players = o.room ? new PlayerList(o.room, () => chat.close()) : null;
    const out = h("button.phc-out", { type: "button", "aria-label": "Back to the game" }, h("span.tc-btn", null, icon("close")));
    onTap(out, () => chat.close());
    const book = h("button.phc-book", { type: "button", "aria-label": "Commands" }, bookSign());
    onTap(book, () => this.show("book"));
    const send = h("button.phc-send", { type: "submit", "aria-label": "Send" }, "Send");
    chat.input.placeholder = o.where === "room" ? "Say something, or ! for commands" : "! for commands";
    chat.input.setAttribute("enterkeyhint", "send");
    chat.input.setAttribute("autocapitalize", "off");
    chat.input.setAttribute("autocorrect", "off");
    chat.form.prepend(book);
    chat.form.append(send);
    this.line.append(chat.form);
    if (o.room) {
      for (const [v, text] of [["chat", "Chat"], ["players", "Players"]] as const) {
        const b = h("button", { type: "button", role: "tab", "data-view": v }, text);
        onTap(b, () => this.show(v));
        this.words.append(b);
      }
    }
    this.root = h("div#phone-chat", { hidden: true, role: "dialog", "aria-label": "Chat" }, out, h("div.phc-panel", null, this.words, this.line, this.body));
    document.body.append(this.root);
    // Taps in the panel leave the keyboard up. (The input itself, and the lists' own fields, take theirs.)
    this.root.addEventListener("mousedown", (e) => !(e.target as Element).closest("input") && e.preventDefault());
    chat.suggest = () => [];
    chat.input.addEventListener("input", () => this.offer());
    chat.view = {
      shown: (on) => this.shown(on),
      // Something said stays open for the next line; a command is done with, and its answer comes up over the game.
      stays: (text) => o.where === "room" && !parseChatLine(text),
      take: (text) => this.take(text),
    };
    chat.onLine = (l) => {
      const said = l.kind === "say" ? !l.id || l.id !== lastKnownMe()?.id : l.kind === "private" || l.kind === "admin";
      if (said && !chat.isOpen) this.dot.hidden = false;
    };
    onTap(this.button, () => o.open());
    o.touch.addButton(this.button);
    o.touch.addButton(new QuickActions({ touch: o.touch, where: o.where, run: (line) => this.runLine(line) }).button);
    if (o.room) {
      const room = o.room;
      o.touch.addButton(new MicButton().el);
      const bar = new WatchBar(room);
      room.on = {
        watching: (w) => {
          bar.set(w);
          o.touch.watching(!!w);
        },
        players: () => {
          o.open();
          if (chat.isOpen) this.show("players");
        },
      };
    }
    const vv = window.visualViewport;
    vv?.addEventListener("resize", () => this.fit());
    vv?.addEventListener("scroll", () => this.fit());
    addEventListener("resize", () => this.fit());
  }

  /** The chat opened or closed (ChatBox). */
  private shown(on: boolean): void {
    this.root.hidden = !on;
    document.body.classList.toggle("phone-chat-open", on);
    if (on) {
      this.dot.hidden = true;
      this.log.append(this.chat.lines);
      this.show("chat", false);
      this.fit();
    } else {
      this.players?.stop();
      this.chat.home();
    }
  }

  private show(v: View, focus = true, query = ""): void {
    this.view = v;
    this.root.dataset.view = v;
    if (v !== "players") this.players?.stop();
    for (const b of this.words.querySelectorAll<HTMLElement>("button")) {
      b.classList.toggle("on", b.dataset.view === v);
      b.setAttribute("aria-selected", String(b.dataset.view === v));
    }
    if (v === "chat") {
      clear(this.body, this.log, this.rows);
      this.offer();
      this.chat.lines.scrollTop = this.chat.lines.scrollHeight;
      if (focus) this.chat.input.focus({ preventScroll: true });
      return;
    }
    this.chat.input.blur();
    if (v === "players") clear(this.body, this.players!.start());
    else
      clear(
        this.body,
        commandBook(this.o.where, query, {
          back: () => this.show("chat"),
          pick: (c) => {
            this.show("chat");
            if (c.args) this.fill(`!${c.name} `);
            else this.chat.submit(`!${c.name}`);
          },
        }),
      );
  }

  /** Lines the panel answers itself. */
  private take(text: string): boolean {
    const line = parseChatLine(text);
    const name = line?.name;
    if (name === "help" || name === "commands" || name === "cmds") return this.show("book", false, line!.arg), true;
    if (name === "scores" && this.players) return this.show("players"), true;
    return false;
  }

  /** A line from the quick actions, as if typed; one the panel answers itself opens it. */
  private runLine(line: string): void {
    const name = parseChatLine(line)?.name;
    if (name && ["help", "commands", "cmds", "scores"].includes(name)) this.o.open();
    this.chat.submit(line);
  }

  private fill(text: string): void {
    const i = this.chat.input;
    i.value = text;
    i.focus({ preventScroll: true });
    i.setSelectionRange(text.length, text.length);
    this.offer();
  }

  private known(): Known {
    const { room } = this.o;
    return { maps: room?.maps() ?? [], players: room?.others() ?? [], friends: friendsView()?.friends.map((f) => f.name) ?? [] };
  }

  /** The suggestions for what is typed, in the log's place. */
  private offer(): void {
    const list = this.view === "chat" ? suggest(this.chat.input.value, chatCommands(), this.o.where, this.known()) : [];
    this.rows.hidden = !list.length;
    this.log.hidden = !!list.length;
    clear(
      this.rows,
      ...list.map((s) => {
        const b = h("button.phc-sug", { type: "button", role: "option" }, h("b", null, s.label), s.args ? h("span.phc-args", null, s.args) : null, s.note ? h("span.phc-note", null, s.note) : null);
        // (Typed out already: the tap runs it.)
        onTap(b, () => (s.fill === this.chat.input.value ? this.chat.submit(s.fill) : this.fill(s.fill)));
        return b;
      }),
    );
    this.rows.scrollTop = 0;
    if (!list.length) this.chat.lines.scrollTop = this.chat.lines.scrollHeight;
  }

  /** The part of the screen above the keyboard. */
  private fit(): void {
    if (this.root.hidden) return;
    const vv = window.visualViewport;
    const height = vv?.height ?? innerHeight;
    this.root.style.top = `${vv?.offsetTop ?? 0}px`;
    this.root.style.height = `${height}px`;
    // With the keyboard up there is room for the line and a few rows only.
    this.root.classList.toggle("tight", height < 270);
    this.chat.lines.scrollTop = this.chat.lines.scrollHeight;
  }
}

export const startPhoneChat = (o: PhoneChatInit): PhoneChat => new PhoneChat(o);
