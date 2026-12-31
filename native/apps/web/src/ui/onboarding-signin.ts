// "Already play? Sign in" on the first visit: the ways into an existing account, for the intro (ui/onboarding.ts) and a
// phone's welcome screen (phone/welcome.ts).

import { api, type User } from "../api";
import { appHref } from "../platform/navigation";
import { SECOND_ACCOUNT_HELP } from "./account-copy";
import { emailSignIn } from "./account-email";
import { markPasswordReset, passwordSignIn } from "./account-password";
import { h } from "./dom";

/** `onDone`: signed in (a returning player's account, or one that is new here). */
export async function signInWays(onDone: (u: User, message: string) => void): Promise<HTMLElement[]> {
  const providers = await api.providers().catch(() => ({ discord: false, email: false }));
  const forgot = h("p.acct-note", { hidden: true }, "Sign in below with the Discord or email on your account, then you have 15 minutes to set a new password without the old one. An account with neither can't be reset.");
  return [
    // Name and password first: it can't make a second account, a Discord or email that's new here can.
    passwordSignIn({
      onDone,
      onForgot: () => {
        markPasswordReset();
        forgot.hidden = false;
      },
    }),
    forgot,
    providers.discord ? h("a.btn.discord", { href: api.discordLoginUrl(appHref()) }, "Sign in with Discord") : null,
    providers.email ? emailSignIn({ autofocus: false, onDone }) : null,
    providers.discord || providers.email ? h("p.acct-note.dim", null, SECOND_ACCOUNT_HELP) : null,
  ].filter((x): x is HTMLElement => !!x);
}
