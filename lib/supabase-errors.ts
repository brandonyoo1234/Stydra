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
