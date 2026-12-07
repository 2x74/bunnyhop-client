import type { GuardAction } from "../../web/src/run-guard";

// The web's play-lock.ts asks "Leave site?" while a run is going and allowLeave() lifts that before a deliberate
// navigation. The native menu never unloads its page (navigations become native screens, nativeLocation), so there is
// nothing to lift.
export function allowLeave(): void {}

// Web popovers (jump stats, share cards) take the pointer back for the game when they close. The native game owns its
// own mouse capture and resumes when the menu closes, so the menu has no pointer to take.
export async function resumePlay(): Promise<void> {}

// The web's pause-menu rows, map picks and server joins ask the long run guard through runGuardSeconds (end-run-ask.ts).
// In the native menu those rows run actions that main.ts already wraps in NativeRunGuard.menu, so the shared rows
// never ask a second time: the native wrapper is the one dialog.
export function setRunGuard(): void {}

export function runGuardSeconds(_action: GuardAction): number | null {
  return null;
}
