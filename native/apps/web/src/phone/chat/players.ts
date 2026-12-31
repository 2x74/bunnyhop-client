// Who is in the room, on a phone: the scoreboard as rows. A tap on someone opens what you can do: watch or race them,
// mute their voice, block, report (the same calls as the desktop's voice menu and profile). Rows are kept while their
// text changes once a second, so a tap is never lost.

import { ApiError } from "../../api";
import { openFeedback } from "../../feedback/state";
import type { ScoreRow } from "../../net/hud";
import { takeFreeCursor } from "../../free-cursor";
import { friendsView, setBlock } from "../../social/state";
import { isTouchStyle, styleLabel } from "../../styles";
import { formatTime } from "../../timer";
import { countryFlag } from "../../ui/country-flag";
import { confirmDialog } from "../../ui/settings-transfer";
import { clear, h } from "../../ui/dom";
import { nameAttrs, nameMarks } from "../../ui/marks";
import { toast } from "../../notify";
import { voice } from "../../voice/client";
import { voicePeople } from "../../voice/people";
import type { PhoneRoom } from "./room";
import { onTap } from "./tap";

interface Row {
  el: HTMLElement;
  meta: HTMLElement;
  time: HTMLElement;
  acts: HTMLElement;
  data: ScoreRow;
  look: string;
}

const blocked = (id: string | undefined) => !!id && !!friendsView()?.blocked.some((b) => b.id === id);

export class PlayerList {
  private readonly list = h("div.phc-players");
  private readonly head = h("p.phc-room");
  private readonly rows = new Map<number, Row>();
  private open: number | null = null;
  private timer = 0;

  constructor(
    private readonly room: PhoneRoom,
    private readonly close: () => void,
  ) {}

  start(): HTMLElement {
    this.stop();
    this.open = null;
    this.draw();
    this.timer = window.setInterval(() => this.draw(), 1000);
    return h("div.phc-playersview", null, this.head, this.list);
  }

  stop(): void {
    clearInterval(this.timer);
  }

  private draw(): void {
    const hd = this.room.head();
    this.head.textContent = [hd.room, `${hd.players} of ${hd.max}`, hd.map, hd.timeLeft].filter(Boolean).join(", ");
    const now = this.room.rows();
    const here = new Set(now.map((r) => r.slot));
    for (const [slot, r] of this.rows) if (!here.has(slot)) r.el.remove(), this.rows.delete(slot);
    now.forEach((d, i) => {
      const look = JSON.stringify([d.name, d.country, d.nameColor, d.nameEffect, d.nameColor2, d.nameFont, d.staff, d.verified, d.supporter]);
      let r = this.rows.get(d.slot);
      if (!r || r.look !== look) {
        r?.el.remove();
        this.rows.set(d.slot, (r = this.row(d, look)));
      }
      r.data = d;
      const quiet = [d.you ? "you" : null, d.host ? "host" : null, blocked(d.id) ? "blocked" : voicePeople.muted(d.id) ? "voice muted" : null].filter(Boolean).join(", ");
      r.meta.textContent = `${styleLabel(d.style)}${quiet ? `, ${quiet}` : ""}`;
      r.time.textContent = d.statusKind === "idle" && d.pb !== null ? `best ${formatTime(d.pb)}` : d.status === "—" ? "" : d.status.replace(/^SPEC → /, "watching ");
      if (this.list.children[i] !== r.el) this.list.insertBefore(r.el, this.list.children[i] ?? null);
    });
  }

  private row(d: ScoreRow, look: string): Row {
    const meta = h("small");
    const time = h("span.phc-time");
    const acts = h("div.phc-acts", { hidden: true });
    const top = h("button.phc-player", { type: "button", disabled: d.you }, h("i.phc-slot", { style: `background:${d.color}` }), h("span.phc-who", null, countryFlag(d.country), h("b", nameAttrs(d), d.name), nameMarks(d), meta), time);
    const r: Row = { el: h("div", null, top, acts), meta, time, acts, data: d, look };
    onTap(top, () => this.toggle(this.open === d.slot ? null : d.slot));
    return r;
  }

  private toggle(slot: number | null): void {
    this.open = slot;
    for (const [s, r] of this.rows) {
      r.acts.hidden = s !== slot;
      r.el.classList.toggle("open", s === slot);
      if (s === slot) this.actions(r), r.el.scrollIntoView({ block: "nearest" });
    }
  }

  private actions(r: Row): void {
    const d = r.data;
    const id = d.id;
    const p = voice.person(d.slot);
    const again = () => (this.actions(r), this.draw());
    const act = (label: string, run: () => void, bad = false) => {
      const b = h(`button${bad ? ".bad" : ""}`, { type: "button" }, label);
      onTap(b, run);
      return b;
    };
    const muted = voicePeople.muted(id);
    clear(
      r.acts,
      d.statusKind !== "spec" ? act("Watch", () => (this.close(), this.room.watch(d.slot))) : null,
      // (A race is for two of a kind: phones run Mobile, computers never do.)
      d.statusKind !== "spec" && isTouchStyle(d.style) ? act("Race", () => (this.close(), this.room.race(d.slot))) : null,
      id && voice.active ? act(muted ? "Unmute voice" : "Mute voice", () => (voicePeople.setMuted(id, !muted), voice.personChanged(d.slot), again())) : null,
      voice.active && voice.canRoomMute() && p && !p.guest ? act(p.roomMuted ? "Unmute for the room" : "Mute for the room", () => (voice.roomMute(d.slot, !p.roomMuted), setTimeout(again, 400)), !p.roomMuted) : null,
      id ? act(blocked(id) ? "Unblock" : "Block", () => void this.block(d, !blocked(id)).then(again), !blocked(id)) : null,
      id ? act("Report", () => {
        // The form pauses the game, as !report does.
        takeFreeCursor();
        openFeedback({ category: "report", report: { id, name: d.name, style: d.style } });
      }, true) : null,
    );
  }

  private async block(d: ScoreRow, on: boolean): Promise<void> {
    if (on && !(await confirmDialog({ title: `Block ${d.name}?`, body: "You stop following each other. They can't follow you, message you or invite you.", confirm: "Block", danger: true }))) return;
    try {
      await setBlock(d.id!, on);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Couldn't reach the server.", { tone: "bad" });
    }
  }
}
