/**
 * Telling "there is nothing there" apart from "we couldn't look".
 *
 * supabase-js reports both in the same `error` slot, so the natural-looking
 * `if (error) setNotFound(true)` turns every timeout, dropped connection and
 * RLS refusal into a message saying the student's pack is gone. On the screens
 * this app is actually for, that reads like we lost their work.
 *
 * The discrimination is one `!==` away from being inverted, and inverted it
 * fails silently — the page still renders, just with the wrong sentence. So it
 * lives here with tests rather than being retyped at each call site.
 */

/**
 * PostgREST's code when `.single()` matched no rows.
 *
 * It is also what you get for MORE than one row, which is why `.single()` is
 * only safe to read this way on a unique column — on a primary key, as here.
 * Elsewhere in this app that ambiguity has already caused a bug: exam dates
 * read as unset when a pack had two rows. See app/pack/[id]/page.tsx.
 */
export const NO_ROWS = "PGRST116";

/** The shape both postgrest-js and supabase-js errors share. */
type CodedError = { code?: string } | null | undefined;

/** "The row isn't there" — a real answer, and the user's to know. */
export function isMissingRow(error: CodedError): boolean {
  return error?.code === NO_ROWS;
}

/**
 * "We couldn't find out" — our failure, not an answer. Worth a retry button;
 * never worth telling someone their data doesn't exist.
 */
export function isReadFailure(error: CodedError): boolean {
  return Boolean(error) && !isMissingRow(error);
}

/**
 * supabase-js's error name when the browser simply holds no session.
 *
 * `auth.getUser()` is the same trap one level up: it answers "no user" both
 * when nobody is signed in and when it couldn't reach the auth server, and
 * puts both in `error`. Being signed out is already handled once, globally —
 * every route in PROTECTED_ROUTES is sent to /auth by the gate in
 * app/loading-wrapper.tsx — so a screen that treats it as an outage flashes
 * "couldn't load" at every signed-out visitor on the way to the sign-in page.
 */
export const NO_SESSION = "AuthSessionMissingError";

/** The shape supabase-js auth errors share. */
type NamedError = { name?: string } | null | undefined;

/**
 * "We couldn't tell whether you're signed in" — a dropped connection or a
 * timeout, not an answer.
 *
 * The gate asks `getSession()`, which reads storage and never fails this way,
 * so a screen whose own `getUser()` failed is a screen the gate is perfectly
 * happy to leave mounted. Returning from the loader there with `loading` still
 * true leaves it on its spinner for good, with nothing to press: the failure
 * this app has now shipped four times. See app/dashboard/page.tsx, which was
 * the first screen to tell the two apart.
 */
export function isSessionOutage(error: NamedError): boolean {
  return Boolean(error) && error?.name !== NO_SESSION;
}
