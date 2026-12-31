// Whether models get a first draw off screen before they show (graphics/warm-programs.ts drawHiddenPrograms). It spares
// Windows and Metal a stall. Off on phones (main.ts, menu.ts): a Pixel 11 Pro's graphics driver stopped three times on
// 2026-12-22, a new ghost twice and the Loadout once, and all three were doing these draws. Likely, not proven.
// (On its own, without three.js: the menu sets it before any of that loads.)
export const hiddenDraws = { on: true };
