// Settings screen (v0.0.4 redesign, after Aimperion's settings page): one scrolling page of sections (Mouse & view,
// Keys, Crosshair, HUD, Trainer & stats, Practice, Ghosts & players, Graphics, Viewmodel, Audio, Account + any
// registered through settings-registry.ts), a rail on the left with a glyph per section that tracks where you are and
// jumps between them, and a search box across the top that filters every row in place (settings-search.ts: aliases,
// typos, AND semantics, ranking).
//
// Each section: a header (glyph, title, one-line description, "Reset" with a confirm click), then its groups, in two
// columns where the screen is wide enough and one below that. Each row reads  label · hint  |  control · ⓘ  (controls.ts).
// Most-used rows first; rarely used ones go behind the section's "Advanced" line (closed by default, opened by the search
// while it holds a match). HUD opens with "Show on screen" (ui/quick-toggles.ts): the keys overlay's switch and the other
// pieces players switch most, the same switches as the pause menu's On screen tab. A few of them (name tags, ghosts,
// viewmodel) are shortcuts to rows in other sections: they stay in step with those rows and the search skips them.
// Toolbar: the Profile menu (settings-profile-menu.ts: saved setups to switch between), Export / Import
// (settings-transfer.ts: a code to paste or a .json file) and Reset all (with a confirm card).
// Every change is written to the pref store immediately and applied live by its subscribers (main.ts, hud.ts).
//
// Keys: / or Ctrl+F search (Esc clears it, ↓ / Enter go to the best match), Q / E previous / next section, ↑ / ↓ move
// in the rail (the page follows) or between rows, → from the rail into its section, ←/→ adjust the focused control,
// Esc (outside the search box) goes back.
//
// THE JUMP IS INSTANT. Clicking a rail item cuts to its section (with a small arrival fade on the header when motion is
// allowed) rather than scrolling through everything in between: a 3000px smooth scroll is a journey, the destination is
// the message. Scrolling by hand moves the rail marker; the last section can always reach the top (a measured tail of
// padding), so its rail item never lies about where you are.
//
// OPENING BUILDS ONE SECTION, the one you land on; the others follow one per idle moment (they are some 4,000 elements
// together: a 0.4 s freeze on a slow laptop when built in the click). A jump builds its section there and then, a search
// builds all of them first, so neither can miss a row that isn't there yet.

import { autoScale } from "../graphics/auto-scale";
import { fpsSelect } from "./fps-select";
import { FPS_MAX_RANGE, FPS_MENU_RANGE } from "../console/cvars";
import { cinematicSettings } from "../graphics/cinematic-preset";
import { composerPreset } from "../graphics/presets";
import { dropHybridStatusNode, hybridStatusNode } from "../graphics/hybrid-status";
import { importSkyFile, skyFileKind, skyGroup } from "../sky-packs/settings";
import { CHAT_SECS, DEFAULT_PREFS, gameView, horizontalFovAt, HDR_MSAA_LEVELS, MAX_PIXEL_RATIOS, keyLabel, prefs, ACTIONS, assignBindSlot, bindIsDefault, resetBind, type Action, type CrosshairStyle, applyGraphicsPreset, graphicsDefault, graphicsPreset, type AspectFit, type AspectRatio, type GraphicsPreset, type LoadoutPreviews, type MenuBackground, type PlaceReadout, type PrecipitationLevel, type Prefs } from "./settings";
import { arrowNav, h } from "./dom";
import * as ui from "./controls";
import { actions, group, range, rowDesc, rowChanged, segmented, select, toggle, check, color, markChanged, row, button, sweepLive, syncSwitches, valued, whileShown, type RowValue } from "./controls";
import { loadRuns } from "../bench/store";
import { pushToTalkRow } from "../voice/settings";
import { practiceSection } from "./settings-practice";
import { statsSection } from "./settings-stats";
import { RESETS } from "./settings-resets";
import { onSettingsSections, registeredSections, type SettingsContent } from "./settings-registry";
import { didYouMean, indexEntry, matchRanges, searchSettings, tokenize, type IndexedEntry } from "./settings-search";
import { confirmDialog, openSettingsTransfer } from "./settings-transfer";
import { profileMenu } from "./settings-profile-menu";
import { icon, sectionIcon } from "./icons";
import { renderCrosshair } from "../hud";
import { EDITOR_CLOSED, hudEditorAvailable, openHudEditor } from "../hud/editor";
import { mouseFromPrefs } from "../mouse-settings";
import { isOpenStyle, styleLabel } from "../styles";
import { STRAFER_MODES, STRAFER_NAMES, type StraferMode } from "../tas/modes";
import { selectedStyle } from "./style-picker";
import { api } from "../api";
import { uiSound } from "../audio/ui";
import { KeysOverlay, PREVIEW_BITS } from "../hud/keys";
import { clampScale, decodeLayout, presetLayout, encodeLayout, HUD_ELEMENTS, HUD_SCALE, PRESETS, sameLayout, type HudElId, type KeysStyle } from "../hud/layout";
import { hideUiKeeps, hideUiSwitch, hudMiniature } from "./quick-toggles";
import { mapLooksSettingsRow } from "./map-look-rows";
import { menuMapsText } from "../menu-maps";
import { requestRace } from "../player/race";
import { guardSideMouseButtons, mouseCode } from "../binds";
import { ANGLE_SPEED_KEY_RANGE, YAW_SPEED_RANGE } from "../turn-binds";
import { clampSens, cmPer360, convertSens, cssEquivalent, fmtTurn, gameById, GAMES, M_YAW_RANGE, roundSens, sensProblem } from "../sens-convert";
import type { RowOpts } from "./controls";
import { openConsole } from "../console/view";
import { openConfigImport } from "../console/import-dialog";
import { bindCommand, importConfig, isChatCommand, uncommand } from "../console/exec";
import { crosshairFromCode, crosshairLines, hasCrosshairLines } from "../crosshair-code";
import { chatMessageOf, sayCommand } from "../console/bind-store";
import "./settings.css";
import { nativeClient, openClientSettings } from "../client-bridge";
import { lockPathText } from "../lock-path";
import { openInputCheck } from "../input-check/screen";
import { TIMED_PRESSES } from "../timed-input";
import { GHOST_CSS, type GhostKind } from "../player/colors";
import type { GhostRouteMode, GhostRouteSource } from "../ghost-route-data";
import type { AutoRestartAction, AutoRestartWhen } from "../auto-restart";
import { COLOR_BLIND_MODES, type ColorBlindMode } from "../palette";

interface Ctx {
  /** Re-render this section (after changes that affect other rows). */
  refresh: () => void;
  openControls?: () => void;
}

interface Section {
  id: string;
  label: string;
  blurb: string;
  order: number;
  icon?: string;
  render: (ctx: Ctx) => SettingsContent;
  reset?: () => void;
}

const P = () => prefs.get();
const up = (fn: (p: Prefs) => void) => prefs.update(fn);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------------------------------------------------------------------------------------------
// Mouse & view

/**
 * A typed number row (m_yaw, m_pitch: values a slider can't place). `check` returns why a value can't be used: the box
 * goes back to the current value and says so for a few seconds.
 */
function numberRow(label: string, get: () => number, set: (v: number) => void, o: RowOpts & { range: readonly [number, number]; check?: (v: number) => string | null }): HTMLElement {
  const id = ui.uniqueId("n");
  const num = h("input.num-input", { type: "number", id, min: String(o.range[0]), max: String(o.range[1]), step: "any", inputmode: "decimal", "aria-label": `${label} value` });
  const err = h("small.set-num-err", { role: "status" });
  let timer = 0;
  const show = () => (num.value = String(get()));
  num.addEventListener("change", () => {
    const v = Number(num.value);
    const why = num.value.trim() === "" || !Number.isFinite(v) ? "Type a number." : v < o.range[0] || v > o.range[1] ? `From ${o.range[0]} to ${o.range[1]}.` : o.check?.(v) ?? null;
    clearTimeout(timer);
    err.textContent = why ?? "";
    if (why) timer = window.setTimeout(() => (err.textContent = ""), 4000);
    else set(v);
    show();
  });
  num.addEventListener("keydown", (e) => (e as KeyboardEvent).key === "Enter" && (num.blur(), e.preventDefault()));
  show();
  whileShown(num, () => document.activeElement !== num && show());
  return valued(row(label, h("div.set-num", null, err, num), o, id), get, set, show, String, o.own);
}

/** Settings → Mouse & view's converter: what you play elsewhere and at what sensitivity (kept while the page is open). */
const convertState = { game: "valorant", theirs: 0.35 };

/**
 * From another game (sens-convert.ts): pick the game and type its sensitivity; the readout gives ours at your m_yaw,
 * with cm and inches per 360° at your DPI. One button applies it; the other keeps that game's number and sets m_yaw to
 * its yaw instead (the same turn either way).
 */
function convertGroup(paintStats: () => void): HTMLElement {
  const game = () => gameById(convertState.game) ?? GAMES[0];
  const theirs = h("input.num-input", { type: "number", min: "0.0001", max: "1000", step: "any", inputmode: "decimal", value: String(convertState.theirs), "aria-label": "Sensitivity in that game" });
  const unit = h("span.unit", { "aria-hidden": "true" });
  const out = h("p.set-convert-out", { "aria-live": "polite" });
  const note = h("small.dim.set-convert-note");
  const use = button("Use it", () => apply(false), { primary: true });
  const pair = button("", () => apply(true));
  const result = () => {
    const s = convertState.theirs;
    if (!(s > 0)) return null;
    const g = game();
    return { g, ours: roundSens(convertSens(s, g.yaw, P().mYaw)) };
  };
  const paint = () => {
    const r = result();
    unit.textContent = game().unit ?? "";
    note.textContent = game().note ?? "";
    if (!r) {
      out.textContent = "Type your sensitivity in that game.";
      use.disabled = pair.disabled = true;
      return;
    }
    const p = P();
    const problem = sensProblem(r.ours, p.mYaw);
    const cm = cmPer360(r.ours, p.mYaw, p.dpi);
    out.replaceChildren(
      problem ? problem : h("span", null, "Here that's ", h("b", null, String(r.ours)), ` at m_yaw ${p.mYaw}: ${fmtTurn(cm, "cm")} (${fmtTurn(cm / 2.54, "in")}) per 360° at ${p.dpi} DPI.`),
    );
    use.disabled = !!problem || r.ours === p.sensitivity;
    use.textContent = `Use ${r.ours}`;
    const pairProblem = sensProblem(convertState.theirs, r.g.yaw);
    pair.textContent = `Keep ${convertState.theirs}, set m_yaw ${r.g.yaw}`;
    pair.disabled = !!pairProblem || (p.mYaw === r.g.yaw && p.sensitivity === convertState.theirs);
    pair.title = pairProblem ?? `Sensitivity ${convertState.theirs} with m_yaw ${r.g.yaw}, the way ${r.g.label} counts it.`;
  };
  const apply = (keepTheirs: boolean) => {
    const r = result();
    if (!r) return;
    up((p) => {
      if (keepTheirs) {
        p.mYaw = r.g.yaw;
        p.sensitivity = convertState.theirs;
      } else p.sensitivity = r.ours;
    });
    paintStats();
    paint();
    uiSound("ui_click", 1, 0.7);
  };
  theirs.addEventListener("input", () => ((convertState.theirs = Number(theirs.value)), paint()));
  theirs.addEventListener("keydown", (e) => (e as KeyboardEvent).key === "Enter" && !use.disabled && apply(false));
  const pick = select("Game", () => convertState.game, (v) => ((convertState.game = v), paint()), GAMES.map((g) => [g.id, g.label] as [string, string]), {
    desc: "Converts by each game's degrees per count, so a turn takes the same mouse distance.",
    keywords: "convert converter sensitivity valorant overwatch apex fortnite cs2 csgo quake tf2 momentum other game",
  });
  whileShown(out, paint);
  return group(
    "From another game",
    pick,
    row("Sensitivity there", h("span.num-wrap", null, theirs, unit), { desc: "Your sensitivity in that game, as its settings show it.", keywords: "convert converter other game sensitivity" }),
    h("div.set-convert", null, out, note, h("div.btn-row", null, use, pair)),
  );
}

function mouseSection(): SettingsContent {
  const style = selectedStyle();
  const cm = h("b");
  const inch = h("small.dim");
  const edpi = h("b");
  const hfov = h("b");
  const hsub = h("small");
  const paint = () => {
    const p = P();
    const c = cmPer360(p.sensitivity, p.mYaw, p.dpi);
    cm.textContent = c.toFixed(1);
    inch.textContent = fmtTurn(c / 2.54, "in");
    // eDPI in CS:S units (sensitivity × DPI at m_yaw 0.022), so it compares with other players' whatever their m_yaw.
    edpi.textContent = String(Math.round(cssEquivalent(p.sensitivity, p.mYaw) * p.dpi));
    hfov.textContent = `${horizontalFovAt(p.fov, innerWidth / innerHeight).toFixed(1)}°`;
    hsub.textContent = `at ${innerWidth}×${innerHeight}`;
  };
  paint();
  const stat = (value: HTMLElement, label: string, sub?: HTMLElement | string) => h("div.set-stat", null, value, h("small", null, label), sub ? (typeof sub === "string" ? h("small.dim", null, sub) : sub) : null);
  return {
    columns: [
      [
        group(
          "Mouse",
          range("Sensitivity", () => P().sensitivity, (v) => (up((p) => (p.sensitivity = clampSens(Math.round(v * 1000) / 1000, p.mYaw))), paint()), {
            min: 0.1, max: 10, step: 0.01, inputRange: [0.01, 100],
            hint: "As in your CS:S config",
            desc: "Degrees per count = sensitivity × m_yaw, as in CS:S. Type values beyond the slider in the box (up to 100).",
            keywords: "sens aim mouse speed",
          }),
          toggle("Own sensitivity for this style", () => P().styleSens[style] > 0, (v) => up((p) => (p.styleSens[style] = v ? p.sensitivity : 0)), {
            hint: `Your style now: ${styleLabel(style)}`,
            desc: "A sensitivity only for the style you're playing. It comes on when you switch to the style and goes back when you leave it. Off: the style uses Sensitivity.",
            keywords: "sens per style w-only wonly hsw half-sideways sideways scroll different separate",
          }),
          range("Style sensitivity", () => P().styleSens[style] || P().sensitivity, (v) => up((p) => (p.styleSens[style] = clampSens(Math.round(v * 1000) / 1000, p.mYaw))), {
            min: 0.1, max: 10, step: 0.01, inputRange: [0.01, 100],
            when: () => P().styleSens[style] > 0, needs: "Own sensitivity for this style",
            own: false,
            hint: `Only in ${styleLabel(style)}`,
            desc: "Same CS:S units as Sensitivity.",
            keywords: "sens per style w-only hsw sideways",
          }),
          range("Mouse DPI", () => P().dpi, (v) => (up((p) => (p.dpi = Math.round(v), p.dpiConfirmed = true)), paint()), { min: 100, max: 6400, step: 50, inputRange: [50, 32000], desc: "Your mouse's DPI (CPI). The browser can't detect it. Used for the eDPI and cm/360 readouts.", keywords: "cpi edpi" }),
          api.available()
            ? toggle("Show DPI on profile", () => mouseFromPrefs(P()).dpi !== null, (v) => up((p) => (v ? ((p.dpiHidden = false), (p.dpiConfirmed = true)) : (p.dpiHidden = true))), {
                desc: `Your profile always shows your sensitivity. Off: it shows ${DEFAULT_PREFS.dpi} DPI, the default, instead of yours.`,
                keywords: "profile dpi sensitivity edpi mouse public share hide",
                own: false,
              })
            : null,
          toggle("Invert mouse Y", () => P().invertY, (v) => up((p) => (p.invertY = v)), { desc: "Moving the mouse up looks down.", keywords: "pitch invert flip" }),
          toggle("Raw input", () => P().rawInput, (v) => up((p) => (p.rawInput = v)), { desc: "Pointer lock with unadjusted movement (Chromium browsers): the OS pointer speed and acceleration don't touch your aim. Applies the next time you click into the game.", keywords: "acceleration accel unadjusted", readout: lockPathText() ? h("small.set-readout", null, lockPathText()) : undefined }),
          ui.actions("Input check", [button("Start", () => void openInputCheck())], {
            desc: "Half a minute of moving the mouse, tapping keys and scrolling, then what it found: your mouse's report rate, raw input, late or thrown-away input, the scroll wheel and frame pacing, with what to change. Copy the report into a bug report.",
            keywords: "mouse feels off test check diagnose diagnostics polling hz rate raw acceleration lag delay late input wheel scroll latency report",
          }),
        ),
      ],
      [
        group(
          "View",
          range("Field of view", () => P().fov, (v) => (up((p) => (p.fov = v)), paint()), { min: 75, max: 120, step: 1, unit: "°", peek: true, hint: "Horizontal at 4:3, like CS:S", desc: "fov_desired (CS:S default 90). Wider screens see more at the sides (Hor+), like CS:S.", keywords: "fov fov_desired zoom" }),
          h("div.set-stats", null, stat(cm, "cm / 360°", inch), stat(edpi, "eDPI"), stat(hfov, "horizontal FOV", hsub)),
        ),
        convertGroup(paint),
      ],
    ],
    advanced: [
      group(
        "Mouse input",
        numberRow("m_yaw", () => P().mYaw, (v) => (up((p) => (p.mYaw = v)), paint()), {
          range: M_YAW_RANGE,
          check: (v) => sensProblem(P().sensitivity, v),
          desc: "Degrees per count at sensitivity 1. CS:S and CS2 use 0.022. Set another game's yaw to keep its sensitivity number.",
          keywords: "m_yaw yaw myaw mouse yaw factor degrees per count valorant 0.07 overwatch 0.0066",
        }),
        numberRow("m_pitch", () => P().mPitch, (v) => up((p) => (p.mPitch = v)), {
          range: M_YAW_RANGE,
          desc: "The same for looking up and down (default 0.022). Invert mouse Y flips it.",
          keywords: "m_pitch pitch mouse pitch factor vertical",
        }),
        toggle("Separate vertical sensitivity", () => P().verticalSensitivityEnabled, (v) => up((p) => (p.verticalSensitivityEnabled = v)), { desc: "Use a separate sensitivity for looking up and down. Off: Sensitivity controls both axes.", keywords: "mouse pitch y axis vertical sensitivity" }),
        range("Vertical sensitivity", () => P().verticalSensitivity, (v) => up((p) => (p.verticalSensitivity = Math.round(v * 1000) / 1000)), { min: 0.1, max: 10, step: 0.01, inputRange: [0.01, 100], when: () => P().verticalSensitivityEnabled, needs: "Separate vertical sensitivity", desc: "Same CS:S units as Sensitivity. Invert mouse Y still applies.", keywords: "mouse pitch y axis vertical sensitivity" }),
        toggle("Spike filter", () => P().spikeFilter, (v) => up((p) => (p.spikeFilter = v)), { desc: "Some browsers now and then report a mouse jump you never made, mostly with a 1000 Hz or faster mouse when raw input is off or unsupported, and right after you click into the game. The filter drops a single mouse report only when it is far bigger than the ones around it, which no real flick is. Turn it off if your aim ever feels like it skips.", keywords: "flick flicks jump snap polling hz spike spikes skip skipping filter jitter" }),
        toggle("Timestamped input", () => P().timedInput, (v) => up((p) => (p.timedInput = v)), { desc: TIMED_PRESSES ? "Each tick takes exactly the mouse movement, keys and scroll notches you made before it, like CS:S at a high frame rate, instead of whatever the last frame had. Strafe gain, !ssj and scroll jumps match CS:S at any monitor refresh rate. The view on screen is the same either way." : "Each tick takes exactly the mouse movement and strafe keys you made before it, like CS:S at a high frame rate, instead of whatever the last frame had. Strafe gain and !ssj match CS:S at any monitor refresh rate. The view on screen is the same either way.", keywords: "timing timestamp gain ssj sync strafe tick subtick refresh fps aliasing source accurate" }),
        toggle("Show input stats", () => P().inputStats, (v) => up((p) => (p.inputStats = v)), { desc: "While you play: mouse events and reports per second, the size of each movement, spikes the filter dropped, frame times and stutters (also ?inputdebug=1 in the address). Screenshot it when you report flicks or freezes.", keywords: "debug diagnostics polling hz rate stutter freeze frame time input stats overlay lag" }),
      ),
    ],
  };
}

// ---------------------------------------------------------------------------------------------
// Crosshair

const XH_STYLES: [CrosshairStyle, string][] = [
  ["cross", "Cross"],
  ["cross-dot", "Cross + dot"],
  ["t", "T"],
  ["dot", "Dot"],
  ["circle", "Circle"],
  ["none", "None"],
];
const XH_BACKDROPS = ["sky", "dark", "bright"] as const;

function crosshairSection(ctx: Ctx): SettingsContent {
  const anchor = h("span.xh-anchor");
  const preview = h("div.xhair-preview", { "data-bg": sessionStorage.getItem("bunnyhop:xh-bg") ?? "sky", "aria-hidden": "true" }, anchor);
  // (The tiles' anchors are kept, not looked up: renderCrosshair rewrites their xh-* classes, xh-anchor included.)
  const tiles: [CrosshairStyle, HTMLElement, HTMLElement][] = [];
  const paint = () => {
    renderCrosshair(anchor, P().crosshair);
    for (const [s, el, a] of tiles) {
      renderCrosshair(a, { ...P().crosshair, style: s, alpha: 1 });
      const on = P().crosshair.style === s;
      el.classList.toggle("on", on);
      el.setAttribute("aria-checked", String(on));
      el.tabIndex = on ? 0 : -1;
    }
  };
  const c = <K extends keyof Prefs["crosshair"]>(k: K, v: Prefs["crosshair"][K]) => (up((p) => (p.crosshair[k] = v)), paint());
  const styleGrid = h("div.xh-styles", { role: "radiogroup", "aria-label": "Crosshair style" });
  for (const [s, label] of XH_STYLES) {
    const a = h("span.xh-anchor");
    const tile = h("button.xh-tile", { type: "button", role: "radio", title: label, "aria-label": label, onclick: () => c("style", s) }, h("span.xhair-preview.xh-mini", { "aria-hidden": "true" }, a), h("small", null, label));
    tiles.push([s, tile, a]);
    styleGrid.append(tile);
  }
  arrowNav(styleGrid, "button");
  const bg = h(
    "div.seg.seg-xs",
    { role: "radiogroup", "aria-label": "Preview background" },
    ...XH_BACKDROPS.map((b) =>
      h(`button${preview.dataset.bg === b ? ".on" : ""}`, {
        type: "button",
        role: "radio",
        "aria-checked": String(preview.dataset.bg === b),
        onclick: (e: Event) => {
          preview.dataset.bg = b;
          sessionStorage.setItem("bunnyhop:xh-bg", b);
          for (const x of (e.currentTarget as HTMLElement).parentElement!.children) {
            x.classList.toggle("on", x === e.currentTarget);
            x.setAttribute("aria-checked", String(x === e.currentTarget));
          }
        },
      }, b[0].toUpperCase() + b.slice(1)),
    ),
  );
  const styleRow = valued(row("Style", styleGrid, { desc: "Crosshair shape. None hides it.", keywords: "shape cross dot circle t none crosshair style hide" }), () => P().crosshair.style, (v) => c("style", v), paint, (v) => XH_STYLES.find(([s]) => s === v)![1]);
  // A code from CS2 or CS:GO, or a friend's line of cl_crosshair settings.
  const code = h("input.text-input.share-code", { type: "text", placeholder: "CS2 code", "aria-label": "Crosshair code", spellcheck: "false", autocomplete: "off" });
  const use = button("Use it", () => {
    const x = crosshairFromCode(code.value, innerHeight) ?? (hasCrosshairLines(code.value) ? importConfig(code.value, P()).prefs.crosshair : null);
    if (!x) return flash(use, "Not a code");
    up((p) => (p.crosshair = x));
    code.value = "";
    ctx.refresh();
  });
  const copy = button("Copy mine", () => {
    code.value = crosshairLines(P().crosshair);
    code.select();
    void navigator.clipboard?.writeText(code.value).then(() => flash(copy, "Copied"), () => flash(copy, "Select + copy"));
  });
  code.addEventListener("keydown", (e) => (e as KeyboardEvent).key === "Enter" && (e.preventDefault(), use.click()));
  paint();
  return {
    columns: [
      [
        group("Style", h("div.xh-stage", null, preview, h("div.xh-stage-bar", null, h("small.dim", null, "Backdrop"), bg)), styleRow),
      ],
      [
        group(
          "Look",
          color("Colour", () => P().crosshair.color, (v) => c("color", v), { peek: true, desc: "Pick a preset or any colour.", keywords: "colour crosshair color" }),
          range("Size", () => P().crosshair.size, (v) => c("size", v), { min: 1, max: 20, step: 1, unit: "px", peek: true, desc: "Arm length.", keywords: "length crosshair size bigger smaller" }),
          range("Thickness", () => P().crosshair.thickness, (v) => c("thickness", v), { min: 1, max: 6, step: 0.5, unit: "px", peek: true, desc: "Arm width.", keywords: "width thick thin" }),
          range("Gap", () => P().crosshair.gap, (v) => c("gap", v), { min: 0, max: 16, step: 1, unit: "px", peek: true, desc: "Space between the centre and the arms.", keywords: "spacing" }),
          range("Opacity", () => P().crosshair.alpha, (v) => c("alpha", v), { min: 0.2, max: 1, step: 0.05, scale: 100, unit: "%", peek: true, desc: "How see-through the crosshair is.", keywords: "alpha transparency transparent crosshair" }),
          toggle("Outline", () => P().crosshair.outline, (v) => c("outline", v), { desc: "Thin dark outline: readable on bright walls.", keywords: "border stroke crosshair" }),
        ),
        group(
          "Share",
          row("Crosshair code", h("div.share-row", null, code, use, copy), {
            desc: "Paste a crosshair code from CS2 or CS:GO: shape, colour, size, gap and outline carry over, fitted to your screen. Copy mine gives a line for a friend to paste here or in the console.",
            keywords: "crosshair code share import export copy paste cs2 csgo cs:go friend pro",
          }),
        ),
      ],
    ],
  };
}

// ---------------------------------------------------------------------------------------------
// HUD

/** HUD elements with a switch of their own (the picture, a row, or Trainer & stats); the rest are under Advanced → More elements. */
const OWN_ROW = new Set<HudElId>(["keys", "speed", "timer", "split", "stats", "sync", "fps", "chat", "jumpStats", "jhud", "ghostSpeed", "strafeTrainer", "strafeOffsets", "firstJump", "longJump", "startPre", "spectators", "practice", "pb", "wr"]);
const ELEMENT_NOTES: Partial<Record<HudElId, string>> = {
  track: "Which bonus you're running (hidden on the main track).",
  stage: "Stage / checkpoint progress on staged maps.",
  ghostKeys: "The PB ghost's inputs, in step with the ghost.",
  graph: "Last 2 s of speed with each jump's gain.",
  map: "Map, tier and style.",
  pb: "Your personal best on this map and track.",
  wr: "The world record on this map, track and style. Hidden when there's none.",
  ammo: "Rounds left in the clip while a gun is out.",
  voice: "Who is talking in a room. Edit layout moves it.",
  items: "What you've picked up on a map whose door needs it all.",
  tas: "The keys and settings of the TAS style, while you play it.",
};

function hudSection(ctx: Ctx): SettingsContent {
  const bind = P().binds.hudEditor[0];
  const avail = hudEditorAvailable();
  const presetSeg = h("div.seg", { role: "group", "aria-label": "Layout presets" });
  const paintPresets = () =>
    presetSeg.replaceChildren(
      ...PRESETS.map((pr) => {
        const on = sameLayout(P().hud.layout, pr.layout);
        return h(`button${on ? ".on" : ""}`, { type: "button", "aria-pressed": String(on), onclick: () => (up((p) => (p.hud.layout = presetLayout(pr.layout, p.hud.layout))), ctx.refresh()) }, pr.label);
      }),
    );
  paintPresets();
  const code = h("input.text-input.share-code", { type: "text", placeholder: "bhl1.…", "aria-label": "Layout code", spellcheck: "false" });
  const exp = button("Export", () => {
    code.value = encodeLayout(P().hud.layout, P().hud.keys);
    code.select();
    void navigator.clipboard?.writeText(code.value).then(() => flash(exp, "Copied"), () => flash(exp, "Select + copy"));
  });
  const imp = button("Import", () => {
    const r = decodeLayout(code.value);
    if (!r) return flash(imp, "Not a code");
    up((p) => ((p.hud.layout = r.layout), (p.hud.keys = r.keys)));
    ctx.refresh();
  });

  const preview = new KeysOverlay();
  const previewBox = h("div.keys-preview", { "aria-hidden": "true" }, preview.el);
  const repaintPreview = () => {
    preview.configure(P().hud.keys);
    preview.preview(PREVIEW_BITS);
    preview.render();
    previewBox.style.setProperty("--s", String(P().hud.layout.keys.s));
  };
  repaintPreview();
  const kp = (fn: (k: Prefs["hud"]["keys"]) => void) => (up((p) => fn(p.hud.keys)), repaintPreview());
  const ROW_KEYS = ["wasd", "actions", "mouse"] as const;
  const paintChip = (b: HTMLElement, key: (typeof ROW_KEYS)[number]) => {
    b.classList.toggle("on", P().hud.keys.rows[key]);
    b.setAttribute("aria-pressed", String(P().hud.keys.rows[key]));
  };
  const rowChips = (["W A S D", "Duck · Jump", "Mouse"] as const).map((label, i) => {
    const b = h("button.chip-btn", { type: "button" }, label);
    paintChip(b, ROW_KEYS[i]);
    b.addEventListener("click", () => (kp((k) => (k.rows[ROW_KEYS[i]] = !k.rows[ROW_KEYS[i]])), paintChip(b, ROW_KEYS[i])));
    return b;
  });

  const piece = (id: HudElId, label: string, keywords: string) =>
    toggle(label, () => P().hud.layout[id].on, (v) => up((p) => (p.hud.layout[id].on = v)), { desc: ELEMENT_NOTES[id], keywords: `hud element show hide ${keywords}` });
  const presetRow = row("Preset", presetSeg, { desc: "Start from a ready-made layout. The switches above and under More elements follow it.", keywords: "classic minimal streamer layout" });
  // Any switch that shows / hides an element can make the layout match a preset or stop matching it.
  (presetRow as HTMLElement & { repaint?: () => void }).repaint = paintPresets;

  return {
    columns: [
      [
        group(
          "Show on screen",
          hudMiniature(),
          select<PlaceReadout>("Leaderboard place", () => P().hud.place, (v) => up((p) => (p.hud.place = v)), [["off", "Off"], ["place", "Place"], ["top", "Place and top %"]], {
            desc: "The place your time would take on the leaderboard, beside the split.",
            keywords: "rank place position leaderboard board top percent percentile standing",
          }),
          piece("pb", "Personal best", "personal best pb time record"),
          piece("wr", "World record", "world record wr time"),
          toggle("Ping", () => P().hud.netGraph, (v) => up((p) => ((p.hud.netGraph = v), v && (p.hud.layout.fps.on = true))), {
            hint: () => (P().hud.netGraph && !P().hud.layout.fps.on ? "Needs the FPS counter" : undefined),
            desc: "Your ping beside the FPS counter, on a server. Turns the FPS counter on too.",
            keywords: "ping ms latency lag net_graph netgraph connection server fps hud element show hide",
          }),
          toggle("Spectator list", () => P().hud.layout.spectators.on, (v) => up((p) => (p.hud.layout.spectators.on = v)), {
            desc: "Who is watching you in a room, on the left. While you spectate, who else is watching them. Edit layout moves it.",
            keywords: "spectator spectators spec specs speclist spec list watching viewers who is watching observers hud element",
          }),
          toggle("Practice reminder", () => P().hud.layout.practice.on, (v) => up((p) => (p.hud.layout.practice.on = v)), {
            desc: "Says Practice under the crosshair while your run won't count, after a checkpoint teleport or noclip. Edit layout moves it.",
            keywords: "practice practice mode indicator banner label warning reminder noclip checkpoint teleport not counting unranked yellow hud element",
          }),
        ),
        group(
          "Colours",
          segmented<ColorBlindMode>("Colour blind", () => P().colorBlind, (v) => up((p) => (p.colorBlind = v)), [...COLOR_BLIND_MODES], {
            desc: "Swaps the red and green (or blue and yellow) of speed, splits, the strafe trainer, zones and triggers for colours that stay apart. Colours you picked yourself stay.",
            keywords: "colorblind colourblind color colour blind blindness deuteranopia protanopia tritanopia deutan protan tritan accessibility palette red green blue yellow",
          }),
          toggle("Speed colours", () => P().hud.speedColors, (v) => up((p) => (p.hud.speedColors = v)), { desc: "Speed turns green while gaining, red while losing.", keywords: "speed colors gain loss color colour green red" }),
        ),
        group(
          "Chat",
          toggle("Join and leave messages", () => P().hud.chat.joins, (v) => up((p) => (p.hud.chat.joins = v)), {
            desc: "A line in chat, and a sound, when a player joins or leaves your server.",
            keywords: "chat join leave joined left connect disconnect message messages server sound chat_joinleave",
          }),
          range("Chat lines stay", () => P().hud.chat.secs, (v) => up((p) => (p.hud.chat.secs = Math.round(v))), {
            min: CHAT_SECS[0], max: CHAT_SECS[1], step: 1, unit: "s",
            desc: "How long a new line shows before it fades. Opening the chat shows them all.",
            keywords: "chat time fade seconds duration message lines hud_saytext_time",
          }),
        ),
        group(
          "Menu",
          toggle("Lost records", () => P().lostRecords, (v) => up((p) => (p.lostRecords = v)), {
            desc: "A notice in the menu when another player takes your world record. Never during a run.",
            keywords: "lost record records notice notification notifications wr world record beaten taken menu alert hud_lostrecords",
          }),
        ),
      ],
      [
        group(
          "Layout",
          row("Edit layout", button(h("span.btn-inner", null, icon("hud"), "Edit layout"), () => openHudEditor(), { primary: true, disabled: !avail }), {
            hint: avail ? (bind ? `${keyLabel(bind)} in game` : undefined) : "Load a map first",
            desc: avail ? "Drag, resize and snap every element over the game." : "Load a map to edit the layout in place, over the game.",
            keywords: "move drag position editor hud layout f2",
          }),
          presetRow,
          range("HUD scale", () => P().hud.scale, (v) => up((p) => (p.hud.scale = v)), { ...HUD_SCALE, scale: 100, unit: "%", desc: "The whole HUD, chat included. The gaps between elements grow with it.", keywords: "hud size scale bigger smaller ultrawide 21:9 1440p 4k resolution small text" }),
        ),
        group("Hide UI", hideUiSwitch(), hideUiKeeps()),
        group(
          "Keys overlay",
          previewBox,
          segmented<KeysStyle>("Style", () => P().hud.keys.style, (v) => kp((k) => (k.style = v)), [
            ["classic", "Classic"],
            ["keycaps", "Keycaps"],
            ["minimal", "Minimal"],
          ], { keywords: "keys overlay look style" }),
          range("Size", () => P().hud.layout.keys.s, (v) => (up((p) => (p.hud.layout.keys.s = clampScale(v))), repaintPreview()), { min: 0.5, max: 2.5, step: 0.05, scale: 100, unit: "%", keywords: "keys overlay scale bigger smaller size" }),
          range("Opacity", () => P().hud.keys.opacity, (v) => kp((k) => (k.opacity = v)), { min: 0.2, max: 1, step: 0.05, scale: 100, unit: "%", keywords: "keys overlay alpha transparent opacity" }),
          color("Pressed keys", () => P().hud.keys.pressed, (v) => kp((k) => (k.pressed = v)), { desc: "Colour of held keys.", keywords: "pressed keys overlay colour color held" }),
          color("Released keys", () => P().hud.keys.idle, (v) => kp((k) => (k.idle = v)), { desc: "Colour of released keys.", keywords: "idle keys overlay colour color released" }),
          valued(row("Keys shown", h("div.btn-row", null, ...rowChips), {
            desc: "Jump flashes once per scroll notch; Mouse lights while the view turns.",
            keywords: "rows keys overlay wasd duck jump mouse turn arrows rows",
          }), () => ROW_KEYS.filter((k) => P().hud.keys.rows[k]).join(), (v) => kp((k) => ROW_KEYS.forEach((x) => (k.rows[x] = v.split(",").includes(x)))), () => rowChips.forEach((b, i) => paintChip(b, ROW_KEYS[i])), (v) => (v ? "All three" : "None")),
        ),
      ],
    ],
    advanced: [
      group(
        "More elements",
        h(
          "div.check-grid",
          null,
          ...HUD_ELEMENTS.filter((e) => !OWN_ROW.has(e.id) && (e.id !== "tas" || isOpenStyle("tas"))).map((e) => check(e.label, () => P().hud.layout[e.id].on, (v) => up((p) => (p.hud.layout[e.id].on = v)), { desc: ELEMENT_NOTES[e.id], keywords: "hud element show hide" })),
          check("Gain ticks", () => P().hud.gainTicks, (v) => up((p) => (p.hud.gainTicks = v)), { desc: "Each jump's speed gain floats off the speed.", keywords: "gain loss jump ssj speed tick" }),
          check("Edge glow", () => P().hud.edgeGlow, (v) => up((p) => (p.hud.edgeGlow = v)), { desc: "The edges of the screen glow at high speed.", keywords: "speed glow vignette edge effect" }),
        ),
        select("Position readout", () => P().hud.showPos, (v) => up((p) => (p.hud.showPos = v)), [[0, "Off"], [1, "Eye and view"], [2, "Feet"]], {
          desc: "Position, angles and speed in the top-right corner, like cl_showpos 1 (eye) or 2 (feet) in CS:S. Also in replays.",
          keywords: "cl_showpos showpos position pos ang angles vel velocity coordinates origin xyz debug",
        }),
      ),
      group(
        "Share layout",
        row("Layout code", h("div.share-row", null, code, exp, imp), { desc: "Export copies your HUD layout as a code; paste one and Import to use it. (Your whole setup: Export at the top of Settings.)", keywords: "share export import copy paste hud layout code" }),
      ),
    ],
  };
}

function flash(b: HTMLElement, text: string): void {
  const old = b.dataset.label ?? b.textContent ?? "";
  b.dataset.label = old;
  b.textContent = text;
  setTimeout(() => (b.textContent = old), 1400);
}

// ---------------------------------------------------------------------------------------------
// Keys (binds)

let capturing: (() => void) | null = null;

/** Keys per action on this page: three, as in the desktop client (more from an imported file still work, unseen). */
const BIND_SLOTS = [0, 1, 2] as const;

function bindSlot(action: Action, slot: number, refresh: () => void): HTMLElement {
  const code = prefs.get().binds[action][slot];
  const label = ACTIONS.find((a) => a.id === action)!.label;
  const b = h("button.bind", { type: "button", "data-action": action, "data-slot": String(slot), "aria-label": `${label} bind ${slot + 1}: ${code ? keyLabel(code) : "unbound"}. Press Enter to rebind` }, code ? keyLabel(code) : "—");
  if (!code) b.classList.add("empty");
  b.addEventListener("click", () => {
    capturing?.();
    b.classList.add("capturing");
    b.textContent = "Press a key or mouse button…";
    const assign = (c: string | null) => {
      stop();
      // The key leaves any other action that had it: that action's slots shake so you see where it came from.
      const took = c ? (Object.keys(prefs.get().binds) as Action[]).filter((a) => a !== action && prefs.get().binds[a].includes(c)) : [];
      prefs.update((p) => (assignBindSlot(p.binds, action, slot, c), c && uncommand(p, c)));
      refresh();
      if (c) landed(action, prefs.get().binds[action].indexOf(c), took);
    };
    const key = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Escape") return stop(), refresh();
      if (e.key === "Backspace" || e.key === "Delete") return assign(null);
      assign(e.code);
    };
    const mouse = (e: MouseEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      assign(mouseCode(e.button));
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      assign(e.deltaY < 0 ? "MWheelUp" : "MWheelDown");
    };
    const block = (e: Event) => (e.preventDefault(), e.stopImmediatePropagation());
    const stop = () => {
      removeEventListener("keydown", key, true);
      removeEventListener("mousedown", mouse, true);
      removeEventListener("wheel", wheel, true);
      removeEventListener("contextmenu", block, true);
      capturing = null;
    };
    capturing = () => (stop(), refresh());
    // Defer so the click that started capture isn't captured as "Mouse 1".
    setTimeout(() => {
      addEventListener("keydown", key, true);
      addEventListener("mousedown", mouse, true);
      addEventListener("wheel", wheel, { capture: true, passive: false });
      addEventListener("contextmenu", block, true);
    }, 0);
  });
  return b;
}

/** A key that lands: the new keycap drops and settles with a low click; slots that lost the key shake. */
function landed(action: Action, slot: number, took: Action[]): void {
  const cap = document.querySelector<HTMLElement>(`.bind[data-action="${action}"][data-slot="${slot}"]`);
  const again = (el: Element, cls: string) => (el.classList.remove(cls), void (el as HTMLElement).offsetWidth, el.classList.add(cls));
  if (cap) again(cap, "landed");
  uiSound("ui_click", 1, 0.7);
  if (!took.length) return;
  for (const a of took) for (const el of document.querySelectorAll(`.bind[data-action="${a}"]`)) again(el.parentElement ?? el, "bind-nope");
  uiSound("ui_error", 0.6);
}

/**
 * Waits for one key, mouse button or wheel notch (Esc cancels: null), like a bind slot does. `b` shows the wait.
 */
function captureKey(b: HTMLElement, done: (code: string | null) => void): void {
  capturing?.();
  const before = b.textContent;
  b.classList.add("capturing");
  b.textContent = "Press a key…";
  const finish = (c: string | null) => {
    stop();
    b.classList.remove("capturing");
    b.textContent = before;
    done(c);
  };
  const key = (e: KeyboardEvent) => (e.preventDefault(), e.stopImmediatePropagation(), finish(e.key === "Escape" ? null : e.code));
  const mouse = (e: MouseEvent) => (e.preventDefault(), e.stopImmediatePropagation(), finish(mouseCode(e.button)));
  const wheel = (e: WheelEvent) => (e.preventDefault(), finish(e.deltaY < 0 ? "MWheelUp" : "MWheelDown"));
  const block = (e: Event) => (e.preventDefault(), e.stopImmediatePropagation());
  const stop = () => {
    removeEventListener("keydown", key, true);
    removeEventListener("mousedown", mouse, true);
    removeEventListener("wheel", wheel, true);
    removeEventListener("contextmenu", block, true);
    capturing = null;
  };
  capturing = () => finish(null);
  setTimeout(() => {
    addEventListener("keydown", key, true);
    addEventListener("mousedown", mouse, true);
    addEventListener("wheel", wheel, { capture: true, passive: false });
    addEventListener("contextmenu", block, true);
  }, 0);
}

/** A few plain lines to start from (the message box suggests them). */
const CHAT_EXAMPLES = ["gg", "nice run", "one more", "glhf", "wp"];

/**
 * Keys → Chat and command keys: `first` (the chat and voice keys), then every key bound to a command line
 * (console/bind-store.ts cmdBinds) as a row that reads as what it does (a chat key as its message, a chain as its
 * commands), its key (click to move it) and a remove button; then "Chat message": type a line, pick a key. Chains and
 * aliases are made in the console.
 */
function commandKeysGroup(refresh: () => void, ...first: HTMLElement[]): HTMLElement {
  const rows = Object.entries(P().cmdBinds ?? {})
    .sort(([a], [b]) => keyLabel(a).localeCompare(keyLabel(b)))
    .map(([code, text]) => {
      const msg = chatMessageOf(text);
      const label = msg ?? text;
      const key = h("button.bind", { type: "button", "aria-label": `${label}: ${keyLabel(code)}. Press Enter to move it to another key` }, keyLabel(code));
      key.addEventListener("click", () =>
        captureKey(key, (c) => {
          if (!c || c === code) return;
          if (c === "Escape") return;
          up((p) => (uncommand(p, code), bindCommand(p, c, text)));
          refresh();
        }),
      );
      const remove = h("button.bind-reset", { type: "button", title: "Remove", "aria-label": `Remove ${label}` }, icon("close"));
      remove.addEventListener("click", () => (up((p) => uncommand(p, code)), refresh()));
      const r = row(label, h("div.bind-line", null, h("div.cmd-key", null, key), remove), {
        hint: msg ? (isChatCommand(msg) ? "Chat command" : "Chat message") : "Commands",
        desc: msg ? "Sent through the chat like typing it, at most one a second." : "Edit it in the console: bind <key> \"…\".",
        keywords: `chat message say bind command alias chain ${text}`,
      });
      r.classList.add("bind-row", "cmd-row");
      return r;
    });
  const text = h("input.text-input.cmd-text", { type: "text", maxlength: "120", placeholder: "gg", list: "chat-examples", "aria-label": "Chat message" }) as HTMLInputElement;
  const pick = h("button.btn.btn-sm", { type: "button", disabled: true }, "Pick a key");
  text.addEventListener("input", () => (pick.disabled = !text.value.trim()));
  text.addEventListener("keydown", (e) => (e as KeyboardEvent).key === "Enter" && !pick.disabled && (e.preventDefault(), pick.click()));
  pick.addEventListener("click", () =>
    captureKey(pick, (c) => {
      const msg = text.value.trim();
      if (!c || c === "Escape" || !msg) return;
      up((p) => bindCommand(p, c, sayCommand(msg)));
      text.value = "";
      refresh();
    }),
  );
  const add = row("Chat message", h("div.cmd-add", null, text, h("datalist#chat-examples", null, ...CHAT_EXAMPLES.map((v) => h("option", { value: v }))), pick), {
    desc: "Type a message or a chat command (!r), then pick the key that sends it. Servers' chat rules still apply.",
    keywords: "chat message say bind key gg nice run funny team chat command !r",
  });
  return group("Chat and command keys", ...first, ...rows, add);
}

/** The ghost's colour as a small square beside its switch (instead of naming the colour). */
function ghostDot(kind: GhostKind, r: HTMLElement): HTMLElement {
  r.querySelector(".set-control")!.prepend(h("span.ghost-dot", { style: `--c:${GHOST_CSS[kind]}`, "aria-hidden": "true" }));
  return r;
}

/** The words players use for each action (search). */
const BIND_KEYWORDS: Partial<Record<Action, string>> = {
  paint: "+paint hold draw color colour route landmark mouse4 mouse5 side button",
  paintOnce: "paint single mark stamp",
  clearPaint: "paint clear erase remove reset",
  forward: "forward walk run w move",
  back: "back backward backwards s move",
  left: "strafe left a move",
  right: "strafe right d move",
  jump: "jump scroll wheel mwheeldown mwheelup autohop bhop hop space",
  jumpToggle: "hold jump toggle autohop auto hop bhop held space tired lock +jump jump_toggle",
  duck: "duck crouch ctrl control",
  crouchJump: "crouch jump crouchjump cj duck jump ctrl space +cj alias script ducked jump",
  console: "console toggleconsole tilde backquote ~ ` commands cvars bind config cfg autoexec",
  use: "use doors buttons e interact",
  restart: "restart reset respawn r",
  restartBonus: "bonus next track main b f4",
  mainMenu: "main menu home leave quit exit lobby back backspace",
  restartMain: "main track m",
  setStart: "set start point position setstart ss spawn restart angle",
  clearStart: "clear delete start point position clearstart deletestart delstart spawn restart",
  cycleStyle: "style styles autohop scroll legit w-only sideways hsw backwards a/d-only ad f3",
  hudEditor: "hud editor layout f2",
  chat: "chat say say_team messagemode talk type message commands y u",
  thirdPerson: "third person thirdperson camera t",
  freecam: "freecam free cam freelook free look noclip camera fly scout spectate",
  attack: "slash swing attack mouse1 carrot knife",
  attack2: "stab swing attack2 mouse2 carrot knife",
  inspect: "inspect carrot knife f",
  viewmodel: "viewmodel hands carrot hide show",
  keysOverlay: "keys overlay wasd input display hide show toggle hud",
  hideUi: "hide ui hud interface clean clip record recording video screenshot timeline cinematic cl_drawhud f1 replay spectate",
  mute: "mute sound audio silence",
  nextTrack: "music next track skip song",
  practice: "practice mode training unranked",
  noclip: "noclip fly flying through walls practice z",
  cpSave: "checkpoint save cp saveloc practice c",
  cpTeleport: "checkpoint teleport tp load gocheck back practice x",
  cpPrev: "checkpoint previous prev back practice",
  cpNext: "checkpoint next forward practice",
  tasRewind: "tas rewind back undo v",
  tasPause: "tas pause stop freeze time k",
  tasBack: "tas tick frame step back advance",
  tasStep: "tas tick frame step advance forward",
  tasSlower: "tas slow motion speed timescale",
  tasFaster: "tas slow motion speed timescale",
  tasStrafer: "tas strafer strafe auto max gain keys only off",
  turnLeft: "+left turn left keyboard yaw arrow cl_yawspeed mouse4 mouse5 ranked",
  turnRight: "+right turn right keyboard yaw arrow cl_yawspeed mouse4 mouse5 ranked",
  turnFast: "+speed fast turn quick turn around 180 keyboard yaw arrow cl_anglespeedkey ranked",
  slot1: "weapon gun primary slot 1 shotgun rifle sniper",
  slot2: "weapon gun pistol secondary slot 2 glock usp",
  slot3: "weapon knife carrot slot 3",
  lastWeapon: "weapon gun last previous lastinv quick switch q",
  nextWeapon: "weapon gun next invnext scroll wheel cycle",
  prevWeapon: "weapon gun previous prev invprev scroll wheel cycle",
  drop: "weapon gun drop throw g",
  reload: "weapon gun reload ammo clip r",
  giveUsp: "usp pistol cottontail gun weapon give command !usp",
  giveGlock: "glock pistol thumper gun weapon give command !glock",
  gunMenu: "guns gun menu weapons picker give command !gun !guns ak awp",
};

/** The default keys of `action`, for people ("W", "Space, Wheel ↕", "unbound"). */
const defaultKeys = (action: Action) => DEFAULT_PREFS.binds[action].map(keyLabel).join(", ") || "unbound";

/**
 * A row's way back to its default keys: kept in place (so the keycaps line up down the page) but hidden and out of the
 * tab order while the row has them.
 */
function bindReset(action: Action, label: string, refresh: () => void): HTMLElement {
  const off = bindIsDefault(P().binds, action);
  const keys = defaultKeys(action);
  const b = h("button.bind-reset", { type: "button", disabled: off, title: `Default: ${keys}`, "aria-label": `Reset ${label} to its default keys: ${keys}` }, icon("reset"));
  b.addEventListener("click", () => {
    capturing?.();
    let took: Action[] = [];
    up((p) => {
      took = resetBind(p.binds, action);
      for (const c of p.binds[action]) uncommand(p, c);
    });
    refresh();
    landed(action, 0, took);
    // The button goes with the change: focus stays on the row.
    document.querySelector<HTMLElement>(`.bind[data-action="${action}"][data-slot="0"]`)?.focus({ preventScroll: true });
  });
  return b;
}

/** Hold after's choices (minutes; 0 = off), plus a value set from the console that isn't one of them. */
function holdAfterOptions(cur: number): [number, string][] {
  const mins = [...new Set([1, 2, 3, 5, 10, 15, 20, 30, 45, 60, cur])].filter((m) => m > 0).sort((x, y) => x - y);
  return [[0, "Off"], ...mins.map((m): [number, string] => [m, m === 1 ? "1 minute" : `${m} minutes`])];
}

function keysSection(ctx: Ctx): SettingsContent {
  const bindRow = (a: Action) => {
    const label = ACTIONS.find((x) => x.id === a)!.label;
    const r = row(label, h("div.bind-line", null, h("div.bind-pair", null, ...BIND_SLOTS.map((i) => bindSlot(a, i, ctx.refresh))), bindReset(a, label, ctx.refresh)), {
      // (How to rebind is said once, in the section's header line, not on every row.)
      desc: () => (bindIsDefault(P().binds, a) ? "" : `Default: ${defaultKeys(a)}.`),
      keywords: `bind key rebind keybind ${BIND_KEYWORDS[a] ?? ""}`,
    });
    r.classList.add("bind-row");
    (r as HTMLElement & { value?: RowValue }).value = { changed: () => !bindIsDefault(P().binds, a) }; // (bindReset is its way back)
    return r;
  };
  const binds = (title: string, ...of: Action[]) => group(title, ...of.map(bindRow));
  return {
    columns: [
      [
        binds("Movement", "forward", "back", "left", "right", "jump", "jumpToggle", "crouchJump", "duck", "use", "turnLeft", "turnRight", "turnFast"),
        group(
          "Movement options",
          toggle("Null binds", () => P().nullBinds, (v) => up((p) => (p.nullBinds = v)), {
            info: "When you hold A and D together, the last one you pressed wins instead of both cancelling out. Same for W and S.",
            desc: "Letting go of the newer key goes back to the one still held. Works in every style except Legit Scroll, and always in practice.",
            keywords: "null bind binds nulls snap tap socd last input priority a d w s cancel overlap strafe script",
          }),
          toggle("Release W on jump", () => P().wRelease, (v) => up((p) => (p.wRelease = v)), {
            desc: "Jumping with W held lets go of forward until you land or press W again. Not in Legit Scroll, W-Only, Sideways or Half-Sideways.",
            keywords: "release w jump forward let go auto unpress -forward prestrafe hold w air strafe script wjump",
          }),
          toggle("Landfix", () => P().landfix, (v) => up((p) => (p.landfix = v)), {
            hint: "!landfix",
            desc: "Jumps start 1.5 units up, as on landfix servers. Off: stock CS:S jumps. Works mid-run.",
            keywords: "landfix jump lift stock source sourcejump cl_landfix !landfix",
          }),
          // The slider moves in 5s; the box takes exact values as CS:S cl_yawspeed and the desktop client do (118.889).
          // Three decimals: the replay stores it as a float32 (turn-binds.ts turnSpeedOf).
          range("Turn speed", () => P().yawSpeed, (v) => up((p) => (p.yawSpeed = Math.round(v * 1000) / 1000)), {
            min: YAW_SPEED_RANGE[0], max: YAW_SPEED_RANGE[1], step: 5, inputStep: "any", unit: "°/s",
            desc: "How fast Turn left and Turn right turn the view. CS:S cl_yawspeed (default 210), also !turnspeed. A change applies from your next restart. For a prestrafe, hold W, A and Turn left on the ground (or W, D and Turn right): about 120°/s gains the most speed.",
            keywords: "cl_yawspeed turnspeed !turnspeed turn speed yaw rate +left +right keyboard arrow prestrafe pre strafe turn bind",
          }),
          range("Fast turn speed", () => P().angleSpeedKey, (v) => up((p) => (p.angleSpeedKey = Math.round(v * 20) / 20)), {
            min: ANGLE_SPEED_KEY_RANGE[0], max: ANGLE_SPEED_KEY_RANGE[1], step: 0.05, unit: "×",
            desc: "Turn speed multiplier while Fast turn is held. CS:S cl_anglespeedkey.",
            keywords: "fast turn cl_anglespeedkey +speed fast turn quick 180 multiplier",
          }),
        ),
        binds("Practice", "practice", "noclip", "cpSave", "cpTeleport", "cpPrev", "cpNext"),
        ...(isOpenStyle("tas") ? [group(
          "TAS",
          segmented<StraferMode>("Strafer", () => P().tas.strafer, (v) => up((p) => (p.tas.strafer = v)), STRAFER_MODES.map((m) => [m, STRAFER_NAMES[m]]), {
            desc: "What strafes for you in the TAS style. Max gain takes the most speed there is and turns with you where you look. Keys only presses A and D as Auto-strafe does.",
            keywords: "tas strafer auto strafe max gain keys only off !strafer",
          }),
          toggle("Ground start", () => P().tas.ground, (v) => up((p) => (p.tas.ground = v)), {
            desc: "In TAS, W on the ground runs up to 290 u/s, the most a run can start with. Off: 260.",
            keywords: "tas ground start prestrafe pre strafe prespeed 290",
          }),
          toggle("Edge jump", () => P().tas.edge, (v) => up((p) => (p.tas.edge = v)), {
            desc: "In TAS, walking off an edge jumps on its last tick.",
            keywords: "tas edge jump last tick ledge",
          }),
          ...(["tasRewind", "tasPause", "tasBack", "tasStep", "tasSlower", "tasFaster", "tasStrafer"] as const).map(bindRow),
        )] : []),
        commandKeysGroup(ctx.refresh, bindRow("chat"), pushToTalkRow(ui, true)),
        ctx.openControls ? h("div.set-aside", null, h("button.link-btn", { type: "button", onclick: ctx.openControls }, "How to bhop and every control", icon("chevronRight"))) : null,
      ].filter((x): x is HTMLElement => !!x),
      [
        binds("Run", "restart", "restartBonus", "restartMain", "setStart", "clearStart", "cycleStyle", "mainMenu"),
        group(
          "Restarting",
          toggle("Hold to restart", () => P().holdRestart, (v) => up((p) => (p.holdRestart = v)), {
            desc: "Restart, bonus and main track keys only act after a short hold (half a second); a quick tap does nothing. Off: they act on press. Chat !r / !b stay instant. On, everything a long run is protected from asks on any timed run.",
            keywords: "hold restart reset accident accidental confirm protect long run r",
          }),
          select<number>("Protect runs longer than", () => P().holdRestartAfter, (v) => up((p) => (p.holdRestartAfter = v)), holdAfterOptions(P().holdRestartAfter), {
            when: () => !P().holdRestart, needs: "Hold to restart off",
            desc: "Once a timed run has gone this long, anything that would end it or make it practice asks first. Keys need the short hold, typed commands typing again, menus a yes or no.",
            keywords: "hold restart after minutes long run protect accidental threshold guard practice noclip style f3 z b m spectate cl_holdrestart_after",
          }),
          select<AutoRestartWhen>("Auto restart", () => P().autoRestart.when, (v) => up((p) => (p.autoRestart.when = v)), [["off", "Off"], ["pb", "Past your PB"], ["wr", "Past the world record"], ["ghost", "Past the custom ghost"]], {
            desc: "Restarts a timed run once its time passes that one. Not in practice or during a !race.",
            keywords: "auto automatic restart reset pb wr world record ghost race custom slower behind short maps",
          }),
          segmented<AutoRestartAction>("When it passes", () => P().autoRestart.action, (v) => up((p) => (p.autoRestart.action = v)), [["restart", "Restart"], ["sound", "Sound only"]], {
            when: () => P().autoRestart.when !== "off", needs: "Auto restart",
            desc: "Sound only plays a low beep and lets the run go on.",
            keywords: "auto restart sound beep cue warning",
          }),
        ),
        binds("Show / hide", "keysOverlay", "hideUi", "viewmodel", "thirdPerson", "freecam", "flashlight", "mute", "nextTrack"),
        binds("Carrot", "attack", "attack2", "inspect"),
        binds("Paint", "paint", "paintOnce", "clearPaint"),
      ],
    ],
    advanced: [
      binds("Weapons", "slot1", "slot2", "slot3", "lastWeapon", "nextWeapon", "prevWeapon", "drop", "reload", "giveUsp", "giveGlock", "gunMenu"),
      group(
        "Tools",
        ...(["console", "hudEditor", "measurePoint", "clearMeasure", "lastLj"] as const).map(bindRow),
        row("Console and configs", h("div.btn-row", null, button("Open console", () => openConsole()), button("Import a CS:S config…", () => openConfigImport(ctx.refresh))), {
          desc: "The console takes Source commands: bind, sensitivity, fps_max, toggle. Import reads the binds and settings from a config.cfg or autoexec.cfg and lists the lines it can't use.",
          keywords: "console config cfg autoexec import paste cs:s csgo binds commands cvars exec",
        }),
        row("Pause / menu", h("div.bind-line", null, h("div.bind-pair", null, h("span.bind.fixed", null, "Esc")), h("span.bind-reset", { "aria-hidden": "true" })), { desc: "Fixed: Esc always opens the menu.", keywords: "escape esc pause menu" }),
      ),
    ],
  };
}

// ---------------------------------------------------------------------------------------------
// Ghost

function ghostSection(): SettingsContent {
  const g = <K extends keyof Prefs["ghost"]>(k: K) => (v: Prefs["ghost"][K]) => up((p) => (p.ghost[k] = v));
  const file = h("input", { type: "file", accept: ".bhr,application/octet-stream", hidden: true, "aria-label": "Replay file to race" });
  const load = button("Load .bhr…", () => file.click());
  file.addEventListener("change", async () => {
    const f = file.files?.[0];
    if (!f) return;
    requestRace({ kind: "bytes", bytes: new Uint8Array(await f.arrayBuffer()) });
    flash(load, "Loaded");
    file.value = "";
  });
  return {
    columns: [
      [
        group(
          "Race",
          toggle("Show ghosts", () => P().showGhost, (v) => up((p) => (p.showGhost = v)), { desc: "Ghosts start with your timer when you leave the start zone. The switches below pick which ones.", keywords: "race ghost ghosts" }),
          ghostDot("pb", toggle("Your PB", () => P().ghost.pb, g("pb"), { hint: () => (P().showGhost ? undefined : "Needs Show ghosts"), desc: "Your fastest run on this map and track.", keywords: "personal best gold pb ghost" })),
          ghostDot("wr", toggle("World record", () => P().ghost.wr, g("wr"), { hint: () => (P().showGhost ? undefined : "Needs Show ghosts"), desc: "The #1 run on the leaderboard.", keywords: "wr blue world record ghost" })),
          ghostDot("custom", toggle("Custom ghost", () => P().ghost.custom, g("custom"), { hint: () => (P().showGhost ? undefined : "Needs Show ghosts"), desc: "A loaded replay file or a leaderboard run you chose to race.", keywords: "white custom ghost" })),
          row("Replay file", h("div.btn-row", null, load, button("Clear", () => (requestRace({ kind: "clear" }), flash(load, "Cleared"))), file), {
            desc: "Race any .bhr replay: it appears when you run its map and track.",
            keywords: "bhr load race custom replay file",
          }),
        ),
        group(
          "Compare",
          select<GhostRouteSource>("Compare with", () => P().ghost.compare, g("compare"), [["auto", "Auto (PB, WR, custom)"], ["pb", "Your PB"], ["wr", "World record"], ["custom", "Custom ghost"]], { desc: "The ghost the HUD's split and speed difference are against. A specific one shows nothing until that ghost is loaded and enabled.", keywords: "ghost compare split delta closest position replay pb wr custom selected" }),
          toggle("Speed difference", () => P().hud.layout.ghostSpeed.on, (v) => up((p) => (p.hud.layout.ghostSpeed.on = v)), { desc: "Your speed against the ghost's at the same point on the route, beside your speed. Edit layout moves it. Nothing shows without a ghost.", keywords: "ghost velocity speed difference closest position u/s" }),
        ),
        group(
          "Route guide",
          toggle("Ghost route", () => P().ghost.route, g("route"), { hint: () => (P().showGhost ? undefined : "Needs Show ghosts"), desc: "A persistent path with white boxes at each takeoff, visible before and during your run. Only you see it. Show ghosts and the chosen source must be on.", keywords: "route ghost path line jump jumps takeoff marker box beam trace practice racing optimize" }),
          select<GhostRouteSource>("Route ghost", () => P().ghost.routeSource, g("routeSource"), [["auto", "Auto (custom, PB, WR)"], ["pb", "Your PB"], ["wr", "World record"], ["custom", "Custom ghost"]], { when: () => P().ghost.route, needs: "Ghost route", desc: "Auto follows the custom ghost you chose to race, or your PB, then the WR. A specific source shows a route only when that ghost is loaded and enabled.", keywords: "route ghost choose source race replay leaderboard pb wr custom" }),
          toggle("Route only", () => P().ghost.routeOnly, g("routeOnly"), { when: () => P().ghost.route, needs: "Ghost route", desc: "Hides the route ghost but keeps its route. Other ghosts still show. The HUD split works as before.", keywords: "route only hide ghost model invisible path line no ghost bot practice" }),
          segmented<GhostRouteMode>("Route path", () => P().ghost.routeMode, g("routeMode"), [["jumps", "Jump to jump"], ["path", "Recorded path"]], { when: () => P().ghost.route, needs: "Ghost route", desc: "Jump to jump draws straight links between takeoffs. Recorded path follows every movement tick, including turns and air arcs. Both break at teleports and mark the same takeoffs.", keywords: "route straight line path exact full curved jump jumps" }),
        ),
      ],
      [
        group(
          "Players",
          toggle("Show other players", () => P().showPlayers, (v) => up((p) => (p.showPlayers = v)), { desc: "On a server. Off hides everyone else for you. !hide does the same.", keywords: "hide players others multiplayer room server practice invisible" }),
          toggle("Player tags", () => P().tags.players, (v) => up((p) => (p.tags.players = v)), { desc: "Name and run time above other players on a server.", keywords: "name names tag tags nametag label players multiplayer room server mp_playerid" }),
          toggle("Names through walls", () => P().tags.throughWalls, (v) => up((p) => (p.tags.throughWalls = v)), {
            hint: "Off: like CS:S",
            desc: "Ghost and player tags stay visible behind walls. Off: like CS:S, a tag only shows while you can see who it belongs to.",
            keywords: "name tag nametag label wallhack wall occlusion players multiplayer mp_playerid",
          }),
          toggle("Player glow", () => P().showPlayerGlow, (v) => up((p) => (p.showPlayerGlow = v)), { desc: "Show supporters’ coloured outline and aura on players and replays.", keywords: "supporter glow outline aura players" }),
          toggle("Hop effects", () => P().showHopFx, (v) => up((p) => (p.showHopFx = v)), { desc: "Show other players’ hop effects on servers, ghosts and replays.", keywords: "hop effect effects burst particles jump landing cosmetic players ghosts replays" }),
        ),
        group(
          "Ghost look",
          range("Opacity", () => P().ghost.opacity, g("opacity"), { min: 0.15, max: 1, step: 0.05, scale: 100, unit: "%", desc: "How solid ghosts look.", keywords: "alpha transparent ghost opacity" }),
          toggle("Trail", () => P().ghost.trail, g("trail"), { desc: "Fading path of the ghost's last few seconds.", keywords: "path line ghost trail" }),
          toggle("Ghost tags", () => P().ghost.tag, g("tag"), { hint: "Name, time and live +/-", keywords: "name tag label delta ghost" }),
          toggle("Fade when close", () => P().ghost.nearFade, g("nearFade"), { desc: "Ghosts fade out when you run through them, so they never block your view.", keywords: "fade near close ghost" }),
        ),
      ],
    ],
  };
}

// ---------------------------------------------------------------------------------------------
// Graphics

/** Keyboard Lock (Chromium) — same check as play-lock.ts, inlined to keep the settings screen free of game modules. */
const keyboardLockSupported = typeof (navigator as Navigator & { keyboard?: { lock?: unknown } }).keyboard?.lock === "function";

let cinematicController:AbortController|null=null;
const cinematicBackupKey="bunnyhop:cinematic-custom-v1";
let cinematicPrevious:Prefs["graphics"]|null=null;
try{const saved=JSON.parse(localStorage.getItem(cinematicBackupKey)??"null");if(saved&&typeof saved==="object"&&["source","classic","enhanced","cinematic"].includes(saved.preset))cinematicPrevious=saved;}catch{}
let cinematicGeneration=0;
let cinematicRestore:(()=>Promise<void>)|null=null;
/** One line under Look while Cinematic downloads or switches back; empty (hidden) otherwise. */
let cinematicStatus="";
const cinematicNodes=new Set<HTMLElement>();
function cinematicStatusNode(){const node=h("p.set-note",{role:"status",hidden:!cinematicStatus},cinematicStatus);cinematicNodes.add(node);ui.whenGone(node,()=>cinematicNodes.delete(node));return node;}
function paintCinematicStatus(){for(const node of cinematicNodes){if(node.isConnected){node.textContent=cinematicStatus;node.hidden=!cinematicStatus;}else cinematicNodes.delete(node);}}
async function chooseGraphicsPreset(value:Prefs["graphics"]["preset"]){
 const generation=++cinematicGeneration;cinematicController?.abort();cinematicController=null;
 if(value!=="cinematic"){
  // Disabling graphics must not depend on storage/network recovery succeeding.
  const leaving=!!cinematicPrevious;
  up(p=>{p.graphics=cinematicPrevious?{...cinematicPrevious,preset:value}:{...p.graphics,preset:value};});
  let restoreError:unknown=null;
  try{if(cinematicRestore){const restore=cinematicRestore;cinematicRestore=null;await restore();}
    else if(cinematicPrevious){const {restoreCinematicAssets}=await import("../graphics/cinematic-assets");await restoreCinematicAssets();}}
  catch(error){restoreError=error;}
  if(generation!==cinematicGeneration)return;
  if(!restoreError){cinematicPrevious=null;localStorage.removeItem(cinematicBackupKey);}
  cinematicStatus=restoreError?"Your settings are back, but the Cinematic materials couldn't be switched off. Pick Plain to try again. "+String((restoreError as Error).message??restoreError):leaving?"Your settings from before Cinematic are back. Textures change from the next map.":"";paintCinematicStatus();return;
 }
 cinematicPrevious??={...P().graphics};localStorage.setItem(cinematicBackupKey,JSON.stringify(cinematicPrevious));const controller=new AbortController();cinematicController=controller;
 up(p=>{p.graphics=cinematicSettings(p.graphics);});cinematicStatus="Downloading the Cinematic sky and materials…";paintCinematicStatus();
 try{const {ensureCinematicAssets}=await import("../graphics/cinematic-assets");controller.signal.throwIfAborted();const assets=await ensureCinematicAssets(controller.signal);if(controller.signal.aborted||P().graphics.preset!=="cinematic"){await assets.restore();return;}cinematicRestore=assets.restore;cinematicStatus="Cinematic is on. Its textures show from the next map.";}
 catch(error){if(controller.signal.aborted)return;cinematicStatus="Cinematic is on, but its sky and materials couldn't download. "+String((error as Error).message??error);}
 finally{if(cinematicController===controller)cinematicController=null;paintCinematicStatus();}
}

function graphicsSection(ctx: Ctx): SettingsContent {
  const res = h("small.set-readout");
  const paintRes = () => {
    const v = gameView(P().graphics, innerWidth, innerHeight);
    // (A phone that fell behind draws a smaller picture until these settings are changed by hand: touch/phone-picture.ts.)
    res.textContent = `${v.bufW}×${v.bufH}${autoScale.value < 1 ? ", lowered to keep it smooth" : ""}`;
  };
  paintRes();
  const G = () => P().graphics;
  // 4:3 stretched is what CS players look for, so it's a choice of its own; the Fit row under it sets the same thing.
  const aspectNow = () => (G().aspect === "4:3" ? (G().aspectFit === "bars" ? "4:3 bars" : "4:3 stretch") : G().aspect);
  const aspectRow: HTMLElement = select<string>("Aspect ratio", aspectNow, (v) => {
    const [aspect, fit] = v.split(" ") as [AspectRatio, AspectFit | undefined];
    up((p) => {
      p.graphics.aspect = aspect;
      if (fit) p.graphics.aspectFit = fit;
    });
    paintRes();
    fitRow.repaint?.();
  }, [
    ["native", "Screen"],
    ["4:3 stretch", "4:3 stretched"],
    ["4:3 bars", "4:3 with black bars"],
    ["5:4", "5:4"],
    ["16:10", "16:10"],
    ["16:9", "16:9"],
  ], {
    desc: "Draw the game at a fixed aspect ratio instead of your screen's. Stretched fills the screen, so everything looks wider (CS players' 4:3 stretched); black bars keeps the shape. Your FOV stays horizontal at 4:3, as in CS:S. In game only.",
    keywords: "aspect ratio stretched stretch 4:3 5:4 16:10 black bars letterbox res resolution cs krunker",
  });
  const fitRow: HTMLElement & { repaint?: () => void } = segmented<AspectFit>("Fit", () => G().aspectFit, (v) => {
    up((p) => (p.graphics.aspectFit = v));
    paintRes();
    aspectRow.querySelector("select")!.value = aspectNow();
  }, [
    ["stretch", "Stretched"],
    ["bars", "Black bars"],
  ], { when: () => G().aspect !== "native", needs: "an Aspect ratio", desc: "Stretched fills your screen with the fixed aspect ratio. Black bars keeps its shape.", keywords: "stretched black bars letterbox pillarbox fit aspect" });
  // Quality presets set Potato mode, antialiasing, anisotropic filtering, resolution and water reflections together;
  // changing any of them by hand shows no preset lit (custom). They also set snow, frost and pixel density, which can
  // change without unlighting it.
  const presetRow = segmented<GraphicsPreset>("Preset", () => graphicsPreset(G()) as GraphicsPreset, (v) => (up((p) => applyGraphicsPreset(p.graphics, v)), ctx.refresh()), [
    ["lowest", "Lowest"],
    ["low", "Low"],
    ["medium", "Medium"],
    ["high", "High"],
  ], {
    desc: "Lowest: Potato mode at half resolution, for PCs without a real graphics card. Low: Potato mode. Medium: full textures without antialiasing or water reflections, at 1× pixel density. High: everything on. Antialiasing changes apply after a reload.",
    keywords: "preset quality low medium high lowest potato performance fps lag laptop school chromebook integrated",
    own: false,
  });
  const repaintPreset = () => (presetRow as HTMLElement & { repaint?: () => void }).repaint?.();
  // A setting under a switch that's off (shadow strength under Sun shadows off) hides until it applies.
  const profiled = () => G().lightingProfile !== "map" || G().ambienceShowcase || G().lightingSource === "pack";
  const giOn = () => G().dynamicGI || G().tracedGI;
  const tracedStatus = hybridStatusNode();
  ui.whenGone(tracedStatus, () => dropHybridStatusNode(tracedStatus));
  return {
    columns: [
      [
        group(
          "Quality",
          presetRow,
          actions("Detect best settings", [button("Detect", () => void import("./detect-settings").then((m) => m.openDetectSettings()))], {
            desc: "Picks a preset for this computer the way a first visit does, by graphics chip and memory, says why, and asks before changing anything.",
            keywords: "detect auto automatic best recommended settings preset gpu graphics card integrated",
          }),
          select("Look", () => G().preset, (v) => void chooseGraphicsPreset(v), [
            ["source", "Source"], ["classic", "Plain"], ["enhanced", "Enhanced"], ["cinematic", "Cinematic · experimental"],
          ], { hint: () => (G().potato ? "Potato mode overrides this" : undefined), desc: "Source draws maps the way CS:S does: reflective water, and auto exposure and bloom on maps with HDR lighting. Plain is the fastest. Enhanced and Cinematic add effects CS:S doesn't have (their settings are under Advanced); Cinematic downloads its sky and materials once (about 23 MB).", keywords: "look source css cs:s hdr bloom exposure water reflections plain classic enhanced cinematic graphics" }),
          cinematicStatusNode(),
          toggle("Potato mode", () => G().potato, (v) => (up((p) => (p.graphics.potato = v)), paintRes(), repaintPreset()), {
            hint: "Flat colours, fewer effects",
            desc: "For slow GPUs and laptops: flat colours like dev textures, plain water and sky, no 3D skybox, no HiDPI.",
            own: () => graphicsDefault(G(), "potato"), keywords: "potato low performance fps lag laptop slow graphics quality textures dev flat",
          }),
          toggle("Antialiasing", () => G().antialias, (v) => (up((p) => (p.graphics.antialias = v)), repaintPreset()), {
            hint: "Applies after a reload",
            desc: "Smooths jagged edges (MSAA). Turning it off is one of the biggest FPS gains on integrated graphics and slow PCs.",
            own: () => graphicsDefault(G(), "antialias"), keywords: "antialiasing anti-aliasing aa msaa jagged edges smooth performance fps",
          }),
        ),
        group(
          "Display",
          toggle("Fullscreen when playing", () => G().fullscreen, (v) => up((p) => (p.graphics.fullscreen = v)), {
            hint: keyboardLockSupported ? "Also keeps Ctrl+W from closing the tab" : "Clicking into the game goes fullscreen",
            desc: keyboardLockSupported
              ? "Clicking into the game goes fullscreen and takes the keyboard: Ctrl+W (crouch + forward) can't close the tab, Esc pauses and resumes. Hold Esc to leave fullscreen."
              : "Clicking into the game goes fullscreen. This browser can't take the keyboard in fullscreen, so Esc also leaves fullscreen and Ctrl+W can still close the tab (you get a \"Leave site?\" prompt mid-run).",
            keywords: "fullscreen full screen keyboard lock ctrl+w close tab esc",
          }),
          range("Resolution", () => G().resolutionScale, (v) => (up((p) => (p.graphics.resolutionScale = v)), paintRes(), repaintPreset()), {
            min: 0.25, max: 2, step: 0.05, scale: 100, unit: "%", readout: res, peek: true,
            desc: "The game's render resolution. Lower it for more FPS on slow GPUs and laptops; above 100% sharpens edges and costs a lot. 100% = your screen, up to the Pixel density below.",
            own: () => graphicsDefault(G(), "resolutionScale"), keywords: "fps performance render quality resolution scale scaling low res upscale downscale",
          }),
          select("Pixel density", () => G().maxPixelRatio, (v) => (up((p) => (p.graphics.maxPixelRatio = v)), paintRes()), MAX_PIXEL_RATIOS.map((r) => [r, `${r}×`] as [number, string]), {
            hint: () => (G().potato ? "Potato mode draws 1×" : undefined),
            desc: "On a HiDPI screen, or a laptop scaled above 100%, the game can draw more than one pixel per point of the screen. 1× is the fastest and 2× the sharpest; the HUD and menus stay sharp either way. Medium, Low and Lowest set 1×, High 2×.",
            own: () => graphicsDefault(G(), "maxPixelRatio"), keywords: "pixel density dpi hidpi retina scaling 125% 150% device pixel ratio dpr resolution sharp blurry fps performance laptop integrated",
          }),
          aspectRow,
          fitRow,
        ),
        group(
          "Frame rate",
          fpsSelect("FPS limit", () => G().fpsLimit, (v) => up((p) => (p.graphics.fpsLimit = v)), [
            [60, "60"],
            [100, "100"],
            [144, "144"],
            [240, "240"],
            [360, "360"],
            [480, "480"],
            [720, "720"],
            [1000, "1000"],
            [0, "Unlimited"],
          ], FPS_MAX_RANGE, {
            zero: true,
            desc: "Custom… takes any number from 30 to 1000. Above your refresh rate needs Exceed monitor FPS.",
            keywords: "fps cap limit max frame rate frames framerate unlimited uncapped vsync 1000 custom typed number fps_max",
          }),
          fpsSelect("FPS limit in menus", () => G().menuFps, (v) => up((p) => (p.graphics.menuFps = v)), [
            [0, "Same as playing"],
            [30, "30"],
            [60, "60"],
            [120, "120"],
          ], FPS_MENU_RANGE, { zero: true, desc: "Custom… takes any number from 10 to 1000. Replays play at the FPS limit above.", keywords: "menu fps cap battery power pause replay custom fps_max_menu" }),
          toggle("Exceed monitor FPS", () => G().uncapped, (v) => up((p) => (p.graphics.uncapped = v)), {
            hint: () => (G().uncapped && !G().lowLatency ? "Needs Low-latency canvas in most browsers" : undefined),
            desc: "Needs Low-latency canvas, or a browser started with --disable-gpu-vsync --disable-frame-rate-limit.",
            keywords: "uncapped unlimited fps vsync latency frame rate exceed refresh",
          }),
          toggle("Low-latency canvas", () => G().lowLatency, (v) => up((p) => (p.graphics.lowLatency = v)), {
            desc: "Applies after a reload.",
            keywords: "low latency desynchronized canvas vsync fps tearing uncapped",
          }),
        ),
        group(
          "Benchmark",
          actions("Benchmark", [
            button("Run benchmark", () => void import("../bench/view").then((m) => m.openBenchmark()), { primary: true }),
            button("Results", () => void import("../bench/view").then((m) => { const last = m.benchRuns()[0]; if (last) m.showResults(last); }), { disabled: !loadRuns().length }),
          ], {
            desc: "Plays fixed scenes on the game's own maps at your settings and shows average FPS, 1% and 0.1% lows, stutters and a frame-time graph. Results stay in this browser, so you can compare before and after a change.",
            keywords: "benchmark test fps performance 1% low stutter frame time graph compare gpu",
          }),
        ),
      ],
      [
        group(
          "Colour & visibility",
          range("Brightness", () => G().brightness, (v) => up((p) => (p.graphics.brightness = v)), {
            min: 0.5, max: 2, step: 0.05, scale: 100, unit: "%", peek: true,
            desc: "Lighten or darken the game view. 100% keeps the original brightness. Does not affect HUD or menu colours.",
            keywords: "brightness light dark exposure visibility video",
          }),
          range("Gamma", () => G().gamma, (v) => up((p) => (p.graphics.gamma = v)), {
            min: 0.5, max: 2.5, step: 0.05, peek: true,
            desc: "Raise gamma to reveal dark midtones without changing pure black and white. 1 is neutral.",
            keywords: "gamma dark shadows visibility video",
          }),
          range("Vibrance", () => G().vibrance, (v) => up((p) => (p.graphics.vibrance = v)), {
            min: 0, max: 2, step: 0.05, scale: 100, unit: "%", peek: true,
            desc: "Adjust colour intensity in the game view. 100% keeps map colours; 0% is greyscale.",
            keywords: "vibrance saturation colour color video",
          }),
          toggle("Fullbright", () => G().fullbright, (v) => up((p) => (p.graphics.fullbright = v)), {
            peek: true,
            desc: "Remove baked lighting from map surfaces and props to make dark platforms easier to see. Keeps textures, fog and transparency. Works in Potato mode. Local view only.",
            keywords: "fullbright full bright lighting dark map shadows visibility video",
          }),
          toggle("Flashlight", () => G().flashlight, (v) => up((p) => (p.graphics.flashlight = v)), { hint: P().binds.flashlight?.[0] ? `${keyLabel(P().binds.flashlight[0])} in game` : undefined, desc: "Light up dark platforms where you look. Works in Potato mode and starts off on each map. Local view only; its state is not recorded in replays.", keywords: "flashlight torch dark lighting visibility lamp" }),
          mapLooksSettingsRow(),
        ),
        group(
          "Map and weather",
          select("Model lighting", () => G().modelLighting, (v) => up((p) => (p.graphics.modelLighting = v)), [
            ["off", "Off"], ["subtle", "Subtle"], ["full", "Full"],
          ], {
            hint: () => (G().potato ? "Off in Potato mode" : undefined),
            desc: "Hands, weapons and bunnies take the map's light, so they sit in dark and coloured rooms instead of glowing. Subtle keeps other players easy to see. Full follows the map further.",
            keywords: "model lighting light dark players bunny hands viewmodel knife ambient glow map",
          }),
          toggle("Prop lighting", () => G().propLighting, (v) => up((p) => (p.graphics.propLighting = v)), {
            desc: "Props take the map's light, as in CS:S. Turn it off to keep them bright on dark maps.",
            keywords: "prop props lighting light dark bright map models static trees platforms visibility",
          }),
          toggle("Map fog", () => G().mapFog, (v) => up((p) => (p.graphics.mapFog = v)), {
            hint: () => (G().potato ? "Off in Potato mode" : undefined),
            desc: "Fog the map was built with, drawn as in CS:S. It limits how far you can see on the maps that have it.",
            keywords: "fog haze distance visibility map env_fog_controller far see",
          }),
          toggle("Map details", () => G().mapDetails, (v) => up((p) => (p.graphics.mapDetails = v)), {
            hint: () => (G().potato ? "Off in Potato mode" : undefined),
            desc: "Signs, arrows, stains, glows and light beams the map was built with, drawn as in CS:S.",
            keywords: "overlays decals sprites glows light beams spotlights signs arrows details map info_overlay infodecal env_sprite",
          }),
          toggle("Water reflections", () => G().waterReflections, (v) => (up((p) => (p.graphics.waterReflections = v)), repaintPreset()), {
            hint: () => (G().potato ? "Off in Potato mode" : G().preset === "source" ? undefined : "Needs the Source look"),
            desc: "Water reflects the map, like CS:S. Draws the scene again wherever water is in view, so it costs FPS near water. Source look only.",
            own: () => graphicsDefault(G(), "waterReflections"), keywords: "water reflections reflect expensive performance fps",
          }),
          select<PrecipitationLevel>("Snow and rain", () => G().precipitation, (v) => up((p) => (p.graphics.precipitation = v)), [
            ["off", "Off"], ["light", "Light"], ["full", "Full"],
          ], {
            hint: () => (G().potato ? "Off in Potato mode" : undefined),
            desc: "Snow and rain falling on the maps built with weather, as in CS:S. Light draws half as many flakes and drops. The Quality presets set it: off on Lowest and Low, Light on Medium, Full on High.",
            own: () => graphicsDefault(G(), "precipitation"), keywords: "snow rain weather precipitation snowfall flakes drops christmas winter storm func_precipitation particles",
          }),
          toggle("Frost on players", () => G().frost, (v) => up((p) => (p.graphics.frost = v)), {
            hint: () => (G().potato ? "Off in Potato mode" : G().precipitation === "off" ? "Needs Snow and rain" : undefined),
            desc: "Bunnies and ghosts in falling snow slowly frost over, and thaw after they leave it. Off on the Lowest and Low presets.",
            own: () => graphicsDefault(G(), "frost"), keywords: "frost ice snow winter christmas rime cold players bunny ghost",
          }),
        ),
        skyGroup(ui, ctx),
        group(
          "Menus",
          segmented<MenuBackground>("Menu background", () => G().menuBackground, (v) => up((p) => (p.graphics.menuBackground = v)), [
            ["live", "Live map"],
            ["still", "Still"],
            ["off", "Off"],
          ], { desc: "A live map flythrough (or your PB ghost) behind the main menu. It drops to a still frame by itself if your GPU can't keep up.", keywords: "attract menu background main menu performance" }),
          menuMapsRow(),
          segmented<LoadoutPreviews>("Loadout previews", () => G().loadoutPreviews, (v) => up((p) => (p.graphics.loadoutPreviews = v)), [
            ["live", "Live"],
            ["still", "Still"],
          ], { desc: "Still draws the Loadout's 3D view only when what it shows changes, instead of keeping it moving. Easier on a slow PC. Low and Lowest pick Still.", own: () => graphicsDefault(G(), "loadoutPreviews"), keywords: "loadout preview 3d still live cosmetics knife bunny performance lag stutter slow" }),
        ),
      ],
    ],
    advanced: [
      group(
        "Sharpness",
        select("HDR antialiasing", () => G().hdrMsaa, (v) => up((p) => (p.graphics.hdrMsaa = v)), HDR_MSAA_LEVELS.map((n) => [n, n ? `${n}×` : "Off"] as [number, string]), {
          hint: () => (G().antialias ? undefined : "Needs Antialiasing"),
          desc: "On maps with HDR lighting the Source look draws the scene into its own target first, and antialiasing it costs the most there: 4× takes about half the GPU time of those frames, 2× less, Off none (jagged edges). Other maps and the HUD keep the browser's antialiasing. The Medium preset sets 2×, High 4×.",
          own: () => graphicsDefault(G(), "hdrMsaa"), keywords: "hdr antialiasing anti-aliasing aa msaa 2x 4x samples jagged edges performance fps gpu",
        }),
        select("Anisotropic filtering", () => G().anisotropy, (v) => (up((p) => (p.graphics.anisotropy = v)), repaintPreset()), [
          [1, "Off"],
          [2, "2×"],
          [4, "4×"],
          [8, "8×"],
          [16, "16×"],
        ], { desc: "Sharper textures on floors and walls seen at an angle. Costs a little GPU time, and a lot on PCs drawing without a graphics card.", own: () => graphicsDefault(G(), "anisotropy"), keywords: "af texture filtering quality" }),
        toggle("Sharp pixels", () => G().pixelated, (v) => up((p) => (p.graphics.pixelated = v)), {
          desc: "Scale a lowered resolution up with crisp square pixels instead of smoothing it.",
          keywords: "pixelated pixel nearest sharp crisp retro upscale filter blurry",
        }),
      ),
      group(
        "Effects",
        ui.dependsOn(h("p.set-note", null, "These need the Enhanced or Cinematic look."), () => G().preset === "source" || G().preset === "classic"),
        toggle("Bloom", () => G().bloom, (v) => up((p) => (p.graphics.bloom = v)), { desc: "Glow around bright surfaces. Source look: CS:S's bloom, on maps with HDR lighting only (as in CS:S). Enhanced and Cinematic: their own, softer glow.", keywords: "glow bloom hdr" }),
        toggle("Map visual profiles", () => G().mapProfiles, (v) => up((p) => (p.graphics.mapProfiles = v)), { desc: "Gentle bloom and haze tuning made for a few maps. Other maps look as they do without it. Enhanced and Cinematic only.", keywords: "map visual profile" }),
        toggle("Material detail", () => G().materialResponse, (v) => up((p) => (p.graphics.materialResponse = v)), { desc: "Roughness and normal detail lit by the map's own sun, on top of its baked lighting. Enhanced and Cinematic only.", keywords: "normal roughness material detail pbr" }),
        toggle("Edge smoothing", () => G().spatialAA, (v) => up((p) => (p.graphics.spatialAA = v)), { desc: "Smooths geometry edges in Enhanced and Cinematic, before the viewmodel and HUD are drawn.", keywords: "antialiasing fxaa edges" }),
        toggle("Contact shading", () => G().contactShading, (v) => up((p) => (p.graphics.contactShading = v)), { desc: "Soft shading in corners and where surfaces touch. Enhanced and Cinematic only; costs an extra pass.", keywords: "ambient occlusion ssao shadows depth" }),
        toggle("Atmospheric haze", () => G().atmosphere, (v) => up((p) => (p.graphics.atmosphere = v)), { desc: "A light haze over distance. Enhanced and Cinematic only; costs an extra pass.", keywords: "fog atmosphere depth" }),
        toggle("Sun shafts", () => G().sunShafts, (v) => up((p) => (p.graphics.sunShafts = v)), { desc: "Light rays from the sun, on maps that have one. Enhanced and Cinematic only.", keywords: "sun shafts god rays light" }),
        toggle("Volumetric light", () => G().volumetric, (v) => up((p) => (p.graphics.volumetric = v)), { desc: "Light scattering in the air, blocked by the sun's shadows. Needs Sun shadows and a map with a sun. Enhanced and Cinematic only.", keywords: "volumetric atmosphere fog light scattering" }),
      ),
      group(
        "Lighting",
        select("Lighting profile", () => G().ambienceShowcase && G().lightingProfile === "map" ? "ambience" : G().lightingProfile, (v) => up((p) => { p.graphics.lightingProfile = v; p.graphics.ambienceShowcase = v === "ambience"; if (v !== "map") { p.graphics.preset = composerPreset(p.graphics.preset); p.graphics.dynamicShadows = true; } if (v === "ambience") p.graphics.skyMode = "procedural"; }), [["map", "Map's own"], ["auto", "Automatic"], ["balanced", "Balanced"], ["daylight", "Daylight"], ["indoor", "Indoor / night"], ["ambience", "Ambience showcase"]], { desc: "Extra light over the map's baked lighting. Anything but the map's own switches Source or Plain to Enhanced and turns on sun shadows. Automatic picks daylight on maps with a sun, indoor on the rest. Ambience showcase is made for one map.", keywords: "lighting profile ambience cinematic sun indoor night daylight" }),
        range("Sun strength", () => G().directContribution, (v) => up((p) => (p.graphics.directContribution = v)), { min: 0, max: 2, step: 0.05, scale: 100, unit: "%", when: profiled, needs: "a Lighting profile", desc: "How strong the profile's sun light is, over the baked lighting.", keywords: "direct light contribution sun strength" }),
        range("Ambient strength", () => G().ambientContribution, (v) => up((p) => (p.graphics.ambientContribution = v)), { min: 0, max: 2, step: 0.05, scale: 100, unit: "%", when: profiled, needs: "a Lighting profile", desc: "How much fill light the profile (or the sky pack) adds.", keywords: "sky ambient contribution fill" }),
        select("Sun shadows", () => G().dynamicShadows ? G().shadowQuality : "off", (v) => up((p) => { p.graphics.dynamicShadows = v !== "off"; if (v !== "off") p.graphics.shadowQuality = v; }), [["off", "Off"], ["low", "Low · 512"], ["medium", "Medium · 1024"], ["high", "High · 2048"]], { desc: "Real sun shadows from moving things and players, over the baked lighting. Maps with a sun, Enhanced and Cinematic only.", keywords: "dynamic sun shadow map moving players quality" }),
        range("Shadow strength", () => G().shadowStrength, (v) => up((p) => (p.graphics.shadowStrength = v)), { min: 0, max: .4, step: .01, scale: 100, unit: "%", when: () => G().dynamicShadows, needs: "Sun shadows", desc: "How dark the extra shadows are. Dark rooms keep their detail.", keywords: "shadow contribution strength" }),
        range("Shadow range", () => G().shadowDistance, (v) => up((p) => (p.graphics.shadowDistance = v)), { min: 256, max: 4096, step: 128, unit: " units", when: () => G().dynamicShadows, needs: "Sun shadows", desc: "How far around you shadows reach. Smaller is sharper.", keywords: "shadow range distance" }),
        select("Nearby light shadows", () => G().localLights ? G().localQuality : "off", (v) => up((p) => { p.graphics.localLights = v !== "off"; if (v !== "off") p.graphics.localQuality = v; }), [["off", "Off"], ["low", "Low · 128"], ["medium", "Medium · 256"], ["high", "High · 512"]], { desc: "Coloured light and shadows from the map's lamps near you. Can be expensive. Enhanced and Cinematic only.", keywords: "point spot local light shadows lamps" }),
        select("Nearby lights", () => G().localBudget, (v) => up((p) => (p.graphics.localBudget = v)), [[1, "One"], [2, "Two"]], { when: () => G().localLights, needs: "Nearby light shadows", desc: "How many lamps at once. Only lamps in view count.", keywords: "local light budget" }),
        range("Nearby light strength", () => G().localStrength, (v) => up((p) => (p.graphics.localStrength = v)), { min: 0, max: .5, step: .01, scale: 100, unit: "%", when: () => G().localLights, needs: "Nearby light shadows", desc: "How much the lamps add over the baked lighting.", keywords: "local light contribution strength" }),
        select("Bounce light", () => G().tracedGI ? "traced" : G().dynamicGI ? "screen" : "off", (v) => up((p) => { p.graphics.tracedGI = v === "traced"; p.graphics.dynamicGI = v === "screen"; }), [["off", "Off"], ["screen", "Screen-space"], ["traced", "Traced · experimental"]], { desc: "Light bouncing off surfaces, over the baked lighting. Traced follows one bounce through the whole map and loads only when picked; it can be slow. Enhanced and Cinematic only.", keywords: "ray tracing world gi indirect bounce global illumination experimental" }),
        ui.dependsOn(tracedStatus, () => G().tracedGI),
        select("Bounce quality", () => G().giQuality, (v) => up((p) => (p.graphics.giQuality = v)), [["low", "Low"], ["medium", "Medium"]], { when: () => G().dynamicGI, needs: "Bounce light on Screen-space", desc: "Screen-space bounce quality." , keywords: "indirect gi quality" }),
        range("Bounce strength", () => G().giStrength, (v) => up((p) => (p.graphics.giStrength = v)), { min: 0, max: .5, step: .01, scale: 100, unit: "%", when: giOn, needs: "Bounce light", desc: "How much bounced light is added.", keywords: "indirect contribution gi strength" }),
        range("Bounce range", () => G().giRange, (v) => up((p) => (p.graphics.giRange = v)), { min: 32, max: 512, step: 32, unit: " units", when: giOn, needs: "Bounce light", desc: "How far light travels in a bounce.", keywords: "indirect range gi distance" }),
      ),
      group(
        "Clouds",
        toggle("Volumetric clouds", () => G().clouds, (v) => up((p) => { p.graphics.clouds = v; if (v) p.graphics.preset = composerPreset(p.graphics.preset); }), { desc: "Moving 3D clouds (switches Source or Plain to Enhanced). Best with a clear sky; photographed skies have their own clouds. Costs GPU time.", keywords: "clouds weather volumetric" }),
        select("Cloud quality", () => G().cloudQuality, (v) => up((p) => (p.graphics.cloudQuality = v)), [["low", "Low · 320×180"], ["medium", "Medium · 480×270"], ["high", "High · 640×360"]], { when: () => G().clouds, needs: "Volumetric clouds", desc: "The resolution clouds are drawn at.", keywords: "cloud quality" }),
        range("Cloud coverage", () => G().cloudCoverage, (v) => up((p) => (p.graphics.cloudCoverage = v)), { min: 0, max: 1, step: .01, scale: 100, unit: "%", when: () => G().clouds, needs: "Volumetric clouds", keywords: "cloud coverage amount" }),
        range("Cloud density", () => G().cloudDensity, (v) => up((p) => (p.graphics.cloudDensity = v)), { min: 0, max: 2, step: .05, scale: 100, unit: "%", when: () => G().clouds, needs: "Volumetric clouds", keywords: "cloud density thickness" }),
      ),
    ],
  };
}

// ---------------------------------------------------------------------------------------------
// Audio (default content until an audio module registers "audio")

function audioSection(): SettingsContent {
  return {
    columns: [
      [group("Volume", range("Master volume", () => P().volume, (v) => up((p) => (p.volume = v)), { min: 0, max: 1, step: 0.05, scale: 100, unit: "%", desc: "Overall game volume.", keywords: "sound audio" }))],
      [],
    ],
  };
}

// ---------------------------------------------------------------------------------------------

/** Which maps play behind the main menu (menu-maps.ts), with the way into their picker. */
function menuMapsRow(): HTMLElement {
  const now = h("span.set-menu-maps");
  const r = row("Main menu maps", h("div.btn-row", null, now, button("Choose", () => void import("./menu-map-picker").then((m) => m.openMenuMapPicker()))), {
    desc: "The map behind the main menu: Automatic (your latest PB, or a map picked for the day), or your own. With several, they take turns.",
    keywords: "menu background main menu map maps rotation rotate shuffle playlist own custom choose select home screen wallpaper loading screen attract scene",
  });
  whileShown(now, () => (now.textContent = menuMapsText(P().menuMaps)));
  return valued(r, () => JSON.stringify(P().menuMaps), () => up((p) => (p.menuMaps = clone(DEFAULT_PREFS.menuMaps))), () => {}, () => "Automatic");
}

const reset = (id: keyof typeof RESETS) => () => up(RESETS[id]);
const BUILTIN: Section[] = [
  { id: "mouse", label: "Mouse & view", blurb: "", order: 10, render: mouseSection, reset: reset("mouse") },
  { id: "keys", label: "Keys", blurb: "Click a slot, then press a key. Backspace clears.", order: 20, render: keysSection, reset: reset("keys") },
  { id: "crosshair", label: "Crosshair", blurb: "", order: 25, render: crosshairSection, reset: reset("crosshair") },
  { id: "hud", label: "HUD", blurb: "", order: 30, render: hudSection, reset: reset("hud") },
  { id: "stats", label: "Trainer & stats", blurb: "", order: 35, render: statsSection, reset: reset("stats") },
  { id: "practice", label: "Practice", blurb: "", order: 40, render: practiceSection, reset: reset("practice") },
  { id: "ghost", label: "Ghosts & players", blurb: "", order: 50, render: ghostSection, reset: reset("ghost") },
  { id: "graphics", label: "Graphics", blurb: "", order: 60, render: graphicsSection, reset: () => void chooseGraphicsPreset("source").then(() => up(RESETS.graphics)) },
  { id: "audio", label: "Audio", blurb: "", order: 70, render: audioSection, reset: reset("audio") },
];

/** Built-ins with registered sections merged in (same id replaces the content; new ids add sections). */
function sections(): Section[] {
  const out = BUILTIN.map((s) => ({ ...s }));
  const nested = registeredSections().filter((r) => r.advancedUnder || r.under);
  for (const r of registeredSections().filter((r) => !r.advancedUnder && !r.under)) {
    const base = out.find((s) => s.id === r.id);
    const entry: Section = {
      id: r.id,
      label: r.label ?? base?.label ?? r.id,
      blurb: r.blurb ?? base?.blurb ?? "",
      order: r.order ?? base?.order ?? 100,
      icon: r.icon ?? base?.icon,
      render: (ctx) => r.render(ui, ctx),
      reset: r.reset,
    };
    if (base) Object.assign(base, entry);
    else out.push(entry);
  }
  for (const parent of out) {
    const children = nested.filter((r) => (r.advancedUnder ?? r.under) === parent.id).sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
    if (!children.length) continue;
    const { render, reset } = parent;
    const groups = (of: typeof children, ctx: Ctx) => of.flatMap((child) => {
      const content = child.render(ui, ctx);
      return Array.isArray(content) ? content : [...content.columns.flat(), ...(content.advanced ?? [])];
    });
    const page = children.filter((r) => r.under);
    parent.render = (ctx) => {
      const content = render(ctx);
      const base = Array.isArray(content) ? { columns: [content], advanced: [] } : content;
      const columns = [...base.columns];
      columns.push([...(columns.pop() ?? []), ...groups(page, ctx)]);
      return { columns, advanced: [...(base.advanced ?? []), ...groups(children.filter((r) => r.advancedUnder), ctx)] };
    };
    if (reset) parent.reset = () => (reset(), page.forEach((r) => r.reset?.()));
  }
  return out.sort((a, b) => a.order - b.order);
}

/** Lays content out in columns (explicit, or a flat list balanced by CSS columns); one column on narrow screens. */
function layout(content: SettingsContent): HTMLElement {
  if (Array.isArray(content)) return h("div.set-cols.auto", null, ...content);
  return h("div.set-cols", null, ...content.columns.filter((c) => c.length).map((c) => h("div.set-col", null, ...c)));
}

/** Sections whose Advanced disclosure is open (this tab only: it's where you were, not a setting). */
const ADV_OPEN = "bunnyhop:settings-advanced";
const advOpen = (): Set<string> => {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(ADV_OPEN) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
};

/**
 * The section's rarely used rows, behind one "Advanced" line under its groups. Closed until opened; the search opens it
 * while it shows a match inside (and puts it back as it was after).
 */
function advancedBlock(id: string, groups: HTMLElement[]): HTMLElement | null {
  if (!groups.length) return null;
  // Rows hidden until they apply (a `when` row) aren't counted.
  const n = groups.reduce((k, g) => k + g.querySelectorAll(".set-row:not([hidden])").length, 0);
  const d = h(
    "details.set-adv",
    { "data-sec": id },
    h("summary.set-adv-sum", null, h("span.set-adv-chev", { "aria-hidden": "true" }, icon("chevronRight")), h("span", null, "Advanced"), h("small", null, `${n} more`)),
    h("div.set-cols.auto", null, ...groups),
  ) as HTMLDetailsElement;
  d.open = advOpen().has(id);
  d.addEventListener("toggle", () => {
    if (d.dataset.searchOpen !== undefined) return;
    const open = advOpen();
    if (d.open) open.add(id);
    else open.delete(id);
    sessionStorage.setItem(ADV_OPEN, JSON.stringify([...open]));
  });
  return d;
}

const LAST_SECTION = "bunnyhop:settings-tab";
const FOCUSABLE = "button:not([disabled]), input:not([hidden]):not([type=hidden]), select, textarea, [tabindex]:not([tabindex='-1'])";
/** Sections whose rows print current binds (re-rendered when Keys changes). */
const BIND_READERS = ["viewmodel", "audio", "hud", "practice"];
const SUGGESTIONS = ["sens", "fov", "crosshair", "keys overlay", "keybinds", "volume"];

/** How long a Reset button offers the way back. */
const UNDO_MS = 12_000;
/** Puts back every setting that differs from `before` (whole top-level keys: `hud`, `binds`...). */
function restorePrefs(before: Prefs): void {
  prefs.update((p) => {
    for (const k of Object.keys(before) as (keyof Prefs)[]) if (JSON.stringify(p[k]) !== JSON.stringify(before[k])) (p as unknown as Record<string, unknown>)[k] = clone(before[k]);
  });
}
/** A row across re-renders (section / group / label). */
const rowKey = (r: HTMLElement) => `${r.closest<HTMLElement>(".set-sec")?.dataset.sec}/${r.closest<HTMLElement>(".set-group")?.dataset.group}/${r.dataset.label}`;

export interface SettingsPanelOpts {
  /** "How to bhop" (Keys section). */
  openControls?: () => void;
}

interface SecDom {
  s: Section;
  el: HTMLElement;
  body: HTMLElement;
  head: HTMLElement;
  rail: HTMLButtonElement;
  reset: HTMLButtonElement | null;
  /** Its rows are made (until then the section takes no space: settings.css .pending). */
  built: boolean;
}

/** One open settings screen, as its sections reach it: cut when the screen closes. */
interface ScreenLink {
  refresh: ((id: string) => void) | null;
}
/** (Out here so it holds `link` and nothing else: sky packs and custom CSS keep their last ctx for good.) */
const sectionCtx = (link: ScreenLink, id: string, openControls?: () => void): Ctx => ({ refresh: () => link.refresh?.(id), openControls });

export function settingsPanel(o: SettingsPanelOpts = {}): HTMLElement {
  let all = sections();
  let query = "";
  let index: IndexedEntry<HTMLElement>[] | null = null;
  /** "Did you mean" for a query with no matches (Enter takes it). */
  let suggestion: string | null = null;
  /** The Changed button: only rows that weren't at their default when it was pressed (a row put back stays in view). */
  let onlyChanged: Set<string> | null = null;
  const dom = new Map<string, SecDom>();
  let current = sessionStorage.getItem(LAST_SECTION) ?? "";
  if (current === "controls") current = "keys";
  if (current === "paint" || current === "measure") current = "practice"; // (sections until v0.1.0)

  // ---- chrome
  const search = h("input.set-q", { type: "search", placeholder: "Search settings: sens, fov, keys overlay, crosshair…", "aria-label": "Search settings", spellcheck: "false", autocomplete: "off", "aria-controls": "set-scroll" });
  const clearBtn = h("button.set-q-clear", { type: "button", "aria-label": "Clear search", hidden: true }, icon("close"));
  const count = h("span.set-q-count", { "aria-hidden": "true" });
  const status = h("span.sr-only", { role: "status", "aria-live": "polite" });
  const searchBox = h("label.set-search", null, h("span.set-q-icon", { "aria-hidden": "true" }, icon("search")), search, count, clearBtn, h("kbd.set-q-kbd", { "aria-hidden": "true" }, "/"), status);
  const actBtn = (ic: string, label: string, cls: string, onclick: () => void, title: string) => h(`button.btn.btn-sm.btn-ghost.set-act${cls}`, { type: "button", title, onclick }, icon(ic), h("span", null, label));
  const rerenderAll = () => paintAll(false);
  const exportBtn = actBtn("export", "Export", "", () => openSettingsTransfer("export", { onApplied: rerenderAll }), "Copy your settings as a code or save them as a file");
  const importBtn = actBtn("import", "Import", "", () => openSettingsTransfer("import", { onApplied: rerenderAll }), "Paste a settings code or load a settings file");
  const resetAllBtn = actBtn("reset", "Reset all", ".set-reset-all", () => void (undoAll ? undoAll() : resetAll()), "Put every setting back to its default");
  const changedBtn = actBtn("tune", "Changed", ".set-changed", () => showChanged(!onlyChanged), "Show only the settings you changed");
  changedBtn.setAttribute("aria-pressed", "false");
  const rail = h("nav.set-rail", { "aria-label": "Settings sections" });
  const list = h("div.set-sections");
  const empty = h("div.set-empty", { hidden: true });
  const scroller = h("div.set-scroll", { id: "set-scroll", tabindex: "-1" }, list, empty);
  // Every write is saved at once: a tick flashes at the foot of the rail (no standing "Saved automatically" line).
  const saved = h("span.set-saved", { role: "img", "aria-label": "Saved" }, icon("check"));
  // The hovered (else focused) row's description, in one quiet line under the page (no ⓘ on every row).
  const help = h("p.set-help", { "aria-hidden": "true" });
  const root = h(
    "div.settings",
    null,
    h("div.set-top", null, searchBox, h("div.set-actions", null, profileMenu({ onApplied: rerenderAll }), changedBtn, exportBtn, importBtn, resetAllBtn, nativeClient()?.openSettings ? actBtn("settings", "Desktop", "", openClientSettings, "Open desktop client settings") : null)),
    h("aside.set-side", null, rail, saved),
    scroller,
    help,
  );

  // ---- a sky file (.hdr, PNG/JPEG/WebP, .bhsky.json) dropped on the page while Graphics is open: imported like Import file there
  let dropOff = 0;
  const graphicsOpen = (e: DragEvent) => current === "graphics" || !!(e.target as Element | null)?.closest?.('[data-sec="graphics"]');
  const carriesFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
  root.addEventListener("dragover", (e) => {
    if (!carriesFiles(e) || !graphicsOpen(e)) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = "copy";
    root.classList.add("sky-drop");
    // dragover repeats while a file is held over the page; it stops when the file leaves or is dropped.
    clearTimeout(dropOff);
    dropOff = window.setTimeout(() => root.classList.remove("sky-drop"), 200);
  });
  root.addEventListener("drop", (e) => {
    if (!carriesFiles(e) || !graphicsOpen(e)) return;
    e.preventDefault();
    root.classList.remove("sky-drop");
    const files = [...(e.dataTransfer?.files ?? [])];
    importSkyFile(files.find((f) => skyFileKind(f.name)) ?? files[0]!);
  });

  // ---- sections
  function buildSections(): void {
    capturing?.();
    dom.clear();
    rail.replaceChildren();
    list.replaceChildren();
    for (const s of all) {
      const id = `set-sec-${s.id}`;
      const resetBtn = s.reset ? h("button.btn.btn-sm.btn-ghost.set-sec-reset", { type: "button", "aria-label": `Reset ${s.label} to defaults` }, icon("reset"), h("span", null, "Reset")) : null;
      const head = h(
        "header.set-sec-head",
        null,
        h("div.set-sec-title", null, h("h3", { id: `${id}-h` }, s.label), s.blurb ? h("p", null, s.blurb) : null),
        resetBtn,
      );
      const body = h("div.set-sec-body");
      const el = h("section.set-sec.pending", { id, "data-sec": s.id, "aria-labelledby": `${id}-h` }, head, body);
      const item = h("button.set-rail-item", { type: "button", "data-sec": s.id, "aria-controls": id }, h("span.set-rail-icon", { "aria-hidden": "true" }, sectionIcon(s.id, s.icon)), h("span.set-rail-label", null, s.label)) as HTMLButtonElement;
      item.addEventListener("click", () => jump(s.id));
      item.addEventListener("focus", () => item.matches(":focus-visible") && s.id !== current && jump(s.id));
      rail.append(item);
      list.append(el);
      const d: SecDom = { s, el, body, head, rail: item, reset: resetBtn, built: false };
      dom.set(s.id, d);
      if (resetBtn) armReset(resetBtn, s);
    }
    if (!dom.has(current)) current = all[0]?.id ?? "";
    mark(current);
    if (current) ensure(dom.get(current)!);
    fillSoon();
  }

  /** Makes a section's rows if they aren't there yet. The section you're in stays where it is on screen. */
  function ensure(d: SecDom): void {
    if (d.built) return;
    const here = scroller.clientHeight > 0 && d.s.id !== current ? dom.get(current) : undefined;
    const top = here?.built ? here.el.getBoundingClientRect().top : null;
    d.built = true;
    paintSection(d, false);
    d.el.classList.remove("pending");
    if (top === null) return;
    if (d.el.compareDocumentPosition(here!.el) & Node.DOCUMENT_POSITION_FOLLOWING) list.style.removeProperty("padding-top"); // (jump)
    scroller.scrollTop += here!.el.getBoundingClientRect().top - top;
  }
  const ensureAll = () => dom.forEach(ensure);

  let filling = false;
  /** The sections not made yet, one per idle moment: those after the one you're in first, then those before it. */
  function fillSoon(): void {
    if (filling) return;
    filling = true;
    scroller.style.overflowAnchor = "none"; // (ensure keeps the place itself)
    const done = () => ((filling = false), scroller.style.removeProperty("overflow-anchor"));
    const idle = (fn: () => void) => ("requestIdleCallback" in window ? requestIdleCallback(fn, { timeout: 250 }) : setTimeout(fn, 30));
    const step = () => {
      const secs = [...dom.values()];
      const at = secs.findIndex((d) => d.s.id === current);
      const next = [...secs.slice(at), ...secs.slice(0, at).reverse()].find((d) => !d.built);
      if (!next || (placed && !root.isConnected)) return done();
      if (capturing) return void setTimeout(step, 250); // (painting ends a key capture)
      ensure(next);
      idle(step);
    };
    idle(step);
  }

  const link: ScreenLink = {
    refresh: (id) => {
      const d = dom.get(id);
      if (d) paintSection(d, true);
      if (id === "keys") for (const r of BIND_READERS) dom.get(r) && paintSection(dom.get(r)!, false);
    },
  };
  const ctxFor = (d: SecDom): Ctx => sectionCtx(link, d.s.id, o.openControls);

  /** Renders one section's body. keepFocus: re-rendered in place (the focused control keeps focus). */
  function paintSection(d: SecDom, keepFocus: boolean): void {
    if (!d.built) return; // (made with the values of then)
    capturing?.();
    const focusIdx = keepFocus ? [...d.body.querySelectorAll<HTMLElement>(FOCUSABLE)].indexOf(document.activeElement as HTMLElement) : -1;
    let content: SettingsContent;
    try {
      content = d.s.render(ctxFor(d));
    } catch (e) {
      console.error(`settings: section ${d.s.id} failed`, e);
      content = [h("p.dim", null, "This section couldn't be shown.")];
    }
    d.body.replaceChildren(layout(content), ...(Array.isArray(content) ? [] : [advancedBlock(d.s.id, content.advanced ?? [])].filter((x): x is HTMLElement => !!x)));
    // A section of one group doesn't say its name twice (Account > Account).
    for (const t of d.body.querySelectorAll<HTMLElement>(":scope > .set-cols > .set-col:only-child > .set-group > .set-group-title, :scope > .set-cols > .set-group > .set-group-title")) t.hidden = t.textContent === d.s.label;
    index = null;
    markChanged(d.body);
    if ((query || onlyChanged) && !d.el.classList.contains("pending")) applySearch(false);
    if (focusIdx >= 0) d.body.querySelectorAll<HTMLElement>(FOCUSABLE)[focusIdx]?.focus({ preventScroll: true });
    queueTail();
  }

  function paintAll(keepScroll = true): void {
    const top = scroller.scrollTop;
    for (const d of dom.values()) paintSection(d, false);
    if (keepScroll) scroller.scrollTop = top;
  }

  // ---- reset
  /** After a reset: the way back to `before` for UNDO_MS, then `end`. Only what differs now is put back. */
  function offerUndo(before: Prefs, end: () => void): { undo: () => void } {
    const timer = window.setTimeout(end, UNDO_MS);
    return {
      undo: () => {
        clearTimeout(timer);
        restorePrefs(before);
        paintAll();
        end();
      },
    };
  }

  function armReset(btn: HTMLButtonElement, s: Section): void {
    let armed = 0;
    let back: { undo: () => void } | null = null;
    const label = btn.querySelector("span")!;
    const disarm = () => {
      clearTimeout(armed);
      armed = 0;
      btn.classList.remove("armed");
      label.textContent = "Reset";
      btn.setAttribute("aria-label", `Reset ${s.label} to defaults`);
    };
    btn.addEventListener("blur", () => armed && setTimeout(() => document.activeElement !== btn && disarm(), 0));
    btn.addEventListener("click", () => {
      if (back) return back.undo();
      if (!armed) {
        armed = window.setTimeout(disarm, 3500);
        btn.classList.add("armed");
        label.textContent = `Reset ${s.label}?`;
        btn.setAttribute("aria-label", `Click again to reset ${s.label} to defaults`);
        return;
      }
      disarm();
      const before = clone(P());
      s.reset?.();
      // Other sections can show what a reset changed: re-render them all.
      paintAll();
      label.textContent = "Undo";
      btn.setAttribute("aria-label", `Undo the reset of ${s.label}`);
      btn.classList.add("undo");
      back = offerUndo(before, () => ((back = null), btn.classList.remove("undo"), disarm()));
    });
  }

  async function resetAll(): Promise<void> {
    const ok = await confirmDialog({
      title: "Reset all settings?",
      body: "Every setting goes back to its default: sensitivity, FOV, crosshair, HUD layout, key binds, ghosts, graphics, viewmodel and sound. Your account, runs, profiles and bunny colourway aren't touched. Tip: Export first to keep a copy.",
      confirm: "Reset everything",
      danger: true,
    });
    if (!ok || !root.isConnected) return;
    const before = clone(P());
    prefs.reset();
    paintAll();
    const label = resetAllBtn.querySelector("span")!;
    label.textContent = "Undo reset";
    undoAll = offerUndo(before, () => ((undoAll = null), (label.textContent = "Reset all"))).undo;
    resetAllBtn.focus({ preventScroll: true });
  }
  let undoAll: (() => void) | null = null;

  // ---- rail: which section you're in, jumping
  function mark(id: string): void {
    current = id;
    sessionStorage.setItem(LAST_SECTION, id);
    for (const [sid, d] of dom) {
      const on = sid === id;
      d.rail.classList.toggle("on", on);
      if (on) d.rail.setAttribute("aria-current", "true");
      else d.rail.removeAttribute("aria-current");
      d.rail.tabIndex = on ? 0 : -1;
      if (on) d.rail.dataset.autofocus = "";
      else delete d.rail.dataset.autofocus;
    }
  }

  let jumpedAt = -Infinity;
  /** Cuts to a section (see the header: instant, with an arrival fade on its header). */
  function jump(id: string): void {
    const d = dom.get(id);
    if (!d) return;
    if (!d.built) {
      mark(id);
      ensure(d);
      if (scroller.clientHeight) fitTail(); // (room below it to scroll to)
    }
    jumpedAt = performance.now();
    mark(id);
    if (!scroller.isConnected) return;
    // Clear of the scroller's top fade (settings.css: 0.6rem).
    const fade = 0.6 * parseFloat(getComputedStyle(document.documentElement).fontSize);
    const off = () => d.el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - fade;
    scroller.scrollTop += off();
    // Nothing above it is made yet, so nothing to scroll clear of the fade: padding, until something is (ensure).
    const secs = [...dom.values()];
    if (secs[0] !== d && secs.find((x) => x.built) === d) list.style.paddingTop = `${Math.max(0, -off())}px`;
    if (!reducedMotion()) {
      d.head.classList.remove("arrive");
      void d.head.offsetWidth;
      d.head.classList.add("arrive");
    }
  }

  const visibleSecs = () => [...dom.values()].filter((d) => !d.el.classList.contains("s-miss"));
  function spy(): void {
    if (performance.now() - jumpedAt < 250 || !scroller.clientHeight) return;
    const secs = visibleSecs().filter((d) => d.built);
    if (!secs.length) return;
    // The end of the scroll is the last section, by fiat (its top may never reach the band on a tall screen).
    const max = scroller.scrollHeight - scroller.clientHeight;
    if (max > 4 && scroller.scrollTop >= max - 4) return mark(secs[secs.length - 1].s.id);
    const band = scroller.getBoundingClientRect().top + scroller.clientHeight * 0.3;
    let at = secs[0];
    for (const d of secs) if (d.el.getBoundingClientRect().top <= band) at = d;
    if (at.s.id !== current) mark(at.s.id);
  }
  let spyQueued = false;
  scroller.addEventListener(
    "scroll",
    () => {
      if (spyQueued) return;
      spyQueued = true;
      requestAnimationFrame(() => ((spyQueued = false), spy()));
    },
    { passive: true },
  );

  /** Lets the last visible section scroll to the top (measured: zero whenever the content already reaches). */
  let tailQueued = false;
  function queueTail(): void {
    if (tailQueued) return;
    tailQueued = true;
    requestAnimationFrame(() => ((tailQueued = false), fitTail()));
  }
  function fitTail(): void {
    const secs = visibleSecs().filter((d) => d.built);
    const last = secs[secs.length - 1]?.el;
    if (!last || !scroller.clientHeight) return void list.style.setProperty("--set-tail", "0px");
    // (Measured with the tail that is there: taking it away first would move a page scrolled to its end.)
    const tail = parseFloat(list.style.getPropertyValue("--set-tail")) || 0;
    const below = list.getBoundingClientRect().bottom - tail - last.getBoundingClientRect().top;
    if (below <= 0) return;
    list.style.setProperty("--set-tail", `${Math.max(0, Math.round(scroller.clientHeight - below))}px`);
  }

  // First layout (the panel is built before it's attached): land on the remembered section.
  let placed = false;
  const ro = new ResizeObserver(() => {
    // (Built before it's attached: the first callback can come while it's still detached. Only a panel that was on
    // the page and left it is done.)
    if (!root.isConnected) return placed ? cleanup() : undefined;
    if (!scroller.clientHeight) return;
    fitTail();
    if (!placed) {
      placed = true;
      if (current && current !== all[0]?.id && !query) jump(current);
    }
  });
  ro.observe(scroller);

  // ---- search
  function buildIndex(): IndexedEntry<HTMLElement>[] {
    const out: IndexedEntry<HTMLElement>[] = [];
    for (const d of dom.values()) {
      for (const r of d.body.querySelectorAll<HTMLElement>(".set-row")) {
        // Shortcut switches (HUD → Show on screen) for a setting whose own row is in another section: the search finds
        // that row, once, where it lives.
        if (r.dataset.mirror !== undefined) continue;
        const name = r.querySelector<HTMLElement>(".set-name");
        if (name && name.dataset.orig === undefined) name.dataset.orig = name.textContent ?? "";
        out.push(
          indexEntry({
            label: r.dataset.label ?? "",
            hint: r.querySelector(".set-hint")?.textContent ?? "",
            tip: rowDesc(r),
            group: d.s.label,
            sub: r.closest<HTMLElement>(".set-group")?.dataset.group ?? "",
            aliases: r.dataset.keywords ?? "",
            node: r,
          }),
        );
      }
    }
    return out;
  }

  /** A row the results can show: a row waiting for another setting too, when it says which (RowOpts.needs). */
  const reachable = (r: HTMLElement) => !r.hidden || r.dataset.needs !== undefined;

  function markName(r: HTMLElement, q: string): void {
    const name = r.querySelector<HTMLElement>(".set-name");
    const text = name?.dataset.orig;
    if (!name || text === undefined) return;
    const ranges = q ? matchRanges(text, q) : [];
    if (!ranges.length) {
      if (name.firstElementChild || name.textContent !== text) name.textContent = text;
      return;
    }
    name.textContent = "";
    let at = 0;
    for (const [a, b] of ranges) {
      if (a > at) name.append(text.slice(at, a));
      name.append(h("mark", null, text.slice(a, b)));
      at = b;
    }
    if (at < text.length) name.append(text.slice(at));
  }

  /** Filters every row in place. toTop: scroll the results to the top (a new query). */
  function applySearch(toTop: boolean): void {
    const words = tokenize(query).length > 0;
    const active = words || !!onlyChanged;
    if (active) ensureAll();
    if (!index) index = buildIndex();
    const found = words ? searchSettings(index, query) : active ? index : [];
    const results = found.filter((r) => reachable(r.entry.node!) && (!onlyChanged || onlyChanged.has(rowKey(r.entry.node!))));
    const hit = new Set(results.map((r) => r.entry.node!));
    const best = words ? results[0]?.entry.node ?? null : null;
    root.classList.toggle("is-searching", active);
    for (const d of dom.values()) {
      let any = false;
      for (const g of d.body.querySelectorAll<HTMLElement>(".set-group")) {
        let gAny = false;
        for (const r of g.querySelectorAll<HTMLElement>(".set-row")) {
          const show = !active || hit.has(r);
          r.classList.toggle("s-miss", !show);
          r.classList.toggle("s-needs", active && show && r.dataset.needs !== undefined);
          r.classList.toggle("is-top", active && r === best);
          markName(r, active ? query : "");
          if (show && (active ? reachable(r) : !r.hidden)) gAny = true;
        }
        // Furniture (previews, readouts) goes with the query; wrappers of rows go when all their rows did.
        for (const c of g.querySelectorAll<HTMLElement>(".set-group-rows > :not(.set-row)")) {
          const rows = [...c.querySelectorAll<HTMLElement>(".set-row")];
          c.classList.toggle("s-miss", active && (!rows.length || rows.every((r) => r.classList.contains("s-miss") || !reachable(r))));
        }
        g.classList.toggle("s-miss", active && !gAny);
        any ||= gAny;
      }
      for (const c of d.body.querySelectorAll<HTMLElement>(".set-col > :not(.set-group), .set-cols > :not(.set-col):not(.set-group)")) c.classList.toggle("s-miss", active);
      // Advanced: opened while it holds a match, back as it was when the search is cleared.
      for (const adv of d.body.querySelectorAll<HTMLDetailsElement>("details.set-adv")) {
        const hasHit = active && !!adv.querySelector(".set-group:not(.s-miss)");
        adv.classList.toggle("s-miss", active && !hasHit);
        if (hasHit && adv.dataset.searchOpen === undefined) {
          adv.dataset.searchOpen = String(adv.open);
          adv.open = true;
        } else if (!active && adv.dataset.searchOpen !== undefined) {
          adv.open = adv.dataset.searchOpen === "true";
          setTimeout(() => delete adv.dataset.searchOpen, 0);
        }
      }
      d.el.classList.toggle("s-miss", active && !any);
      d.rail.classList.toggle("s-miss", active && !any);
    }
    const n = results.length;
    count.textContent = active ? (n ? (onlyChanged ? `${n} changed` : `${n} ${n === 1 ? "match" : "matches"}`) : "") : "";
    status.textContent = onlyChanged ? (n ? `${n} changed ${n === 1 ? "setting" : "settings"}.` : "No changed settings here.") : active ? (n ? `${n} ${n === 1 ? "setting matches" : "settings match"}. Enter goes to the first.` : `No settings match ${query.trim()}. Try sens, fov, keys overlay or volume.`) : "";
    clearBtn.hidden = !search.value;
    empty.hidden = !active || n > 0;
    list.hidden = active && !n;
    suggestion = words && !n && !onlyChanged ? didYouMean(index, query) : null;
    if (onlyChanged && !n) empty.replaceChildren(h("strong", null, words ? "None of your changed settings match" : "Everything is at its default"), button("Show all settings", () => showChanged(false)));
    else if (active && !n) {
      empty.replaceChildren(
        h("span.set-empty-icon", { "aria-hidden": "true" }, icon("search")),
        h("strong", null, `No settings match “${query.trim()}”`),
        ...(suggestion ? [h("span", null, "Did you mean ", h("button.link-btn.set-dym", { type: "button", onclick: () => setQuery(suggestion!, true) }, suggestion), "? Enter searches it.")] : []),
        h("span.dim", null, suggestion ? "Or try one of these:" : "Try one of these:"),
        h("div.set-empty-chips", null, ...SUGGESTIONS.map((w) => h("button.chip-btn", { type: "button", onclick: () => setQuery(w, true) }, w))),
      );
    }
    if (toTop) scroller.scrollTop = 0;
    queueTail();
    if (active && best) {
      const sec = best.closest<HTMLElement>(".set-sec")?.dataset.sec;
      if (sec) mark(sec);
    } else if (!active) requestAnimationFrame(spy);
  }

  function showChanged(on: boolean): void {
    if (on) {
      ensureAll();
      onlyChanged = new Set([...list.querySelectorAll<HTMLElement>(".set-row")].filter(rowChanged).map(rowKey));
    } else onlyChanged = null;
    changedBtn.classList.toggle("on", on);
    changedBtn.setAttribute("aria-pressed", String(on));
    applySearch(true);
  }

  function setQuery(q: string, focus = false): void {
    search.value = q;
    query = q.trim();
    applySearch(true);
    if (focus) search.focus();
  }

  search.addEventListener("input", () => {
    query = search.value.trim();
    applySearch(true);
  });
  clearBtn.addEventListener("click", (e) => {
    e.preventDefault();
    setQuery("", true);
  });
  search.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !search.value && onlyChanged) {
      e.preventDefault();
      e.stopPropagation();
      showChanged(false);
    } else if (e.key === "Escape" && search.value) {
      // Esc clears the search before it means anything else (Back).
      e.preventDefault();
      e.stopPropagation();
      setQuery("");
    } else if (e.key === "Enter" && suggestion) {
      e.preventDefault();
      setQuery(suggestion);
    } else if (e.key === "Enter" || e.key === "ArrowDown") {
      const best = query ? list.querySelector<HTMLElement>(".set-row.is-top") ?? list.querySelector<HTMLElement>(".set-row:not(.s-miss):is(:not([hidden]), .s-needs)") : null;
      const target = best ? best.querySelector<HTMLElement>(`${FOCUSABLE}:not([tabindex="-1"])`) ?? best.querySelector<HTMLElement>(FOCUSABLE) : rail.querySelector<HTMLElement>(".set-rail-item.on");
      if (!target) return;
      e.preventDefault();
      target.focus();
      if (best) best.scrollIntoView({ block: e.key === "Enter" ? "center" : "nearest" });
      if (e.key === "Enter" && target instanceof HTMLInputElement && target.type === "number") target.select();
    }
  });

  // The same pref can have a row in two places (HUD → Show on screen and its own section), and a row can change what
  // another one reads (a HUD element vs the layout presets): after any change, every row re-reads its value. (Cheap: a
  // few hundred reads, on a click.)
  root.addEventListener("change", (e) => {
    if (e.target === search) return;
    syncSwitches(list);
    for (const r of list.querySelectorAll<HTMLElement>(".set-row")) (r as HTMLElement & { repaint?: () => void }).repaint?.();
  });

  // ---- keyboard
  arrowNav(rail, "button");
  rail.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight") return;
    const d = dom.get(current);
    const first = d?.body.querySelector<HTMLElement>(`.set-row:not(.s-miss):is(:not([hidden]), .s-needs) :is(${FOCUSABLE})`);
    if (first) (e.preventDefault(), e.stopPropagation(), first.focus({ preventScroll: true }), first.scrollIntoView({ block: "nearest" }));
  });
  // Content: ↑ / ↓ move between rows (sliders, selects and number boxes adjust with ← / → instead).
  scroller.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    const t = e.target as HTMLElement;
    if (t.closest(".xh-styles, .swatches") || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement) return;
    // (An Advanced line is a stop too: ↓ reaches it, Enter / Space opens it, ↓ goes on into what it opened.)
    const rows = [...list.querySelectorAll<HTMLElement>(".set-row, .set-aside .link-btn, .set-adv-sum")].filter((r) => r.offsetParent !== null);
    const cur = t.closest<HTMLElement>(".set-row") ?? t.closest<HTMLElement>(".set-aside .link-btn, .set-adv-sum");
    const i = cur ? rows.indexOf(cur) : -1;
    if (i < 0) return;
    const next = rows[i + (e.key === "ArrowDown" ? 1 : -1)];
    e.preventDefault();
    if (!next) {
      if (e.key === "ArrowUp") search.focus();
      return;
    }
    const target = next.matches(`${FOCUSABLE}, summary`) ? next : next.querySelector<HTMLElement>(`${FOCUSABLE}:not([tabindex="-1"])`) ?? next.querySelector<HTMLElement>(FOCUSABLE);
    target?.focus({ preventScroll: true });
    next.scrollIntoView({ block: "nearest" });
  });

  // Global keys while the panel is open: / or Ctrl+F search, Q / E previous / next section.
  const onKey = (e: KeyboardEvent) => {
    if (!root.isConnected) return cleanup();
    if (capturing || e.defaultPrevented || document.querySelector("dialog[open]")) return;
    const t = e.target as HTMLElement;
    const typing = (t instanceof HTMLInputElement && ["text", "search", "number"].includes(t.type)) || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement || t.isContentEditable;
    if ((e.key === "/" && !typing) || (e.key.toLowerCase() === "f" && (e.ctrlKey || e.metaKey))) {
      e.preventDefault();
      search.focus();
      search.select();
      return;
    }
    if (typing || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const k = e.key.toLowerCase();
    if (k === "q" || k === "e") {
      const secs = visibleSecs();
      const i = secs.findIndex((d) => d.s.id === current);
      const n = secs[(i + (k === "e" ? 1 : -1) + secs.length) % secs.length];
      if (!n) return;
      e.preventDefault();
      jump(n.s.id);
      if ((document.activeElement as HTMLElement)?.closest?.(".set-rail")) n.rail.focus({ preventScroll: true });
    }
  };
  addEventListener("keydown", onKey);
  // Keep the guard through release / auxclick after capture has assigned the bind and re-rendered its row.
  const stopMouseGuard = guardSideMouseButtons(window, () => root.isConnected);

  // Re-render when the HUD layout editor closes (toggles follow the layout) or sections are (un)registered.
  const onEditorClosed = () => (root.isConnected ? dom.get("hud") && paintSection(dom.get("hud")!, true) : cleanup());
  addEventListener(EDITOR_CLOSED, onEditorClosed);
  const unsubSections = onSettingsSections(() => {
    if (!root.isConnected) return cleanup();
    all = sections();
    const top = scroller.scrollTop;
    buildSections();
    ensureAll(); // (the page keeps its place)
    scroller.scrollTop = top;
    if (query) applySearch(false);
  });
  // Another tab changed settings: the rows show the new values.
  const unReplaced = prefs.onReplaced(() => (root.isConnected ? paintAll() : cleanup()));
  function cleanup(): void {
    link.refresh = null;
    sweepLive();
    unReplaced();
    stopMouseGuard();
    removeEventListener("keydown", onKey);
    removeEventListener(EDITOR_CLOSED, onEditorClosed);
    unsubSections();
    unwatch();
    ro.disconnect();
  }

  // ---- the help line: the row under the pointer, else the focused one. Rows that preview in the world say so in game.
  let hovered: HTMLElement | null = null;
  const describe = (r: HTMLElement | null) => {
    let text = r ? rowDesc(r) : "";
    if (r?.classList.contains("can-peek") && document.body.classList.contains("in-game")) text = `${text}${text ? " " : ""}Hold it to see the game.`;
    if (help.textContent === text) return;
    help.textContent = text;
    if (text && !reducedMotion()) help.animate([{ opacity: 0.6 }, { opacity: 1 }], { duration: 100, easing: "linear" });
  };
  const focusedRow = () => (document.activeElement instanceof HTMLElement && scroller.contains(document.activeElement) ? document.activeElement.closest<HTMLElement>(".set-row") : null);
  scroller.addEventListener("pointerover", (e) => {
    const r = (e.target as Element).closest<HTMLElement>(".set-row");
    if (r === hovered) return;
    hovered = r;
    describe(r ?? focusedRow());
  });
  scroller.addEventListener("pointerleave", () => ((hovered = null), describe(focusedRow())));
  scroller.addEventListener("focusin", (e) => !hovered && describe((e.target as Element).closest<HTMLElement>(".set-row")));
  scroller.addEventListener("focusout", () => requestAnimationFrame(() => !hovered && describe(focusedRow())));

  // ---- saved tick
  let first = true;
  let savedTimer = 0;
  let attached = false;
  let marking = false;
  let syncTimer = 0;
  const unwatch = prefs.watch(() => {
    if (first) return void (first = false);
    if (!root.isConnected) return void (attached && unwatch());
    attached = true;
    if (!marking) {
      marking = true;
      requestAnimationFrame(() => ((marking = false), markChanged(list)));
    }
    // Changed somewhere else (the console, a key, another row): the controls follow once it settles.
    clearTimeout(syncTimer);
    syncTimer = window.setTimeout(() => syncSwitches(list), 150);
    saved.classList.remove("on");
    void saved.offsetWidth;
    saved.classList.add("on");
    clearTimeout(savedTimer);
    savedTimer = window.setTimeout(() => saved.classList.remove("on"), 600);
  });

  buildSections();
  return root;
}

/** Cancels an in-progress key capture (when the panel closes). */
export function cancelBindCapture(): void {
  capturing?.();
}
