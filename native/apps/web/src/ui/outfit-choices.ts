// The bunny colourways a first visit offers (ui/onboarding.ts, phone/welcome.ts).

import { achievement, COSMETICS, secretCosmetic, supporterItem } from "../progression";
import { availableNow } from "./community";

/**
 * Not the owner's (role-held) colourways, nor rewards that can't be earned right now (ui/community.ts), nor the Supporter
 * set (no donation pitch in the first-visit intro), unless owned.
 */
export const outfitChoices = (unlocked: ReadonlySet<string>) =>
  COSMETICS.filter(
    (c) => c.slot === "outfit" && ((c.unlock.kind !== "role" && !secretCosmetic(c) && !supporterItem(c) && (c.unlock.kind !== "achievement" || availableNow(achievement(c.unlock.id)))) || unlocked.has(c.id)),
  );
