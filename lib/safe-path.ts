/**
 * Vet a caller-supplied destination before navigating to it.
 *
 * `/auth?redirect=` is the funnel's own mechanism — /try sends visitors to
 * `/auth?redirect=/claim` so the pack they just generated follows them through
 * signup. But `router.push()` will happily navigate to an absolute URL, so an
 * unvetted value turns the sign-in page into an open redirect: the link is
 * genuinely ours, the visitor signs in for real, and then lands on somebody
 * else's page — which is exactly the moment they'd believe a "confirm your
 * password" prompt.
 *
 * Only a rooted, same-origin path survives. Anything else is dropped in favour
 * of the caller's default rather than being repaired, because a destination we
 * had to guess at isn't one worth honouring.
 */
export function safeInternalPath(value: string | null | undefined): string | null {
  if (!value) return null;
  const path = value.trim();

  if (!path.startsWith("/")) return null;
  // Protocol-relative: "//evil.com" is an absolute URL. Browsers also treat a
  // backslash as a separator in the authority position, so "/\evil.com"
  // resolves the same way "//evil.com" does.
  if (path.startsWith("//") || path.startsWith("/\\")) return null;
  // Control characters (including a bare newline or tab) are stripped by some
  // URL parsers, which lets "/\thttps:/evil.com" reassemble into a scheme.
  if (/[\u0000-\u001F\u007F]/.test(path)) return null;

  return path;
}

/**
 * Where a brand-new account lands, given where the visitor was heading.
 *
 * The two are not the same question and this used to answer only one of them:
 * `redirect ?? "/onboarding"` meant that the moment a link carried a
 * `?redirect=`, onboarding was skipped — the account was created with no
 * username, and nothing anywhere asks again. Usernames are what the friends
 * list, the leaderboard and shared packs are keyed on, so those features simply
 * never worked for anyone who arrived through such a link. It went unnoticed
 * because the only link that carried one was `/claim`, which routes through
 * onboarding itself.
 *
 * Both, in order: the destination is handed to onboarding as `next` instead of
 * replacing it. `safeInternalPath` has already vetted `redirect`, and encoding
 * it keeps a nested query string from being read as onboarding's own.
 *
 * `/claim` still passes straight through, because it saves the pack the visitor
 * came with before sending them to onboarding — and a pack sitting in
 * localStorage behind a form they might abandon is the exact failure the last
 * round of work on that screen was about.
 */
export function signupDestination(redirect: string | null) {
  if (!redirect) return "/onboarding";
  if (redirect === "/claim") return redirect;
  return landingFor(null, redirect);
}

/**
 * Where an account goes next, given whether it has a username yet.
 *
 * The same question `signupDestination` answers on the way in, asked on the way
 * out: there the account is brand new by definition, here the caller has just
 * read the profile and knows. They build the onboarding URL in one place so the
 * encoding argument above is made once — and because the exemption
 * `signupDestination` grants `/claim` is granted on the promise that /claim
 * asks this question itself, which is a promise it only kept on one of its two
 * exits. The one it didn't keep belonged to the visitor whose demo pack didn't
 * survive signup: sent to /upload, no username, and nothing anywhere asks
 * again.
 *
 * `next` is vetted rather than trusted even though every caller builds it from
 * a row id today, because the day one of them builds it from a query parameter
 * is not a day anyone will remember this function didn't look.
 */
export function landingFor(username: string | null | undefined, next: string): string {
  const dest = safeInternalPath(next) ?? "/dashboard";
  return username?.trim() ? dest : `/onboarding?next=${encodeURIComponent(dest)}`;
}
