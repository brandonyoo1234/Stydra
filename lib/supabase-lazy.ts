import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The same one browser client as `@/lib/supabase`, fetched on demand.
 *
 * `@supabase/supabase-js` is 230 KB — 60 KB over the wire — and three modules
 * pulled it into the critical path of every page in the app: the language
 * provider and the loading wrapper, both of which sit in the root layout, and
 * the landing page. A signed-out visitor reading the marketing copy downloaded,
 * parsed and evaluated an auth SDK before the page could become interactive,
 * for a session they don't have.
 *
 * None of those three touch it during render. Every use is inside an effect or
 * a click handler, which is exactly the shape a dynamic import wants: the
 * request goes out after first paint instead of blocking it.
 *
 * Only worth doing where the module isn't already needed. The seventeen signed-in
 * screens import `@/lib/supabase` directly and should keep doing so — the client
 * is in their route bundle regardless, and awaiting it there would buy nothing.
 *
 * `import type` above is erased at compile time, so this file itself carries no
 * dependency on the SDK.
 */

/** Cached so N callers on one page share a single module fetch. */
let pending: Promise<SupabaseClient> | null = null;

export function loadSupabase(): Promise<SupabaseClient> {
  pending ??= import("./supabase").then((m) => m.supabase);
  return pending;
}

/** `getAuthHeaders` without the static import — same contract. */
export async function loadAuthHeaders(): Promise<Record<string, string>> {
  const { getAuthHeaders } = await import("./supabase");
  return getAuthHeaders();
}
