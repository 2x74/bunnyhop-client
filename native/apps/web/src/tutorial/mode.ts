// Tutorial mode on bhop_lol_tutorial (main.ts starts it on that map). The lesson is wherever you are: four rooms joined
// by exit portals, so hopping through the course and the lesson flow can never disagree.
//
// What the player sees, in order of importance:
//  - the map: each lesson's title painted on the floor, the strafe line, speed gates and an EXIT sign that light up
//    (marks.ts); the demo ghost runs once the first time you enter a lesson (demo.ts)
//  - one quiet line at the bottom: the lesson's one instruction for a few seconds (and again if you stand about), and
//    a short nudge only when something's going wrong (coach.ts)
//  - the strafe guide: two arcs around the crosshair (guide.ts), in the strafing lessons
// Goals come from sim state (goals.ts). Lessons 1-3 are practice (never submitted: session.lessonPractice); the final
// course is the map's bonus 1, a normal timed and submitted run with its own board (board.ts, on the finish). Arriving
// on the course through lesson 3's exit restarts you onto its start pad (flow.ts needsFinalRestart).

import { saveItem } from "../storage-guard";
import { appLocation } from "../platform/navigation";
import * as THREE from "three";
import type { Core, PlayerState, RestartPoint } from "../core";
import type { MapFile } from "../content/map-file";
import type { Input, UserCmd } from "../input";
import type { RunSession } from "../session";
import { h } from "../ui/dom";
import { keyLabel, prefs } from "../ui/settings";
import { sfx } from "../audio";
import { firstMapOfTheDay } from "../ui/first-map";
import { lessonAt, LESSON_IDS, loadTutorialData, type LessonGeometry, type LessonId, type TutorialData } from "./data";
import { Coach } from "./coach";
import { DemoGhost } from "./demo";
import { recordFinalFinish, saveTutorialProgress, tutorialProgress } from "./flag";
import { FinaleBoard } from "./board";
import { FINAL_TRACK, lessonIsPractice, needsFinalRestart } from "./flow";
import { touching } from "../zones";
import { LessonGoals, StrafeMeter } from "./goals";
import { StrafeGuide, type GuideMode } from "./guide";
import { EXIT_OPEN, LESSONS, lessonSteps, nudgeLine, touchPoint, type TouchPoint, type TouchWays } from "./lessons";
import { TOUCH_PLAY } from "../touch/mode";
import { touchSettings } from "../touch/settings";
import { TutorialMarks } from "./marks";
import { drawWhileHidden, warmPrograms } from "../graphics/warm-programs";
import { noteStall } from "../stall-log";
import "./tutorial.css";
import { celebrate, celebrating, PRIORITY, whisper, type CelebrationSpec } from "../notify";
import { inputCheckHoldsLock } from "../input-check/active";

export interface TutorialHost {
  session: RunSession;
  core: Core;
  input: Input;
  scene: THREE.Scene;
  bsp: MapFile;
  wasmBytes: Uint8Array;
  /** Compiles and draws the demo ghosts before they show (absent: they link in their first frame). */
  renderer?: THREE.WebGLRenderer;
  camera?: THREE.Camera;
  /** A phone's controls (touch/controls.ts): the tutorial's Skip sits with their buttons. */
  touch?: { addButton(el: HTMLElement): void } | null;
  /** main.ts restart(track, at). */
  restart: (track?: number, at?: RestartPoint | null) => void;
}

const FINAL = LESSON_IDS.indexOf("final");
const GOLD_FACTOR = 1.4;
/** How long a lesson's instruction shows on entering it (ms); after that, only when standing about or stuck. */
const INSTRUCTION_MS = 9000;
/** No progress on the goal for this long (ms) while playing: the instruction comes back for a few seconds. */
const STALL_MS = 6000;
/** Standing about this long (ticks) brings the instruction and key hints back. */
const IDLE_TICKS = 300;
const GUIDE_PREF = "bunnyhop:tutorial-guide";
/**
 * The final course's finish is one moment, in beats: the title line alone (the end card waits), then the graduation
 * celebration in its place (the prompt steps aside, so the bunny over the card covers nothing), then the end card and
 * the prompt's next-step line. How long the title holds the screen alone (ms).
 */
const TITLE_MS = 2600;
/** A phone: the swipe cue comes back this long (ms) after the last swipe the right way. */
const SWIPE_REST_MS = 900;

export async function startTutorialMode(host: TutorialHost): Promise<TutorialMode | null> {
  let data: TutorialData;
  try {
    data = await loadTutorialData();
  } catch (e) {
    console.warn("tutorial:", e);
    host.session.hud.toast("Tutorial data missing: playing the map without lessons", 5000);
    return null;
  }
  if (data.bspSha256 !== host.session.mapSha256) console.warn("tutorial: lesson data is for another build of the map");
  return new TutorialMode(host, data);
}

const bind = (action: keyof ReturnType<typeof prefs.get>["binds"], fallback: string) => keyLabel(prefs.get().binds[action]?.[0] ?? fallback);
/** Copy with {jump} / {forward} / {left} / {right} replaced by the bound keys. */
const withKeys = (s: string) => s.replace(/\{(\w+)\}/g, (_, k: string) => ({ jump: bind("jump", "Space"), forward: bind("forward", "KeyW"), left: bind("left", "KeyA"), right: bind("right", "KeyD") })[k] ?? k);
const kbd = (k: string) => h("kbd", null, k);

export class TutorialMode {
  private current = -1;
  private goals = new Map<LessonId, LessonGoals>();
  private meter: StrafeMeter;
  private coach: Coach;
  private guide: StrafeGuide;
  private guidePref: GuideMode;
  private guideShown = false;
  private marks: TutorialMarks;
  private prompt: HTMLElement;
  private pTitle: HTMLElement;
  private pLine: HTMLElement;
  private pHint: HTMLElement;
  private painted = { title: "", line: "", cls: "", hint: "" };
  private showUntil = 0;
  private hintUntil = 0;
  private step: string | null = null;
  private progress = { value: 0, at: 0 };
  /** The final course is finished: the gold line; the title beat's end (0 once over); the celebration it then plays. */
  private finale: { line: string; titleUntil: number; cel: CelebrationSpec | null } | null = null;
  private started = false;
  private board = new FinaleBoard();
  /** The demo running now. */
  private demo: DemoGhost | null = null;
  /**
   * Every lesson's demo, made and compiled while the map loads (prepareDemos). They stay until the
   * tutorial ends, so a lesson change makes nothing: each used to build, compile and upload its ghost when you got there,
   * and the first one often finished in the player's first second (a hitch every time; up to seconds on Windows).
   */
  private demos = new Map<LessonId, DemoGhost>();
  private demosReady = false;
  /** The demos are ready to show; main.ts waits for it before Ready. */
  prepared: Promise<void> | null = null;
  /** A demo asked for before they were ready: it starts then, unless you've moved on. */
  private demoWanted: { lesson: LessonId; loop: boolean } | null = null;
  private autoPlayed = new Set<LessonId>();
  private pos: readonly number[] = [0, 0, 0];
  private vel: readonly number[] = [0, 0, 0];
  private grounded = true;
  private legit: boolean;
  /** A phone (touch/mode.ts): thumbs' copy and nudges, the controls themselves pointed at, Skip as a button. */
  private touch = TOUCH_PLAY;
  private skip: HTMLButtonElement | null = null;
  private cue: HTMLElement | null = null;
  private pointed: TouchPoint | null = null;
  private swipedAt = -Infinity;
  /** This lesson wasn't done before this visit (flag.ts tutorialProgress). */
  private fresh = true;

  constructor(
    private host: TutorialHost,
    private data: TutorialData,
  ) {
    this.legit = !host.session.settings.autohop;
    this.meter = new StrafeMeter(this.legit ? 5 : 2);
    this.coach = new Coach(this.legit, this.touch);
    this.guide = new StrafeGuide();
    this.guide.el.id = "tut-guide";
    this.guidePref = localStorage.getItem(GUIDE_PREF) === "details" ? "details" : "on";
    this.marks = new TutorialMarks(
      data,
      data.lessons.map((l) => LESSONS[l.id].title),
      // (A phone has no keys: the bends say which way to swipe.)
      this.touch ? { left: "←", right: "→" } : { left: bind("left", "KeyA"), right: bind("right", "KeyD") },
    );
    host.scene.add(this.marks.root);
    this.pTitle = h("div.tp-title");
    this.pLine = h("div.tp-line");
    this.pHint = h("div.tp-hint");
    this.prompt = h("div#tut-prompt", { role: "status", "aria-live": "polite" }, this.pTitle, this.pLine, this.pHint);
    document.getElementById("hud")!.append(this.prompt, this.guide.el);
    document.body.classList.add("tutorial-mode");
    if (this.touch) this.phoneParts();
    document.addEventListener("pointerlockchange", this.onLock);
    // A verified final-course run moves you on the board: draw it again with your new row.
    host.session.onSubmission = (st) => {
      if (st.status === "verified" && this.finale) void this.showBoard();
    };
    // Start where the URL says (?lesson=<id>), else wherever the map put us (lesson 1's spawn).
    const want = appLocation().searchParams.get("lesson");
    const i = LESSON_IDS.indexOf(want as LessonId);
    if (i > 0) this.goTo(i);
    else this.enter(Math.max(0, lessonAt(data, host.core.state().position)));
    void this.prepareDemos();
  }

  /** Play starts (the first pointer lock, after "Click to start"): the instruction gets its full time from here. */
  private onLock = (): void => {
    if (this.started || !document.pointerLockElement || inputCheckHoldsLock()) return;
    this.started = true;
    this.showUntil = this.hintUntil = performance.now() + INSTRUCTION_MS;
  };

  private get lesson(): LessonGeometry {
    return this.data.lessons[this.current];
  }

  private goalsFor(l: LessonGeometry): LessonGoals {
    let g = this.goals.get(l.id);
    if (!g) {
      const gold = l.demoSeconds ? Math.ceil(l.demoSeconds * GOLD_FACTOR) : 20;
      g = new LessonGoals(l, { goldSeconds: gold });
      this.goals.set(l.id, g);
    }
    return g;
  }

  /** The instruction for the step being worked on. */
  private instruction(): string {
    const steps = lessonSteps(this.lesson.id, { legit: this.legit, touch: this.ways() });
    const g = this.goalsFor(this.lesson);
    const k = g.current ? g.goals.indexOf(g.current) : 0;
    return withKeys(steps[Math.min(k, steps.length - 1)]);
  }

  // ------------------------------------------------------------------------------------------- a phone

  private ways(): TouchWays | null {
    return this.touch ? { jumpToggle: touchSettings.get().jumpToggle } : null;
  }

  /** Skip, with the controls' own buttons, and the swipe cue over the turning side (tutorial.css). */
  private phoneParts(): void {
    // (on pointerup, as the bar's own: with a thumb held on the game, a second finger's tap makes no click)
    this.skip = h("button.tc-btn.tut-skip", { type: "button", onpointerup: () => this.skipOn() }, "Skip") as HTMLButtonElement;
    this.host.touch?.addButton(this.skip);
    this.cue = h("div.tut-swipe", { "aria-hidden": "true", hidden: true }, h("i"));
    document.getElementById("touch")?.append(this.cue);
  }

  /** Skip: the next lesson; from the final course, out to a map (the one the result's own button would offer). */
  private skipOn(): void {
    if (this.current < this.data.lessons.length - 1) return this.goTo(this.current + 1);
    void import("../phone/leave").then((m) => m.leaveTo(m.easyMap()));
  }

  /** Lights the control the lesson is about (lessons.ts touchPoint); the cue rests while the swipe is being done. */
  private point(now: number): void {
    const g = this.goalsFor(this.lesson);
    const hopping = !this.grounded || this.meter.chain > 0;
    // Only in a lesson not done before, and until its goal is met: someone who has played needs no pointing.
    let p = this.finale || !this.started || !this.fresh || g.done ? null : touchPoint(this.lesson.id, g.current?.id ?? null, { hopping, moving: this.meter.speed > 100 });
    if (p?.startsWith("swipe") && now - this.swipedAt < SWIPE_REST_MS) p = null;
    if (this.skip) {
      const label = g.done && this.lesson.id !== "final" ? "Next" : "Skip";
      if (this.skip.textContent !== label) this.skip.textContent = label;
      this.skip.hidden = !!this.finale;
    }
    if (p === this.pointed) return;
    this.pointed = p;
    const root = document.getElementById("touch");
    if (root) root.dataset.point = p === "jump" || p === "stick" ? p : "";
    if (this.cue) {
      this.cue.hidden = !p?.startsWith("swipe");
      this.cue.className = `tut-swipe ${p === "swipe-left" ? "l" : p === "swipe-right" ? "r" : "lr"}`;
    }
  }

  // ------------------------------------------------------------------------------------------- flow

  /** Teleports to lesson i's start (the final course: its own start pad, a timed bonus run). */
  goTo(i: number): void {
    if (i < 0 || i >= this.data.lessons.length) return;
    const l = this.data.lessons[i];
    if (l.id === "final") this.host.restart(1);
    else this.host.restart(0, { position: [...l.start.position] as [number, number, number], yaw: l.start.yaw });
    this.meter.reset();
    this.coach.reset();
    if (i !== this.current) this.enter(i);
    else {
      this.demo?.restart();
      this.showUntil = performance.now() + 4000;
    }
  }

  private enter(i: number): void {
    this.current = i;
    this.endFinale();
    const l = this.lesson;
    const copy = LESSONS[l.id];
    const g = this.goalsFor(l);
    this.guideShown = copy.guide;
    this.meter.reset();
    this.coach.reset();
    this.step = g.current?.id ?? null;
    const now = performance.now();
    this.showUntil = now + INSTRUCTION_MS;
    this.hintUntil = now + INSTRUCTION_MS;
    this.marks.setExit(i, g.done);
    this.fresh = !tutorialProgress().lessons[l.id];
    // Lessons 1-3 are untimed practice: no run timer (it would sit at 00:00.000), no split, stats or stage line
    // (tutorial.css) and no PB / WR ghost, so the lesson's one line is all there is to read. The final course shows them.
    document.body.classList.toggle("tutorial-practice", i !== FINAL);
    this.host.session.ghosts.setLessons(i !== FINAL);
    this.stopDemo();
    // Show, don't tell: the first time in a lesson, the demo ghost runs it once (X hides it, or brings it back).
    if (!tutorialProgress().lessons[l.id] && !this.autoPlayed.has(l.id) && l.id !== "final") {
      this.autoPlayed.add(l.id);
      this.startDemo(false);
    }
  }

  private complete(): void {
    const id = this.lesson.id;
    saveTutorialProgress((p) => (p.lessons[id] ??= Date.now()));
    sfx("achievement", 0.6);
    this.marks.setExit(this.current, true);
  }

  /**
   * A finish in the final course, on whichever track (bonus 1; or the main track, the whole tutorial, which ends in the
   * same zone): the course and the tutorial are done. Only a bonus 1 time counts for the best and the gold.
   */
  private finishFinal(track: number, seconds: number): void {
    const g = this.goalsFor(this.lesson);
    const timed = track === FINAL_TRACK;
    if (timed) g.finish(seconds);
    const gold = g.goals.find((x) => x.id === "gold")!;
    let first = false;
    saveTutorialProgress((p) => (first = recordFinalFinish(p, { track, seconds, gold: timed && gold.done, at: Date.now() })));
    // The first finish is a graduation: after the title beat the bunny cheers on a celebration card (its sound with
    // it; the badge is said there, not on the line). Later finishes: a chime.
    const cel: CelebrationSpec | null = first
      ? { kicker: "Tutorial complete", title: "You can bhop", detail: this.touch ? (gold.done ? "Gold time, too" : "") : `Graduate badge earned${gold.done ? " · gold time, too" : ""}`, mood: "cheer", confetti: 80, sound: "achievement", priority: PRIORITY.level, key: "tutorial-graduate" }
      : null;
    this.finale = { line: gold.done ? "Gold time, too." : `Gold is under ${gold.target} s.`, titleUntil: performance.now() + TITLE_MS, cel };
    // The end card waits out the title beat (tutorial.css), then drops in.
    document.body.classList.add("tutorial-title");
    // The final course's board on the end-of-run card (bonus 1 finishes; the card goes with the next attempt).
    // (Not on a phone: the board is the computers', and a phone's finish here stays on the phone, session.ts.)
    if (timed && this.board.available && !this.touch) {
      this.host.session.hud.setCardExtra(this.board.el);
      void this.showBoard();
    }
    if (!first) sfx("achievement", 0.8);
  }

  /** The title beat is over: the end card comes in and the graduation celebrates (once). */
  private endTitle(): void {
    const f = this.finale;
    if (!f?.titleUntil) return;
    f.titleUntil = 0;
    document.body.classList.remove("tutorial-title");
    const card = document.getElementById("hud-endcard");
    if (card && !card.hidden && !matchMedia("(prefers-reduced-motion: reduce)").matches)
      card.animate({ opacity: [0, 1], transform: ["translateY(-10px)", "none"] }, { duration: 320, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
    if (f.cel) celebrate(f.cel);
    f.cel = null;
  }

  /** Leaving the finish (a restart, another lesson): a pending graduation still celebrates. */
  private endFinale(): void {
    this.endTitle();
    this.finale = null;
  }

  private showBoard(): Promise<void> {
    const gold = this.goalsFor(this.data.lessons[FINAL]).goals.find((x) => x.id === "gold")!.target;
    return this.board.show(tutorialProgress().best ?? null, gold);
  }

  // ------------------------------------------------------------------------------------------- tick / frame

  tick(cmd: UserCmd, pre: PlayerState, post: PlayerState, events: number): void {
    const info = { cmd: { forward: cmd.forwardmove, side: cmd.sidemove, yaw: cmd.yaw, pitch: cmd.pitch, buttons: cmd.buttons }, pre, post, events };
    // A restart (R, a menu, the debug hook) moves the player without a teleport event: start the meters afresh.
    if (Math.hypot(pre.position[0] - this.pos[0], pre.position[1] - this.pos[1], pre.position[2] - this.pos[2]) > 96) {
      this.meter.reset();
      this.coach.reset();
    }
    const at = lessonAt(this.data, post.position);
    if (at >= 0 && at !== this.current) {
      // Through lesson 3's exit into the final course: onto its start pad, a fresh bonus 1 attempt (flow.ts).
      const onPad = touching(post.position, post.crouched, this.host.session.timer.zones, "start", FINAL_TRACK) !== null;
      if (needsFinalRestart(this.data.lessons[at].id, this.current >= 0 ? this.lesson.id : null, onPad)) {
        this.goTo(at);
        this.pos = this.host.core.state().position;
        return;
      }
      this.enter(at);
    }
    // Lessons 1-3 are practice: never submitted or saved as PBs (the final course is a normal run). Its own flag, not
    // third person's; a reset clears it.
    if (lessonIsPractice(this.lesson.id)) this.host.session.lessonPractice = true;
    const breaks = this.meter.breaks;
    this.meter.update(info);
    const g = this.goalsFor(this.lesson);
    const was = g.done;
    const gate = g.update(info, this.meter);
    if (gate >= 0) {
      this.marks.lightGate(this.current, gate);
      sfx("split", 0.8);
    }
    const step = g.current?.id ?? null;
    const now = performance.now();
    const v = g.current?.value ?? 0;
    if (v !== this.progress.value) this.progress = { value: v, at: now };
    else if (g.current && this.lesson.id !== "final" && now - this.progress.at > STALL_MS) {
      // Stuck (say, strafing left when the step is the right): say it again.
      this.showUntil = now + 4000;
      this.progress.at = now;
    }
    if (step !== this.step) {
      // Lesson 2's second half: a fresh instruction.
      if (step) (this.showUntil = now + 5000), sfx("split", 0.6);
      this.step = step;
    }
    this.coach.update(this.lesson.id, info, this.meter, breaks, g.done);
    // A phone's swipe the way the step asks (either way where it asks for both), in the air: the cue rests.
    if (this.touch && this.meter.airborne && Math.abs(this.meter.turnRate) > 25 && (step === "left" ? this.meter.turnRate > 0 : step === "right" ? this.meter.turnRate < 0 : true)) this.swipedAt = now;
    if (!was && g.done && this.lesson.id !== "final") this.complete();
    const t = this.host.session.timer;
    if (this.lesson.id === "final" && t.status === "finished" && !this.finale) this.finishFinal(t.track, t.time());
    else if (t.status !== "finished" && this.finale) this.endFinale();
    this.grounded = post.grounded;
    this.pos = post.position;
    this.vel = post.velocity;
  }

  frame(camera: THREE.Camera, dt: number): void {
    const now = performance.now();
    if (this.finale?.titleUntil && now >= this.finale.titleUntil) this.endTitle();
    const showGuide = this.guideShown && !this.finale;
    this.guide.mode = showGuide ? this.guidePref : "off";
    if (showGuide) this.guide.update(this.meter, now);
    this.marks.landing(this.lesson, this.pos, this.vel, this.grounded, LESSONS[this.lesson.id].landing);
    this.marks.frame(dt);
    if (this.demo) {
      this.demo.frame(dt, camera.position);
      if (this.demo.ended) this.stopDemo();
    }
    this.paintPrompt(now);
    if (this.touch) this.point(now);
  }

  // ------------------------------------------------------------------------------------------- input

  /** Bound actions (input.onAction): R restarts the lesson. Returns true if handled. */
  onAction(a: string): boolean {
    if (a === "restart") {
      this.goTo(this.current);
      return true;
    }
    return false;
  }

  /** Unbound keys (input.onKey). Returns true if handled. */
  onKey(code: string): boolean {
    switch (code) {
      case "KeyN":
        this.goTo(this.current + 1);
        return true;
      case "Backspace":
        this.goTo(this.current - 1);
        return true;
      case "Enter":
      case "NumpadEnter":
        if (this.finale) {
          location.href = `/?map=${firstMapOfTheDay()}`;
          return true;
        }
        if (this.goalsFor(this.lesson).done) this.goTo(this.current + 1);
        return true;
      case "KeyX":
        if (this.demo) this.stopDemo();
        else this.startDemo(true);
        return true;
      case "KeyG":
        // Shows the guide where it's hidden; else cycles arcs -> arcs with numbers -> off.
        if (!this.guideShown) this.guideShown = true;
        else if (this.guidePref === "on") this.guidePref = "details";
        else (this.guidePref = "on"), (this.guideShown = false);
        saveItem(GUIDE_PREF, this.guidePref);
        whisper(!this.guideShown ? "Strafe guide off" : this.guidePref === "details" ? "Strafe guide with numbers" : "Strafe guide on", { key: "strafe-guide" });
        return true;
    }
    return false;
  }

  // ------------------------------------------------------------------------------------------- demo

  /** Makes every lesson's demo. A failure is said in the console; X tries again. */
  private prepareDemos(): Promise<void> {
    return (this.prepared ??= this.makeDemos().catch((e) => {
      console.warn("tutorial demo:", e);
      this.prepared = null;
    }));
  }

  private async makeDemos(): Promise<void> {
    const { bsp, wasmBytes, renderer, camera, scene } = this.host;
    // A core of its own for the few seconds of ticks they are, dropped after them.
    const aux = await (await import("../core")).Core.create(wasmBytes as Uint8Array<ArrayBuffer>);
    await aux.loadMapPhysicsStream(bsp.stream(), bsp.size);
    const made = new Map<LessonId, DemoGhost>();
    for (const l of this.data.lessons) {
      const demo = this.legit && l.demoLegit ? l.demoLegit : l.demo;
      if (demo) made.set(l.id, await DemoGhost.create({ demo, aux }));
    }
    if (this.disposed) return made.forEach((d) => d.dispose());
    this.demos = made;
    // They draw with the same programs, so one drawn ghost (this lesson's, up first) has made the GPU's state for all. The
    // others' own buffers go up after it, behind the first seconds of play, a small draw at a time.
    if (renderer && camera && made.size) {
      const first = made.get(this.lesson.id) ?? [...made.values()][0];
      const all = new THREE.Group();
      for (const d of made.values()) all.add(d.ghost.root);
      const draw = (d: DemoGhost) => (noteStall("tutorial-demo"), drawWhileHidden(renderer, d.ghost.root, camera, scene));
      try {
        await warmPrograms(renderer, all, camera, scene);
        await draw(first);
      } catch (e) {
        console.warn("tutorial demo warm-up:", e);
      }
      void (async () => {
        for (const d of made.values()) if (d !== first && !this.disposed) await draw(d);
      })().catch((e) => console.warn("tutorial demo warm-up:", e));
    }
    this.demosReady = true;
    const wanted = this.demoWanted;
    this.demoWanted = null;
    if (wanted && wanted.lesson === this.lesson.id && !this.demo && !this.disposed) this.startDemo(wanted.loop);
  }

  private startDemo(loop: boolean): void {
    if (!this.demosReady) {
      this.demoWanted = { lesson: this.lesson.id, loop };
      void this.prepareDemos();
      return;
    }
    const d = this.demos.get(this.lesson.id);
    if (!d) return;
    noteStall("tutorial-demo");
    d.show(this.host.scene, loop);
    this.demo = d;
  }

  private stopDemo(): void {
    this.demoWanted = null;
    this.demo?.hide();
    this.demo = null;
  }
  private disposed = false;

  // ------------------------------------------------------------------------------------------- the prompt line

  private paintPrompt(now: number): void {
    const done = this.goalsFor(this.lesson).done;
    const idle = this.coach.idleTicks > IDLE_TICKS;
    // The lesson's title is on the banner in the map; the big line is only for the finish.
    let title = "";
    let line = "";
    let cls = "";
    let hint: (string | HTMLElement)[] = [];
    const quiet = celebrating();
    if (quiet) {
      // A celebration is up in the same spot (the graduation, a level-up): the line steps aside, the bunny covers nothing.
    } else if (this.finale?.titleUntil) {
      title = "You can bhop.";
      line = this.finale.line;
    } else if (this.finale) {
      // (A phone: the result's two buttons stand here, phone/finish.ts. The line was said under the title.)
      line = this.touch ? "" : this.finale.line;
      hint = [kbd("Enter"), ` play ${firstMapOfTheDay()} · `, kbd(bind("restart", "KeyR")), " go again"];
    } else if (this.coach.nudge && nudgeLine(this.coach.nudge, this.ways())) {
      line = withKeys(nudgeLine(this.coach.nudge, this.ways()));
      cls = "nudge";
    } else if (done && this.lesson.id !== "final") {
      line = EXIT_OPEN;
      hint = [kbd("Enter"), " next lesson"];
    } else if (now < this.showUntil || idle) {
      line = this.instruction();
    }
    if (!quiet && !this.finale && !done && (now < this.hintUntil || idle)) {
      hint = [kbd("X"), this.demo ? " hide the ghost" : " show me"];
      if (this.current < this.data.lessons.length - 1) hint.push(" · ", kbd("N"), " skip");
    }
    // A phone has no keys to name: Skip is a button, the result has its own two (phone/finish.ts).
    if (this.touch) hint = [];
    const hintKey = hint.map((x) => (typeof x === "string" ? x : x.textContent)).join("");
    const p = this.painted;
    if (title !== p.title) {
      if (title) this.pTitle.textContent = title;
      this.pTitle.classList.toggle("on", !!title);
      p.title = title;
    }
    if (line !== p.line || cls !== p.cls) {
      if (line) this.pLine.textContent = line;
      this.pLine.className = `tp-line ${cls}${line ? " on" : ""}`;
      p.line = line;
      p.cls = cls;
    }
    if (hintKey !== p.hint) {
      if (hint.length) this.pHint.replaceChildren(...hint);
      this.pHint.classList.toggle("on", hint.length > 0);
      p.hint = hintKey;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.demo = null;
    this.demos.forEach((d) => d.dispose());
    this.demos.clear();
    this.board.dispose();
    this.host.session.onSubmission = null;
    this.marks.dispose();
    this.prompt.remove();
    this.guide.el.remove();
    this.skip?.remove();
    this.cue?.remove();
    document.getElementById("touch")?.removeAttribute("data-point");
    document.removeEventListener("pointerlockchange", this.onLock);
    document.body.classList.remove("tutorial-mode", "tutorial-practice", "tutorial-title");
    this.host.session.ghosts.setLessons(false);
  }
}
