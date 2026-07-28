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
