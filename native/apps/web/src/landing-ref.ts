// Where this browser first came from: the site that linked here, or the word in a link of our own (/?from=tiktok).
// Kept from the first visit on. It goes with the first map visits (first-play.ts) and with the request that makes the
// guest, where the API keeps one word from a short list ("tiktok", "google", "other") and nothing else
// (apps/api src/analytics-normalize.ts signupSource).

const REF_KEY = "bunnyhop:landing-ref";
const FROM = /^[a-z0-9-]{1,24}$/;

/** A host ("youtube.com"), a link's word ("from:tiktok"), or "" (direct or unknown). */
export function landingRef(
  referrer = typeof document === "undefined" ? "" : document.referrer,
  here = typeof location === "undefined" ? "" : location.host,
  search = typeof location === "undefined" ? "" : location.search,
): string {
  try {
    const kept = localStorage.getItem(REF_KEY);
    if (kept !== null) return kept;
  } catch {
    /* storage blocked */
  }
  const from = new URLSearchParams(search ?? "").get("from")?.toLowerCase() ?? "";
  let ref = "";
  if (FROM.test(from)) ref = `from:${from}`;
  else {
    try {
      ref = referrer ? new URL(referrer).host.replace(/^www\./, "") : "";
    } catch {
      /* not a URL */
    }
    if (ref === here) ref = "";
  }
  try {
    localStorage.setItem(REF_KEY, ref);
  } catch {
    /* storage blocked */
  }
  return ref;
}
