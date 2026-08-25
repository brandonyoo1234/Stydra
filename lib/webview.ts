"use client";

import { useEffect, useState } from "react";

/**
 * Whether this page is running inside another app's browser, and what to do
 * about it.
 *
 * A "webview" here means the browser Instagram and Facebook open when someone
 * taps a link in a feed or a story. It is not a real browser session: it has
 * its own cookie jar, it is thrown away when the app closes, and — the part
 * that costs money — Google refuses to sign anyone in from it. Google's
 * `disallowed_useragent` is a policy, not a bug, and it means the "Continue
 * with Google" button on `app/auth/page.tsx` fails on click for precisely the
 * audience a Meta advert delivers. A button that errors for every paid visitor
 * is worse than no button, which is the same reasoning that put the whole
 * Google path behind an env flag in the first place.
 *
 * Two things follow from that, and this file is what they share:
 *
 *  1. In a webview the Google button is not rendered, and the email form is
 *     the whole of the screen.
 *  2. On `/try` and `/auth` a dismissible line offers the link, so somebody
 *     who wants a browser that keeps them signed in can get to one.
 *
 * There is no third thing, because there is no reliable programmatic escape
 * from Instagram's webview on iOS. Anything claiming to be one is a trick that
 * works until Meta closes it, and a broken "open in browser" button costs more
 * than an honest copy button. So the offer is a copy, and the link is on
 * screen next to it — see `components/BrowserHint.tsx`.
 *
 * **Conservative on purpose.** Every token below names one of the two apps
 * that actually send this traffic. Anything ambiguous — Samsung Internet's
 * `SamsungBrowser`, a plain Android `wv`, an unfamiliar string — reads as a
 * real browser, because being wrong in that direction costs a banner nobody
 * needed, and being wrong in the other direction takes the Google button away
 * from someone whose Google button works.
 */

/**
 * The user-agent tokens that mean Meta's in-app browser.
 *
 *  - `FBAN` / `FBAV` — Facebook's app name and version, present in both the
 *    iOS and Android Facebook webviews.
 *  - `FB_IAB` — Android's "in-app browser" marker.
 *  - `FBIOS` / `FB4A` — the platform builds, which some versions send instead.
 *  - `Instagram` — Instagram's own, which carries none of the FB tokens.
 *
 * Matched case-insensitively against the whole string. They are distinctive
 * enough that a substring match is safe: no shipping browser puts `FB_IAB` or
 * `Instagram` in its user agent for another reason.
 */
export const IN_APP_TOKENS = ["FBAN", "FBAV", "FB_IAB", "FBIOS", "FB4A", "Instagram"] as const;

/** Whether this user agent is one of Meta's in-app browsers. */
export function isInAppBrowser(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false;
  const ua = userAgent.toLowerCase();
  return IN_APP_TOKENS.some((token) => ua.includes(token.toLowerCase()));
}

/**
 * Whether Google's OAuth flow would refuse this browser.
 *
 * Its own name rather than a second call to `isInAppBrowser`, because the two
 * questions are only the same by coincidence today: if Google ever relaxes the
 * policy, or another embedded browser starts failing it, this is the line that
 * changes and the banner's is not.
 */
export function googleSignInBlocked(userAgent: string | null | undefined): boolean {
  return isInAppBrowser(userAgent);
}

/** Where the dismissal of the "open in your browser" line is remembered. */
export const BROWSER_HINT_DISMISS_KEY = "stydra-browser-hint-dismissed";

/** True once the visitor has closed the hint. A blocked read is not a dismissal. */
export function browserHintDismissed(): boolean {
  try {
    return !!localStorage.getItem(BROWSER_HINT_DISMISS_KEY);
  } catch {
    return false; // private mode
  }
}

export function rememberBrowserHintDismissed(): void {
  try {
    localStorage.setItem(BROWSER_HINT_DISMISS_KEY, "1");
  } catch {
    /* private mode — it comes back next load, which is the harmless way to be wrong */
  }
}

/**
 * Whether the browser this component is rendering in is a webview.
 *
 * False on the first render, always, and resolved in an effect — `navigator`
 * does not exist while the server renders this page, and a component that
 * answered differently on the server and on the client would be a hydration
 * mismatch on the two screens in this app that a paid click lands on. False
 * first is also the safe direction to be briefly wrong in: the Google button
 * appears for a frame and then leaves, rather than the banner appearing for a
 * frame on a browser that never needed it.
 */
export function useInAppBrowser(): boolean {
  const [inApp, setInApp] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot user-agent check; navigator does not exist on the server
    setInApp(isInAppBrowser(navigator.userAgent));
  }, []);
  return inApp;
}
