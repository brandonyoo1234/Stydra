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
import { ownsScreen } from "@/lib/owns-screen";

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

/**
 * How long a "no" lasts.
 *
 * It used to last forever: the key held the string "1" and nothing ever
 * cleared it. One dismissal, at any moment, on any screen, retired the install
 * banner from that device permanently — and the moment it was usually asked at
 * was the worst one available, on the second screen of a first visit, before a
 * card had been rated (see FIRST_SESSION_KEY below). So the students most
 * likely to have said no are exactly the ones who had not yet seen anything to
 * say yes to, and the app had no way left to ask them again.
 *
 * A week is long enough that "no" is respected rather than nagged past, and
 * short enough that a student who has since built the habit gets asked once
 * more, at a point where the question finally makes sense.
 */
const DISMISS_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * True while a recent dismissal stands. A blocked read is not a dismissal.
 *
 * The stored value is the time of the dismissal. Anything that is not a number
 * within the window reads as expired, which is what retires the legacy "1":
 * `Number("1")` is a millisecond in 1970, so every dismissal written before
 * this change is stale on sight and those devices are offered the banner once
 * more. Garbage and an unset clock land the same way, and "offer it again" is
 * the recoverable direction to be wrong in — the student can always say no
 * again, whereas a wrong "dismissed" is silent and permanent.
 *
 * The comparison is absolute so that a dismissal stamped in the future — a
 * device whose clock was wrong and has since been corrected — expires too,
 * instead of suppressing the banner until the bogus date arrives.
 *
 * `now` is a default parameter, so `installDismissed.length` is still 0 and
 * the head script's stub can call it with no arguments.
 */
export function installDismissed(now: number = Date.now()): boolean {
  try {
    const raw = localStorage.getItem(INSTALL_DISMISS_KEY);
    if (!raw) return false;
    return Math.abs(now - Number(raw)) < DISMISS_WINDOW_MS;
  } catch {
    return false; // private mode
  }
}

export function rememberInstallDismissed(): void {
  try {
    localStorage.setItem(INSTALL_DISMISS_KEY, String(Date.now()));
  } catch {
    /* private mode — the banner comes back next load, which is the harmless way to be wrong */
  }
}

/**
 * Set once the student has actually studied something on this device.
 *
 * "Install this app" is a question about a habit, and it was being asked of
 * people who had not yet formed one — on the second screen of a first visit,
 * before a single card had been rated. A student who has never seen what the
 * app does has no way to answer it except by dismissing it, and a dismissal is
 * remembered forever, so the one prompt we get was being spent on the worst
 * possible moment to ask.
 */
export const FIRST_SESSION_KEY = "stydra-first-session-done";

/**
 * Whether this device has a finished session behind it.
 *
 * Unlike `installDismissed`, a blocked read answers "no". The two defaults
 * point the same way — at not showing the banner — and that is deliberate: a
 * browser that will not talk about storage is a browser that cannot install a
 * progressive web app to anywhere the student will find it again.
 */
export function firstSessionDone(): boolean {
  try {
    return !!localStorage.getItem(FIRST_SESSION_KEY);
  } catch {
    return false;
  }
}

/**
 * Called when a card is rated, which is the smallest thing that is honestly
 * studying. Idempotent, and cheap enough to call per card rather than asking
 * every caller to work out which rating was the first one.
 */
export function markFirstSessionDone(): void {
  let fresh: boolean;
  try {
    fresh = !localStorage.getItem(FIRST_SESSION_KEY);
    localStorage.setItem(FIRST_SESSION_KEY, "1");
  } catch {
    /* private mode — the banner stays away, which is the harmless way to be wrong */
    return;
  }
  // Said out loud once, on the rating that set the flag. The banner mounts
  // long before a first card is rated, read the flag then, found nothing, and
  // had no reason to look again — so the student who had just finished
  // studying, the one moment the question makes sense, was not asked until
  // some later page load. Only the transition is news: this runs on every
  // rating, and card forty is not.
  if (!fresh || typeof window === "undefined") return;
  try {
    window.dispatchEvent(new Event(FIRST_SESSION_EVENT));
  } catch {
    /* the flag is written, so the next page load asks instead */
  }
}

/** Fired on `window` when this device's first session is marked, for a banner already mounted. */
export const FIRST_SESSION_EVENT = "stydra:firstsession";

/**
 * Run `arm` once this device has a session behind it: now if it already has,
 * and otherwise the moment `markFirstSessionDone` says so.
 *
 * The banner is mounted on the very screen the first card is rated on, and
 * that rating is the best moment there will be to ask. Reading the flag once
 * at mount meant never hearing it get set: the student finished studying with
 * the offer stashed and nothing drawn, and was asked on some later load if at
 * all.
 *
 * It lives here rather than in the component so the listen-then-arm step can
 * be run against a stub window: a listener that hears the event and does
 * nothing reads, in source, exactly like one that works.
 *
 * `arm` may return its own undo — a timer to clear, a listener to drop — and
 * the function returned here runs it, whichever way `arm` came to be called.
 * It arms at most once: the listener is dropped on the first announcement, and
 * the flag is re-read then, because an announcement is only worth acting on if
 * the storage behind it agrees.
 */
export function afterFirstSession(arm: () => (() => void) | void): () => void {
  let disarm: (() => void) | void;
  if (firstSessionDone()) {
    disarm = arm();
    return () => disarm?.();
  }
  const onFirstSession = () => {
    window.removeEventListener(FIRST_SESSION_EVENT, onFirstSession);
    if (firstSessionDone()) disarm = arm();
  };
  window.addEventListener(FIRST_SESSION_EVENT, onFirstSession);
  return () => {
    window.removeEventListener(FIRST_SESSION_EVENT, onFirstSession);
    disarm?.();
  };
}

/**
 * Whether this screen is a place to make the offer at all.
 *
 * /auth and /onboarding own the screen (lib/owns-screen.ts). /try is built
 * around one conversion, "Save my cards", and a second thing to press is the
 * one thing it cannot afford. "/" is two pages at one address: for a visitor
 * it is the landing page and its sign-up, the same case as /try, but for a
 * signed-in student it is the home they come back to — the screen a returning
 * student lands on, and the likeliest place for the question to make sense.
 * It used to be excluded for both.
 *
 * /continue is where a student carried out of the in-app browser lands, and
 * it marks the session on arrival (see app/continue/page.tsx) — which arms the
 * banner on that very screen. The screen has two things to do already, the
 * reminder ask and Continue, and on a 360x560 phone the banner sat squarely
 * on top of Continue: the way forward, covered by a third ask. So the session
 * is still marked there and the offer is made on the screen Continue leads
 * to; the banner stays mounted across that navigation and has nothing to
 * re-decide.
 *
 * /review and /weak-spots are a session in progress, and the session owns the
 * bottom of a phone's screen: components/ReviewSession.tsx pins Show answer
 * and then the three ratings just above the bottom nav, which is the band this
 * bar is drawn in. The first rating marks the session, the mark arms the bar,
 * and from the second card of a student's first review the bar lay over the
 * whole row — at 320x568 and 375x548 not one point down the centre of Show
 * answer or of any rating reached the button. So, as on /continue, the mark is
 * still set here and the offer is made on the screen the session ends on: the
 * bar stays mounted and appears on the dashboard or the home.
 *
 * /upgrade and /upload are where this app is paid for. /upgrade is the price
 * and one green button under it; /upload at the free limit is the wall and its
 * Upgrade button, and below the limit it is the box a student puts notes into,
 * which is the other thing this app needs from them. The bar is a second green
 * button and it was drawn on top of the first: at 360x700 not one of five
 * points across the Pro link reached the link, in English or Sinhala, and at
 * 360x740 in German; at 320x568 the wall's Upgrade button and its yearly link
 * were under it. An install can be asked for on any later screen. The sale
 * cannot.
 */
const IN_SESSION: readonly string[] = ["/review", "/weak-spots"];
const AT_THE_TILL: readonly string[] = ["/upgrade", "/upload"];

/** `/upload`, `/upload/…` and `/upload?…` are that screen; `/uploads` is another one. */
function under(pathname: string, roots: readonly string[]): boolean {
  const path = pathname.split(/[?#]/, 1)[0];
  return roots.some((at) => path === at || path.startsWith(`${at}/`));
}

export function offersInstallOn(pathname: string | null, signedIn: boolean): boolean {
  if (ownsScreen(pathname)) return false;
  if (pathname === "/try") return false;
  if (pathname === "/continue") return false;
  if (pathname !== null && under(pathname, IN_SESSION)) return false;
  if (pathname !== null && under(pathname, AT_THE_TILL)) return false;
  if (pathname === "/" && !signedIn) return false;
  return true;
}

/** How far down a home screen the page has to be before the bar may be drawn on it. */
const PAST_THE_OPENING_PX = 120;

/**
 * Whether the bar is still waiting for this screen to be scrolled.
 *
 * /dashboard and the signed-in "/" are the two screens a student comes back
 * to, and each opens on the thing they came back for: Daily Review, the
 * reminder ask, New pack, Start review. On a phone that is the band just above
 * the bottom nav, which is where this bar is drawn. Measured before this rule:
 * at 320x568 the dashboard's Daily Review was under it at two points of five
 * in English and Sinhala and at all five in German, and at 360x640 the whole
 * of the home's Start review.
 *
 * A height rule ("not on a short phone") was the other candidate and it leaves
 * the 390x844 home's tiles under the bar, so the rule is the scroll: on these
 * two screens the bar is not drawn until the page has moved past its opening.
 * A student who scrolls has seen the first screen and chosen to look further;
 * one who does not is asked on the next screen instead, and the bar stays
 * mounted across that navigation. Back at the top the bar steps aside again:
 * measured with it left up, the return to the top put Daily Review under it
 * at 320x568 exactly as before, and so did coming back to the dashboard from
 * another screen.
 *
 * Strictly past, so a few pixels of drift at the top are not a scroll, and a
 * scroll position that is not a number waits rather than draws. Everywhere
 * else nothing is held and the answer is `offersInstallOn`'s alone.
 */
export function installWaitsForScroll(pathname: string | null, signedIn: boolean, scrollY: number): boolean {
  const home = pathname === "/dashboard" || (pathname === "/" && signedIn);
  if (!home) return false;
  return !(scrollY > PAST_THE_OPENING_PX);
}

/**
 * Keep `tell` informed of whether this screen is scrolled past its opening:
 * once with where the page is now, then on each crossing. Returns the stop.
 *
 * On a screen that holds nothing it says nothing and listens to nothing: the
 * caller already has its answer from `installWaitsForScroll(…, 0)`.
 *
 * The position is read once before listening, and that order matters the way
 * it does in `onInstallOffer`: a reload restores the scroll in the first
 * moments of the page and the banner is armed a second or more later, so the
 * one scroll event there will ever be has already gone by.
 *
 * Told on crossings only. A scroll event arrives every frame of a fling, and
 * each telling is a render of the banner.
 *
 * Here rather than in the component for the reason `afterFirstSession` is: a
 * listener that outlives its banner reads, in source, exactly like one that
 * does not.
 */
export function whilePastOpening(
  pathname: string | null,
  signedIn: boolean,
  tell: (past: boolean) => void,
): () => void {
  if (!installWaitsForScroll(pathname, signedIn, 0)) return () => {};
  let told: boolean | null = null;
  const sync = () => {
    const past = !installWaitsForScroll(pathname, signedIn, window.scrollY);
    if (past === told) return;
    told = past;
    tell(past);
  };
  sync();
  window.addEventListener("scroll", sync, { passive: true });
  return () => window.removeEventListener("scroll", sync);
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
    `var K=${JSON.stringify(INSTALL_DISMISS_KEY)},W=${MOBILE_MAX_WIDTH},D=${DISMISS_WINDOW_MS};`,
    "addEventListener('beforeinstallprompt',function(e){",
    // A storage read throws in some privacy modes; a blocked read is not a
    // dismissal, so it must not skip the capture.
    //
    // The same window `installDismissed` applies, by the same expression: a
    // dismissal is a timestamp and it goes stale after D. `Number` of the
    // legacy "1", or of anything unparseable, is not within D of now — NaN
    // fails the comparison — so those fall through to the capture, which is
    // the side that keeps the event rather than dropping it.
    "try{var v=localStorage.getItem(K);if(v&&Math.abs(Date.now()-Number(v))<D)return;}catch(_){}",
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
