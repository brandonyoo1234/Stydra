/**
 * /auth's open-in-your-browser line, drawn by the HTML rather than by React.
 *
 * The line is the last thing on the signup page, and it was the page's
 * largest paint: `components/BrowserHint.tsx` decides whether to draw it on
 * `useInAppBrowser`, which is false until an effect has run, so in Instagram's
 * browser it arrived with hydration — about 8.5 s after the tap on Slow 4G,
 * six seconds after everything above it had painted. The page looked done and
 * measured as not done.
 *
 * So `<BrowserHint prepaint />` renders the same markup on the server and on
 * the hydration pass, marked with `data-webview-prepaint` and hidden, and this
 * stylesheet shows it before any of the page's JavaScript runs — but only when
 * two attributes on <html> say the React version would show it too:
 *
 * - `data-auth-webview`, from lib/auth-prepaint.ts's inline script: the user
 *   agent is Meta's in-app browser. The same tokens `useInAppBrowser` reads.
 * - `data-auth-hint`, from `hintPrepaintScript` below: nothing on this visit
 *   says the line would be wrong. /auth leaves the line out for a visitor
 *   whose pack is in this browser's storage, or who is on the way to claim
 *   one, because opening the page elsewhere is the one thing that loses it —
 *   and the static HTML has no `redirect` and no storage to ask. So the script
 *   asks: no `?redirect=` at all, no stashed pack under any shape, and no
 *   dismissal. Each test is broader than React's, so the static line is only
 *   ever shown to a visitor React would show it to.
 *
 * When React takes over it draws the same element in the same place with the
 * mark removed, so the painted line is kept rather than replaced: no second
 * paint, no shift. A visitor it doesn't apply to never saw it.
 */
import { BROWSER_HINT_DISMISS_KEY } from "@/lib/webview";

/** On the strip while it is the HTML's copy. */
export const HINT_PREPAINT_ATTR = "data-webview-prepaint";

/** On <html>: this visit asked for nothing the line would be wrong for. */
export const HINT_CLEAR_ATTR = "data-auth-hint";

/** lib/auth-prepaint.ts's user-agent mark. tests/webview-prepaint.test.ts holds the two to one name. */
export const WEBVIEW_MARK = "data-auth-webview";

/**
 * Where /try keeps a pack built before signing up. lib/pending-pack.ts owns it
 * and doesn't export it; the test holds this copy to that one.
 */
export const PENDING_PACK_KEY = "stydra-pending-pack";

/** The query parameter /auth reads its destination from. */
export const REDIRECT_PARAM = "redirect";

export const HINT_PREPAINT_CSS =
  `[${HINT_PREPAINT_ATTR}]{display:none}` +
  `html[${WEBVIEW_MARK}][${HINT_CLEAR_ATTR}] [${HINT_PREPAINT_ATTR}]{display:block}`;

/**
 * The inline script that sets `data-auth-hint`. Plain ES5, like the page's
 * other prepaint script, and silent: storage that throws leaves the attribute
 * off, which leaves the line to React, as before.
 */
export function hintPrepaintScript(): string {
  return (
    `(function(){try{if(new URLSearchParams(location.search).has(${JSON.stringify(REDIRECT_PARAM)}))return;` +
    `var P=${JSON.stringify(PENDING_PACK_KEY)},D=${JSON.stringify(BROWSER_HINT_DISMISS_KEY)};` +
    `if(localStorage.getItem(P)!==null||localStorage.getItem(D)!==null)return;` +
    `document.documentElement.setAttribute(${JSON.stringify(HINT_CLEAR_ATTR)},"");}catch(e){}})();`
  );
}
