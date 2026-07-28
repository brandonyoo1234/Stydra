/**
 * Server-side auth helper for API routes.
 * Verifies the JWT from the Authorization header and returns the user.
 * Usage:
 *   const { user, errorResponse } = await requireAuth(req);
 *   if (errorResponse) return errorResponse;
 *   // user.id is verified
 */
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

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

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
  );

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser(token);

  if (!user || error) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: "Unauthorized — invalid or expired token", code: "unauthenticated" },
        { status: 401 }
      ),
    };
  }

  return { user: { id: user.id, email: user.email }, errorResponse: null };
}
