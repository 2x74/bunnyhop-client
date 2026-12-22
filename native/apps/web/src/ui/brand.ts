// bunnyhop.lol wordmark: the mark (brand/mark.ts) and the name, set in its own small font (assets/fonts/wordmark.woff2),
// so it stays text: custom CSS can give the name another font.
import { LOGO_SVG } from "../brand/mark";

export { LOGO_SVG };

export function wordmark(size: "xl" | "lg" | "sm" = "lg"): HTMLElement {
  const el = document.createElement("div");
  el.className = `wordmark wordmark-${size}`;
  el.setAttribute("role", "img");
  el.setAttribute("aria-label", "bunnyhop.lol");
  el.innerHTML = `${LOGO_SVG}<span class="wm-text"><span class="wm-name">bunnyhop</span><span class="wm-tld">.lol</span></span>`;
  return el;
}
