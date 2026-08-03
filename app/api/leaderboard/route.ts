export const dynamic = "force-dynamic";

/**
 * The standings for you and your friends.
 *
 * This exists because the board can't be built in the browser. It used to be:
 * the page read `packs` for itself and every friend with the signed-in user's
 * own key. But a pack is readable by its owner and its members and nothing
 * else — the same policy that made the invite page's embedded `packs(...)`
 * come back null — so that read only ever returned the reader's own packs.
 * Every friend scored 0 XP off 0 packs, and whoever was looking was
 * permanently first. A competitive feature that always says you're winning.
 *
 * The service role can read across users, which is exactly why the friend list
 * is resolved here from the verified token rather than taken from the caller:
 * ask for a stranger's id and this route has no way to refuse. And what goes
 * back is two integers per person.
 *
 * What came *in* was another matter, and stayed that way for longer. Moving the
 * read here stopped hundreds of KB of card content reaching the browser and did
 * nothing at all about it reaching this function: the query still named
 * `flashcards`, so every question and answer of every pack of every friend was
 * still fetched and parsed, here, to be counted and dropped. It is read as a
 * count now — see lib/pack-counts.ts.
 */

import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { adminClient } from "@/lib/supabase-admin";
import { fetchAllIn } from "@/lib/paged";
import { readCounted } from "@/lib/pack-counts";
import { readFriendships } from "@/lib/friendship";
import { boardIds, tally, type FriendRow, type PackRow } from "@/lib/leaderboard";

/** The page shows LoadFailed with a retry, so these carry no code to translate. */
function unavailable(why: string) {
  return NextResponse.json({ error: `Leaderboard unavailable: ${why}` }, { status: 503 });
}

export async function GET(req: Request) {
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  const admin = adminClient("leaderboard");
  if (!admin) return unavailable("not configured");

  const me = user.id;

  // Through readFriendships, which is where the two-sided filter and its paging
  // both live. This read was the reason for both: it built the `or()` expression
  // by interpolating `me` into it, and it was unpaged — so the board's
  // membership was whatever thousand rows PostgREST felt like returning, with
  // the rest of somebody's friends silently absent.
  const {
    rows: friendRows, complete: friendsComplete, error: friendsError,
  } = await readFriendships<FriendRow>(
    () => admin.from("friends").select("user_id, friend_id").eq("status", "accepted"),
    me,
  );

  // A prefix of a friend list is not a shorter friend list, it is an unknown
  // one, and there is no honest board to draw from it. The page shows LoadFailed
  // with a retry, which is the right answer to "we couldn't read who's on this".
  if (friendsError || !friendsComplete) {
    console.error("[leaderboard] friend list read failed:", friendsError ?? "incomplete");
    return unavailable("friends");
  }

  const ids = boardIds(friendRows, me);

  // Paged, because PostgREST caps a select at 1000 rows and says nothing about
  // the rest. A board built on a truncated read doesn't look broken — it looks
  // like your friend has fewer packs than they do.
  //
  // Chunked for the other cap: `.in("user_id", ids)` names every id in the
  // request URL, and this is the one read in the app whose id list is exactly a
  // person's friend list. A UUID costs 39 characters percent-encoded, so a few
  // hundred friends is a request line the proxy refuses outright — a 414, on
  // the accounts that use the social features most.
  // And read as a count rather than as cards. This is the read that made
  // lib/pack-counts.ts worth having: the service role, over every friend's
  // every pack, fetching every question and answer in them so the tally could
  // call `.length`. `readCounted` asks for `packs.card_count` and falls back to
  // `flashcards` until db/pack-card-count.sql has been run, so this is the same
  // number either way — just not the same megabyte.
  const { rows, complete, error } = await readCounted((column) =>
    fetchAllIn<PackRow, string>(
      ids, (chunk) => admin.from("packs").select(`user_id, ${column}`).in("user_id", chunk), "id",
    ),
  );

  if (error || !complete) {
    console.error("[leaderboard] pack read failed:", error ?? "incomplete");
    return unavailable("packs");
  }

  return NextResponse.json({ standings: tally(ids, rows) });
}
