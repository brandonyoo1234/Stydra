/**
 * Keeping one student's browser-held state out of the next student's session.
 *
 * A phone is usually one person's. A school computer, a family laptop, an
 * internet café machine and a borrowed sibling's tablet are not — and for the
 * audience this app was built for, those are ordinary places to study.
 *
 * Signing out clears the Supabase session and nothing else: every key this app
 * writes itself survives it. So the next person to sign in inherited the last
 * one's. Their daily-goal ring opened already full, because it was counting
 * someone else's reviews. Their streak milestone was swallowed, because the
 * previous account had already claimed the "7 days" badge on that browser and
 * the claim is once-per-key-forever. And /notes restored the last person's
 * lecture transcript into their editor, verbatim, under a banner offering to
 * carry on where they left off.
 *
 * The fix is to put the account in the key rather than to clear anything.
 * Clearing on sign-out would have to run on the SIGNED_OUT event to be
 * reliable — which also fires when a refresh token expires in a tab that has
 * been open all afternoon, and the thing it would delete is fifty minutes of
 * unrepeatable lecture audio. Scoping costs nothing, keeps each student's own
 * state for when they come back, and can't destroy anything.
 */

/**
 * Between the name of the thing and whose it is. A UUID contains hyphens and a
 * date is hyphen-separated, so the separator has to be something neither is.
 */
export const SCOPE = "::";

/**
 * The key `base` should be stored under for this student, or null when there
 * isn't one.
 *
 * Null rather than a shared fallback key on purpose: everything scoped here is
 * read and written from screens that are behind the sign-in gate, so "no user"
 * means the caller got ahead of the session rather than that a signed-out
 * person is using the feature. Writing that to a shared key would put it in
 * front of whoever signs in next, which is the whole problem.
 */
export function scopedKey(base: string, userId: string | null | undefined): string | null {
  return userId ? `${base}${SCOPE}${userId}` : null;
}

/** Does `key` belong to `userId`? For sweeping a student's own stale keys. */
export function ownsKey(key: string, base: string, userId: string): boolean {
  return key === scopedKey(base, userId);
}
