/**
 * What a failed invite says, and whether the invitation survives saying it.
 *
 * There are two moments this page can fail at and they are not the same
 * failure. The load either produces an invitation or it doesn't, so a load that
 * fails has nothing to show and the message *is* the page. The press happens
 * with the invitation already on screen — a title, a card count, four bullets
 * about what joining gets you, and one button.
 *
 * Both used to write the same piece of state, and the error branch is checked
 * first at render, so a Join that failed for any reason replaced all of that
 * with a broken-link emoji and a link home. The invitation was gone. There was
 * no second press, because there was no longer a button; the only way back to
 * it was knowing to reload a page that had just told you it was invalid. The
 * failures that did this are the ordinary ones — a phone that lost signal for a
 * moment on the tap, a 500, a request that ran out of clock — and this is the
 * one screen in the app whose entire job is a single press by someone who does
 * not have an account yet.
 *
 * So a press failure is fatal only when there is genuinely nothing left to
 * press: the link expired between the load and the tap, or it stopped existing.
 * Everything else keeps the invitation and says so underneath the button, which
 * is what every other action in this app does when it fails — see the owner's
 * side of the same panel in tests/pack-invite.test.ts, "the invite panel keeps
 * the link on screen when the revoke fails".
 */

/**
 * A load that failed: the whole screen becomes this sentence.
 *
 * This table was the wrong way up, in exactly the way `loadFailureView` below
 * was and was fixed for. It named 410 and the 5xx band and let *everything
 * else* fall through to "This invite link is invalid or has expired" — so
 * blaming the reader's link was what a status earned by not having been
 * listed. And the heading and the retry are both read off this sentence, so an
 * unlisted status did not merely get the wrong words: it got "Invalid invite"
 * over them and no button under them, on the one screen in this app whose
 * reader has no account and no other way in.
 *
 * The statuses that reach here are not only the ones this route answers with.
 * `readApi` reports an unparseable success as `ok: false` with the status it
 * came in on, so a captive portal's sign-in page, a CDN's HTML error body or a
 * proxy that rewrote the response arrives as a 200, a 407, a 408, a 429 — none
 * of which the route can send, all of which used to land on the sentence that
 * says the link is the reader's problem.
 *
 * So it is an allow-list of the two answers that are a verdict *about the
 * link*, and it is the same shape as `joinFailure` below for the same reason:
 * one link, one story. The press has always defaulted to the blameless,
 * survivable answer; the load is what disagreed with it at every status
 * neither of them had been asked about.
 */
export function loadFailure(status: number): string {
  // 410 — the route's own answer that this link has run out. The press says
  // the same word for the same status.
  if (status === 410) return "invite.expiredLink";
  // 404 — nothing resolved, so on the *load* the link genuinely is the thing
  // that is wrong. (The press answers a 404 differently: it had resolved a
  // moment earlier, so something changed underneath the reader rather than
  // their link being bad. See `joinFailure`.)
  if (status === 404) return "invite.invalidLink";
  // Everything else is ours — a 500 with no service key, a 503, a deadline at
  // an edge, a status this route grows next, a body an intermediary rewrote.
  // None of it is evidence about the link, and the sentence that assumes least
  // is the one that keeps a way forward.
  return "common.error";
}

/**
 * The rest of the screen a failed load turns into: the heading over the
 * sentence, and whether there is anything left to press.
 *
 * The heading was decided at the point of drawing it, by asking whether the
 * sentence happened to be `common.error` — one key, named by hand — and calling
 * everything else "Invalid invite". So the two failures that are nobody's link
 * being wrong both landed under that heading: a `fetchWithDeadline` deadline
 * that ran out after thirty seconds, over a sentence saying to check the
 * connection and try again, and any sentence a later status grows into. Telling
 * a classmate their link is invalid because our request was slow sends them
 * back to whoever invited them to argue about a link that is fine, and it is
 * the one screen in the app whose reader has no account and no other route in.
 *
 * So the table is the other way up: naming a failure is what earns a heading
 * that blames the link, and anything unlisted — including whatever `loadFailure`
 * is taught to return next — gets the heading that blames nobody and a button
 * that tries again. A key that reaches here having said nothing about the link
 * is a key we do not know is the reader's fault.
 *
 * `retryable` rides along because it is the same question asked once: a link
 * that is expired or malformed will be expired or malformed on the second load,
 * and a retry that cannot succeed is worse than no retry. Everything else — a
 * 500, a deadline, a dropped connection — is exactly what a second press fixes,
 * and until now the only control on this screen was a link home.
 */
export type LoadFailureView = { title: string; retryable: boolean };

/**
 * The heading for a sentence that does not say the link is at fault, and the
 * default for that reason. `invite.errorTitle` is "Couldn't open this invite" —
 * true of a timeout, a 502 and a status nobody has written yet alike.
 */
const BLAMELESS: LoadFailureView = { title: "invite.errorTitle", retryable: true };

/**
 * A `Map`, not an object literal: an object indexed by a key from anywhere
 * answers `constructor` and `toString` out of its prototype, and a heading that
 * is a function renders as nothing at all.
 */
const LOAD_VIEWS = new Map<string, LoadFailureView>([
  ["invite.invalidLink", { title: "invite.invalidTitle", retryable: false }],
  ["invite.expiredLink", { title: "invite.expiredTitle", retryable: false }],
  // The press's own terminal answer, and the only entry here a load never
  // produces. It keeps the blameless heading — the invitation was real and
  // something changed underneath the reader — and drops the retry, because
  // `fatal` already said a second press would land in the same place. It used
  // to answer `common.error`, which is the sentence for a 500, so the screen
  // took the invitation away AND drew the retry button this module's own rule
  // says is worse than none: the one control on the page, pointed at a link
  // that had just stopped existing.
  ["invite.revokedLink", { title: "invite.errorTitle", retryable: false }],
]);

export function loadFailureView(key: string): LoadFailureView {
  return LOAD_VIEWS.get(key) ?? BLAMELESS;
}

/**
 * A press that failed: the sentence, and whether the invitation goes with it.
 *
 * `fatal` is the whole point. It is true only for the two answers a second
 * press would get again — the link expired, or the link is no longer there —
 * because a retry button that cannot succeed is worse than no button.
 */
export type JoinFailure = { fatal: boolean; key: string };

export function joinFailure(status: number): JoinFailure {
  // The same word the load uses, for the same status. Someone who was reading
  // an invitation a second ago must not be told two different stories about
  // one link depending on which request noticed it had run out.
  if (status === 410) return { fatal: true, key: "invite.expiredLink" };

  // The invite resolved on the load and doesn't now: it was revoked, or the
  // pack behind it was deleted, while this page was open. Terminal — but not
  // "invalid link", which blames the visitor for something that changed
  // underneath them.
  //
  // Its own sentence rather than `common.error`, because the sentence is what
  // `loadFailureView` decides the retry from: `common.error` is the 500's
  // sentence, so this answer inherited a retry button on an invitation that
  // had just ceased to exist. `fatal` and `retryable` are one question, and
  // this was the one key where they disagreed.
  if (status === 404) return { fatal: true, key: "invite.revokedLink" };

  // Everything else — 500, 503, and any status this route grows later. The
  // invitation stays on screen and the button stays pressable.
  return { fatal: false, key: "common.error" };
}

/**
 * Send a failed press to the piece of state it belongs in.
 *
 * The two setters are arguments rather than closed over, because otherwise this
 * decision lives inside a component and the only thing a test can check is that
 * the page's source still reads the way it did. That is not enough here: the
 * bug was one line sending every failure to the state that erases the
 * invitation, and a page written that way looks entirely reasonable — which is
 * exactly how it shipped. With the routing out here, "a 500 must not end the
 * invitation" is a thing you can run.
 *
 * `end` is the state the render checks before it checks for an invitation;
 * `inline` is the line under the button. Nothing in the press should reach for
 * `end` on its own — see tests/invite-join-retry.test.ts.
 */
export function routeJoinFailure(
  status: number,
  end: (key: string) => void,
  inline: (key: string) => void,
): void {
  const failure = joinFailure(status);
  (failure.fatal ? end : inline)(failure.key);
}
