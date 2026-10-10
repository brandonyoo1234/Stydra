/**
 * Server-side auth helper for API routes.
 * Verifies the JWT from the Authorization header and returns the user.
 * Usage:
 *   const { user, errorResponse } = await requireAuth(req);
 *   if (errorResponse) return errorResponse;
 *   // user.id is verified
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { isTokenRejected } from "@/lib/supabase-errors";
import { serverFetch } from "@/lib/supabase-deadline";

let cached: SupabaseClient | null = null;

/**
 * The client every authenticated route verifies against — one per warm
 * function, not one per request.
 *
 * Built with the same two options lib/supabase-admin.ts and lib/rate-limit.ts
 * already pass, and for the reason spelled out there: with `autoRefreshToken`
 * left on, supabase-js starts a refresh timer in a serverless function that is
 * about to be frozen. This was the one server client in the codebase still
 * getting the browser's defaults, on the path every authenticated request takes.
 *
 * Reused rather than rebuilt because nothing here is per-caller: the token is
 * handed to `getUser` explicitly and no session is ever stored on it. Exported
 * so a test can prove the reuse — two calls are the same object.
 */
export function authClient(): SupabaseClient {
  cached ??= createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    // No session to persist and nothing to refresh: this client only ever
    // verifies tokens it is handed. Its fetch has a clock: a GoTrue that takes
    // the connection and never answers is a 503 from `requireAuth` at 15 s, not
    // a request held open until the platform ends it.
    { global: { fetch: serverFetch() }, auth: { persistSession: false, autoRefreshToken: false } }
  );
  return cached;
}

function unauthenticated(): { user: null; errorResponse: Response } {
  return {
    user: null,
    errorResponse: NextResponse.json(
      { error: "Unauthorized — invalid or expired token", code: "unauthenticated" },
      { status: 401 }
    ),
  };
}

export async function requireAuth(req: Request): Promise<
  | { user: { id: string; email?: string | undefined }; errorResponse: null }
  | { user: null; errorResponse: Response }
> {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: "Unauthorized — no token provided", code: "unauthenticated" },
        { status: 401 }
      ),
    };
  }

  const {
    data: { user },
    error,
  } = await authClient().auth.getUser(token);

  // A token GoTrue looked at and refused, and a GoTrue we never reached, arrive
  // in the same `error`. Both used to leave here as 401 `unauthenticated`, which
  // the browser renders as "You've been signed out. Sign in again to pick up
  // where you left off." — a claim about the student's account, made because a
  // connection dropped, to somebody whose session is fine. See isTokenRejected.
  if (error && !isTokenRejected(error)) {
    console.error("[auth] couldn't verify the token:", error.name, error.status, error.message);
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: "Couldn't reach the sign-in service. Try again in a moment.", code: "server_error" },
        // `server_error` rather than a code of its own: what the student can do
        // about it is what any 5xx here means, and "Stydra couldn't be reached
        // just then" is already that sentence in all nine languages.
        { status: 503, headers: { "Retry-After": "5" } }
      ),
    };
  }

  if (!user || error) return unauthenticated();

  return { user: { id: user.id, email: user.email }, errorResponse: null };
}
