// The phone app (8tp/bunnyhop-mobile): bunnyhop.lol in a full screen web view. The app puts window.BunnyhopApp there
// before the page's scripts run; a browser has none, and everything here is then off. The app knows the display's
// refresh rates and can set one; a page can't.
//
// The rest is there in newer apps only, so every use asks first (`appCan`). What the app has to say comes as a
// "bunnyhop:app" event on the window (onApp), kept by the app until the page has called ready().

interface AppBridge {
  /** The display's refresh rates at its full resolution, "60,90,120". */
  rates(): string;
  /** Run the display at this rate. */
  setRate(fps: number): void;
  /** A tap in the hand (touch/haptics.ts). */
  haptic?(kind: string): void;
  /** A run is on screen: swipes from the edges are the game's. */
  playing?(on: boolean): void;
  /** The page is drawn and listens: the launch screen goes. */
  ready?(): void;
  /** The phone's share sheet: {url, title, text} as JSON. */
  share?(data: string): void;
  /** Discord's sign-in in the phone's own browser (platform/app-signin.ts). */
  signIn?(challenge: string): void;
  /** Notifications (platform/app-notify.ts): the kinds that are on, "records,friends", and choosing them. */
  notified?(): string;
  notify?(kinds: string): void;
}

/** What the app tells the page. */
export type AppEvent =
  /** A link to Discord's sign-in was opened. */
  | { type: "signin" }
  /** The phone's browser came back from Discord; `code` null: closed, or refused. */
  | { type: "code"; code: string | null }
  /** The phone doesn't let the app notify: every kind is off. */
  | { type: "notify" };

/** Kept per phone, never with the synced settings: 60 on a phone mustn't hold a computer at 60. */
const KEY = "bunnyhop:app-rate";

/** Whole rates, lowest first, once each ("59.94" is 60). Nothing to choose under two. */
export function parseRates(list: unknown): number[] {
  const all = String(list ?? "").split(",").map((v) => Math.round(Number(v)));
  const rates = [...new Set(all)].filter((v) => v >= 24 && v <= 1000).sort((a, b) => a - b);
  return rates.length > 1 ? rates : [];
}

/** The rate to run at: the stored one while the display still has it, else its fastest. */
export function pickRate(rates: readonly number[], stored: number): number {
  return rates.includes(stored) ? stored : (rates[rates.length - 1] ?? 0);
}

/** The game's own limit (0 = none) and the app's rate, whichever is lower. The display's fastest needs no limit. */
export function withAppRate(limit: number, rates: readonly number[], rate: number): number {
  if (!rates.length || rate >= rates[rates.length - 1]) return limit;
  return limit > 0 ? Math.min(limit, rate) : rate;
}

const bridge = (globalThis as { BunnyhopApp?: AppBridge }).BunnyhopApp;
export const IN_APP = !!bridge;

/** This app has `what` (an older one may not). */
export const appCan = (what: "haptic" | "playing" | "ready" | "share" | "signIn" | "notified" | "notify"): boolean => typeof bridge?.[what] === "function";
/** (Called on the bridge itself: Android's methods refuse any other `this`.) */
export const app = {
  haptic: (kind: string): void => bridge?.haptic?.(kind),
  playing: (on: boolean): void => bridge?.playing?.(on),
  ready: (): void => bridge?.ready?.(),
  share: (data: { url: string; title: string; text?: string }): void => bridge?.share?.(JSON.stringify(data)),
  signIn: (challenge: string): void => bridge?.signIn?.(challenge),
  notified: (): string => bridge?.notified?.() ?? "",
  notify: (kinds: string): void => bridge?.notify?.(kinds),
};

export function onApp(f: (e: AppEvent) => void): void {
  if (IN_APP) addEventListener("bunnyhop:app", (e) => f((e as CustomEvent<AppEvent>).detail));
}

function read(): number[] {
  try {
    return parseRates(bridge?.rates());
  } catch {
    return [];
  }
}

function stored(): number {
  try {
    return Number(localStorage.getItem(KEY)) || 0;
  } catch {
    return 0;
  }
}

/** The rates a player can pick, in the app only. */
export const appRates: readonly number[] = read();
let rate = pickRate(appRates, stored());
if (appRates.length) bridge?.setRate(rate);

export const appRate = (): number => rate;

export function setAppRate(fps: number): void {
  rate = pickRate(appRates, fps);
  try {
    localStorage.setItem(KEY, String(rate));
  } catch {
    // Private storage: for this visit only.
  }
  bridge?.setRate(rate);
}

/** The frame loop's limit in the app (frame-loop.ts); `limit` as it is in a browser. */
export const appLimit = (limit: number): number => withAppRate(limit, appRates, rate);
