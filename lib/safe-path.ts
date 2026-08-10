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
 * Where the reader is right now — path *and* query, in that order.
 *
 * The query is half the destination and the easiest half to drop.
 * `/upload?mode=pdf` is which tab opens, `/pack/x?tab=quiz` is which screen,
 * `/onboarding?next=/pack/12` is the pack somebody just signed up to keep.
 * Sending them back the bare path returns them to the right page having quietly
 * forgotten what they asked for, which reads as the app changing its mind
 * rather than as a bug. `usePathname` drops it (01-app/03-api-reference/
 * 04-functions/use-pathname.md gives `/dashboard?v=2` as `'/dashboard'`), so
 * the location is the only place to read it from.
 *
 * Browser-only, and every caller is inside an effect or a click handler.
 */
export function hereNow(): string {
  return `${window.location.pathname}${window.location.search}`;
}

/**
 * The sign-in URL that comes back to where the reader already was.
 *
 * The other half of `safeInternalPath`: that one reads a `?redirect=` and this
 * one writes it. It was written out by hand in three places and forgotten in
 * four, and the four are the ones this exists for — a screen that finds the
 * session gone mid-visit did `router.replace("/auth")`, which drops where they
 * were. Signing back in then lands on the dashboard, and /onboarding's copy
 * dropped a `?next=` carrying the pack the account was created to keep.
 *
 * Those four never showed up in tests/auth-return.test.ts because that guard
 * walks the modules a signed-out reader can reach, and all four are behind the
 * gate. The screens where a session can lapse *while you are using it* are
 * exactly the screens that guard cannot see, which is why the counterpart in
 * tests/sign-in-return.test.ts reads every module instead.
 *
 * Vetted on the way out as well as the way in. Nothing hands this an attacker's
 * string today — it comes from `window.location`, which the browser has already
 * normalised — but a destination we would have had to repair is one not worth
 * honouring, and a bare /auth is a working link.
 */
export function signInHref(here: string): string {
  const dest = safeInternalPath(here);
  return dest ? `/auth?redirect=${encodeURIComponent(dest)}` : "/auth";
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
