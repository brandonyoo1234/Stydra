import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { serverFetch } from "@/lib/supabase-deadline";

/**
 * The service-role Supabase client. Server-only, one home.
 *
 * Ten files built this by hand, and the eleventh built it with the wrong key:
 * app/share/[share_id]/opengraph-image.tsx passed the publishable key, which
 * RLS denies on `packs` — so the link-preview image for a shared pack read
 * nothing and rendered its "no pack found" fallback every time, while the
 * `generateMetadata` in the very same folder read the same row correctly with
 * the service role and said so in a comment. A helper nobody has to remember
 * to get right is the fix for that.
 *
 * Null when the environment isn't configured, never a throw. `createClient`
 * with an undefined key throws "supabaseKey is required", which in a route
 * handler is a 500 with a stack trace instead of the specific, actionable line
 * below — and in `generateMetadata` or an OG image, a page that fails to render
 * at all rather than one that renders a sensible fallback.
 *
 * @param context short tag for the log line, so a missing key names the
 *   feature that just turned itself off rather than only the variable.
 *
 * NEVER import this from a client component. `SUPABASE_SERVICE_ROLE_KEY` has no
 * NEXT_PUBLIC_ prefix, so Next.js inlines it as undefined in a client bundle
 * rather than leaking it — the client would get a silent null, not a key — but
 * the import is still a mistake worth catching in review.
 */
export function adminClient(context: string): SupabaseClient | null {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!serviceKey || !url) {
    console.error(
      `[${context}] no service credentials:`,
      !url ? "NEXT_PUBLIC_SUPABASE_URL" : "SUPABASE_SERVICE_ROLE_KEY",
      "is not set",
    );
    return null;
  }
  // No session to persist and nothing to refresh: this client is one request
  // long. Left on, supabase-js starts a refresh timer per call in a serverless
  // function that is about to be frozen.
  //
  // A clock on every request, because nothing downstream has one: a read that
  // stalls answers `{ error }` at 8 s, which every caller already treats as a
  // failed read, instead of holding the response open. See serverFetch.
  return createClient(url, serviceKey, {
    global: { fetch: serverFetch() },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
