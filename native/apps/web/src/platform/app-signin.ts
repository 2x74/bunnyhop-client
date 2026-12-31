// Discord sign-in in the phone app. A web view has none of the player's sign-ins, so Discord would ask for a password
// there; the phone's own browser usually knows them. The app sends that link here instead of opening it, the page makes a
// secret and gives the app its hash, and the phone's browser signs in with it (GET /auth/discord/login?app=<hash>). It
// comes back to the app with a code that is worth nothing without the secret, and the page trades the two for a session
// (POST /auth/discord/app), so this guest's runs join the account as they do on the site.

import { api } from "../api";
import { toast } from "../notify";
import { app, appCan, onApp } from "./app";
import { appHref } from "./navigation";

/** The secret, kept over a page the phone threw away while its browser was in front. */
const KEY = "bunnyhop:app-signin";
const KEEP_MS = 15 * 60_000;

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function start(): Promise<void> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  localStorage.setItem(KEY, JSON.stringify({ verifier, at: Date.now(), back: appHref() }));
  app.signIn(b64url(new Uint8Array(hash)));
}

async function finish(code: string | null): Promise<void> {
  const kept = JSON.parse(localStorage.getItem(KEY) ?? "null") as { verifier: string; at: number; back: string } | null;
  localStorage.removeItem(KEY);
  if (!code || !kept || Date.now() - kept.at > KEEP_MS) return;
  const back = new URL(kept.back, location.href);
  try {
    await api.appSignIn(code, kept.verifier);
    back.searchParams.set("login", "discord");
  } catch {
    return void toast("The Discord sign-in didn't finish. Try again.", { key: "app-signin" });
  }
  location.href = back.origin === location.origin ? back.href : "/?login=discord";
}

/** Once a page, before the app is told the page is ready. */
export function initAppSignIn(): void {
  if (!appCan("signIn")) return;
  onApp((e) => {
    if (e.type === "signin") void start();
    else if (e.type === "code") void finish(e.code);
  });
}
