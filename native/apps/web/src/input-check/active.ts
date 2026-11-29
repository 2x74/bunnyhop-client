// The input check holds the pointer lock (on its own element, not the game's canvas). Pointer lock listeners that mean
// "the game was resumed / paused" (menu.ts, tutorial/mode.ts) skip the changes it causes. DOM-free.

let holding = false;

/** The input check's capture is taking or giving back the pointer lock. */
export const inputCheckHoldsLock = (): boolean => holding;

export function setInputCheckHoldsLock(on: boolean): void {
  holding = on;
}
