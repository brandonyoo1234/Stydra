/**
 * What /upload says about a press on Generate that the network never carried.
 *
 * The run reads the session and this month's count, then posts to
 * /api/generate. With no connection every one of those waits out its own
 * failure, and the sentence at the end of it used to be "Something went wrong.
 * Please try again." after seven seconds of an untouched form: nothing about
 * the connection, on the one screen where the product's value is made. Two
 * small decisions fix that, and they live here so a test can call them.
 */

/**
 * True when the browser itself says there is no network. Only ever a definite
 * no: `onLine` is false when no interface is up and true for everything else,
 * a dead wifi included, so asking this at the press never refuses a press that
 * could have worked.
 *
 * @param nav Passed in by tests; the page reads the real one.
 */
export function pressedOffline(
  nav: { onLine?: boolean } | undefined = typeof navigator === "undefined" ? undefined : navigator,
): boolean {
  return nav?.onLine === false;
}

/**
 * The sentence for a run that brought nothing and threw something we did not
 * word. A rejected `fetch` is a `TypeError`: the request never reached the
 * server, which is the student's connection and is said as that, by name when
 * the browser knows it is offline. Anything else is still the honest generic.
 * A sentence we did word (a `UserFacingError`) never gets here: `userMessage`
 * shows it and uses this only as the fallback.
 */
export function nothingArrivedKey(
  err: unknown,
  nav?: { onLine?: boolean },
): "errors.offline" | "common.timedOut" | "common.error" {
  if (!(err instanceof TypeError)) return "common.error";
  return (nav === undefined ? pressedOffline() : pressedOffline(nav)) ? "errors.offline" : "common.timedOut";
}
