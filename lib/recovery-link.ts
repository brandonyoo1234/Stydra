/**
 * Did this page load arrive on a password-reset link?
 *
 * /reset-password shows a form that sets a new password without asking for the
 * old one. That is correct for somebody who followed a link from their own
 * inbox and wrong for everybody else — /settings, which does the same job for
 * a signed-in user, keeps its form disabled until you type your current
 * password and then verifies it with `signInWithPassword`. The reset page used
 * to open its form for *any* session, so the control /settings enforces was one
 * typed URL away from being skipped: on a shared or school laptop left signed
 * in, the next person could set a new password, and the student who owned the
 * account — their packs, their streak, their subscription — could not get back
 * in.
 *
 * Supabase's client can't be asked "was this session made by a recovery link?"
 * after the fact. What it can't hide is the link itself: the email lands on
 * `/reset-password#access_token=…&refresh_token=…&type=recovery`, and the
 * client reads that fragment and then strips it. So the question is answered
 * from the fragment, synchronously, at page load.
 *
 * Both halves are required. `type=recovery` on its own is a string anyone can
 * type into the address bar; an access token on its own is a magic-link or
 * signup callback, which is an ordinary sign-in and grants nothing here. A
 * fragment carrying a real access token is not a bypass: anyone who has one
 * already holds the account.
 */
export function hasRecoveryCredentials(hash: string): boolean {
  // Fragments are `key=value&key=value`, the same shape as a query string, so
  // the platform parser reads them — including the percent-encoding a JWT
  // doesn't need but an `error_description` does.
  const params = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  return params.get("type") === "recovery" && !!params.get("access_token");
}

/** What /reset-password is looking at, once it has stopped looking. */
export type RecoveryPhase = "ready" | "expired" | "signedIn" | "unchecked";

/**
 * Which of those four, from the two things the page can find out.
 *
 * `session` is three-valued on purpose. `false` is an answer — the client
 * looked, and there is no session, so the link was expired, already used, or
 * never valid, and "that link has expired or has already been used" is a true
 * sentence to put on the screen. `null` is not an answer: `getSession()`
 * rejected and nobody ever found out. The page used to collapse the two, so a
 * lookup that threw — a dropped connection on the walk between the inbox and
 * the app, a browser in a privacy mode that refuses to be asked what it has
 * stored — printed the expiry sentence about a link it had not read. The
 * student then did what that screen tells them to do: burned a link that was
 * probably still good, asked for another, and on a browser that refuses
 * storage got the identical verdict on that one too, and on the one after it.
 * Every attempt is reported as their own link's fault, and none of them was.
 *
 * So the fourth phase says only what happened — we could not check — and
 * offers the check again rather than a fresh link, because the link in their
 * inbox is single-use and this page has no evidence against it.
 *
 * The remaining two are the ones the file above is about: a session that
 * arrived on a recovery fragment opens the form, and a session that didn't is
 * an ordinary signed-in visitor who typed the URL.
 */
export function recoveryPhase(
  session: boolean | null,
  cameFromLink: boolean,
): RecoveryPhase {
  if (session === null) return "unchecked";
  if (!session) return "expired";
  return cameFromLink ? "ready" : "signedIn";
}
