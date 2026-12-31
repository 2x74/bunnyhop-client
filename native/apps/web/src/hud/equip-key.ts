// The key that puts on the item a run just unlocked, while its popup is up (hud/pops.ts). E, unless you use E for something
// else, then the first free letter near it. On the result "use" doesn't matter, the run is over; back at the start it does.
// The TAS tools' keys only count in that style. Null: none is free, and the popup just shows the item (the pause menu's
// "Last run" has a button). DOM-free (test/earned.test.ts).

import { isTasAction } from "../binds";

const KEYS = ["KeyE", "KeyJ", "KeyK", "KeyI", "KeyN"];

export function equipKeyFor(p: { binds: Record<string, string[]>; cmdBinds?: Record<string, string> }, overUse = true, inTas = false): string | null {
  const counts = (action: string) => (action === "use" ? !overUse : inTas || !isTasAction(action));
  const taken = (code: string) => !!p.cmdBinds?.[code] || Object.entries(p.binds).some(([action, keys]) => counts(action) && keys.includes(code));
  return KEYS.find((k) => !taken(k)) ?? null;
}
