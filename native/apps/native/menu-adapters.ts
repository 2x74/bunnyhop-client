// The web modules the native menu's shared UI imports that native adapters in ui/ stand in for. The menu build
// (menu-boundary.ts) bundles the adapters in their place and the typecheck (typecheck.ts) checks the menu against
// them, so both read this one list.
//
// Web module (without extension) -> native adapter in ui/.
export const menuAdapters: Readonly<Record<string, string>> = {
  "gpu-info": "gpu-info.ts",
  // TAS is read here, never played (the website's tools aren't in the native game).
  styles: "play-styles.ts",
  "ui/account-panel": "account-panel.ts",
  audio: "audio.ts",
  "audio/index": "audio.ts",
  "audio/ui": "audio.ts",
  "audio/announcer": "audio.ts",
  "tutorial/entry": "tutorial-entry.ts",
  "copy-start": "copy-start-rules.ts",
  "player/race": "race-bus.ts",
  "play-lock": "play-lock.ts",
  hud: "hud-types.ts",
  // Only the command bits; importing the Input class or anything else from input.ts fails the build.
  input: "input-bits.ts",
  "net/hud": "chat-hud.ts",
  "ui/loadout-stage": "loadout-stage.ts",
  "viewmodel/knives/index": "knife-catalog.ts",
  "notify/item3d": "item-emblem.ts",
  // The website's controls, with rows the native client can't honour left out (settings-controls.ts).
  "ui/controls": "settings-controls.ts",
  // Account sync with the native-only settings in the same document.
  "platform/settings-sync": "settings-sync.ts",
  // The Sky picker and Sky packs: the host keeps, fetches and decodes the skies (sky_library.cpp).
  "sky-packs/settings": "sky-settings.ts",
  // Cinematic's sky comes from the host; the menu downloads nothing into the browser.
  "graphics/cinematic-assets": "cinematic-assets.ts",
  // Voice runs in the game; the menu's voice controls are native (voice-web.ts).
  "voice/client": "voice-web.ts",
  "voice/settings": "voice-web-settings.ts",
  // The input check runs on the web game's Input; the desktop client has no source for it yet.
  "input-check/screen": "input-check.ts",
  // The benchmark plays its scenes through a host runner, which the desktop client doesn't have yet.
  "bench/view": "benchmark.ts",
  // The website's menu background. The host draws the map; the picker asks this one what is on screen.
  attract: "menu-maps.ts",
};
