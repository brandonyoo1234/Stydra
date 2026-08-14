/**
 * What a failed sign-in or signup says to the person trying to get in.
 *
 * This is the narrowest point in the whole funnel. Everyone who reaches the
 * product goes through /auth exactly once, and every one of them who fails to
 * get through is worth more than a page view — they were already convinced.
 * Until now what they read was whatever Supabase's API happened to say, which
 * is written for the developer integrating it and shipped in English no matter
 * which of the nine languages the rest of the screen is in: "Invalid login
 * credentials", "Password should be at least 6 characters",
 * "AuthApiError: Database error saving new user".
 *
 * Supabase does give us something better to work with. Every error from the
 * auth API carries a stable machine-readable `code`, and the handful that
 * students actually hit are worth naming properly: a typo'd password, an
 * unconfirmed email, an address that already has an account. Each of those has
 * a *different next action*, and the difference is the entire value of the
 * message.
 *
 * Unlike `apiErrorMessage`, an unrecognised failure does NOT fall through to
 * the upstream sentence. There the English fallback is a sentence we wrote for
 * students; here it's a sentence somebody else wrote for us, and it can name
 * internals. An unknown code gets the generic string, and the real error goes
 * to the console.
 */

/**
 * Supabase auth codes worth explaining, and the key that explains them.
 *
 * Only the ones this screen can actually produce — it does email/password and
 * Google, no phone, no MFA, no SSO. An unlisted code isn't a bug; it means
 * nothing better than the generic sentence had been written for it yet.
 *
 * The strings are checked against Supabase's own `ErrorCode` union in
 * tests/auth-errors.test.ts, because a typo here fails silently and forever:
 * the code simply never matches and the student keeps getting the generic
 * message they were getting before.
 */
export const AUTH_CODE_KEYS: Record<string, string> = {
  // Sign-in. The common one by a wide margin, and the one where the old
  // message was actively unhelpful: "Invalid login credentials" doesn't tell
  // someone whose account exists under a different address what to do next.
  invalid_credentials: "auth.errInvalidLogin",
  email_not_confirmed: "auth.errUnconfirmed",
  user_banned: "auth.errBanned",

  // Signup. `email_exists` and `user_already_exists` are the same event from
  // two different endpoints.
  user_already_exists: "auth.errEmailTaken",
  email_exists: "auth.errEmailTaken",
  weak_password: "auth.errWeakPassword",
  email_address_invalid: "auth.errBadEmail",
  signup_disabled: "auth.errSignupsOff",
  email_provider_disabled: "auth.errSignupsOff",

  // Google. Both mean the provider isn't usable right now, which is our
  // problem — so the message points at the way in that still works.
  provider_disabled: "auth.errGoogleOff",
  oauth_provider_not_supported: "auth.errGoogleOff",

  // Too fast. The email one is separate because the wait is minutes, not
  // seconds, and telling someone to "try again in a moment" when the real
  // answer is five minutes just gets them to try again and fail again.
  over_request_rate_limit: "auth.errTooMany",
  over_email_send_rate_limit: "auth.errTooManyEmails",

  request_timeout: "auth.errTimeout",

  // Changing an email or a password from /settings, not signing in. The screen
  // used to print `error.message` for all three of its forms, so what a student
  // read there was Supabase's own developer-facing English on a page that ships
  // in nine languages — the exact thing this file exists to stop.
  same_password: "auth.errSamePassword",
  reauthentication_needed: "auth.errReauthNeeded",

  // A settings page can sit open for hours. When the session goes, "Something
  // went wrong" sends someone to look for a bug that isn't there.
  session_expired: "auth.errSignedOut",
  session_not_found: "auth.errSignedOut",
};

/**
 * The key of the sentence to show for a failed auth call.
 *
 * Takes `unknown` rather than `AuthError` because it's called from a catch:
 * the value might be a native TypeError from a dropped connection, and that
 * has to reach the generic sentence rather than put "Failed to fetch" in front
 * of someone mid-signup.
 *
 * Hands back the key rather than the sentence. `authErrorMessage` below did the
 * `t()` itself, and every caller put what came back into `useState` — which is
 * how a refusal ended up frozen in the language of the moment it happened, on
 * /settings a few centimetres under the control for changing that language.
 * The key is the thing worth carrying around; the words are the render's
 * business, because only the render knows what language the page is in by the
 * time the words are needed.
 */
export function authErrorKey(err: unknown): string {
  const code = (err as { code?: unknown } | null | undefined)?.code;
  const key = typeof code === "string" ? AUTH_CODE_KEYS[code] : undefined;
  return key ?? "auth.genericError";
}

/**
 * The same answer, translated on the spot.
 *
 * Only /auth and /reset-password still call this, and only because they store
 * what it returns; they are being moved to `authErrorKey` separately. Nothing
 * new should reach for it — a sentence handed back here is a sentence that
 * stops changing language.
 */
export function authErrorMessage(err: unknown, t: (key: string) => string): string {
  return t(authErrorKey(err));
}

/** The kinds of value the screens above ask for and the API can refuse. */
export type RejectedValue = "email" | "password";

/**
 * Which of those a failure is a verdict on, when it is a verdict on one.
 *
 * `aria-invalid` is a claim about what somebody typed, so it needs a stricter
 * test than "an error appeared". Most of the codes above are about the account
 * or about us: an unconfirmed address is a correct address, a rate limit is a
 * correct password arriving too soon after the last one, and signups being off
 * is nothing to do with the person trying. Marking the box red for any of them
 * sends someone off to fix a value that was right — the same mistake this file
 * already fixed once for the settings screen, where every sign-in failure read
 * as "wrong password" including the rate limit.
 *
 * A code that names a value is left out here rather than guessed at, so the
 * default is silence. Only what's listed makes the claim.
 *
 * Exported so tests/error-describes-field.test.ts can check every key against
 * AUTH_CODE_KEYS: a typo here is dead data that never matches, which is the
 * same silent failure the comment on that map warns about.
 */
export const REJECTED_BY_CODE: Record<string, readonly RejectedValue[]> = {
  // Either one, and the API deliberately won't say which — telling an attacker
  // that an address exists is the point of the single message. Both boxes are
  // marked because the student has to check both.
  invalid_credentials: ["email", "password"],

  // The address is the problem: it's already spoken for, or it isn't one.
  user_already_exists: ["email"],
  email_exists: ["email"],
  email_address_invalid: ["email"],

  // The password is the problem: too short, or the one already on the account.
  weak_password: ["password"],
  same_password: ["password"],
};

/**
 * The fields a failure is a verdict on — empty for a failure that isn't one.
 *
 * `unknown` for the same reason `authErrorMessage` takes it: this runs on
 * whatever came out of a catch.
 */
export function rejectedValues(err: unknown): readonly RejectedValue[] {
  const code = (err as { code?: unknown } | null | undefined)?.code;
  return (typeof code === "string" ? REJECTED_BY_CODE[code] : undefined) ?? [];
}

/** True when `err` is a verdict on the named field's value. */
export function rejects(err: unknown, value: RejectedValue): boolean {
  return rejectedValues(err).includes(value);
}
