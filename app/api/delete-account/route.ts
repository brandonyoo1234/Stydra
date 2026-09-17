import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase-admin";
import { requireAuth } from "@/lib/auth-api";
import { anonymiseKept, USER_SCOPED_TABLES } from "@/lib/account-delete";
import { sweepAvatars } from "@/lib/avatar-store";
import { eitherSide } from "@/lib/friendship";
import { deletePackChildren, readOwnedPackIds } from "@/lib/pack-delete";
import { readProfile } from "@/lib/profile";
import { billingOutlivesDeletion, billingSettledIn } from "@/lib/cancel-first";
import { managePlanUrl } from "@/lib/checkout";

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

  const admin = adminClient("delete-account");
  if (!admin) {
    return NextResponse.json({ error: "Account deletion is not configured.", code: "server_error" }, { status: 500 });
  }

  // A paid plan is refused before anything is touched. Nothing here can end a
  // subscription (see lib/cancel-first.ts), and this deletion destroys the
  // profile row holding the portal link, the only way left to cancel one — so
  // the answer carries that link while it still exists. Read the way readPlan
  // reads it: no row is free, and a failed read is unknown, which refuses.
  //
  // `billingCancelled` is the way through, sent only after the student has been
  // shown this refusal: a subscription cancelled but still inside its paid
  // period keeps `plan` until it ends, and no column tells it apart from one
  // that renews. The body is optional; an unreadable one is no acknowledgement.
  const { row: billing, error: billingError } = await readProfile<{
    plan?: string | null;
    customer_portal_url?: string | null;
  }>(admin, uid, "plan, customer_portal_url");
  if (billingError) {
    console.error(`[delete-account] couldn't read the plan for ${uid}: ${billingError.message}`);
  }
  const plan = billingError ? null : billing?.plan || "free";
  if (billingOutlivesDeletion(plan) && !billingSettledIn(await req.json().catch(() => null))) {
    return NextResponse.json(
      {
        error: "Cancel billing before deleting the account.",
        code: "cancel_billing_first",
        manageUrl: managePlanUrl(billing?.customer_portal_url),
      },
      { status: 409 },
    );
  }

  // This inventory is a prerequisite, not one more best-effort cleanup. The
  // pack rows themselves are deleted by user_id below, but their children also
  // include classmates' memberships and progress, which can only be reached by
  // the pack ids read here. If that read stops short, carrying on deletes the
  // account and the last way to retry while leaving the unread packs' rows
  // behind — after the screen promised to delete everything. Refuse before the
  // first mutation so the student can retry a deletion that has removed
  // nothing yet.
  const owned = await readOwnedPackIds(admin, uid);
  if (!owned.ok) {
    console.error(
      `[delete-account] couldn't list every pack owned by ${uid}; deletion has not started`,
    );
    return NextResponse.json(
      { error: "Could not delete account. Please try again.", code: "delete_failed" },
      { status: 500 },
    );
  }

  // The uploaded avatar has to go before the profile row does — the row is the
  // only record of which file is theirs. It's in a PUBLIC bucket, so leaving it
  // means a deleted account's photo stays fetchable at a URL derived from the
  // user id. Uploads are keyed `<uid>.<ext>`, so changing file type leaves the
  // old one behind too; listing by prefix removes those orphans as well.
  //
  // The listing's error used to be dropped on the floor — the only discarded
  // error left in this route. A failed list returned no names, which read as
  // "no avatar to remove", and the account was deleted a few lines down: the
  // photo stayed public and the last record of whose it was went with the
  // profile row. sweepAvatars falls back to the derivable keys and reports both
  // halves. See lib/avatar-store.ts.
  const sweep = await sweepAvatars(admin.storage.from("avatars"), uid);
  if (sweep.listError) {
    console.error(`[delete-account] couldn't list avatars for ${uid}, removing the derivable keys:`, sweep.listError);
  }
  if (sweep.removeError) {
    console.error(`[delete-account] avatar cleanup failed for ${uid}:`, sweep.removeError);
  }

  // Best-effort data cleanup (service role bypasses RLS). Per-table errors
  // don't stop the account deletion below — a half-cleaned account that can
  // still be logged into is worse than one with leftover rows — but they are
  // logged, because silently leaving someone's data behind after they asked for
  // it to go is not a failure anyone should have to discover later.
  //
  // The list lives in lib/account-delete.ts so that tests/account-delete.test.ts
  // can hold it against the tables the app actually names. It has been wrong in
  // both directions: `deepdives` was missing, and `podcast_usage` outlived the
  // table itself and failed on every deletion in this very log.
  for (const table of USER_SCOPED_TABLES) {
    const { error: tableError } = await admin.from(table).delete().eq("user_id", uid);
    if (tableError) {
      console.error(`[delete-account] ${table} cleanup failed for ${uid}: ${tableError.message}`);
    }
  }

  // Everything that hung off those packs, including the rows belonging to the
  // people they shared them with. The comment that used to be here said
  // deleting `packs` cascaded to its invites and members. Nothing in this repo
  // has ever checked whether that foreign key exists, let alone what it does on
  // delete, and the cost of being wrong was a classmate's dashboard counting a
  // pack that isn't there any more. lib/pack-delete.ts does it explicitly, and
  // is correct either way: if the cascade is real these match nothing.
  const orphans = await deletePackChildren(admin, owned.ids);
  if (orphans.length > 0) {
    console.error(`[delete-account] rows left in ${orphans.join(", ")} for ${uid}`);
  }

  // The two tables that name this account under some other column, written out
  // one statement each because neither fits the loop above. They are the two
  // entries in OTHERWISE_SCOPED, and the guard checks they are still here.
  //
  // `pack_invites` is keyed on `created_by`, not `user_id`, so the loop above
  // never saw it and the list of tables in it never named it. An invite that
  // outlives its author is not a way into anything — app/api/invite/[token]
  // /route.ts answers 404 once the pack has gone — but it is a row with this
  // person's id in it, still sitting there after they asked for all of it to go.
  const { error: inviteError } = await admin
    .from("pack_invites")
    .delete()
    .eq("created_by", uid);
  if (inviteError) {
    console.error(`[delete-account] pack_invites cleanup failed for ${uid}: ${inviteError.message}`);
  }

  // Friendships name two people, and only one of them is `user_id`. Deleting
  // by that column alone left every friend of a deleted account with a row
  // pointing at a user that no longer exists — a permanent ghost entry in
  // their friends list and on the leaderboard.
  // The id is verified from the JWT, but it is interpolated into a PostgREST
  // filter string, so it gets checked rather than trusted. `eitherSide` is where
  // that check lives — it hands back the filter or nothing, and it is the same
  // filter the leaderboard and the friends screen read this table with.
  const mine = eitherSide(uid);
  if (!mine) {
    // A silent skip here is somebody's friendships surviving them, in the one
    // log that records real cleanup failures.
    console.error(`[delete-account] friends cleanup skipped: ${uid} is not a usable user id`);
  } else {
    const { error: friendsError } = await admin
      .from("friends")
      .delete()
      .or(mine);
    if (friendsError) {
      console.error(`[delete-account] friends cleanup failed for ${uid}: ${friendsError.message}`);
    }
  }

  // The rows that are kept on purpose still have to stop naming the person.
  // Before `deleteUser`, not after: the foreign key that nulls `feedback.user_id`
  // fires on that call, and `user_id` is how these rows are found. Afterwards
  // there is nothing left to match on, and the email column beside it — which
  // that foreign key does not touch — would stay attached to the message the
  // student typed into the leaving-reason box moments earlier.
  const named = await anonymiseKept(admin, uid);
  if (named.length > 0) {
    console.error(`[delete-account] ${named.join(", ")} still names ${uid}`);
  }

  // Remove the auth account itself — this is what actually deletes the login.
  const { error } = await admin.auth.admin.deleteUser(uid);
  if (error) {
    console.error(`[delete-account] failed for ${uid}: ${error.message}`);
    return NextResponse.json({ error: "Could not delete account. Please try again.", code: "delete_failed" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
