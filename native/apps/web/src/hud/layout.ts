// HUD layout model: which elements are shown, where and how big. Resolution independent:
// each element has a 9-grid anchor (the same point on the screen and on the element), an offset
// from that screen point as a fraction of the viewport, and a scale. Stored in prefs.hud.layout.
// Also: presets and a compact share string ("bhl1.<base64url>") for export/import.

export const HUD_ELEMENTS = [
  { id: "speed", label: "Speed" },
  { id: "timer", label: "Timer" },
  { id: "split", label: "Split vs PB" },
  { id: "track", label: "Bonus / track" },
  { id: "stage", label: "Stage / CP" },
  { id: "stats", label: "Jumps · strafes · sync" },
  { id: "sync", label: "Sync bar" },
  { id: "keys", label: "Keys overlay" },
  { id: "ghostKeys", label: "Ghost keys" },
  { id: "graph", label: "Speed graph" },
  { id: "jumpStats", label: "Jump stats" },
  { id: "map", label: "Map / style line" },
  { id: "pb", label: "Personal best" },
  { id: "fps", label: "FPS counter" },
  // Chat (rooms, and commands in solo play). Appended last: share strings keep the order above.
  { id: "chat", label: "Chat" },
  // Rounds in the clip while a gun is out (hidden with the knife). Appended after chat for the same reason.
  { id: "ammo", label: "Ammo" },
  { id: "strafeTrainer", label: "Strafe trainer" },
  { id: "startPre", label: "Start Pre" },
  { id: "strafeOffsets", label: "Strafe offsets" },
  { id: "firstJump", label: "First jump tick" },
  { id: "longJump", label: "Longjump stats" },
  // Who is watching you in a room (net/spectators.ts), left middle like a CS:S server's spectator list.
  { id: "spectators", label: "Spectator list" },
  // "Practice" just under the crosshair while the attempt won't count (practice-mode/attempt.ts, hud.ts setPractice).
  { id: "practice", label: "Practice" },
  // The per-jump readout (!jhud, ssj/jhud.ts).
  { id: "jhud", label: "JHUD" },
  // Your speed against the race ghost's at the closest point on its route (closest-pos.ts), beside the speed.
  { id: "ghostSpeed", label: "Speed vs ghost" },
  // Who is talking in a room (voice/hud.ts mounts its list in this box), bottom left under the chat.
  { id: "voice", label: "Voice list" },
  // The world record of the board you're on (session.ts loadWorldRecord), under the PB. Off by default (0.0.44).
  { id: "wr", label: "World record" },
  // What you've picked up on a map whose door needs it all (collectibles.ts, hud/items.ts), left of the timer.
  { id: "items", label: "Items collected" },
  // The TAS style's keys and settings (tas/panel.ts), only on screen there. Not in share strings (SHARED).
  { id: "tas", label: "TAS tools" },
] as const;

export type HudElId = (typeof HUD_ELEMENTS)[number]["id"];

/** 0 1 2 / 3 4 5 / 6 7 8 = top-left .. bottom-right. */
export type Anchor = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export interface HudPlace {
  on: boolean;
  /** 9-grid anchor (screen point == element point). */
  a: number;
  /** Offset from the anchor point, as a fraction of viewport width / height. */
  x: number;
  y: number;
  /** Element scale (multiplied by the global HUD scale). */
  s: number;
}

export type HudLayout = Record<HudElId, HudPlace>;

export const anchorX = (a: number) => (a % 3) / 2;
export const anchorY = (a: number) => Math.floor(a / 3) / 2;

const P = (on: boolean, a: Anchor, x: number, y: number, s = 1): HudPlace => ({ on, a, x, y, s });

/** "Classic centred": the original HUD (speed / timer / stats under the crosshair, keys below it). */
export const CLASSIC: HudLayout = {
  speed: P(true, 7, 0, -0.262),
  timer: P(true, 7, 0, -0.22),
  split: P(true, 7, 0.072, -0.222, 0.9),
  track: P(true, 7, 0, -0.31, 0.85),
  stage: P(true, 7, 0, -0.165),
  stats: P(true, 7, 0, -0.19),
  sync: P(false, 7, 0, -0.135),
  keys: P(true, 4, 0, 0.115),
  ghostKeys: P(false, 4, 0.085, 0.115, 0.8),
  graph: P(false, 6, 0.015, -0.03),
  // The jump block, top to bottom between the in-game toasts (22vh) and the crosshair: last jump, offsets, first
  // jump tick, jump stats. Start Pre sits left of the speed (the gain tick flashes on its right).
  jumpStats: P(false, 4, 0, -0.06),
  startPre: P(false, 7, -0.075, -0.262),
  strafeOffsets: P(false, 4, 0, -0.13, 0.85),
  firstJump: P(false, 4, 0, -0.104, 0.85),
  longJump: P(false, 4, 0, -0.185),
  map: P(true, 0, 0.012, 0.016),
  pb: P(true, 2, -0.012, 0.016),
  fps: P(false, 0, 0.012, 0.045),
  chat: P(true, 6, 0.012, -0.2),
  strafeTrainer: P(false, 1, 0, 0.22, 1.15),
  ammo: P(true, 8, -0.014, -0.022),
  spectators: P(true, 3, 0.012, -0.06),
  practice: P(true, 4, 0, 0.032),
  jhud: P(false, 4, 0, -0.06),
  ghostSpeed: P(false, 7, 0.072, -0.262, 0.9),
  // Where the list always was: 1.2vw in, 3vh up, under the chat.
  voice: P(true, 6, 0.012, -0.03),
  wr: P(false, 2, -0.012, 0.04),
  // The timer's other side from the split.
  items: P(true, 7, -0.08, -0.222, 0.9),
  tas: P(true, 5, -0.012, -0.16),
};

export const MINIMAL: HudLayout = {
  speed: P(true, 4, 0, 0.07, 0.85),
  timer: P(true, 4, 0, 0.105, 0.8),
  split: P(true, 4, 0, 0.13, 0.8),
  track: P(true, 4, 0, 0.045, 0.7),
  stage: P(true, 4, 0, 0.155, 0.75),
  stats: P(false, 7, 0, -0.165),
  sync: P(false, 7, 0, -0.14),
  keys: P(false, 4, 0, 0.115),
  ghostKeys: P(false, 4, 0.085, 0.115, 0.8),
  graph: P(false, 7, 0, -0.33),
  jumpStats: P(false, 4, 0, -0.06, 0.85),
  startPre: P(false, 4, -0.06, 0.07, 0.85),
  strafeOffsets: P(false, 4, 0, -0.13, 0.85),
  firstJump: P(false, 4, 0, -0.104, 0.85),
  longJump: P(false, 4, 0, -0.185),
  map: P(false, 0, 0.012, 0.016),
  pb: P(false, 2, -0.012, 0.016),
  fps: P(false, 0, 0.012, 0.045),
  chat: P(true, 6, 0.012, -0.03, 0.9),
  strafeTrainer: P(false, 1, 0, 0.22, 1.15),
  ammo: P(true, 8, -0.014, -0.022, 0.85),
  spectators: P(true, 3, 0.012, -0.06, 0.9),
  practice: P(true, 4, 0, 0.024, 0.85),
  jhud: P(false, 4, 0, -0.06, 0.85),
  ghostSpeed: P(false, 4, 0.06, 0.07, 0.8),
  // Above the chat, which sits in the bottom corner here.
  voice: P(true, 6, 0.012, -0.2, 0.9),
  wr: P(false, 2, -0.012, 0.04),
  items: P(true, 4, -0.066, 0.105, 0.8),
  tas: P(true, 5, -0.012, -0.16),
};

export const STREAMER: HudLayout = {
  speed: P(true, 7, 0, -0.2, 1.25),
  timer: P(true, 7, 0, -0.148, 1.2),
  split: P(true, 7, 0.085, -0.15, 1.05),
  track: P(true, 7, 0, -0.29, 1.1),
  stage: P(true, 2, -0.012, 0.09, 1.1),
  stats: P(true, 7, 0, -0.105),
  sync: P(true, 7, 0, -0.055, 1.1),
  keys: P(true, 6, 0.02, -0.04, 1.45),
  ghostKeys: P(true, 6, 0.15, -0.04, 1.0),
  graph: P(true, 8, -0.02, -0.04, 1.2),
  jumpStats: P(true, 5, -0.02, 0, 1.1),
  startPre: P(false, 7, -0.09, -0.2, 1.25),
  strafeOffsets: P(false, 4, 0, -0.13, 0.85),
  firstJump: P(false, 4, 0, -0.104, 0.85),
  longJump: P(false, 4, 0, -0.185, 1.1),
  map: P(true, 0, 0.012, 0.016, 1.1),
  pb: P(true, 2, -0.012, 0.016, 1.2),
  fps: P(true, 2, -0.012, 0.055),
  chat: P(true, 3, 0.015, 0.12),
  strafeTrainer: P(false, 1, 0, 0.22, 1.15),
  ammo: P(true, 8, -0.02, -0.125, 1.1),
  // Above the chat, which sits at left middle here.
  spectators: P(true, 3, 0.015, -0.14),
  practice: P(true, 4, 0, 0.035, 1),
  jhud: P(false, 4, 0, -0.06),
  ghostSpeed: P(false, 7, 0.085, -0.2, 1.05),
  // Top left under the map line: the keys overlay has the bottom corner here.
  voice: P(true, 0, 0.015, 0.07),
  // Between the PB and the FPS counter.
  wr: P(false, 2, -0.012, 0.037, 1.1),
  items: P(true, 7, -0.095, -0.15, 1.05),
  tas: P(true, 5, -0.012, -0.16),
};

/**
 * Placements the movement elements and the jump stats had before v0.0.25 grouped them (the same in every preset, except
 * Minimal's jump stats). A saved layout still holding one of these exactly was never moved there: settings.ts moves it
 * to its preset's current placement (the preset whose speed placement the layout has; else Classic), keeping on / off.
 * Anything the player placed themselves stays where it is.
 */
const RETIRED_PLACES: Partial<Record<HudElId, Omit<HudPlace, "on">[]>> = {
  jumpStats: [{ a: 4, x: 0, y: -0.1, s: 1 }, { a: 4, x: 0, y: -0.08, s: 0.85 }],
  startPre: [{ a: 4, x: 0, y: -0.065, s: 0.85 }],
  strafeOffsets: [{ a: 4, x: 0, y: -0.2, s: 0.85 }],
  firstJump: [{ a: 4, x: 0, y: -0.16, s: 0.85 }],
  longJump: [{ a: 4, x: 0, y: -0.27, s: 0.9 }],
};

const samePlace = (p: Partial<HudPlace> | undefined, q: Omit<HudPlace, "on">) => !!p && p.a === q.a && p.x === q.x && p.y === q.y && p.s === q.s;

/**
 * Where the items count goes in a layout saved before it was an element: left of the timer. A preset's timer has the
 * preset's place for it (so the layout still reads as the preset); a timer the player put in a side column gets it on
 * the line under it, or over it along the bottom.
 */
function itemsPlace(timer: Partial<HudPlace> | undefined): HudPlace {
  const preset = [CLASSIC, MINIMAL, STREAMER].find((l) => samePlace(timer, l.timer));
  if (preset || !timer || typeof timer !== "object" || timer.a === undefined) return { ...(preset ?? CLASSIC).items };
  const { a, x = 0, y = 0, s = 1 } = timer;
  return a % 3 === 1 ? { on: true, a, x: round4(x - 0.08 * s), y, s: clampScale(s * 0.9) } : { on: true, a, x, y: round4(y + (a >= 6 ? -0.035 : 0.035) * s), s: clampScale(s * 0.9) };
}

/**
 * How far (CSS px) to move the items count so it stands clear of the timer it goes beside: its place is a part of the
 * screen's width and the timer's size isn't, so on a narrow screen, or with hours on the clock, they'd meet. Only at the
 * place it comes with: a player who put it on the timer keeps it there.
 */
export function clearOfTimer(layout: HudLayout, items: Box, timer: Box): number {
  if (!layout.items.on || !layout.timer.on || !samePlace(layout.items, itemsPlace(layout.timer))) return 0;
  if (!items.width || !timer.width || items.top + items.height <= timer.top || timer.top + timer.height <= items.top) return 0;
  return Math.min(0, Math.floor(timer.left - items.height * 0.6 - (items.left + items.width)));
}

/** Moves never-moved elements off their retired placements (RETIRED_PLACES). Mutates `layout`. */
export function moveRetiredPlaces(layout: Record<string, Partial<HudPlace> | undefined>): void {
  const found = [CLASSIC, MINIMAL, STREAMER].find((l) => samePlace(layout.speed, l.speed));
  const preset = found ?? CLASSIC;
  // A layout saved before Speed vs ghost: it goes beside the speed, wherever the speed is.
  const speed = layout.speed;
  if (!layout.ghostSpeed && speed && typeof speed === "object" && !found) layout.ghostSpeed = { on: false, a: speed.a, x: (speed.x ?? 0) + 0.072, y: speed.y, s: (speed.s ?? 1) * 0.9 };
  else if (!layout.ghostSpeed) layout.ghostSpeed = { ...preset.ghostSpeed };
  // A layout saved before the voice list was an element: a preset's layout takes that preset's place for it, so it
  // still reads as the preset. Any other layout keeps the list where it always was (Classic's corner).
  if (!layout.voice) layout.voice = { ...preset.voice };
  // A layout saved before the world record was an element: a preset's takes its place, any other goes under its PB.
  const pb = layout.pb;
  if (!layout.wr && pb && typeof pb === "object" && !found && pb.a !== undefined) layout.wr = { on: false, a: pb.a, x: pb.x ?? 0, y: round4((pb.y ?? 0) + 0.024 * (pb.s ?? 1)), s: pb.s ?? 1 };
  else if (!layout.wr) layout.wr = { ...preset.wr };
  if (!layout.items) layout.items = itemsPlace(layout.timer);
  if (!layout.tas) layout.tas = { ...preset.tas };
  for (const [id, olds] of Object.entries(RETIRED_PLACES) as [HudElId, Omit<HudPlace, "on">[]][]) {
    const p = layout[id];
    if (!p || typeof p !== "object" || !olds.some((o) => samePlace(p, o))) continue;
    const n = preset[id];
    // Streamer's jump stats never moved (right side): leave it.
    if (!olds.some((o) => samePlace(n, o))) Object.assign(p, { a: n.a, x: n.x, y: n.y, s: n.s });
  }
}

export const PRESETS: { id: string; label: string; layout: HudLayout }[] = [
  { id: "classic", label: "Classic centred", layout: CLASSIC },
  { id: "minimal", label: "Minimal", layout: MINIMAL },
  { id: "streamer", label: "Streamer", layout: STREAMER },
];

export const cloneLayout = (l: HudLayout): HudLayout => JSON.parse(JSON.stringify(l));

/**
 * Elements a player turns on for themselves (a training aid), not part of a preset's look: picking a preset keeps them
 * on or off, and a layout matches a preset whatever their on / off. (Before, picking Classic turned the strafe trainer
 * back off, so "I turned it on" and "I can't see it" were both true: zzuji, Discord 2026-10-28.)
 */
const PERSONAL: readonly HudElId[] = ["strafeTrainer", "jhud", "ghostSpeed", "wr", "tas"];

/** `preset` as a fresh layout, with the PERSONAL elements' on / off taken from `current`. */
export function presetLayout(preset: HudLayout, current: HudLayout): HudLayout {
  const l = cloneLayout(preset);
  for (const id of PERSONAL) l[id].on = current[id].on;
  return l;
}

export function sameLayout(a: HudLayout, b: HudLayout): boolean {
  return HUD_ELEMENTS.every(({ id }) => {
    const p = a[id];
    const q = b[id];
    return (p.on === q.on || PERSONAL.includes(id)) && p.a === q.a && Math.abs(p.x - q.x) < 1e-4 && Math.abs(p.y - q.y) < 1e-4 && Math.abs(p.s - q.s) < 1e-3;
  });
}

/**
 * Settings → HUD → HUD scale (prefs.hud.scale): its slider, the F2 editor's, and what a stored or imported value is
 * clamped to. 175%: where Classic's centre block fills the room between the crosshair and the screen's bottom (hudPoints).
 */
export const HUD_SCALE = { min: 0.5, max: 1.75, step: 0.05 } as const;

export const clampScale = (s: number) => Math.round(Math.max(0.4, Math.min(3, s)) * 100) / 100;
const round4 = (v: number) => Math.round(v * 10000) / 10000;

/**
 * Re-anchors an element from its on-screen rect (CSS px): picks the 9-grid cell containing the
 * rect's centre and expresses the matching rect point as an offset from that screen point.
 */
export function placeFromRect(r: { left: number; top: number; width: number; height: number }, vw: number, vh: number, prev: HudPlace): HudPlace {
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const col = cx < vw / 3 ? 0 : cx < (2 * vw) / 3 ? 1 : 2;
  const row = cy < vh / 3 ? 0 : cy < (2 * vh) / 3 ? 1 : 2;
  const a = row * 3 + col;
  const px = r.left + (col / 2) * r.width;
  const py = r.top + (row / 2) * r.height;
  return { on: prev.on, a, x: round4((px - (col / 2) * vw) / vw), y: round4((py - (row / 2) * vh) / vh), s: prev.s };
}

// ---------------------------------------------------------------------------------------------
// HUD scale (Settings → HUD → HUD scale, prefs.hud.scale). Every element grows by it around its own anchor point (CSS
// --hs), and the gaps between elements grow with it, so a bigger HUD is the same picture, bigger, not bigger elements
// on the old spots (which, in Classic, put the keys over the speed from about 120%). Positions are stored at 100%; the
// scale is applied here, at display time:
//   - side columns (anchored left or right): the offset from the anchor point scales, so an element in a corner keeps
//     its corner and its margin grows with it;
//   - the centre column (anchored top, centre or bottom middle): horizontal offsets scale from the screen's centre line
//     (the split stays beside the timer); vertically, the shown elements above the crosshair and those below it each
//     zoom as one picture around a pivot placed so the group's gaps to the crosshair and to the screen's edge shrink in
//     proportion. Classic's keys / speed / timer block grows towards both and fills that room at about 175%.
// The groups' extents use each element's nominal height (EL_HEIGHT), not its live box, so the pivots never move while
// you play. At 100% every point is exactly the stored one.

/** Nominal element heights in rem at element scale 1 (measured with the layout editor's demo values). */
export const EL_HEIGHT: Partial<Record<HudElId, number>> = {
  speed: 2.1, timer: 1.5, split: 1.15, track: 1, stage: 0.95, stats: 1.05, sync: 1.3, keys: 5.55, ghostKeys: 6.25, graph: 3.6,
  jumpStats: 2.15, map: 0.95, pb: 0.95, fps: 0.85, chat: 2.4, ammo: 2.1, strafeTrainer: 1.7, startPre: 0.85, strafeOffsets: 1.05,
  firstJump: 1.05, longJump: 2.8, spectators: 3.3, practice: 1.08, jhud: 2.3, ghostSpeed: 1.15, voice: 1.85, wr: 0.95, items: 1.15, tas: 10,
};
/** For an element missing from EL_HEIGHT (one added later). */
const EL_HEIGHT_DEFAULT = 1.2;

/** A point on the screen as fractions of the viewport (0..1). */
export interface HudPoint {
  x: number;
  y: number;
}

/** The page's root font size (CSS px) on a `vw`×`vh` window: style.css `html { font-size: clamp(...) }`. */
export function hudRem(vw: number, vh: number): number {
  return Math.max(14, Math.min(28, 0.0035 * vw + 0.0045 * vh + 7));
}

/** The root font size as a fraction of the screen's height: turns EL_HEIGHT into screen fractions. 1080p: 18.58 / 1080. */
export function remFraction(vw: number, vh: number): number {
  return vh > 0 ? hudRem(vw, vh) / vh : 0;
}

const centreColumn = (p: HudPlace) => p.a % 3 === 1;

/**
 * Centre-column labels that belong to the crosshair, not to a group: they zoom around the crosshair and stay out of the
 * groups' extents (Practice shows only now and then, and counting it would pin Classic's block where it is).
 */
const CROSSHAIR_LABELS: ReadonlySet<HudElId> = new Set<HudElId>(["practice"]);
/** Outside the groups' extents: the crosshair's labels, and the items count, which nearly every map never shows. */
const NOT_IN_GROUP: ReadonlySet<HudElId> = new Set<HudElId>([...CROSSHAIR_LABELS, "items"]);

/** `p` is where a preset puts `id` (its anchor and offset; its size and on / off aside): the player never moved it. */
const atPreset = (id: HudElId, p: HudPlace): boolean => [CLASSIC, MINIMAL, STREAMER].some((l) => l[id].a === p.a && Math.abs(l[id].x - p.x) < 1e-6 && Math.abs(l[id].y - p.y) < 1e-6);

/** Room kept clear around the crosshair when a big HUD scale pushes the centre column's groups towards it. */
export const CROSSHAIR_CLEAR = 0.02;

/**
 * The vertical pivots of the centre column's two groups (shown elements whose box centre is above the screen's middle,
 * and those at or below it); null for an empty group. `remFrac`: remFraction for the screen. Normally the point that
 * splits the group's extent like its gaps to the crosshair and to the screen's edge, so both shrink in proportion. A
 * scale too big for that keeps CROSSHAIR_CLEAR to the crosshair instead, and the group runs into the screen's edge
 * (where the HUD's keep-on-screen pass stops it): elements on the edge may overlap, the crosshair stays clear.
 */
export function centrePivots(layout: HudLayout, remFrac: number, hs = 1): { above: number | null; below: number | null; belowTop: number | null } {
  const ext = { above: [Infinity, -Infinity], below: [Infinity, -Infinity] };
  for (const { id } of HUD_ELEMENTS) {
    const p = layout[id];
    if (!p.on || !centreColumn(p) || NOT_IN_GROUP.has(id)) continue;
    const ay = anchorY(p.a);
    const h = (EL_HEIGHT[id] ?? EL_HEIGHT_DEFAULT) * p.s * remFrac;
    const top = ay + p.y - ay * h;
    const e = top + h / 2 < 0.5 ? ext.above : ext.below;
    e[0] = Math.min(e[0], top);
    e[1] = Math.max(e[1], top + h);
  }
  // [t, b]: the group's extent; `near`: its end on the crosshair's side; `sign`: +1 below the crosshair, -1 above.
  const pivot = (lo: number, hi: number, [t, b]: number[], sign: 1 | -1) => {
    if (t > b) return null;
    const g0 = Math.max(0, t - lo);
    const g1 = Math.max(0, hi - b);
    const p = t + (b - t) * (g0 + g1 > 1e-9 ? g0 / (g0 + g1) : 0.5);
    if (hs <= 1) return p;
    // Where the crosshair-side end lands, and the closest it may come (no closer than it already was at 100%).
    const near = sign > 0 ? t : b;
    const limit = sign > 0 ? Math.min(near, 0.5 + CROSSHAIR_CLEAR) : Math.max(near, 0.5 - CROSSHAIR_CLEAR);
    const lands = p + (near - p) * hs;
    return sign * (lands - limit) >= 0 ? p : (limit - near * hs) / (1 - hs);
  };
  const below = pivot(0.5, 1, ext.below, 1);
  // Where the group below lands its crosshair-side end (a crosshair label gives way to it).
  const belowTop = below === null ? null : below + (ext.below[0]! - below) * hs;
  return { above: pivot(0, 0.5, ext.above, -1), below, belowTop };
}

/** Where one element's anchor point sits on screen at HUD scale `hs` (see the section header). */
function zoomPoint(id: HudElId, p: HudPlace, hs: number, pv: ReturnType<typeof centrePivots>, remFrac: number): HudPoint {
  const ax = anchorX(p.a);
  const ay = anchorY(p.a);
  if (!centreColumn(p)) return { x: ax + p.x * hs, y: ay + p.y * hs };
  const y = ay + p.y;
  if (CROSSHAIR_LABELS.has(id)) {
    // Under the crosshair while the group below leaves room; once a big scale brings that group up to it, the same
    // distance above the crosshair instead. Only from where a preset puts it: a label the player placed shows exactly
    // where they put it. (It used to give way from anywhere in the middle third of the screen that was lower than the
    // block's top, so dragged below the keys or to the bottom of the screen it showed mirrored above the crosshair.)
    const off = (y - 0.5) * hs;
    const h = (EL_HEIGHT[id] ?? EL_HEIGHT_DEFAULT) * p.s * remFrac * hs;
    const crowded = off > 0 && atPreset(id, p) && pv.belowTop !== null && 0.5 + off + h / 2 > pv.belowTop - h * 0.15;
    return { x: 0.5 + p.x * hs, y: 0.5 + (crowded ? -off : off) };
  }
  const h = (EL_HEIGHT[id] ?? EL_HEIGHT_DEFAULT) * p.s * remFrac;
  const mid = y - ay * h + h / 2;
  const pivot = (mid < 0.5 ? pv.above : pv.below) ?? y;
  return { x: 0.5 + p.x * hs, y: pivot + (y - pivot) * hs };
}

/**
 * Every element's anchor point on screen at HUD scale `hs` on a screen with remFraction `remFrac`. `spread` widens the
 * centre column's gaps alone, the elements keeping their size (a phone: touchSpread).
 */
export function hudPoints(layout: HudLayout, hs: number, remFrac: number, spread = 1): Record<HudElId, HudPoint> {
  const centre = hs * spread;
  const pv = centrePivots(layout, remFrac, centre);
  const out = {} as Record<HudElId, HudPoint>;
  for (const { id } of HUD_ELEMENTS) out[id] = zoomPoint(id, layout[id], centreColumn(layout[id]) ? centre : hs, pv, remFrac);
  return out;
}

/** The widest touchSpread: where Classic's centre block fills the room under the crosshair (HUD_SCALE.max). */
export const TOUCH_SPREAD_MAX = 1.75;
/** The screen the presets' gaps were drawn on (1080p). */
const REM_FRAC_DRAWN = remFraction(1920, 1080);

/**
 * How much wider the centre column's gaps are drawn on a phone (hudPoints' `spread`). Held sideways a phone is short and
 * the root size stops at 14px, so the HUD is about twice as big against the screen as on a desktop, and the presets'
 * gaps (fractions of the screen) no longer clear the elements: Classic's speed sat on its timer. The gaps grow by that
 * ratio, at most TOUCH_SPREAD_MAX, and less when the block would leave the screen. 1 once the player has moved a shown
 * piece of the centre column: their own layout shows as they stored it.
 */
export function touchSpread(layout: HudLayout, hs: number, remFrac: number): number {
  const centre = HUD_ELEMENTS.filter(({ id }) => layout[id].on && centreColumn(layout[id]));
  if (centre.some(({ id }) => !atPreset(id, layout[id]))) return 1;
  const want = Math.min(TOUCH_SPREAD_MAX, remFrac / REM_FRAC_DRAWN);
  const pad = 0.012;
  for (let k = want; k > 1.001; k -= 0.05) {
    const at = hudPoints(layout, hs, remFrac, k);
    const fits = centre.every(({ id }) => {
      const p = layout[id];
      const h = (EL_HEIGHT[id] ?? EL_HEIGHT_DEFAULT) * p.s * remFrac * hs;
      const top = at[id].y - anchorY(p.a) * h;
      return top >= pad && top + h <= 1 - pad;
    });
    if (fits) return Math.round(k * 100) / 100;
  }
  return 1;
}

/**
 * The stored (100%) place for element `id` that shows at `screen` (a place read off the screen as if the scale were
 * 100%, e.g. placeFromRect) at HUD scale `hs`: the editor drops an element where it was dragged, at any scale. Inverse
 * of hudPoints for that element (the centre column's pivots depend on the element's own place, so it's solved for).
 *
 * One place has no exact answer: above 100%, a centre-column element whose box would straddle the crosshair's line (the
 * groups above and below it each keep to their own side as they grow). There the nearest place that can show is taken.
 */
export function unzoomPlace(layout: HudLayout, id: HudElId, screen: HudPlace, hs: number, remFrac: number): HudPlace {
  if (Math.abs(hs - 1) < 1e-6) return ownPlace(layout, id, { ...screen }, hs, remFrac);
  const out: HudPlace = { ...screen, x: round4(screen.x / hs) };
  if (!centreColumn(screen)) return { ...out, y: round4(screen.y / hs) };
  const ay = anchorY(screen.a);
  const sy = ay + screen.y;
  // A crosshair label zooms around the crosshair alone.
  if (CROSSHAIR_LABELS.has(id)) return ownPlace(layout, id, { ...out, y: round4(0.5 + (sy - 0.5) / hs - ay) }, hs, remFrac);
  const trial = { ...layout };
  const shown = (y: number) => {
    trial[id] = { ...out, y: y - ay };
    return zoomPoint(id, trial[id], hs, centrePivots(trial, remFrac, hs), remFrac).y;
  };
  // Where it shows rises with where it's stored: bisect.
  let lo = -1;
  let hi = 2;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (shown(mid) < sy) lo = mid;
    else hi = mid;
  }
  // The bisection ends on the crosshair's line when nothing shows exactly there: take whichever side lands nearer.
  const y = [lo, hi].map((v) => round4(v - ay) + ay).flatMap((v) => [v - 1e-4, v, v + 1e-4]).reduce((best, v) => (Math.abs(shown(v) - sy) < Math.abs(shown(best) - sy) ? v : best));
  return { ...out, y: round4(y - ay) };
}

/**
 * A crosshair label dropped exactly where a preset has it would give way to the block below again (zoomPoint) and show
 * somewhere else. Stored a hair off (a ten-thousandth of the screen, a tenth of a pixel) it is the player's own place
 * and stays where it was dropped.
 */
function ownPlace(layout: HudLayout, id: HudElId, p: HudPlace, hs: number, remFrac: number): HudPlace {
  if (!CROSSHAIR_LABELS.has(id) || !centreColumn(p) || !atPreset(id, p)) return p;
  const trial = { ...layout, [id]: p };
  const at = zoomPoint(id, p, hs, centrePivots(trial, remFrac, hs), remFrac).y;
  return Math.abs(at - (0.5 + (anchorY(p.a) + p.y - 0.5) * hs)) < 1e-9 ? p : { ...p, y: round4(p.y + 1e-4) };
}

/** The layout editor's grid (CSS px), and how near a screen centre line a box's centre snaps onto it. */
export const SNAP_GRID = 8;
export const SNAP_CENTRE = 8;
/**
 * The room the HUD keeps between an element and the screen's edge (hud.ts fit). The editor stops a dragged box there
 * too, so the place it stores is the place that shows.
 */
export const EDGE_PAD = 2;

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Where the layout editor puts a box the pointer asks to be at `r` (CSS px) on a `vw`×`vh` screen. With `snap`: its
 * centre onto a screen centre line within SNAP_CENTRE (`centreV` / `centreH`: which guide to light), otherwise its
 * anchor-side edge (left, centre or right; top, middle or bottom: the third of the screen its centre is in) onto the
 * grid measured from that side of the screen. Then kept on the screen, EDGE_PAD in: a box pushed at an edge stops flush
 * against it, and one bigger than the screen keeps its top-left corner.
 */
export function dragBox(r: Box, vw: number, vh: number, snap: boolean): { left: number; top: number; centreV: boolean; centreH: boolean } {
  let { left, top } = r;
  let centreV = false;
  let centreH = false;
  if (snap) {
    const cx = left + r.width / 2;
    const cy = top + r.height / 2;
    if (Math.abs(cx - vw / 2) < SNAP_CENTRE) (left = vw / 2 - r.width / 2), (centreV = true);
    else {
      const col = cx < vw / 3 ? 0 : cx < (2 * vw) / 3 ? 1 : 2;
      const px = left + (col / 2) * r.width - (col / 2) * vw;
      left += Math.round(px / SNAP_GRID) * SNAP_GRID - px;
    }
    if (Math.abs(cy - vh / 2) < SNAP_CENTRE) (top = vh / 2 - r.height / 2), (centreH = true);
    else {
      const row = cy < vh / 3 ? 0 : cy < (2 * vh) / 3 ? 1 : 2;
      const py = top + (row / 2) * r.height - (row / 2) * vh;
      top += Math.round(py / SNAP_GRID) * SNAP_GRID - py;
    }
  }
  const keep = (v: number, size: number, room: number) => Math.max(EDGE_PAD, Math.min(room - EDGE_PAD - size, v));
  return { left: keep(left, r.width, vw), top: keep(top, r.height, vh), centreV, centreH };
}

/**
 * Which edge of the screen the layout editor's bar takes so that it is never in the way. `bar`: its box where it is
 * now, on a screen `vh` tall (the other edge mirrors it). `must`: boxes it may not cover if either edge is clear of
 * them (the piece being dragged or selected, the pointer during a drag). Otherwise the edge where it covers fewer of
 * `others` (every shown piece); it stays where it is on a tie.
 */
export function barSide(now: "top" | "bottom", bar: Box, vh: number, must: Box[], others: Box[], near = 12): "top" | "bottom" {
  const other = now === "top" ? "bottom" : "top";
  const mirrored = { ...bar, top: vh - bar.top - bar.height };
  const hits = (zone: Box, b: Box) => b.left < zone.left + zone.width + near && b.left + b.width > zone.left - near && b.top < zone.top + zone.height + near && b.top + b.height > zone.top - near;
  const count = (zone: Box, boxes: Box[]) => boxes.filter((b) => hits(zone, b)).length;
  const here = count(bar, must);
  const there = count(mirrored, must);
  if (here !== there) return here > there ? other : now;
  return count(mirrored, others) < count(bar, others) ? other : now;
}

/**
 * How far (CSS px) to move a box so it stays on a `vw`×`vh` screen, `pad` px in from the edges: the HUD scale and the
 * element scales can grow an element past the edge it sits near. A box bigger than the screen keeps its top-left corner.
 */
export function keepOnScreen(r: { left: number; top: number; width: number; height: number }, vw: number, vh: number, pad = 0): { dx: number; dy: number } {
  const fit = (start: number, size: number, room: number) => {
    if (start + size > room - pad) return Math.max(pad - start, room - pad - (start + size));
    if (start < pad) return pad - start;
    return 0;
  };
  return { dx: Math.round(fit(r.left, r.width, vw)), dy: Math.round(fit(r.top, r.height, vh)) };
}

/**
 * CSS for an element's position (applied once per layout change, never per frame). `at`: where its anchor point goes
 * (hudPoints, for the HUD scale); default the stored place.
 */
export function placeStyle(p: HudPlace, at: HudPoint = { x: anchorX(p.a) + p.x, y: anchorY(p.a) + p.y }): { left: string; top: string; translate: string } {
  const ax = anchorX(p.a);
  const ay = anchorY(p.a);
  return {
    left: `${(at.x * 100).toFixed(3)}%`,
    top: `${(at.y * 100).toFixed(3)}%`,
    translate: `${-ax * 100}% ${-ay * 100}%`,
  };
}

// ---------------------------------------------------------------------------------------------
// Share string. Binary, then base64url: version byte, then per element (fixed order):
// [on<<7 | anchor] [x int16 (1e-4 units)] [y int16] [scale uint8 (/50)], then the keys block:
// [style] [opacity *100] [rows bitmask] [pressed rgb] [idle rgb].

export type KeysStyle = "classic" | "keycaps" | "minimal";
export const KEY_STYLES: KeysStyle[] = ["classic", "keycaps", "minimal"];

export interface KeysPrefs {
  style: KeysStyle;
  opacity: number;
  pressed: string;
  idle: string;
  rows: { wasd: boolean; actions: boolean; mouse: boolean };
}

export const DEFAULT_KEYS: KeysPrefs = {
  style: "keycaps",
  opacity: 1,
  pressed: "#ffffff",
  idle: "#9aa3b2",
  rows: { wasd: true, actions: true, mouse: true },
};

// Version byte: 1 = first 14, 2 = first 15, 3 = first 16, 4 = first 17 (through strafe trainer), 5 = first 18,
// 6 = first 21 (through longjump stats), 7 = first 22 (through the spectator list), 8 = first 23 (through Practice),
// 9 = first 25 (through Speed vs ghost), 10 = first 26 (through the voice list), 11 = first 27 (through the world
// record), 12 = first 28 (through the items count). Elements an older code doesn't carry keep the Classic placement; the items count
// goes beside the code's timer. The "bhl1." prefix names the format.
// TAS tools (0.1.2) stay out: they'd make every code longer for a panel one style has.
const VERSION = 12;
const SHARED = HUD_ELEMENTS.filter((e) => e.id !== "tas");
const ELEMENTS_IN: Record<number, number> = { 1: 14, 2: 15, 3: 16, 4: 17, 5: 18, 6: 21, 7: 22, 8: 23, 9: 25, 10: 26, 11: 27, [VERSION]: SHARED.length };
const PREFIX = "bhl1.";

function rgb(hex: string): number[] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0xffffff;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const hex = (r: number, g: number, b: number) => "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");

export function encodeLayout(layout: HudLayout, keys: KeysPrefs): string {
  const bytes: number[] = [VERSION];
  for (const { id } of SHARED) {
    const p = layout[id];
    bytes.push(((p.on ? 1 : 0) << 7) | (p.a & 15));
    for (const v of [p.x, p.y]) {
      const i = Math.max(-32768, Math.min(32767, Math.round(v * 10000))) & 0xffff;
      bytes.push(i >> 8, i & 255);
    }
    bytes.push(Math.max(1, Math.min(255, Math.round(p.s * 50))));
  }
  const rows = (keys.rows.wasd ? 1 : 0) | (keys.rows.actions ? 2 : 0) | (keys.rows.mouse ? 4 : 0);
  bytes.push(Math.max(0, KEY_STYLES.indexOf(keys.style)), Math.round(keys.opacity * 100), rows, ...rgb(keys.pressed), ...rgb(keys.idle));
  const b64 = btoa(String.fromCharCode(...bytes));
  return PREFIX + b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Parses a share string; null if it isn't one. */
export function decodeLayout(s: string): { layout: HudLayout; keys: KeysPrefs } | null {
  s = s.trim();
  if (!s.startsWith(PREFIX)) return null;
  let bytes: Uint8Array;
  try {
    const b64 = s.slice(PREFIX.length).replace(/-/g, "+").replace(/_/g, "/");
    bytes = Uint8Array.from(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
  const n = ELEMENTS_IN[bytes[0]] ?? 0;
  if (!n || bytes.length < 1 + n * 6) return null;
  const layout = cloneLayout(CLASSIC);
  let o = 1;
  const i16 = (hi: number, lo: number) => (((hi << 8) | lo) << 16) >> 16;
  for (const { id } of SHARED.slice(0, n)) {
    const head = bytes[o];
    const a = head & 15;
    if (a > 8) return null;
    layout[id] = {
      on: !!(head & 128),
      a,
      x: Math.max(-1, Math.min(1, i16(bytes[o + 1], bytes[o + 2]) / 10000)),
      y: Math.max(-1, Math.min(1, i16(bytes[o + 3], bytes[o + 4]) / 10000)),
      s: clampScale(bytes[o + 5] / 50),
    };
    o += 6;
  }
  if (n < SHARED.length) layout.items = itemsPlace(layout.timer);
  const keys: KeysPrefs = JSON.parse(JSON.stringify(DEFAULT_KEYS));
  if (bytes.length >= o + 9) {
    keys.style = KEY_STYLES[bytes[o]] ?? DEFAULT_KEYS.style;
    keys.opacity = Math.max(0.1, Math.min(1, bytes[o + 1] / 100));
    keys.rows = { wasd: !!(bytes[o + 2] & 1), actions: !!(bytes[o + 2] & 2), mouse: !!(bytes[o + 2] & 4) };
    keys.pressed = hex(bytes[o + 3], bytes[o + 4], bytes[o + 5]);
    keys.idle = hex(bytes[o + 6], bytes[o + 7], bytes[o + 8]);
  }
  return { layout, keys };
}
