// The key that puts on the item a run just unlocked, while the result is up (hud/earned.ts). E, unless you use E for
// something else: "use" doesn't matter once the run is over. Then the first free letter near it. Null: none is free, and
// the row just shows the item (the pause menu has a button). DOM-free (test/earned.test.ts).

const KEYS = ["KeyE", "KeyJ", "KeyK", "KeyI", "KeyN"];

export function equipKeyFor(p: { binds: Record<string, string[]>; cmdBinds?: Record<string, string> }): string | null {
  const taken = (code: string) => !!p.cmdBinds?.[code] || Object.entries(p.binds).some(([action, keys]) => action !== "use" && keys.includes(code));
  return KEYS.find((k) => !taken(k)) ?? null;
}
