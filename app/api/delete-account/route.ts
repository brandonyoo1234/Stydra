import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireAuth } from "@/lib/auth-api";

/** The id is verified from the JWT, but it is interpolated into a PostgREST
 *  filter string below, so it gets checked rather than trusted. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  // The uploaded avatar has to go before the profile row does — the row is the
  // only record of which file is theirs. It's in a PUBLIC bucket, so leaving it
  // means a deleted account's photo stays fetchable at a URL derived from the
  // user id. Uploads are keyed `<uid>.<ext>`, so changing file type leaves the
  // old one behind too; listing by prefix removes those orphans as well.
  const { data: avatarFiles } = await admin.storage
    .from("avatars")
    .list("", { search: uid });
  const mine = (avatarFiles ?? [])
    .map((f) => f.name)
    .filter((name) => name === uid || name.startsWith(`${uid}.`));
  if (mine.length > 0) {
    const { error: storageError } = await admin.storage.from("avatars").remove(mine);
    if (storageError) {
      console.error(`[delete-account] avatar cleanup failed for ${uid}: ${storageError.message}`);
    }
  }

  // Best-effort data cleanup (service role bypasses RLS). Deleting the user's
  // packs cascades to that pack's invites/members; we also clear their own
  // rows in every user-scoped table. Per-table errors don't stop the account
  // deletion below — a half-cleaned account that can still be logged into is
  // worse than one with leftover rows — but they are logged, because silently
  // leaving someone's data behind after they asked for it to go is not a
  // failure anyone should have to discover later.
  const userScopedTables = [
    "packs",
    "profiles",
    "study_sessions",
    "card_progress",
    "exam_dates",
    "pack_members",
    "podcast_usage",
    "api_usage",
    // Deep dives are full AI-written articles tied to the user; they were
    // missing here, so they outlived every account that had one.
    "deepdives",
  ];
  for (const table of userScopedTables) {
    const { error: tableError } = await admin.from(table).delete().eq("user_id", uid);
    if (tableError) {
      console.error(`[delete-account] ${table} cleanup failed for ${uid}: ${tableError.message}`);
    }
  }

  // Friendships name two people, and only one of them is `user_id`. Deleting
  // by that column alone left every friend of a deleted account with a row
  // pointing at a user that no longer exists — a permanent ghost entry in
  // their friends list and on the leaderboard.
  if (UUID.test(uid)) {
    const { error: friendsError } = await admin
      .from("friends")
      .delete()
      .or(`user_id.eq.${uid},friend_id.eq.${uid}`);
    if (friendsError) {
      console.error(`[delete-account] friends cleanup failed for ${uid}: ${friendsError.message}`);
    }
  }

  // Remove the auth account itself — this is what actually deletes the login.
  const { error } = await admin.auth.admin.deleteUser(uid);
  if (error) {
    console.error(`[delete-account] failed for ${uid}: ${error.message}`);
    return NextResponse.json({ error: "Could not delete account. Please try again." }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
