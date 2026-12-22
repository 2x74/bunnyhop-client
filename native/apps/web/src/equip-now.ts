// Puts one item on without opening the Loadout: the "Equip" on a run's result (hud/earned.ts). The choice is saved like
// one made in the Loadout; the knife, its finish and hilt and the gloves are in your hands at once, everything else as
// soon as the server has answered. Refused or offline: back to what you had.

import { api } from "./api";
import { getLoadout, setLoadout } from "./player/cosmetics";
import type { CosmeticDef } from "./progression";
import { myProfile, refreshMyProfile } from "./ui/account-state";
import { isLoadoutSlot } from "./ui/loadout-ui";

export async function equipNow(c: CosmeticDef): Promise<boolean> {
  const before = getLoadout();
  if (isLoadoutSlot(c.slot)) setLoadout({ ...before, [c.slot]: c.id });
  try {
    await api.saveCosmetics({ [c.slot]: c.id });
  } catch {
    if (isLoadoutSlot(c.slot)) setLoadout(before);
    return false;
  }
  // The rest of the look (hat, colourway, camo) follows the profile (account-state.ts).
  refreshMyProfile();
  void myProfile();
  return true;
}
