// Long run guard (run-guard.ts) for menu clicks that end or taint the run: past "Protect runs longer than" one yes / no
// dialog first (the pause menu's rows, a map, a server, leaving a room). main.ts registers the rule (play-lock.ts
// setRunGuard); outside a map nothing asks.

import { runGuardSeconds } from "../play-lock";
import { endRunDialog, guardRow, type GuardAction } from "../run-guard";
import { confirmDialog } from "./settings-transfer";

/** True: go ahead (no run to protect, or the player said yes). */
export async function askEndRun(a: GuardAction): Promise<boolean> {
  const secs = runGuardSeconds(a);
  if (secs === null) return true;
  return confirmDialog({ ...endRunDialog(secs, guardRow(a).effect), danger: true });
}
