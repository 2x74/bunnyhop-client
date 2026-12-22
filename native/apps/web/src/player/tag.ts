// Floating name tag: "● WR · name  0:12.345" with an optional live delta line (+0.231 behind / -0.120 ahead).
// A canvas sprite, redrawn only when its text changes; drawn on top (no depth test, so walls never cut it in half).
// Whether it shows at all is TagSight's call: by default only while its player / ghost is in line of sight (CS:S
// mp_playerid style: no names through walls), fading with distance. Settings -> Ghosts & players -> "Names through walls".

import * as THREE from "three";
import { palette } from "../palette";
import {
  equippedNameBadges, GIFTER_BOW, GIFTER_PATH, GIFTER_TIERS, isGifterColor, SPECIAL_BADGES,
  BOOSTER_GEM,
  BOOSTER_GIRDLE,
  BOOSTER_PINK,
  CREATOR_COLOR,
  nameEffectOf,
  nameColorHex,
  STAFF_COLOR,
  STAFF_INK,
  STAFF_SHIELD,
  STAFF_STROKES,
  SUPPORTER_LAYERS,
  TILE_MARKS,
  TILE_RECT,
  VERIFIED_BLUE,
  VERIFIED_CHECK,
  type CreatorKind,
  type PlayerMarks,
  type StaffBadge,
} from "../creators";
import { nameFontFamily, nameFontOf, nameStyleShown, type NameFontId, type NameStyle } from "../supporter-looks";
import "../ui/name-fonts.css";
import { fitScale } from "../ui/name-fit";
import { UI_FONT, uiFontLoaded, uiFontReady } from "../ui/fonts";

const W = 512;
const H = 112;
const FONT = `600 30px ${UI_FONT}`;
const MONO = '600 28px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
const LIVE_FONT = `800 18px ${UI_FONT}`;
const LIVE_RED = "#e8433f";

/**
 * A supporter's name font on the tag (supporter-looks.ts, ui/name-fonts.css): the canvas only draws a face that has
 * loaded, so the first ask starts the load and the tag draws in the default font until it lands; the tag's key carries "ready", so
 * the next set() after that redraws it once in the font. Same size-adjust as the page, so the pill fits the same.
 */
const fontReady = new Set<string>();
const fontAsked = new Set<string>();
/** v0.0.40: bold / italic too (only a cut the font has: nameStyleShown); the default font's own cuts need no load. */
function tagFont(id: NameFontId | null, style: NameStyle | null = null): string | null {
  if (!id && !style) return null;
  const cut = `${style?.includes("i") ? "italic " : ""}${style?.includes("b") ? 950 : 600}`;
  if (!id) return `${cut} 30px ${UI_FONT}`;
  const css = `${cut} 30px "${nameFontFamily(id)}", ${UI_FONT}`;
  const key = `${id}|${cut}`;
  if (fontReady.has(key)) return css;
  if (!fontAsked.has(key) && typeof document !== "undefined" && document.fonts) {
    fontAsked.add(key);
    document.fonts.load(`${cut} 30px "${nameFontFamily(id)}"`, "Aa").then(
      (faces) => void (faces.length && fontReady.add(key)),
      () => {},
    );
  }
  return null;
}

/**
 * The badges' paths, each parsed once (they are constants; a tag redraw used to build every one again). Made on first
 * use: Path2D doesn't exist where this module is only imported (tests, workers).
 */
const paths = new Map<string, Path2D>();
function path2d(d: string): Path2D {
  let p = paths.get(d);
  if (!p) paths.set(d, (p = new Path2D(d)));
  return p;
}

/** voice: the speaker that takes the colour dot's place while the player talks (ui/icons.ts audio, 26 px). */
function drawSpeaker(g: CanvasRenderingContext2D, cx: number, cy: number): void {
  g.save();
  g.translate(cx - 14, cy - 13);
  g.scale(1.3, 1.3);
  g.fillStyle = "#ffffff";
  g.fill(path2d("M3 7.5H6L10 4V16L6 12.5H3Z"));
  g.strokeStyle = "#ffffff";
  g.lineWidth = 1.8;
  g.stroke(path2d("M13 7.5A3.5 3.5 0 0 1 13 12.5M15.3 5A7 7 0 0 1 15.3 15"));
  g.restore();
}

/**
 * Where a name tag sits over a player: units above the feet, standing and crouched. The bunny stands 4 units taller
 * since v0.0.42 (its posture: player/bunny/posture.ts), so these went up with it from 76 / 58 (a ghost's sits a little higher: ghost.ts).
 */
export const TAG_STAND = 80, TAG_CROUCH = 62;

export class NameTag {
  readonly sprite: THREE.Sprite;
  private canvas = document.createElement("canvas");
  private g: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private key = "";
  private reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

  constructor(private color: string) {
    this.canvas.width = W;
    this.canvas.height = H;
    this.g = this.canvas.getContext("2d")!;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.minFilter = THREE.LinearFilter;
    this.tex.generateMipmaps = false;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, depthTest: false, depthWrite: false, transparent: true }));
    this.sprite.center.set(0.5, 0);
    this.sprite.renderOrder = 40;
  }

  /**
   * Redraws if anything changed. delta: seconds (negative = you are ahead of this ghost) or null. marks: the room's
   * staff shield / Verified check / creator icon / Server Booster gem / Supporter badge (other players only), drawn
   * right after the name; a supporter's name look for the name. The tags are canvas textures redrawn only when they
   * change, so the look is drawn still: the colour; glow as a soft glow; gradient as the gradient; shine as the plain
   * colour (it needs motion). live: streaming right now (src/live.ts): a small red LIVE after the marks.
   */
  set(name: string, time: string, delta: string | null, ahead: boolean, marks?: PlayerMarks | null, live = false, talking = false): void {
    const equipped = marks ? equippedNameBadges(marks) : [];
    const motion = marks?.gifterAnimated !== false && !this.reducedMotion.matches;
    const clock = motion && equipped.some(id => id === "gifter-prism" || id === "gifter-gold" || SPECIAL_BADGES[id]?.gold) ? Math.floor(performance.now() / 66) : 0;
    // Special badges draw from their SVG as an image: redraw once each has loaded.
    const loading = equipped.filter((id) => SPECIAL_BADGES[id] && !specialImage(id)).join(",");
    const nameFont = tagFont(nameFontOf(marks?.nameFont), nameStyleShown(nameFontOf(marks?.nameFont), marks?.nameStyle));
    // Onest itself may still be on its way: the tag draws in the fallback and once more when it lands.
    if (!uiFontReady()) void uiFontLoaded();
    const key = `${uiFontReady() ? 1 : 0}|${nameFont ?? ""}|${clock}|${loading}|${equipped.join(",")}|${marks?.gifterColors?.join(",") ?? ""}|${marks?.gifterAnimated ?? ""}|${name}|${time}|${delta}|${ahead}|${marks?.staff ?? ""}${marks?.verified ? 1 : 0}${marks?.creator ?? ""}${marks?.booster ? 1 : 0}${marks?.supporter ? 1 : 0}|${marks?.nameColor ?? ""}|${marks?.nameEffect ?? ""}|${marks?.nameColor2 ?? ""}|${marks?.nameStyle ?? ""}|${live ? 1 : 0}|${talking ? 1 : 0}`;
    if (key === this.key) return;
    this.key = key;
    const g = this.g;
    g.clearRect(0, 0, W, H);
    // Never wider than in the default font (ui/name-fit.ts): measured here in this canvas, the face drawn smaller when
    // it would be (a monospace "iiii", a marker "llll").
    let faceFont = nameFont;
    if (faceFont) {
      g.font = FONT;
      const wDefault = g.measureText(name).width;
      g.font = faceFont;
      const k = fitScale(wDefault, g.measureText(name).width, 0, 0);
      if (k < 1) faceFont = faceFont.replace("30px", `${Math.floor(30 * k * 100) / 100}px`);
    }
    g.font = faceFont ?? FONT;
    const nameW = Math.min(g.measureText(name).width, W - 120);
    g.font = LIVE_FONT;
    const liveW = live ? g.measureText("LIVE").width + 14 + 6 : 0;
    const marksW = equipped.length * (MARK + 6) + liveW;
    g.font = MONO;
    const timeW = g.measureText(time).width;
    const pillW = Math.min(W - 4, 30 + nameW + marksW + 18 + timeW + 22);
    const x0 = (W - pillW) / 2;
    g.fillStyle = "rgba(11, 13, 18, 0.62)";
    roundRect(g, x0, 2, pillW, 50, 25);
    g.fill();
    if (talking) drawSpeaker(g, x0 + 24, 27);
    else {
      g.fillStyle = this.color;
      g.beginPath();
      g.arc(x0 + 24, 27, 8, 0, Math.PI * 2);
      g.fill();
    }
    g.textBaseline = "middle";
    g.font = faceFont ?? FONT;
    const fx = nameEffectOf(marks?.nameEffect);
    const base = nameColorHex(marks?.nameColor) ?? "#eef1f6";
    g.fillStyle = base;
    if (fx === "paint") {
      // The gradient across the name, to the second colour (or a paler shade of the first) and back.
      const c2 = nameColorHex(marks?.nameColor2) ?? mixHex(base, "#ffffff", 0.55);
      const grad = g.createLinearGradient(x0 + 40, 0, x0 + 40 + nameW, 0);
      grad.addColorStop(0, base);
      grad.addColorStop(0.5, c2);
      grad.addColorStop(1, base);
      g.fillStyle = grad;
    } else if (fx === "glow") {
      g.shadowColor = base;
      g.shadowBlur = 14;
    } else if (fx === "outline") {
      // v0.0.40: the rim in the second colour (or a paler shade of the first), under the fill.
      g.strokeStyle = nameColorHex(marks?.nameColor2) ?? mixHex(base, "#ffffff", 0.55);
      g.lineWidth = 3;
      g.lineJoin = "round";
      g.strokeText(name, x0 + 40, 28, W - 120);
    }
    g.fillText(name, x0 + 40, 28, W - 120);
    g.shadowBlur = 0;
    g.shadowColor = "transparent";
    let mx = x0 + 40 + nameW + 6;
    for (const id of equipped) {
      if (id === "staff") drawStaff(g, marks!.staff!, mx, 27 - MARK / 2);
      else if (id === "verified") drawVerified(g, mx, 27 - MARK / 2);
      else if (id === "creator") drawCreator(g, marks!.creator!, mx, 27 - MARK / 2);
      else if (id === "booster") drawBooster(g, mx, 27 - MARK / 2);
      else if (id === "supporter") drawSupporter(g, mx, 27 - MARK / 2);
      else {
        const img = SPECIAL_BADGES[id] ? specialImage(id) : null;
        if (img) drawSpecial(g, img, !!SPECIAL_BADGES[id].gold && motion, mx, 27 - MARK / 2);
        const tier = img ? undefined : GIFTER_TIERS.find((t) => t.id === id);
        if (tier) {
          g.save();
          g.translate(mx, 27 - MARK / 2);
          g.scale(MARK / 24, MARK / 24);
          const colors =
            tier.goal === 100
              ? marks?.gifterColors?.filter(isGifterColor)?.length
                ? marks.gifterColors.filter(isGifterColor)
                : ["#b98cff", "#7fcfff", "#ffb9db"]
              : undefined;
          g.fillStyle = colors?.[0] ?? tier.color;
          // Prism: its colours flow left to right through the gift (one pass every 4 s), as ui/marks.css.
          if (motion && tier.goal === 100 && (colors?.length ?? 0) > 1) {
            const P = 30;
            const x0 = -P + P * ((performance.now() / 4000) % 1);
            const grad = g.createLinearGradient(x0, 0, x0 + 2 * P, 0);
            const loop = [...colors!, ...colors!, colors![0]];
            loop.forEach((c, i) => grad.addColorStop(i / (loop.length - 1), c));
            g.fillStyle = grad;
          }
          g.strokeStyle = "#000";
          g.lineWidth = 0.7;
          g.lineJoin = "round";
          const bow = path2d(GIFTER_BOW);
          g.fill(bow, "evenodd");
          g.stroke(bow);
          const path = path2d(GIFTER_PATH);
          g.fill(path);
          g.stroke(path);
          // Gold: a glint sweeps across in the first third of every 3.2 s.
          const glint = (performance.now() % 3200) / 3200 / 0.35;
          if (motion && tier.goal === 25 && glint < 1) {
            const x = -16 + glint * 56;
            const shine = g.createLinearGradient(x - 8, -4, x + 8, 4);
            shine.addColorStop(0, "rgba(255,248,214,0)");
            shine.addColorStop(0.5, "rgba(255,248,214,0.95)");
            shine.addColorStop(1, "rgba(255,248,214,0)");
            for (const [shape, rule] of [[bow, "evenodd"], [path, "nonzero"]] as const) {
              g.save();
              g.clip(shape, rule);
              g.fillStyle = shine;
              g.fillRect(0, 0, 24, 24);
              g.restore();
            }
          }
          g.restore();
        }
      }
      mx += MARK + 6;
    }
    if (live) {
      // As the page's .nm-live (ui/marks.css): white on the live red, small, after the marks.
      g.font = LIVE_FONT;
      roundRect(g, mx, 27 - 12, liveW - 6, 24, 5);
      g.fillStyle = LIVE_RED;
      g.fill();
      g.fillStyle = "#ffffff";
      g.fillText("LIVE", mx + 7, 28);
    }
    g.font = MONO;
    g.fillStyle = "#a3abba";
    g.fillText(time, x0 + 40 + nameW + marksW + 18, 28);
    if (delta) {
      g.font = MONO;
      const dw = g.measureText(delta).width + 28;
      g.fillStyle = "rgba(11, 13, 18, 0.62)";
      roundRect(g, (W - dw) / 2, 60, dw, 44, 22);
      g.fill();
      g.fillStyle = ahead ? palette().gain : palette().loss;
      g.textAlign = "center";
      g.fillText(delta, W / 2, 83);
      g.textAlign = "left";
    }
    this.tex.needsUpdate = true;
  }

  /** Places the tag (bottom-centre at `pos`) at a roughly constant on-screen size. */
  place(pos: THREE.Vector3, camera: THREE.Vector3, opacity: number): void {
    this.sprite.position.copy(pos);
    const d = pos.distanceTo(camera);
    const s = 0.09 * Math.max(1, d / 260);
    this.sprite.scale.set(W * s, H * s, 1);
    (this.sprite.material as THREE.SpriteMaterial).opacity = opacity;
    this.sprite.visible = opacity > 0.01;
  }

  dispose(): void {
    this.sprite.removeFromParent();
    this.tex.dispose();
    (this.sprite.material as THREE.Material).dispose();
  }
}

/** Mark size on the tag canvas (px), drawn from the same 24-unit geometry as the UI's SVG (creators.ts). */
const MARK = 26;

function drawVerified(g: CanvasRenderingContext2D, x: number, y: number): void {
  g.save();
  g.translate(x, y);
  g.scale(MARK / 24, MARK / 24);
  g.fillStyle = VERIFIED_BLUE;
  g.beginPath();
  g.arc(12, 12, 11, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = "#fff";
  g.lineWidth = 2.6;
  g.lineCap = "round";
  g.lineJoin = "round";
  g.stroke(path2d(VERIFIED_CHECK));
  g.restore();
}

/** The staff shield (creators.ts STAFF_SVG): the role's colour, dark chevrons / the crown. */
function drawStaff(g: CanvasRenderingContext2D, b: StaffBadge, x: number, y: number): void {
  g.save();
  g.translate(x, y);
  g.scale(MARK / 24, MARK / 24);
  g.fillStyle = STAFF_COLOR[b];
  g.fill(path2d(STAFF_SHIELD));
  g.strokeStyle = STAFF_INK;
  g.lineCap = "round";
  g.lineJoin = "round";
  for (const s of STAFF_STROKES[b]) {
    g.lineWidth = s.width;
    g.stroke(path2d(s.d));
  }
  g.restore();
}

/** "#rrggbb" a + (b - a) * t. */
function mixHex(a: string, b: string, t: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("")}`;
}

/** The Supporter badge (creators.ts SUPPORTER_LAYERS, the shown SUPPORTER_BADGE): its layers back to front. */
function drawSupporter(g: CanvasRenderingContext2D, x: number, y: number): void {
  g.save();
  g.translate(x, y);
  g.scale(MARK / 24, MARK / 24);
  g.lineJoin = "round";
  g.lineCap = "round";
  for (const l of SUPPORTER_LAYERS) {
    const path = path2d(l.d);
    if (l.fill) {
      g.fillStyle = l.fill;
      g.fill(path);
    }
    if (l.stroke) {
      g.strokeStyle = l.stroke;
      g.lineWidth = l.width ?? 1;
      g.stroke(path);
    }
  }
  g.restore();
}

/** The Server Booster gem (creators.ts BOOSTER_SVG): pink disc, white gem, girdle line. */
function drawBooster(g: CanvasRenderingContext2D, x: number, y: number): void {
  g.save();
  g.translate(x, y);
  g.scale(MARK / 24, MARK / 24);
  g.fillStyle = BOOSTER_PINK;
  g.beginPath();
  g.arc(12, 12, 11, 0, Math.PI * 2);
  g.fill();
  const gem = path2d(BOOSTER_GEM);
  g.fillStyle = "#fff";
  g.strokeStyle = "#fff";
  g.lineWidth = 0.6;
  g.lineJoin = "round";
  g.fill(gem);
  g.stroke(gem);
  g.strokeStyle = BOOSTER_PINK;
  g.lineWidth = 1.5;
  g.stroke(path2d(BOOSTER_GIRDLE));
  g.restore();
}

function drawCreator(g: CanvasRenderingContext2D, kind: CreatorKind, x: number, y: number): void {
  g.save();
  g.translate(x, y);
  g.scale(MARK / 24, MARK / 24);
  g.fillStyle = CREATOR_COLOR[kind];
  if (kind === "tiktok" || kind === "x") {
    // Tile marks (creators.ts TILE_MARKS): the same primitives as their SVG.
    const m = TILE_MARKS[kind];
    roundRect(g, TILE_RECT.x, TILE_RECT.y, TILE_RECT.size, TILE_RECT.size, TILE_RECT.r);
    g.fillStyle = m.tile;
    g.fill();
    g.strokeStyle = m.edge;
    g.lineWidth = 1;
    g.stroke();
    g.lineCap = "round";
    g.lineJoin = "round";
    for (const st of m.strokes) {
      g.save();
      g.translate(st.dx ?? 0, st.dy ?? 0);
      g.strokeStyle = st.color;
      g.lineWidth = st.width;
      g.stroke(path2d(st.d));
      g.restore();
    }
  } else if (kind === "youtube") {
    roundRect(g, 1.5, 4.8, 21, 14.4, 4.4);
    g.fill();
    g.fillStyle = "#fff";
    g.fill(path2d("M10 8.7v6.6l5.6-3.3z"));
  } else {
    g.fill(path2d("M5 2.5 3 6.6v13h4.6V22h2.6l2.4-2.4h3.8L21 15V2.5z"));
    g.fillStyle = "#fff";
    g.fill(path2d("M10.6 7h2v5.6h-2zM15.2 7h2v5.6h-2z"));
  }
  g.restore();
}

/**
 * Line of sight in Source units: the clear fraction 0..1 of the segment from -> to through the world (core traceRay
 * with radius 0: world, props, solid brush entities; players and ghosts never block).
 */
export type SightTrace = (from: ArrayLike<number>, to: ArrayLike<number>) => number;

/** Seconds between line-of-sight checks per tag (staggered, so 20 players cost ~2-4 traces per frame). */
const SIGHT_INTERVAL = 0.1;
const FADE_IN = 8; // per second
const FADE_OUT = 5;

/**
 * Tag visibility: occlusion by world geometry (throttled ray casts from the camera to the head, then the chest) with a
 * short fade so tags don't flicker at corners, times a distance fade. `place()` takes the result as its opacity factor.
 */
export class TagSight {
  private a = -1;
  private seen = true;
  private wait = Math.random() * SIGHT_INTERVAL;
  private from = [0, 0, 0];
  private to = [0, 0, 0];

  constructor(
    /** Full opacity up to `near` units from the camera, gone at `far`. */
    private near: number,
    private far: number,
  ) {}

  /**
   * 0..1 for a tag whose bottom-centre sits at `tag` (three.js space, just above the head), seen from `camera`.
   * trace null or throughWalls: no occlusion (distance fade only).
   */
  update(dt: number, camera: THREE.Vector3, tag: THREE.Vector3, trace: SightTrace | null, throughWalls: boolean): number {
    let target = 1;
    if (trace && !throughWalls) {
      this.wait -= dt;
      if (this.wait <= 0 || this.a < 0) {
        this.wait = SIGHT_INTERVAL;
        // three (x, y, z) -> Source (x, -z, y)
        this.from[0] = camera.x, this.from[1] = -camera.z, this.from[2] = camera.y;
        this.seen = this.clear(trace, tag, 14) || this.clear(trace, tag, 42);
      }
      target = this.seen ? 1 : 0;
    }
    if (this.a < 0) this.a = target;
    else if (target > this.a) this.a = Math.min(target, this.a + dt * FADE_IN);
    else this.a = Math.max(target, this.a - dt * FADE_OUT);
    const d = camera.distanceTo(tag);
    const dist = d <= this.near ? 1 : d >= this.far ? 0 : 1 - (d - this.near) / (this.far - this.near);
    return this.a * dist;
  }

  /** The point `below` units under the tag is visible (hits within a few units of it count: heads touch ceilings). */
  private clear(trace: SightTrace, tag: THREE.Vector3, below: number): boolean {
    const to = this.to;
    to[0] = tag.x, to[1] = -tag.z, to[2] = tag.y - below;
    const len = Math.hypot(to[0] - this.from[0], to[1] - this.from[1], to[2] - this.from[2]);
    return (1 - trace(this.from, to)) * len < 10;
  }

  /** Forget the last check (teleports, camera cuts): the next update re-checks and snaps. */
  reset(): void {
    this.a = -1;
  }
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// ---------------------------------------------------------------------------------------------
// Special badges (creators.ts SPECIAL_BADGES): their SVG drawn as an image (gradients and all, as in the UI), with Gold
// Gifter's glint over the gold ones, painted only where the icon is (source-atop on a scratch canvas).

const specialImages = new Map<string, HTMLImageElement>();
function specialImage(id: string): HTMLImageElement | null {
  let img = specialImages.get(id);
  if (!img) {
    img = new Image();
    img.src = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24">${SPECIAL_BADGES[id].svg}</svg>`)}`;
    specialImages.set(id, img);
  }
  return img.complete && img.naturalWidth ? img : null;
}

let scratch: CanvasRenderingContext2D | null = null;
function drawSpecial(g: CanvasRenderingContext2D, img: HTMLImageElement, shine: boolean, x: number, y: number): void {
  const glint = (performance.now() % 3200) / 3200 / 0.35;
  if (!shine || glint >= 1) return void g.drawImage(img, x, y, MARK, MARK);
  scratch ??= Object.assign(document.createElement("canvas"), { width: 96, height: 96 }).getContext("2d")!;
  const c = scratch;
  c.globalCompositeOperation = "source-over";
  c.clearRect(0, 0, 96, 96);
  c.drawImage(img, 0, 0, 96, 96);
  c.globalCompositeOperation = "source-atop";
  const sx = -64 + glint * 224;
  const band = c.createLinearGradient(sx - 32, -16, sx + 32, 16);
  band.addColorStop(0, "rgba(255,248,214,0)");
  band.addColorStop(0.5, "rgba(255,248,214,0.95)");
  band.addColorStop(1, "rgba(255,248,214,0)");
  c.fillStyle = band;
  c.fillRect(0, 0, 96, 96);
  g.drawImage(c.canvas, x, y, MARK, MARK);
}
