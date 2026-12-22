// The site's main buttons are cream (style.css --press). They used to be the accent, and the guide says the accent is the
// buttons' colour: custom CSS that sets an accent of its own (every hosted theme does) keeps it on them. CSS that sets
// --press itself decides for itself.

const FAMILY = /(?:^|[;{\s])--(amber|accent)\s*:/;
const PRESS = /(?:^|[;{\s])--press\s*:/;

/** The rule to put before a player's CSS (after ours, before theirs), or "" when theirs has no accent. */
export function accentButtons(css: string): string {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, " ");
  if (!FAMILY.test(text) || PRESS.test(text)) return "";
  return ":root{--press:var(--accent);--press-hi:var(--accent-hi);--press-ink:var(--accent-ink)}\n";
}
