import { createClient } from "@supabase/supabase-js";

import { holdWritesSentAsAnon, keepSessionThroughServerErrors } from "@/lib/refresh-fetch";
import { withDeadline } from "@/lib/supabase-deadline";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabasePublishableKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

/**
 * The one browser Supabase client. Import this — never call `createClient`
 * with the publishable key in a client component.
 *
 * Twenty-one components used to build their own, and the browser console said
 * so on every page: "Multiple GoTrueClient instances detected in the same
 * browser context." They all share one localStorage key, and each one runs its
 * own token auto-refresh timer against it. Refresh tokens rotate on use, so
 * when two timers fire together one of them presents a token the server has
 * already revoked — which surfaces to the student as being signed out
 * mid-session for no reason, most likely on the pages that mount several of
 * these at once.
 *
 * Server routes are a different matter: they use the service-role key and must
 * keep constructing their own client per request.
 *
 * Its fetch is lib/refresh-fetch.ts's, which shows the SDK a token refresh the
 * auth server failed with a 500 as a 503. supabase-js deletes the stored
 * session on a failed refresh unless the status is one it retries, so without
 * it one 500 from the auth server signed the student out. Around that,
 * lib/supabase-deadline.ts puts a clock on every auth and database request, so
 * one that stalls ends in the screen's error and Retry instead of a spinner.
 * Outermost, `holdWritesSentAsAnon` stops a write the SDK signed with the
 * publishable key while a session is stored: a refresh that is failing leaves
 * the student signed in here and anon to the database, whose refusal is then
 * not about them.
 */
export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  global: { fetch: holdWritesSentAsAnon(withDeadline(keepSessionThroughServerErrors())) },
});

/**
 * Returns Authorization headers for authenticated API route calls.
 * Use this in client components before calling any /api/* route.
 */
export async function getAuthHeaders(): Promise<Record<string, string>> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) return {};
  return { Authorization: `Bearer ${session.access_token}` };
}
