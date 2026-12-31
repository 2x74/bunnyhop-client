// Hangs the medal cards' art (card-art.ts) on the card's classes: .pc-bg-cellar / -vault / -diamond and .pc-frame-sterling /
// -vault / -diamond, once, the first time one of them is drawn. Diamond's facets are layers of their own that light as the
// card turns (opacity alone, --mx / --my: card-fx.ts setPointer); the vault's frame has gussets over its square corners.

import "./card-metals.css";
import { cellarArt, DIAMOND_AIM, DIAMOND_GROUPS, DIAMOND_LEN, diamondArt, diamondLight, diamondStrip, STERLING_LEN, sterlingStrip, VAULT_LEN, vaultArt, vaultCorner, vaultStrip, type Side } from "../card-art";
import { h } from "./dom";

const url = (svg: string): string => `url("data:image/svg+xml,${svg.replace(/%/g, "%25").replace(/#/g, "%23").replace(/</g, "%3C").replace(/>/g, "%3E")}")`;
/** Four strips and what shows at the cut corners under them. */
function band(draw: (s: Side) => string, len: number, cut: string): string {
  const k = `calc(var(--band, 4px) * ${Math.round((len / 90) * 1000) / 1000})`, w = "var(--band, 4px)";
  return `${url(draw("t"))} top center / ${k} ${w} repeat-x, ${url(draw("b"))} bottom center / ${k} ${w} repeat-x, ${url(draw("l"))} left center / ${w} ${k} repeat-y, ${url(draw("r"))} right center / ${w} ${k} repeat-y, ${cut}`;
}

const RULES: Record<string, () => string> = {
  "bg-cellar": () => `.pc-bg-cellar{--bg-card:${url(cellarArt())} 70% 0/cover no-repeat #1c130d}`,
  "bg-vault": () => `.pc-bg-vault{--bg-card:${url(vaultArt())} 72% 0/cover no-repeat #232b36}`,
  "bg-diamond": () => `.pc-bg-diamond{--bg-card:${url(diamondArt())} 70% 0/cover no-repeat #0b2350}${Array.from({ length: DIAMOND_GROUPS }, (_, i) => `.pc-facets>i:nth-child(${i + 1}){background-image:${url(diamondLight(i))};--ax:${DIAMOND_AIM[i][0].toFixed(2)};--ay:${DIAMOND_AIM[i][1].toFixed(2)}}`).join("")}`,
  "frame-sterling": () => `.pc-frame-sterling{--frame:${band(sterlingStrip, STERLING_LEN, "linear-gradient(var(--cut-a, 225deg), #f7f9fb, #7d8590 30%, #e3e7ec 60%, #a1a8b2)")}}`,
  "frame-vault": () => `.pc-frame-vault{--frame:${band(vaultStrip, VAULT_LEN, "linear-gradient(var(--cut-a, 225deg), #5b6675, #9aa6b5 50%, #434d5a)")}}.pc-gusset{background-image:${url(vaultCorner())}}`,
  "frame-diamond": () => `.pc-frame-diamond{--frame:${band(diamondStrip, DIAMOND_LEN, "linear-gradient(var(--cut-a, 225deg), #eefaff, #7fc4f5 40%, #dff4ff 60%, #5a9fe0)")}}`,
};
const done = new Set<string>();
let sheet: HTMLStyleElement | null = null;
/** Makes a cosmetic's art ready (frame-… / bg-… id). Every place that puts one of these classes on something calls it. */
export function cardArt(...ids: (string | null | undefined)[]): void {
  for (const id of ids) {
    if (!id || done.has(id) || !RULES[id]) continue;
    done.add(id);
    (sheet ??= document.head.appendChild(document.createElement("style"))).append(RULES[id]());
  }
}

/** A background's own moving layer, behind the content: Diamond's facets. */
export const bgLayer = (bg: string | null | undefined): HTMLElement | null =>
  bg === "bg-diamond" ? h("div.pc-facets", { "aria-hidden": "true" }, ...Array.from({ length: DIAMOND_GROUPS }, () => h("i"))) : null;
/** What a frame lays over the card's corners: the vault's bolted gussets. */
export const frameOver = (frame: string | null | undefined): HTMLElement | null =>
  frame === "frame-vault" ? h("div.pc-gussets", { "aria-hidden": "true" }, h("i.pc-gusset"), h("i.pc-gusset")) : null;
