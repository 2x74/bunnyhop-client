// The touch controls' layer over the game. Left thumb: a stick, any direction on the ground, A and D in the air. Right
// thumb: Jump, a tap to keep hopping and another to stop (or held: jumpToggle), and dragging from it or from anywhere else
// turns the view; so does turning the phone itself, when that is on (gyro.ts). While it turns, the style strafes and the stick's A and D wait (handStrafe). Crouch sits above the stick;
// restart, pause and the settings (panel.ts) at the top. The thumbs become commands in go.ts and stick.ts, the places
// come from layout.ts, moving them is editor.ts.
// In the middle of a strafe a touch on the stick's side is no key: a lone finger turns the view there too (air.ts).
// Shown while the game is being played; touch/lock.ts makes a phone look locked, touch/mode.ts says when any of this is on.

import { WEAPON_IDS, type PlayerState, type WeaponReport } from "../core";
import { IN_BACK, IN_DUCK, IN_FORWARD, IN_JUMP, IN_MOVELEFT, IN_MOVERIGHT, type Input } from "../input";
import type { BindAction as Action } from "../binds";
import { cursorFree } from "../free-cursor";
import { toast } from "../notify";
import { h } from "../ui/dom";
import { icon } from "../ui/icons";
import { airTouch, AirTime, MEANT, REST_PX } from "./air";
import { LayoutEditor } from "./editor";
import { glyph } from "./glyphs";
import { GyroSensor } from "./gyro";
import { Go, JumpHold } from "./go";
import { RampSense } from "./ramp";
import { CONTROL_NAMES, CONTROLS, place, type Place, type Screen } from "./layout";
import { touchPanel } from "./panel";
import { type Control, layoutEditor, type Spot, touchSettings } from "./settings";
import { app } from "../platform/app";
import { haptic } from "./haptics";
import { heldInset, settled, viewportTag } from "./settle";
import { accelGain, AirStick, readStick, SwipeSpeed, TURNING_MS } from "./stick";
import "./touch.css";
import "../phone/phone.css";

/** Degrees a finger turns the view per CSS pixel at sensitivity 1. Up and down is gentler: it never helps a hop. */
export const TURN_PER_PX = 0.24;
export const TILT_PER_PX = 0.12;
/** The floating stick's part of the screen, from its side and below the top. */
const STICK_SHARE = 0.45;
const STICK_TOP = 0.2;
/** A full push, as a share of the stick's radius. */
const TRAVEL = 0.8;
/** The stick's thumb pushed this many radii past the middle, up onto Crouch, crouches too. */
const REACH = 1.25;
/** Hit circles against the drawn ones: thumbs land wide. */
const HIT = { stick: 1.35, jump: 1.25, duck: 1.25, inspect: 1.15, swing: 1.15, gun: 1.15 } as const;
/** A touch this short that stays put is a tap on the picture: a swing. ms, px. */
const TAP_MS = 200;
const TAP_PX = 8;
/** How long a tap holds the attack: a few ticks. */
const SWING_MS = 50;

/** What a gun's right click does: the USP's and the M4's silencer, the Glock's and the FAMAS's burst, a sniper's scope. */
export type GunMode = "silencer" | "burst" | "scope";
const GUN_MODES: Record<number, GunMode> = Object.fromEntries((["usp:silencer", "m4a1:silencer", "glock:burst", "famas:burst", "scout:scope", "awp:scope", "g3sg1:scope", "sg550:scope"]).map((x) => {
  const [gun, mode] = x.split(":");
  return [(WEAPON_IDS as readonly string[]).indexOf(gun), mode as GunMode];
}));
/** The right click of the weapon in hand (core.ts WeaponReport.active), or null: the knife, a gun without one. */
export const gunMode = (weapon: number | undefined): GunMode | null => (weapon === undefined ? null : (GUN_MODES[weapon] ?? null));

/** A finger on the game: what it is on, and its way since. */
interface Finger {
  on: Control | "look" | "none";
  x: number;
  y: number;
  travelled: number;
  /** When it came down. */
  since: number;
  speed: SwipeSpeed;
  /** On the stick, but it came down in the middle of a strafe (air.ts): no key yet. `drawn`: on the stick as it is drawn. */
  wait?: { x: number; y: number; drawn: boolean };
  /** Turning the view from the stick's side, mid-strafe (air.ts). */
  far?: boolean;
}

export class TouchControls {
  private readonly go = new Go();
  private readonly jump = new JumpHold();
  private readonly air = new AirStick();
  private readonly ramp = new RampSense();
  private readonly strafing = new AirTime();
  private readonly fingers = new Map<number, Finger>();
  /** The stick's middle, px, while a thumb is on it. */
  private base = { x: 0, y: 0 };
  /** Auto run and auto jump wait for the first touch of a try, so nobody runs off while the thumbs are elsewhere. */
  private armed = false;
  private portrait = innerHeight > innerWidth;
  private bits = 0;
  /** When a finger last turned the view. */
  private turnedAt = -Infinity;
  /** When a finger that turned the view last lifted. */
  private lookUp = -Infinity;
  /** The stick's thumb has slid up onto Crouch. */
  private reaching = false;

  private readonly knob = h("b.tc-knob");
  private readonly els: Record<Control, HTMLElement> = {
    stick: h("div.tc-stick", null, h("i.w"), h("i.a"), h("i.s"), h("i.d"), this.knob),
    jump: h("div.tc-jump", null, CONTROL_NAMES.jump),
    duck: h("div.tc-duck", null, CONTROL_NAMES.duck),
    inspect: h("div.tc-inspect", null, icon("eye")),
    swing: h("div.tc-swing", null, glyph("knife")),
    gun: h("div.tc-gun", null, glyph("silencer")),
  };
  private mode: GunMode | null = null;
  private places = {} as Record<Control, Place>;
  /** Fills the part of the screen clear of the notch: measuring it is reading the insets. */
  private readonly safe = h("div.tc-safe");
  private readonly panel: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly root: HTMLElement;
  private readonly editor: LayoutEditor;
  private readonly gyro: GyroSensor;

  constructor(private readonly input: Input) {
    input.touchOnly = true;
    this.panel = h("div.tc-panel", { hidden: true, role: "dialog", "aria-label": "Controls" },
      h("header", null, h("h2", null, "Controls"), h("button.btn.btn-sm.primary", { type: "button", onclick: () => this.showPanel(false) }, "Done")),
      touchPanel({ editLayout: () => this.edit() }));
    this.bar = this.buttons();
    this.root = h("div#touch", null, this.safe, h("div.tc-play", { "aria-hidden": "true" }, ...CONTROLS.map((c) => this.els[c])), this.bar, this.panel);
    this.root.hidden = true;
    this.editor = new LayoutEditor({
      root: this.root,
      places: () => this.places,
      screen: () => this.screen(),
      draw: (spots) => this.layout(spots),
      closed: () => this.sync(),
    });
    this.gyro = new GyroSensor({
      look: (right, down) => {
        if (right) this.turnedAt = performance.now();
        this.input.touchLook(right, down, performance.now());
      },
      still: () => cursorFree() || !this.panel.hidden || this.editor.open || this.root.classList.contains("watching"),
      // (an open panel says it itself, and would cover this)
      say: (why) => !this.root.hidden && this.panel.hidden && toast(why, { ms: 6000 }),
    });
    layoutEditor.open = () => this.edit();
    document.body.classList.add("touch-play");
    document.body.append(this.root, h("div#touch-turn", { role: "status" }, h("b", null, "Turn your phone sideways")));

    this.root.addEventListener("pointerdown", (e) => this.down(e));
    this.root.addEventListener("pointermove", (e) => this.move(e));
    for (const t of ["pointerup", "pointercancel", "lostpointercapture"] as const) this.root.addEventListener(t, (e) => this.up(e));
    // No long-press menu, selection, double-tap zoom or emulated mouse while playing. The panel and the editor's buttons keep theirs.
    this.root.addEventListener("touchstart", (e) => !(e.target as Element).closest(".tc-panel, .tc-tools") && e.cancelable && e.preventDefault(), { passive: false });
    for (const t of ["contextmenu", "selectstart", "dragstart"]) this.root.addEventListener(t, (e) => e.preventDefault());
    addEventListener("blur", () => this.release());
    // Another app or the lock screen in front: paused, as a computer is when the window loses the mouse. Coming back would
    // otherwise drop you into the run mid-air with Jump off.
    document.addEventListener("visibilitychange", () => document.hidden && (this.release(), document.exitPointerLock()));
    document.addEventListener("pointerlockchange", () => this.sync());
    // Android turns the phone for you in fullscreen; elsewhere #touch-turn asks.
    document.addEventListener("fullscreenchange", () => {
      if (!document.fullscreenElement) return;
      const o = screen.orientation as (ScreenOrientation & { lock?: (to: string) => Promise<void> }) | undefined;
      void o?.lock?.("landscape").catch(() => {});
    });
    // The screen's size, and the insets on their own (the notch changes sides without a resize).
    new ResizeObserver(() => this.layout()).observe(this.safe);
    addEventListener("resize", () => {
      const portrait = innerHeight > innerWidth;
      if (portrait !== this.portrait) this.release();
      this.portrait = portrait;
      this.layout();
    });
    // Once the new shape is final: the viewport tag for it, and the page back at its top. iOS moves the page on its own when
    // it is turned or unfolded, under a menu as well, and after the keyboard; nothing here is meant to scroll the page itself.
    const settle = settled(() => {
      if ((document.activeElement as HTMLElement | null)?.matches("input, textarea, [contenteditable]")) return; // (the keyboard is up: iOS keeps the field in view)
      this.fitPage();
      if (scrollX || scrollY) scrollTo(0, 0);
      this.layout();
    });
    addEventListener("resize", settle);
    addEventListener("scroll", settle);
    addEventListener("focusout", settle);
    visualViewport?.addEventListener("resize", settle);
    // Turned back sideways: once, after iOS's own turn is over.
    matchMedia("(orientation: landscape)").addEventListener("change", settled(() => this.remeasure(), 600));
    const jumpMode = () => {
      const { jumpToggle } = touchSettings.get();
      if (this.jump.toggle !== jumpToggle) this.jump.clear(), (this.jump.toggle = jumpToggle);
    };
    jumpMode();
    touchSettings.subscribe(() => (jumpMode(), this.layout()));
    this.layout();
  }

  /** Before each command: the thumbs as keys and movement, for the state the player is in. `flying`: practice flight. */
  beforeTick(s: PlayerState, flying = false): void {
    const set = touchSettings.get();
    const autos = this.armed && this.panel.hidden && !this.editor.open;
    const ramp = this.ramp.tick(!s.grounded && !s.onLadder && !flying, s.velocity[2]);
    const speed = Math.hypot(s.velocity[0], s.velocity[1]);
    const strafing = this.strafing.tick(!s.grounded && !s.onLadder && !flying && !ramp, speed) && !set.handStrafe;
    let thumb = this.finger("stick");
    if (!thumb && !this.strafing.hopping) for (const f of this.fingers.values()) if (f.far && f.travelled < REST_PX) (f.on = "stick"), (f.far = false), (f.wait = { x: f.x, y: f.y, drawn: false }), (thumb = f);
    if (thumb?.wait && !strafing) this.take(thumb);
    if (thumb?.wait) thumb = undefined;
    const m = this.go.tick({
      stick: thumb ? readStick(thumb.x - this.base.x, thumb.y - this.base.y, this.travel(), set.deadZone) : null,
      air: thumb ? this.air : null,
      jump: this.jump.tick(performance.now()),
      duck: !!this.finger("duck") || this.reaching,
      ramp,
      turning: !set.handStrafe && performance.now() - this.turnedAt < TURNING_MS,
      autoRun: autos && set.autoRun,
      autoJump: autos && set.autoJump,
      grounded: s.grounded,
      onLadder: s.onLadder,
      edgeLanding: s.edgeLanding,
      speed,
      flying,
    });
    this.input.touchBits = m.buttons;
    this.input.touchMove = { forward: m.forward, side: m.side };
    this.show(m.buttons);
  }

  private finger(on: Finger["on"]): Finger | undefined {
    for (const f of this.fingers.values()) if (f.on === on) return f;
    return undefined;
  }

  /** The px of a full push. */
  private travel(): number {
    return this.places.stick.r * TRAVEL;
  }

  /** A stick that stays in its place: chosen, or both autos on, when a swipe can start anywhere else. */
  private fixed(): boolean {
    const s = touchSettings.get();
    return !s.floatingStick || (s.autoRun && s.autoJump);
  }

  /** What a touch at x, y lands on. */
  private at(x: number, y: number): Finger["on"] {
    const far = (c: Control) => Math.hypot(x - this.places[c].x, y - this.places[c].y) / (this.places[c].r * HIT[c]);
    const near = (["jump", "duck", "inspect", "swing", ...(this.mode ? (["gun"] as const) : [])] as const).map((c) => ({ c, d: far(c) })).sort((a, b) => a.d - b.d)[0];
    if (near.d <= 1) return near.c;
    const side = this.fixed() ? far("stick") <= 1 : (touchSettings.get().swapped ? innerWidth - x : x) < innerWidth * STICK_SHARE && y > innerHeight * STICK_TOP;
    if (!side) return "look";
    if (this.finger("stick")) return "none";
    if (!this.strafing.hopping || touchSettings.get().handStrafe) return "stick";
    return airTouch({ fast: this.strafing.on, drawn: far("stick") * HIT.stick <= 1, others: !!this.finger("look") || !!this.finger("jump"), sinceTurn: performance.now() - this.lookUp });
  }

  /** The stick's thumb would wait now: in the middle of a strafe that the style's keys make. */
  private held(): boolean {
    return this.strafing.on && !touchSettings.get().handStrafe;
  }

  /** The thumb has the stick: from where it is now, or a fixed stick from its own middle. */
  private take(f: Finger): void {
    f.wait = undefined;
    const p = this.places.stick;
    this.base = this.fixed() ? { x: p.x, y: p.y } : { x: f.x, y: f.y };
    this.air.start(this.base.x, this.base.y);
    this.push(f.x, f.y);
    this.press("stick", true);
    this.drawStick();
  }

  private down(e: PointerEvent): void {
    // Fingers (or a pen) only: no mouse, and no events a script made up.
    if (!e.isTrusted || e.pointerType === "mouse") return;
    if (this.editor.open || this.root.classList.contains("watching") || (e.target as Element).closest("button, .tc-panel")) return;
    // The first finger down is the only one: any other still here lost its end.
    if (e.isPrimary) for (const id of [...this.fingers.keys()]) this.end(id);
    let on = this.at(e.clientX, e.clientY);
    // A second finger to turn with: one at rest on the stick's side was the thumb after all.
    if (on === "look" || on === "jump") for (const f of this.fingers.values()) if (f.far && f.travelled < REST_PX && !this.finger("stick")) (f.on = "stick"), (f.far = false), (f.wait = { x: f.x, y: f.y, drawn: false });
    // Put back down after a swipe from Jump: still on Jump, wherever on this side it lands.
    if (on === "look" && this.jump.carries(performance.now())) on = "jump";
    const f: Finger = { on, x: e.clientX, y: e.clientY, travelled: 0, since: performance.now(), speed: new SwipeSpeed(e.timeStamp) };
    f.far = on === "look" && this.strafing.hopping && (touchSettings.get().swapped ? innerWidth - f.x : f.x) < innerWidth * STICK_SHARE;
    this.fingers.set(e.pointerId, f);
    this.armed = true;
    if (on === "jump") this.jump.down(e.pointerId, performance.now());
    if (on === "stick") {
      const p = this.places.stick;
      if (this.held()) f.wait = { x: f.x, y: f.y, drawn: Math.hypot(f.x - p.x, f.y - p.y) <= p.r };
      else this.take(f);
    } else this.press(on, true);
    if (on !== "look" && on !== "stick" && on !== "none") haptic("tap");
    try {
      this.root.setPointerCapture(e.pointerId);
    } catch {
      /* already up */
    }
  }

  private move(e: PointerEvent): void {
    const f = this.fingers.get(e.pointerId);
    if (!f || f.on === "none") return;
    // The positions between two frames, each with its own time (120 Hz panels), so every tick gets its share of the turn.
    const parts = e.getCoalescedEvents?.() ?? [];
    const s = touchSettings.get();
    for (const p of parts.length ? parts : [e]) {
      const dx = p.clientX - f.x, dy = p.clientY - f.y;
      const dist = Math.hypot(dx, dy);
      f.x = p.clientX;
      f.y = p.clientY;
      f.travelled += dist;
      if (f.on === "stick") {
        if (!f.wait) this.push(f.x, f.y);
        else if (f.wait.drawn && Math.hypot(f.x - f.wait.x, f.y - f.wait.y) >= this.travel() * MEANT) {
          const { x, y } = f;
          Object.assign(f, { x: f.wait.x, y: f.wait.y });
          this.take(f);
          Object.assign(f, { x, y });
          this.push(x, y);
        }
        continue;
      }
      if (f.on === "duck") continue;
      const gain = accelGain(s.accel, f.speed.move(dist, p.timeStamp));
      if (dx) this.turnedAt = performance.now();
      this.input.touchLook(dx * TURN_PER_PX * s.sensX * gain, dy * TILT_PER_PX * s.sensY * gain, p.timeStamp);
    }
    if (f.on === "stick") this.drawStick();
  }

  /**
   * The stick's thumb at x, y. A floating stick follows a thumb that goes past its edge sideways, so turning back is short.
   * Never up or down: a thumb that ran far forward and relaxes to where it started is then neutral, not walking back.
   */
  private push(x: number, y: number): void {
    const travel = this.travel();
    this.air.move(x, y, touchSettings.get().deadZone * travel);
    const d = this.places.duck, off = Math.hypot(x - d.x, y - d.y) / d.r;
    this.reaching = off <= (this.reaching ? HIT.duck : 1) && (this.reaching || Math.hypot(x - this.base.x, y - this.base.y) >= this.places.stick.r * REACH);
    if (this.fixed()) return;
    const dx = x - this.base.x;
    if (Math.abs(dx) > travel) this.base = { x: x - Math.sign(dx) * travel, y: this.base.y };
  }

  private up(e: PointerEvent): void {
    this.end(e.pointerId, e.type === "pointerup");
  }

  /** `lifted`: by the player, who may be putting the thumb back; else the touch was taken away. */
  private end(id: number, lifted = false): void {
    const f = this.fingers.get(id);
    if (!f) return;
    this.fingers.delete(id);
    if (f.on === "jump") this.jump.up(id, lifted ? f.travelled : this.jump.toggle ? Infinity : 0, performance.now());
    if (f.on === "stick") (this.reaching = false), this.drawStick();
    if (!this.finger(f.on)) this.press(f.on, false);
    if (f.on === "look" || f.on === "jump") this.lookUp = performance.now();
    if (lifted && f.on === "look" && !f.far && f.travelled < TAP_PX && performance.now() - f.since < TAP_MS) this.swing();
  }

  /** One slash. */
  private swing(): void {
    if (this.finger("swing")) return;
    this.input.touchAction("attack", true);
    setTimeout(() => !this.finger("swing") && this.input.touchAction("attack", false), SWING_MS);
  }

  /** Every finger off, nothing held: pausing, a hidden page, a turned phone, the panel. */
  private release(): void {
    for (const id of [...this.fingers.keys()]) this.end(id);
    this.jump.clear();
    this.reaching = false;
    this.turnedAt = -Infinity;
    this.go.reset();
    this.strafing.reset();
    this.armed = false;
    this.input.touchBits = 0;
    this.input.touchMove = null;
    this.input.touchAction("restart", false);
    this.input.touchAction("attack", false);
    this.input.touchAction("attack2", false);
    for (const b of this.bar.querySelectorAll(".on")) b.classList.remove("on");
    this.show(0);
  }

  /** Another round button, left of the ones at the top (phone/chat: the chat, the microphone). */
  addButton(el: HTMLElement): void {
    this.bar.prepend(el);
  }

  /** Spectating: no stick or Jump, and nothing of your own to restart or tune (phone/chat/watch.ts has the bar). */
  watching(on: boolean): void {
    if (on === this.root.classList.contains("watching")) return;
    this.root.classList.toggle("watching", on);
    this.showPanel(false);
    this.release();
  }

  /** A new attempt: the hopping is off, so the run-up is the player's (like Hold jump's toggle, main.ts restart). */
  restarted(): void {
    this.jump.clear();
  }

  private sync(): void {
    const on = this.input.pointerLocked;
    if (this.editor.open && !on && this.editor.inGame) this.editor.close();
    this.root.hidden = !on && !this.editor.open;
    app.playing(on);
    this.gyro.play(on);
    // Under the notch while playing, the chat over the game included (the HUD keeps clear of it, touch.css); menus stay inside the safe area.
    this.fitPage();
    if (!on) this.showPanel(false);
    this.release();
    this.layout();
  }

  private fitPage(): void {
    const meta = document.querySelector('meta[name="viewport"]');
    const tag = viewportTag(!this.root.hidden || cursorFree(), innerWidth, innerHeight);
    if (meta && meta.getAttribute("content") !== tag) meta.setAttribute("content", tag); // (the same tag again makes iOS measure again too)
  }

  private remeasure(): void {
    if (!heldInset((navigator as { standalone?: boolean }).standalone === true, innerWidth, innerHeight, screen.width, screen.height)) return;
    const meta = document.querySelector('meta[name="viewport"]');
    const tag = meta?.getAttribute("content") ?? "";
    meta?.setAttribute("content", tag.includes("viewport-fit") ? tag.replace(", viewport-fit=cover", "") : `${tag}, viewport-fit=cover`);
    requestAnimationFrame(() => requestAnimationFrame(() => this.fitPage()));
  }

  /** Closes the quick actions (phone/quick.ts): true when they were open. */
  closeQuick: (() => boolean) | null = null;

  /** Back, or a lost fullscreen: true when a panel was open. */
  closePanel(): boolean {
    if (this.closeQuick?.()) return true;
    if (this.panel.hidden) return false;
    this.showPanel(false);
    return true;
  }

  private showPanel(on: boolean): void {
    if (this.panel.hidden === !on) return;
    this.panel.hidden = !on;
    this.root.classList.toggle("tuning", on);
    this.armed = false;
  }

  /** The drag-to-move editor, over the game or over a menu. */
  private edit(): void {
    this.showPanel(false);
    this.release();
    this.editor.show(this.input.pointerLocked);
    this.sync();
  }

  private screen(): Screen {
    const r = this.safe.getBoundingClientRect();
    return { w: innerWidth, h: innerHeight, safe: r.width ? r : { left: 0, top: 0, right: innerWidth, bottom: innerHeight } };
  }

  /** Puts every control in its place. `spots`: the editor's, before they are saved. */
  private layout(spots: Partial<Record<Control, Spot>> = this.editor?.spots ?? touchSettings.get().spots): void {
    const s = touchSettings.get();
    const at = this.screen();
    for (const c of CONTROLS) {
      const p = (this.places[c] = place(c, at, spots[c], s.swapped));
      const el = this.els[c];
      el.style.setProperty("--r", `${p.r}px`);
      if (c !== "stick" || !this.finger("stick")) this.put(el, p.x, p.y);
    }
    this.root.style.setProperty("--tc-o", String(s.opacity));
    this.root.classList.toggle("swapped", s.swapped);
  }

  private put(el: HTMLElement, x: number, y: number): void {
    el.style.translate = `${x}px ${y}px`;
  }

  private drawStick(): void {
    const f = this.finger("stick");
    const el = this.els.stick;
    if (!f || f.wait) {
      this.put(el, this.places.stick.x, this.places.stick.y);
      this.knob.style.translate = "";
      return;
    }
    this.put(el, this.base.x, this.base.y);
    const dx = f.x - this.base.x, dy = f.y - this.base.y;
    const k = Math.min(1, this.travel() / (Math.hypot(dx, dy) || 1));
    this.knob.style.translate = `${dx * k}px ${dy * k}px`;
  }

  private press(on: Finger["on"], down: boolean): void {
    if (on === "stick") this.els.stick.classList.toggle("on", down);
    // (a swipe that starts on it still turns the view)
    if (on === "inspect") this.els.inspect.classList.toggle("on", down), this.input.touchAction("inspect", down);
    if (on === "swing") this.els.swing.classList.toggle("on", down), this.input.touchAction("attack", down);
    if (on === "gun") this.els.gun.classList.toggle("on", down), this.input.touchAction("attack2", down);
  }

  /** After each tick: the weapon in hand. The gun button comes with a gun that has a right click, lit while its mode is on. */
  weapon(w: WeaponReport | null, scoped: boolean): void {
    const mode = gunMode(w?.active);
    if (mode !== this.mode) {
      // (Put away with a thumb on the button: that finger is a finger on the picture now.)
      const f = this.finger("gun");
      if (f && !mode) this.press("gun", false), (f.on = "look");
      this.mode = mode;
      this.root.classList.toggle("has-gun", !!mode);
      if (mode) this.els.gun.replaceChildren(mode === "scope" ? icon("crosshair") : glyph(mode));
    }
    if (mode) this.els.gun.classList.toggle("lit", mode === "silencer" ? w!.silencer : mode === "burst" ? w!.burst : scoped);
  }

  /** The stick's marks and the buttons light with what is being sent (auto jump and the grace included). */
  private show(bits: number): void {
    const lit = bits & (IN_FORWARD | IN_BACK | IN_MOVELEFT | IN_MOVERIGHT | IN_JUMP | IN_DUCK);
    if (lit === this.bits) return;
    this.bits = lit;
    const c = this.els.stick.classList;
    c.toggle("fw", !!(lit & IN_FORWARD));
    c.toggle("bk", !!(lit & IN_BACK));
    c.toggle("lt", !!(lit & IN_MOVELEFT));
    c.toggle("rt", !!(lit & IN_MOVERIGHT));
    this.els.jump.classList.toggle("on", !!(lit & IN_JUMP));
    this.els.duck.classList.toggle("on", !!(lit & IN_DUCK));
  }

  private buttons(): HTMLElement {
    const hold = (a: Action, pic: Element, label: string) => {
      const b = h("button.tc-btn", { type: "button", "aria-label": label }, pic);
      const set = (down: boolean) => (e: PointerEvent) => {
        if (down && !this.fingers.size) this.armed = false;
        b.classList.toggle("on", down);
        this.input.touchAction(a, down);
        if (down) b.setPointerCapture(e.pointerId);
      };
      b.addEventListener("pointerdown", set(true));
      for (const t of ["pointerup", "pointercancel", "lostpointercapture"] as const) b.addEventListener(t, set(false));
      return b;
    };
    // (on pointerup: with a thumb held on the game, a second finger's tap makes no click)
    const tap = (pic: Element, label: string, fn: () => void) => h("button.tc-btn", { type: "button", "aria-label": label, onpointerup: fn }, pic);
    return h(
      "div.tc-bar",
      null,
      tap(icon("tune"), "Controls", () => this.showPanel(!!this.panel.hidden)),
      hold("restart", icon("restart"), "Restart"),
      tap(glyph("pause"), "Pause", () => document.exitPointerLock()),
    );
  }
}
