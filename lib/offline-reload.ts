/**
 * The offline page asks again by itself when the connection comes back.
 *
 * The service worker answers a navigation the network refused with one cached
 * page, at the address the student asked for. Until now that page waited for a
 * press: a student on a train came out of the tunnel and kept looking at
 * "couldn't load this page" on a phone that had been online for a minute. The
 * browser says when it has a connection again — `online`, on the window — and
 * a reload at that moment re-requests the address in the bar, which is the
 * page that failed, query string and all.
 *
 * An inline script in the page's own HTML, not an effect in a component. The
 * page is on screen because requests fail, and a component's code is one more
 * request: the worker keeps this page's scripts (public/sw.js,
 * `offlinePageFiles`), but a cache is a cache, and the one thing here that has
 * to work with nothing but the cached document is the thing that gets the
 * student off it.
 *
 * Three things it must not do, each of them a line below:
 *
 *  - loop. One reload per document: a connection that drops and returns five
 *    times in a second fires `online` five times, and the first one already
 *    asked. If that reload fails too the worker serves this page again, as a
 *    new document that listens once more — one request per return of the
 *    connection, never a request that causes the next.
 *  - outlive the page. The tab bar is drawn around this page, and a tap on it
 *    that succeeds is a navigation inside the same document: the offline
 *    words go, the listener would stay, and the next blip would reload a
 *    review mid-card. So it looks for the page's own marker when the event
 *    arrives, and does nothing — for good — once the marker is gone.
 *  - throw. It runs before anything else on the page and nothing catches for
 *    it.
 */

/** The attribute app/offline/page.tsx puts on its `<main>`; the script's proof the page is still up. */
export const OFFLINE_MARKER = "data-offline-fallback";

export function reloadWhenOnlineScript(): string {
  return [
    "try{(function(){",
    "var asked=false;",
    "function back(){",
    "if(asked)return;",
    "asked=true;",
    "removeEventListener('online',back);",
    `if(!document.querySelector('[${OFFLINE_MARKER}]'))return;`,
    "location.reload();",
    "}",
    "addEventListener('online',back);",
    "})();}catch(e){}",
  ].join("");
}
