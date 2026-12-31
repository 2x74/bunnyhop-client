import { afterEach, expect, test } from "bun:test";
import { DEFAULT_PREFS, type Prefs } from "../../web/src/ui/settings";
import { ConsoleRunner, uncommand } from "../../web/src/console/exec";
import { findCvar, setCvar } from "../../web/src/console/cvars";
import { WEB_ROWS } from "./settings-gates";
import { state } from "./bridge";
import {
  bindRepairPatch,
  MAPPINGS,
  hostCan,
  hostSettings,
  nativeView,
  patchBetween,
  pullHost,
  type HostSettings,
} from "./prefs-bridge";
import { REQUESTED_KEYS, followsRule, nativeKeyFor, readPath, requestedDefault } from "./settings-keys";

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const host = (settings: Record<string, unknown> = {}): HostSettings => {
  const base = hostSettings();
  return { ...base, ...settings, binds: { ...base.binds, ...(settings.binds as object) } } as HostSettings;
};
const original = clone({ settings: state.settings, keys: state.settingsKeys, binds: state.bindActions });

afterEach(() => {
  state.settings = clone(original.settings);
  state.settingsKeys = original.keys;
  state.bindActions = original.binds;
  state.capabilities = null;
  state.extraSettings = {};
});

test("the website's defaults stand for the native defaults", () => {
  const view = nativeView(clone(DEFAULT_PREFS), host());
  // The website starts with the FPS counter off; the native HUD layout starts empty (every element shown).
  expect(view.hudLayout).toMatchObject({ fps: { visible: false } });
  delete view.hudLayout;
  for (const [key, value] of Object.entries(view)) expect([key, value]).toEqual([key, (state.settings as never)[key]]);
});

test("every native value the host holds comes back unchanged through prefs", () => {
  const changed = host({
    sensitivity: 1.37,
    separateVertical: true,
    verticalSensitivity: 0.8,
    fov: 104,
    yawSpeed: 300,
    angleSpeedKey: 2.5,
    crosshairStyle: "t",
    crosshairColor: "#00e5ff",
    crosshairGap: 7,
    hudScale: 135,
    hud: false,
    keysStyle: "minimal",
    keysOverlay: false,
    speedGraph: true,
    jumpStats: true,
    jumpStatsMode: "every",
    viewmodelLeftHand: true,
    viewmodelFov: 61,
    ghostOpacity: 0.7,
    musicVolume: 0.3,
    muteUi: true,
    sourceLook: false,
    fpsLimit: 240,
    practiceKeepVelocity: false,
    mouseDiagnostics: true,
    timedInput: false,
    announcer: { ...state.settings.announcer, enabled: true, pb: "holyshit" },
    hudLayout: { timer: { x: 50, y: 40, visible: false }, keys: { x: 10, y: 90, scale: 1.5 } },
    binds: { jump: ["Space"], turnFast: ["ShiftLeft"], noclip: ["Backquote"] },
  });
  const prefs = clone(DEFAULT_PREFS);
  pullHost(prefs, changed);
  expect(prefs.sensitivity).toBe(1.37);
  expect(prefs.crosshair.style).toBe("t");
  expect(prefs.hud.scale).toBe(1.35);
  expect(prefs.hud.hidden).toBe(true);
  expect(prefs.hud.layout.timer.on).toBe(false);
  expect(prefs.hud.layout.keys.s).toBe(1.5);
  expect(prefs.graphics.preset).toBe("classic");
  expect(prefs.binds.turnFast).toEqual(["ShiftLeft"]);
  const view = nativeView(prefs, changed);
  for (const [key, value] of Object.entries(view)) expect([key, value]).toEqual([key, changed[key]]);
});

test("what the web can't say keeps the host's detail", () => {
  const prefs = clone(DEFAULT_PREFS);
  // A switched-off crosshair is the web's "None"; turning it back on restores the style it had.
  const off = host({ crosshair: false, crosshairStyle: "circle" });
  pullHost(prefs, off);
  expect(prefs.crosshair.style).toBe("none");
  expect(nativeView(prefs, off)).toMatchObject({ crosshair: false, crosshairStyle: "circle" });
  // Every 4th jump shows as the web's "Every 6th" without becoming 6.
  const everyFourth = host({ jumpStatsMode: "interval", jumpStatsInterval: 4 });
  pullHost(prefs, everyFourth);
  expect(prefs.hud.ssj.mode).toBe("everySixth");
  expect(nativeView(prefs, everyFourth)).toMatchObject({ jumpStatsMode: "interval", jumpStatsInterval: 4 });
  prefs.hud.ssj.mode = "sixth";
  expect(nativeView(prefs, everyFourth)).toMatchObject({ jumpStatsMode: "sixth", jumpStatsInterval: 4 });
});

test("a change sends only the native keys it touches, binds action by action", () => {
  const before = clone(DEFAULT_PREFS);
  const after = clone(DEFAULT_PREFS);
  after.fov = 100;
  after.binds.thirdPerson = ["Tab"];
  const current = host({ binds: { scoreboard: ["Tab"] } });
  const patch = patchBetween(nativeView(before, current), nativeView(after, current));
  // Tab leaves the native-only scoreboard bind, as a key leaves any other action on the website.
  expect(patch).toEqual({ fov: 100, binds: { thirdPerson: ["Tab"], scoreboard: [] } });
});

test("paint colour, size and paint keys reach the host", () => {
  const after = clone(DEFAULT_PREFS);
  after.paint = { color: "#40dcff", size: "large" };
  after.binds.paint = ["Mouse4"];
  after.binds.clearPaint = ["KeyX"];
  const patch = patchBetween(nativeView(clone(DEFAULT_PREFS), host()), nativeView(after, host()));
  expect(patch).toEqual({
    paint: { color: "#40dcff", size: "large" },
    binds: { paint: ["Mouse4"], clearPaint: ["KeyX"] },
  });
  // A colour outside the website's palette never reaches the host.
  after.paint = { color: "#123456", size: "large" };
  const off = patchBetween(nativeView(clone(DEFAULT_PREFS), host()), nativeView(after, host()));
  expect(off.paint).toEqual({ color: "#ff4040", size: "large" });
});

test("keys the native client can't read never reach the host", () => {
  const before = clone(DEFAULT_PREFS);
  const after = clone(DEFAULT_PREFS);
  after.binds.jump = [...after.binds.jump, "PageUp"];
  const patch = patchBetween(nativeView(before, host()), nativeView(after, host()));
  expect(patch).toEqual({});
  // The numpad's keys do, since v0.9.12.
  after.binds.jump = [...before.binds.jump, "Numpad0", "NumpadEnter"];
  expect(patchBetween(nativeView(before, host()), nativeView(after, host()))).toEqual({
    binds: { jump: [...before.binds.jump, "Numpad0", "NumpadEnter"] },
  });
});

test("a layout change goes without the elements the game doesn't have, which would have it refused", () => {
  const before = clone(DEFAULT_PREFS);
  const after = clone(DEFAULT_PREFS);
  after.hud.layout.timer.y = -0.3;
  const { items, timer } = DEFAULT_PREFS.hud.layout;
  const game = host({ hudLayoutWeb: { items, timer } });
  state.settingsKeys = [...Object.keys(state.settings), "hudLayoutWeb"];
  expect(before.hud.layout.tas).toBeDefined();
  expect(patchBetween(nativeView(before, game), nativeView(after, game))).toEqual({
    hudLayoutWeb: { items, timer: { ...timer, y: -0.3 } },
  });
});

test("a host without a website key gets no patch for it, and its rows wait", () => {
  const after: Prefs = clone(DEFAULT_PREFS);
  after.hud.keys.opacity = 0.5;
  after.sensitivity = 3;
  expect(patchBetween(nativeView(clone(DEFAULT_PREFS), host()), nativeView(after, host()))).toEqual({ sensitivity: 3 });
  expect(hostCan("hudKeysOpacity")).toBe(false);
  // The build's own keys are always there: the host ships with this menu.
  state.settingsKeys = ["sensitivity"];
  expect(hostCan("fov")).toBe(true);
  state.settingsKeys = ["sensitivity", "hudKeysOpacity"];
  expect(hostCan("hudKeysOpacity")).toBe(true);
  expect(patchBetween(nativeView(clone(DEFAULT_PREFS), host()), nativeView(after, host()))).toEqual({
    sensitivity: 3,
    hudKeysOpacity: 0.5,
  });
});

test("a style's own sensitivity goes to the host under that style, and 0 gives it back", () => {
  state.settingsKeys = ["styleSensSideways"];
  const own: Prefs = clone(DEFAULT_PREFS);
  own.styleSens.sideways = 2.5;
  const shared = nativeView(clone(DEFAULT_PREFS), host());
  expect(patchBetween(shared, nativeView(own, host()))).toEqual({ styleSensSideways: 2.5 });
  expect(patchBetween(nativeView(own, host()), shared)).toEqual({ styleSensSideways: 0 });
});

test("capabilities: HUD elements and bind actions", () => {
  expect(hostCan("hud:timer")).toBe(true);
  expect(hostCan("hud:spectators")).toBe(false);
  expect(hostCan("bind:chat")).toBe(true);
  expect(hostCan("bind:paint")).toBe(true);
  state.capabilities = ["hud:timer", "hud:spectators"];
  expect(hostCan("hud:spectators")).toBe(true);
  expect(hostCan("hud:fps")).toBe(false);
  state.bindActions = ["jump", "chat"];
  expect(hostCan("bind:chat")).toBe(true);
  expect(hostCan("bind:paint")).toBe(false);
});

test("website settings the host adds later map by name, with the website's values and defaults", () => {
  expect(nativeKeyFor("hud.keys.rows.wasd")).toBe("hudKeysRowsWasd");
  for (const entry of REQUESTED_KEYS) {
    expect(readPath(DEFAULT_PREFS, entry.path)).not.toBeUndefined();
    expect([entry.key, followsRule(entry.rule, requestedDefault(entry))]).toEqual([entry.key, true]);
  }
  const keys = REQUESTED_KEYS.map((entry) => entry.key);
  expect(new Set(keys).size).toBe(keys.length);
  // Objects the host adds whole, kept beside the typed settings (bridge.ts readHostSettings).
  const objects = ["hudLayoutWeb", "mapLooks"];
  for (const mapping of MAPPINGS)
    for (const key of mapping.keys)
      expect([key, key in state.settings || keys.includes(key) || objects.includes(key)]).toEqual([key, true]);
  state.settingsKeys = [...Object.keys(state.settings), "hudKeysOpacity"];
  state.extraSettings = { hudKeysOpacity: 0.6 };
  const prefs = clone(DEFAULT_PREFS);
  pullHost(prefs, host());
  expect(prefs.hud.keys.opacity).toBe(0.6);
  const before = nativeView(prefs, host());
  prefs.hud.keys.opacity = 0.4;
  expect(patchBetween(before, nativeView(prefs, host()))).toEqual({ hudKeysOpacity: 0.4 });
});

function consoleWithPatches() {
  const p = clone(DEFAULT_PREFS);
  let current = host();
  let view = nativeView(p, current);
  const patches: Record<string, unknown>[] = [];
  const update = (fn: (p: Prefs) => void) => {
    fn(p);
    const next = nativeView(p, current);
    const patch = patchBetween(view, next);
    patches.push(patch);
    current = host({ ...current, ...patch });
    view = next;
  };
  const c = new ConsoleRunner({ get: () => p, update, print: () => {}, clear: () => {} });
  const echo = () => {
    pullHost(p, current);
    view = nativeView(p, current);
  };
  return { p, c, patches, update, echo };
}

test("ThrowTop's rebind survives the host echo and unbind/rebind sequence", () => {
  const { p, c, patches, echo } = consoleWithPatches();
  c.run('bind a "echo test; +moveleft"');
  echo();
  c.run("bind a +moveleft");
  expect(patches.at(-1)).toMatchObject({ cmdBinds: {}, binds: { left: ["KeyA"] } });
  echo();
  expect(p.cmdBinds).not.toHaveProperty("KeyA");
  expect(p.binds.left).toContain("KeyA");
  c.run('bind a "echo test; +moveleft"');
  echo();
  c.run("unbind a");
  expect(patches.at(-1)).toMatchObject({ cmdBinds: {} });
  c.run("bind a +moveleft");
  echo();
  expect(p.cmdBinds).not.toHaveProperty("KeyA");
});

test("command unbind, unalias, Settings row removal and defaults send deletions", () => {
  for (const command of ["unbind a", "binds_default"]) {
    const { c, patches, echo } = consoleWithPatches();
    c.run('bind a "echo test; +moveleft"');
    echo();
    if (command === "binds_default") {
      c.run("unbind a");
      expect(patches.at(-1)).toMatchObject({ cmdBinds: {} });
    }
    c.run(command);
    echo();
    expect(patches.some((patch) => "cmdBinds" in patch && !Object.hasOwn(patch.cmdBinds as object, "KeyA"))).toBe(true);
  }
  const { c, patches, update, echo, p } = consoleWithPatches();
  c.run('alias test "echo test"');
  echo();
  c.run("unalias test");
  expect(patches.at(-1)).toMatchObject({ aliases: {} });
  echo();
  expect(p.aliases).not.toHaveProperty("test");
  for (const text of ["say gg", "echo test; +moveleft"]) {
    c.run(`bind a "${text}"`);
    echo();
    // The Settings -> Keys row's Remove handler calls this same mutation.
    update((next) => uncommand(next, "KeyA"));
    expect(patches.at(-1)).toMatchObject({ cmdBinds: {} });
    echo();
    expect(p.cmdBinds).not.toHaveProperty("KeyA");
  }
});

test("all object-valued mappings isolate snapshots and host-to-prefs writes", () => {
  const p = clone(DEFAULT_PREFS);
  p.cmdBinds.KeyA = "echo test";
  p.aliases.test = "echo test";
  p.mapLooks = { bhop_eazy: { brightness: 1.2, fullbright: false } };
  const current = host({ hudLayout: { timer: { x: 30, y: 40 } } });
  const before = nativeView(p, current);
  const frozen = clone(before);
  delete p.cmdBinds.KeyA;
  delete p.aliases.test;
  p.landing.color = "#123456";
  p.mapLooks.bhop_eazy.brightness = 2;
  p.audio.announcer.pb = "holyshit";
  current.hudLayout.timer!.x = 90;
  expect(before).toEqual(frozen);
  for (const mapping of MAPPINGS) {
    const theirs = { ...current, ...mapping.toNative(clone(DEFAULT_PREFS), current) } as HostSettings;
    const originalHost = clone(theirs);
    const mine = clone(DEFAULT_PREFS);
    mapping.toPrefs(mine, theirs);
    // Mutate every nested prefs value, catching shared arrays and objects at any depth.
    const mutate = (value: unknown): void => {
      if (!value || typeof value !== "object") return;
      for (const [key, entry] of Object.entries(value)) {
        if (entry && typeof entry === "object") mutate(entry);
        else (value as Record<string, unknown>)[key] = null;
      }
    };
    mutate(mine);
    expect([mapping.keys, theirs]).toEqual([mapping.keys, originalHost]);
  }
});

test("the first-sync repair removes stale host commands and aliases and restores saved actions", () => {
  const saved = clone(DEFAULT_PREFS);
  const stale = host({ cmdBinds: { KeyA: "echo test; +moveleft" }, aliases: { old: "echo old" }, binds: { left: [] } });
  const patch = bindRepairPatch(saved, stale);
  expect(patch).toMatchObject({ cmdBinds: {}, aliases: {}, binds: { left: ["KeyA"] } });
  const repaired = host({ ...stale, ...patch });
  pullHost(saved, repaired);
  expect(saved.cmdBinds).toEqual({});
  expect(saved.aliases).toEqual({});
  expect(saved.binds.left).toContain("KeyA");
  expect(bindRepairPatch(saved, repaired)).toEqual({});
});

test("every route combination crosses the pause-menu bridge and survives the host echo", () => {
  state.settingsKeys = [
    ...Object.keys(state.settings),
    "ghostRoute",
    "ghostRouteOnly",
    "ghostRouteSource",
    "ghostRouteMode",
  ];
  const current = host({ ghostRoute: false, ghostRouteOnly: false, ghostRouteSource: "auto", ghostRouteMode: "jumps" });
  for (const route of [false, true])
    for (const routeOnly of [false, true])
      for (const routeSource of ["auto", "pb", "wr", "custom"] as const)
        for (const routeMode of ["jumps", "path"] as const) {
          const p = clone(DEFAULT_PREFS);
          Object.assign(p.ghost, { route, routeOnly, routeSource, routeMode });
          const view = nativeView(p, current);
          expect(view).toMatchObject({
            ghostRoute: route,
            ghostRouteOnly: routeOnly,
            ghostRouteSource: routeSource,
            ghostRouteMode: routeMode,
          });
          const echoed = clone(DEFAULT_PREFS);
          pullHost(echoed, host({ ...current, ...view }));
          expect(echoed.ghost).toMatchObject({ route, routeOnly, routeSource, routeMode });
        }
  const { c, patches } = consoleWithPatches();
  c.run("cl_ghost_route 1; cl_ghost_routesource wr; cl_ghost_routemode path; cl_ghost_routeonly 1");
  expect(Object.assign({}, ...patches)).toMatchObject({
    ghostRoute: true,
    ghostRouteSource: "wr",
    ghostRouteMode: "path",
    ghostRouteOnly: true,
  });
});

test("landfix defaults ON and crosses the requested-key bridge in both directions", () => {
  state.settingsKeys = [...Object.keys(state.settings), "landfix"];
  expect(DEFAULT_PREFS.landfix).toBe(true);
  expect(requestedDefault(REQUESTED_KEYS.find((key) => key.key === "landfix")!)).toBe(true);
  const current = host({ landfix: false });
  const p = clone(DEFAULT_PREFS);
  pullHost(p, current);
  expect(p.landfix).toBe(false);
  p.landfix = true;
  expect(nativeView(p, current).landfix).toBe(true);
  expect(patchBetween(nativeView({ ...p, landfix: false }, current), nativeView(p, current))).toEqual({
    landfix: true,
  });
});

test("Keep checkpoints (cl_cp_keep) defaults ON, crosses the bridge and shows its row once the host has the key", () => {
  state.settingsKeys = [...Object.keys(state.settings), "practiceKeepCheckpoints"];
  const entry = REQUESTED_KEYS.find((key) => key.key === "practiceKeepCheckpoints")!;
  expect(entry.path).toBe("practice.keepCheckpoints");
  expect(requestedDefault(entry)).toBe(true);
  const current = host({ practiceKeepCheckpoints: true });
  const p = clone(DEFAULT_PREFS);
  setCvar(p, findCvar("cl_cp_keep")!, "0");
  expect(p.practice.keepCheckpoints).toBe(false);
  expect(patchBetween(nativeView(clone(DEFAULT_PREFS), current), nativeView(p, current))).toEqual({
    practiceKeepCheckpoints: false,
  });
  pullHost(p, host({ practiceKeepCheckpoints: true }));
  expect(p.practice.keepCheckpoints).toBe(true);
  expect(WEB_ROWS["practice/Checkpoints/Keep checkpoints"]).toEqual({ needs: ["practiceKeepCheckpoints"] });
});

test("a TAS profile carries the tools, key choices and private panel in both directions", () => {
  state.settingsKeys = [...Object.keys(state.settings), "tasStrafer", "tasGround", "tasEdge", "hudLayoutWeb"];
  const panel = { ...DEFAULT_PREFS.hud.layout.tas, on: false, s: 1.2, y: 0.08 };
  const current = host({
    tasStrafer: "keys",
    tasGround: false,
    tasEdge: true,
    binds: { tasPause: ["F8"], tasStep: ["Period"] },
    hudLayoutWeb: { tas: panel },
  });
  const p = clone(DEFAULT_PREFS);
  pullHost(p, current);
  expect(p.tas).toEqual({ strafer: "keys", ground: false, edge: true });
  expect(p.hud.layout.tas).toEqual(panel);
  expect(p.binds.tasPause).toEqual(["F8"]);
  p.tas.strafer = "off";
  p.hud.layout.tas.on = true;
  p.binds.tasStep = ["F9"];
  expect(nativeView(p, current)).toMatchObject({
    tasStrafer: "off",
    tasGround: false,
    tasEdge: true,
    hudLayoutWeb: { tas: { ...panel, on: true } },
    binds: { tasPause: ["F8"], tasStep: ["F9"] },
  });
});
