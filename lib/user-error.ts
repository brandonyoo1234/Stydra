/**
 * Which caught errors are safe to show a student.
 *
 * Every screen that spends a request follows the same shape: throw on the
 * failure branches, catch once, put the message on screen. That works exactly
 * as long as every error reaching the catch is one we worded — and it never
 * is. A dropped connection rejects `fetch` with a native `TypeError`, whose
 * `message` is the browser's own "Failed to fetch" or "network error": English
 * regardless of the nine languages this app ships, and meaningless to the
 * person reading it. A Supabase write rejects with PostgREST's text, which
 * names our tables and policies — `new row violates row-level security policy
 * for table "packs"` is not a sentence to hand a student who has just spent
 * one of three monthly packs.
 *
 * So the message on screen is only ever one we wrote. `UserFacingError` marks
 * those; `userMessage` shows anything else as the caller's own fallback, and
 * the real error goes to the console where it belongs.
 */

/**
 * An error whose message is meant for the person on the other side of the
 * screen: already translated, already free of our schema and our provider's
 * wording. Everything else that reaches a catch is a developer's problem.
 */
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserFacingError";
  }
}

/**
 * The sentence to show for a caught value.
 *
 * @param fallback What to say when the error isn't ours to word — a translated
 *   string, since this is the branch a student hits when the network drops.
 */
export function userMessage(err: unknown, fallback: string): string {
  return err instanceof UserFacingError && err.message ? err.message : fallback;
}
