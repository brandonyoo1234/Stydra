/**
 * Everything that has to agree about the "install the app" banner.
 *
 * Chromium fires `beforeinstallprompt` once, early, and never replays it: miss
 * it and there is no way to ask for it again, so the one-tap install is gone
 * for that page load. components/InstallPrompt.tsx used to register the
 * listener itself, from a `useEffect`, on a component app/loading-wrapper.tsx
 * only mounts once the splash has finished — a deliberate wait of over a
 * second. On a production build the event fired 77ms in and nothing was
 * listening. The button had never worked, and nothing said so: the iOS half of
 * the same banner is a 2.5s timer with no event behind it, so on an iPhone the
 * feature looked alive.
 *
 * So the listener is registered here instead, by a script in the head, before
 * anything else on the page exists. It stashes the event on `window` and says
 * so with a custom event; the component reads the stash when it mounts and
 * listens for the custom event in case it mounts first. Whichever order they
 * happen in, the event is caught.
 */

import { isInAppBrowser } from "@/lib/webview";

/** A `beforeinstallprompt` event. Not in lib.dom.d.ts — it is Chromium-only. */
export type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export type InstallPromptResult = "accepted" | "dismissed" | "unavailable";

/**
 * Ask Chromium to show its install UI without inventing a user choice.
 *
 * `prompt()` and `userChoice` can reject when the browser can no longer show
 * the prompt. That spends this one-shot event, but it is not the student
 * dismissing anything: recording it as a dismissal would suppress every
 * future install offer on this device after one transient browser failure.
 */
export async function requestInstall(
  event: BeforeInstallPromptEvent,
): Promise<InstallPromptResult> {
  try {
    await event.prompt();
    return (await event.userChoice).outcome;
  } catch {
    return "unavailable";
  }
}

export const INSTALL_DISMISS_KEY = "stydra-install-dismissed";

/** Where the head script leaves the event it caught. */
export const INSTALL_STASH = "__stydraInstallPrompt";

/** Fired on `window` once the stash is filled, for a component already mounted. */
export const INSTALL_READY_EVENT = "stydra:installready";

/** Below this many CSS pixels we offer the banner. Above it, we leave the browser's own install affordance alone. */
export const MOBILE_MAX_WIDTH = 768;

export type InstallContext = {
  /** The student has closed this banner before. */
  dismissed: boolean;
  /** Already running as an installed app, so there is nothing to install. */
  standalone: boolean;
  /** Viewport width in CSS pixels. */
  width: number;
  /** The browser's user agent. Read from `navigator` when not given. */
  userAgent?: string;
};

/** What the browser says it is, where there is a browser to ask. */
function currentUserAgent(): string {
  return typeof navigator === "undefined" ? "" : navigator.userAgent;
}

/**
 * Whether this page should offer to install the app.
 *
 * The head script decides the same thing about the same three inputs, and
 * tests/install-boot.test.ts runs the two against each other over a matrix —
 * they are two languages, so they cannot be one expression, but they can be
 * held to the same answers.
 *
 * The fourth input is this side's alone. Inside Instagram's and Facebook's
 * in-app browsers there is nothing to install: no `beforeinstallprompt` is
 * ever fired there, so the script never has a decision to make, but the iOS
 * half of the banner is a timer, not an event, and it went on to tell a
 * student to press Share and then "Add to Home Screen" — an item that share
 * sheet does not have. That is every visitor a Meta advert delivers, told to
 * do something impossible on their second screen. lib/webview.ts is the one
 * detector for those browsers; the answer here is its answer.
 */
export function canOfferInstall(ctx: InstallContext): boolean {
  if (ctx.dismissed) return false;
  if (ctx.standalone) return false;
  if (isInAppBrowser(ctx.userAgent ?? currentUserAgent())) return false;
  return ctx.width < MOBILE_MAX_WIDTH;
}

/** iOS has no install API at all — that branch of the banner shows instructions instead. */
export function isIOSAgent(userAgent: string): boolean {
  return /iphone|ipad|ipod/i.test(userAgent);
}

/** True once the student has closed the banner. A blocked read is not a dismissal. */
export function installDismissed(): boolean {
  try {
    return !!localStorage.getItem(INSTALL_DISMISS_KEY);
  } catch {
    return false; // private mode
  }
}

export function rememberInstallDismissed(): void {
  try {
    localStorage.setItem(INSTALL_DISMISS_KEY, "1");
  } catch {
    /* private mode — the banner comes back next load, which is the harmless way to be wrong */
  }
}

type Stash = { [INSTALL_STASH]?: BeforeInstallPromptEvent };

export function readStashedInstallEvent(): BeforeInstallPromptEvent | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as Stash)[INSTALL_STASH] ?? null;
}

/**
 * Drop the stashed event.
 *
 * `prompt()` may only be called once per event, so the stash has to be emptied
 * the moment it is spent — otherwise a second mount finds a used event and
 * offers a button that does nothing.
 */
export function clearStashedInstallEvent(): void {
  if (typeof window === "undefined") return;
  delete (window as unknown as Stash)[INSTALL_STASH];
}

/**
 * Hear about the browser's install offer, whenever it happened.
 *
 * The stash is read *before* the listener goes on, and that order is the fix:
 * by the time anything in React mounts, the event has almost always been and
 * gone. Subscribing without looking first is what the banner used to do, and
 * it is why the button never appeared.
 *
 * Returns the unsubscribe.
 */
export function onInstallOffer(deliver: (e: BeforeInstallPromptEvent) => void): () => void {
  const offer = () => {
    const e = readStashedInstallEvent();
    if (e) deliver(e);
  };
  offer();
  window.addEventListener(INSTALL_READY_EVENT, offer);
  return () => window.removeEventListener(INSTALL_READY_EVENT, offer);
}

/**
 * The script that catches `beforeinstallprompt` before React exists.
 *
 * It registers the listener immediately but decides nothing until the event
 * actually arrives — Chromium only fires it after it has fetched and checked
 * the manifest, by which point the viewport meta below has long been parsed
 * and `innerWidth` means what it says.
 *
 * `preventDefault()` is what suppresses Chromium's own mini-infobar, and it
 * only counts if it happens inside the handler, so it cannot be left to the
 * component. It is called only in the cases where we go on to offer our own
 * banner: a student who dismissed us, or who is on a tablet, keeps the
 * browser's install affordance instead of losing both.
 *
 * Written in ES5 by hand — this ships as source in every HTML response and
 * nothing transpiles or minifies it.
 */
export function preHydrationInstallScript(): string {
  return [
    "try{",
    `var K=${JSON.stringify(INSTALL_DISMISS_KEY)},W=${MOBILE_MAX_WIDTH};`,
    "addEventListener('beforeinstallprompt',function(e){",
    // A storage read throws in some privacy modes; a blocked read is not a
    // dismissal, so it must not skip the capture.
    "try{if(localStorage.getItem(K))return;}catch(_){}",
    "try{if(matchMedia('(display-mode: standalone)').matches)return;}catch(_){}",
    "if(navigator.standalone===true)return;",
    "if(innerWidth>=W)return;",
    "e.preventDefault();",
    `window[${JSON.stringify(INSTALL_STASH)}]=e;`,
    `dispatchEvent(new Event(${JSON.stringify(INSTALL_READY_EVENT)}));`,
    "});",
    "}catch(e){}",
  ].join("");
}
