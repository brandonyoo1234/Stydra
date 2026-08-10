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

/** A load that failed: the whole screen becomes this sentence. */
export function loadFailure(status: number): string {
  // 410 is an expired link, 404 is a bad one — and a 5xx is neither. Telling
  // someone their link is invalid when the truth is our service key is missing
  // sends them back to whoever invited them to argue about a link that's fine.
  return status === 410
    ? "invite.expiredLink"
    : status >= 500
      ? "common.error"
      : "invite.invalidLink";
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
  if (status === 404) return { fatal: true, key: "common.error" };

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
