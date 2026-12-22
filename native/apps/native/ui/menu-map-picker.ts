// Settings → Graphics → Main menu maps picks the maps the website plays behind its menu, and previews them there. The
// desktop client draws its own backdrop and doesn't follow that list yet, so the row stays out of the native settings
// (settings-gates.ts) and this stands in for the web's picker, keeping its map loader out of the menu.
import { toast } from "../../web/src/notify";

export const MENU_MAPS_WEBSITE_ONLY = "Main menu maps are on the website only.";

export function openMenuMapPicker(): void {
  toast(MENU_MAPS_WEBSITE_ONLY);
}
