import type { PostgrestError } from "@supabase/supabase-js";

/**
 * Did that write actually change a row?
 *
 * An UPDATE that matches nothing is not an error. PostgREST answers it with
 * success and an empty result, so `if (error)` — which every write in this app
 * checks — passes, and the screen reports that it saved. The row can be missing
 * for the ordinary reason (nothing there yet; that's `updateOrInsert`'s job) or
 * because a row-level security policy filtered it out, which is what happens
 * when a screen offers an owner's control to someone a pack was shared with.
 *
 * Both look identical from the client: no error, nothing written, and a user
 * who believes their work is saved until they reload.
 *
 * Requires `.select()` on the query — without it `data` is null and every write
 * reads as failed. That is the point of taking the whole result rather than a
 * boolean: a caller that forgets gets a loud failure, not a silent one.
 */
export function wroteNothing(result: {
  data?: unknown[] | null;
  error: PostgrestError | null;
}): boolean {
  return result.error !== null || !result.data || result.data.length === 0;
}
