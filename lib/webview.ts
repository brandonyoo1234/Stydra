/**
 * Whether this page is running inside another app's browser, and what to do
 * about it.
 *
 * A "webview" here means the browser Instagram, Facebook, Threads, TikTok,
 * KakaoTalk or LINE open when someone taps a link in a feed, a story or a
 * chat. It is not a real
 * browser session: it has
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
 *  3. For somebody already signed in (the `return` strip), one press that
 *     opens the page in the phone's real browser, still signed in — see
 *     `lib/handoff.ts`.
 *
 * The third one is not a promise. There is no documented way out of an app's
 * webview: Android's `intent:` link and iOS's `x-safari-https:` and
 * Instagram's `extbrowser` are things these apps honour today and can stop
 * honouring tomorrow. So the press never stands alone. It waits to see the
 * page leave, and when it doesn't, it says so next to the copy button, which
 * is still there and still copies the plain address — the route that works in
 * every app, whatever it decides.
 *
 * **Conservative on purpose.** Every token below names an app that actually
 * sends this traffic. Anything ambiguous — Samsung Internet's
 * `SamsungBrowser`, a plain Android `wv`, an unfamiliar string — reads as a
 * real browser, because being wrong in that direction costs a banner nobody
 * needed, and being wrong in the other direction takes the Google button away
 * from someone whose Google button works.
 */

/**
 * The user-agent tokens that mean an app's in-app browser.
 *
 *  - `FBAN` / `FBAV` — Facebook's app name and version, present in both the
 *    iOS and Android Facebook webviews.
 *  - `FB_IAB` — Android's "in-app browser" marker.
 *  - `FBIOS` / `FB4A` — the platform builds, which some versions send instead.
 *  - `Instagram` — Instagram's own, which carries none of the FB tokens.
 *  - `Barcelona` — Threads, under its codename. A Meta campaign left on
 *    automatic placements serves there too, and its webview carries neither
 *    the Instagram token nor any FB one: without this line the Google button
 *    rendered for a Threads visitor and failed on click, and the hint that
 *    would have got them to a real browser never showed.
 *  - `musical_ly` / `BytedanceWebview` — TikTok, iOS and Android. Not a Meta
 *    placement, but the same kind of browser with the same Google refusal,
 *    and the next place a video that works on Instagram gets posted.
 *  - `KAKAOTALK` — KakaoTalk, iOS and Android. Not an advert placement at all:
 *    it is where a share or invite link pasted into a Korean group chat opens,
 *    and Google answers sign-in there with a 403 just the same.
 *  - ` Line/` — LINE, iOS and Android, which append `Line/<version>`. Spelled
 *    with its leading space and trailing slash because the bare word is
 *    everywhere else: `Online`, `Headline`, `Streamline` would all match `line`.
 *
 * Matched case-insensitively against the whole string. They are distinctive
 * enough that a substring match is safe: no shipping browser puts `FB_IAB`,
 * `Instagram`, `Barcelona`, `musical_ly`, `KAKAOTALK` or ` Line/` in its user
 * agent for another reason.
 */
export const IN_APP_TOKENS = [
  "FBAN", "FBAV", "FB_IAB", "FBIOS", "FB4A", "Instagram",
  "Barcelona",
  "musical_ly", "BytedanceWebview",
  "KAKAOTALK", " Line/",
] as const;

/** Whether this user agent is an app's in-app browser — Meta's, TikTok's or a chat app's. */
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

/**
 * A second key, for the version of the hint a signed-in student sees.
 *
 * One key would have been tidier and wrong. The signed-out line and the
 * signed-in one are not the same message twice: the first says an account made
 * here will not follow you out of the app, the second says the account you now
 * have is reachable from a real browser and here is how. Somebody who waved
 * away the first on the signup page — the likeliest thing to do with advice
 * about browsers when you are trying to sign up — would then never be shown
 * the second, which is the one that decides whether they ever come back.
 *
 * Both dismissals still stick forever within their own half.
 */
export const BROWSER_HINT_RETURN_DISMISS_KEY = "stydra-browser-hint-return-dismissed";

function closed(key: string): boolean {
  try {
    return !!localStorage.getItem(key);
  } catch {
    return false; // private mode
  }
}

function remember(key: string): void {
  try {
    localStorage.setItem(key, "1");
  } catch {
    /* private mode — it comes back next load, which is the harmless way to be wrong */
  }
}

/**
 * A pair each, rather than one pair taking the key.
 *
 * tests/user-scope.test.ts traces every `localStorage` call back to the string
 * it uses, and can only do that when the key at the call is a literal or a
 * constant. A key handed in from another file is a key it has to give up on —
 * which is the right thing for it to do, and the reason the two names are
 * spelled out here instead.
 */

/** True once the visitor has closed the hint. A blocked read is not a dismissal. */
export function browserHintDismissed(): boolean {
  return closed(BROWSER_HINT_DISMISS_KEY);
}

export function rememberBrowserHintDismissed(): void {
  remember(BROWSER_HINT_DISMISS_KEY);
}

/** The same, for the strip a signed-in student sees. */
export function browserHintReturnDismissed(): boolean {
  return closed(BROWSER_HINT_RETURN_DISMISS_KEY);
}

export function rememberBrowserHintReturnDismissed(): void {
  remember(BROWSER_HINT_RETURN_DISMISS_KEY);
}
