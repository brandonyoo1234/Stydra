import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireAuth } from "@/lib/auth-api";

/**
 * Permanently delete the signed-in user's account.
 *
 * The browser can't remove an auth.users record (that needs admin rights), so
 * this runs server-side with the service-role key. Requires
 * SUPABASE_SERVICE_ROLE_KEY in the environment.
 */
export async function POST(req: Request) {
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;
  const uid = user.id;

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) {
    return NextResponse.json({ error: "Account deletion is not configured." }, { status: 500 });
  }

  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Best-effort data cleanup (service role bypasses RLS). Deleting the user's
  // packs cascades to that pack's invites/members; we also clear their own
  // rows in every user-scoped table. Per-table errors are ignored so one
  // missing table can't block the actual account deletion below.
  const userScopedTables = [
    "packs",
    "profiles",
    "study_sessions",
    "card_progress",
    "exam_dates",
    "pack_members",
    "podcast_usage",
    "api_usage",
  ];
  for (const table of userScopedTables) {
    await admin.from(table).delete().eq("user_id", uid);
  }

  // Remove the auth account itself — this is what actually deletes the login.
  const { error } = await admin.auth.admin.deleteUser(uid);
  if (error) {
    console.error(`[delete-account] failed for ${uid}: ${error.message}`);
    return NextResponse.json({ error: "Could not delete account. Please try again." }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
