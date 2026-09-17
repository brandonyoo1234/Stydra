import type { SupabaseClient } from "@supabase/supabase-js";
import { readProfiles } from "@/lib/profile";
import { fetchAllRows } from "@/lib/paged";

/**
 * Who is in a pack, and how anyone gets back out of one.
 *
 * Joining a pack was permanent. The invite panel counted the people who had
 * accepted — "3 joined" — and that was the whole of it: no owner could see who
 * the three were, no owner could remove one, and no student who had accepted an
 * invite could leave. Cancelling the link (lib/pack-invite.ts) stops the next
 * person and does nothing about the ones already in; unsharing a pack
 * (lib/share-link.ts) closes the other door and not this one. So the one kind of
 * access a student granted to a named individual was the one they could never
 * take back.
 *
 * It has to be undone on the server. db/invite-tokens.sql leaves `pack_members`
 * with select policies only — the browser cannot write that table at all, by
 * design, because it used to be able to insert itself into any pack it liked.
 * app/api/pack/[id]/members/route.ts is the way in, and these are the decisions
 * it makes.
 */

export type PackMember = {
  userId: string;
  /** Null when the member has no profile row, or none with a name on it. */
  username: string | null;
  /** ISO timestamp, or null when the row didn't carry one. */
  joinedAt: string | null;
};

/**
 * May `callerId` take `targetId` out of a pack owned by `ownerId`?
 *
 * Two people can, for two different reasons, and it is worth keeping them
 * separate in one's head: the owner, because it is their material; and the
 * member themselves, because nobody should need someone else's cooperation to
 * stop being in a study group. Everyone else is a stranger holding a pack id.
 *
 * A null `ownerId` means the pack could not be read — it is gone, or the read
 * failed. Neither is a licence to delete rows, and a membership in a pack that
 * no longer exists is invisible from every screen anyway.
 */
export function mayRemoveMember(
  ownerId: string | null,
  callerId: string,
  targetId: string,
): boolean {
  if (!ownerId || !callerId || !targetId) return false;
  return callerId === targetId || callerId === ownerId;
}

type MemberRow = { user_id?: unknown; created_at?: unknown };

/**
 * Membership rows and profile rows, joined into something a list can render.
 *
 * A member with no profile row still appears, with a null username. The
 * alternative — dropping them — hides a person who is in the pack from the one
 * screen that could remove them, which is the failure this whole file exists to
 * fix, reintroduced by a missing row.
 *
 * Duplicates collapse. `pack_members` does carry a unique key on
 * (pack_id, user_id) — `pack_members_pack_id_user_id_key`, created outside this
 * repo, which is why nothing in db/ declares it — but a key on one database is
 * not something a list renderer can count on, and two rows for one person would
 * draw two identical entries with two Remove buttons, of which the second
 * appears to do nothing.
 *
 * Oldest first, so the order is stable as people join. Rows with no usable
 * timestamp sort last rather than first: an unknown date is not the beginning
 * of time.
 */
export function toMemberList(
  rows: readonly MemberRow[],
  profiles: ReadonlyMap<string, { username?: unknown }>,
): PackMember[] {
  const byId = new Map<string, PackMember>();
  for (const row of rows) {
    if (typeof row.user_id !== "string" || !row.user_id) continue;
    if (byId.has(row.user_id)) continue;
    const name = profiles.get(row.user_id)?.username;
    byId.set(row.user_id, {
      userId: row.user_id,
      username: typeof name === "string" && name ? name : null,
      joinedAt: typeof row.created_at === "string" && row.created_at ? row.created_at : null,
    });
  }

  return [...byId.values()].sort((a, b) => {
    if (a.joinedAt === b.joinedAt) return 0;
    if (a.joinedAt === null) return 1;
    if (b.joinedAt === null) return -1;
    return a.joinedAt < b.joinedAt ? -1 : 1;
  });
}

/**
 * The same shape, read back out of an API response.
 *
 * The page renders a Remove button per entry, and that button sends the
 * `userId` straight back to the server. Taking the field on trust means a
 * response that isn't ours decides what the next request asks to delete, so
 * every entry is checked here rather than cast.
 */
export function parseMembers(body: unknown): PackMember[] {
  const list = (body as { members?: unknown } | null)?.members;
  if (!Array.isArray(list)) return [];

  const out: PackMember[] = [];
  for (const item of list) {
    if (item === null || typeof item !== "object") continue;
    const { userId, username, joinedAt } = item as Record<string, unknown>;
    if (typeof userId !== "string" || !userId) continue;
    out.push({
      userId,
      username: typeof username === "string" && username ? username : null,
      joinedAt: typeof joinedAt === "string" && joinedAt ? joinedAt : null,
    });
  }
  return out;
}

/**
 * What the invite panel is entitled to say about who has joined.
 *
 * The panel used to hold one piece of state, a `PackMember[]` starting empty,
 * and read "empty" as "nobody has joined" — so a request that never landed drew
 * the pitch for a pack with no members in it ("Share this pack with friends or
 * classmates") and took the whole list of names away with it. On a first load
 * those two situations are indistinguishable to the owner, and the second one
 * is the only screen in the app that can withdraw a named person's access. A
 * bad minute of network turned "three classmates can read your notes" into
 * "nobody is here", and the way back out disappeared exactly when someone was
 * trying to use it.
 *
 * So the absence of a list is its own answer, separate from a list that is
 * empty:
 *
 * - `loading` — nothing has arrived. Claim nothing.
 * - `stale` — a request didn't land. `members` is whatever last arrived, which
 *   is often none; the panel says so and offers the request again rather than
 *   redrawing as an empty pack.
 * - `list` — the server's current answer, empty or not.
 *
 * A failed refresh keeps the names it already had. They may be a minute out of
 * date, and a minute out of date is worth far more here than a blank panel: the
 * owner came to this screen to remove somebody, and Remove is checked against
 * the server anyway (see `deleteMember`, which counts the rows it deleted).
 */
export type MembersPanel =
  | { state: "loading" }
  | { state: "stale"; members: PackMember[] }
  | { state: "list"; members: PackMember[] };

export function membersPanel(members: PackMember[] | null, failed: boolean): MembersPanel {
  if (failed) return { state: "stale", members: members ?? [] };
  return members === null ? { state: "loading" } : { state: "list", members };
}

/**
 * What the button that opens that panel is entitled to say.
 *
 * The panel learned the three states; the control that opens it did not. It
 * read a single number — `roster.state === "loading" ? 0 : roster.members.length`
 * — and drew "👥 3" above zero and "👥 Invite" at it, with `Invite
 * collaborators` for its accessible name. Both of the zeros are that label, and
 * only one of them means nobody is here: `membersPanel(null, true)` is a read
 * that never landed, and it fills its `members` in as `[]` on purpose, so the
 * panel can say "couldn't check" while still drawing whatever names it last had.
 * Collapsed to `.length`, that deliberate `[]` came back out as a fact.
 *
 * So the owner of a pack three classmates had joined opened it during a bad
 * minute and read, on the toolbar, that nobody had — the same sentence the panel
 * below was fixed to stop saying, restored one element up, and this time it is
 * the one thing on the screen that is visible without opening anything. Two
 * claims, one screen: the toolbar says the pack is empty and the panel it opens
 * says the roster couldn't be read, and the student has to press the first to
 * find out it was wrong.
 *
 * The badge is therefore taken from the list itself rather than from the panel's
 * filled-in copy, and has a third answer:
 *
 * - `unknown` — no read has landed. There is no number and no "nobody" either;
 *   the screen writes the dash it writes for every other unknown count, and says
 *   `pack.membersUnavailable` to anyone listening rather than looking.
 * - `none` — a read landed and the pack is empty. This is the invitation.
 * - `count` — a read landed and these are how many. A stale list still counts:
 *   it arrived, and a minute-old three is a far better answer than a zero.
 *
 * Deliberately not given `failed`. Whether the *last* request landed changes
 * what the panel offers — that is what the Retry is for — but it cannot change
 * how many people the screen has been told are in the pack, and a badge that
 * went blank on every failed refresh would be throwing away an answer it has.
 */
export type MembersBadge =
  | { kind: "unknown" }
  | { kind: "none" }
  | { kind: "count"; count: number };

export function membersBadge(members: PackMember[] | null): MembersBadge {
  // No `?? []`, no `?.length`: the null is the answer here, not a nuisance on
  // the way to a number. Every spelling that smooths it away is the defect.
  if (members === null) return { kind: "unknown" };
  return members.length > 0 ? { kind: "count", count: members.length } : { kind: "none" };
}

/**
 * Who owns this pack.
 *
 * @returns `ok` false when the read itself failed, which the route answers with
 *   a 503 rather than a 404 — "we couldn't check" and "there is no such pack"
 *   are different sentences, and only one of them means stop asking.
 *
 * Not `.single()`: PostgREST answers that with an error for "more than one row"
 * exactly as it does for "no rows", and this app has been bitten by that on
 * four other tables. There is a primary key here so a second row is impossible,
 * but the habit costs nothing and the failure mode is a route that 404s a pack
 * that exists.
 */
export async function readPackOwner(
  db: SupabaseClient,
  packId: number,
): Promise<{ ok: boolean; ownerId: string | null }> {
  try {
    const { data, error } = await db.from("packs").select("user_id").eq("id", packId).limit(1);
    if (error) return { ok: false, ownerId: null };
    const owner = (data?.[0] as { user_id?: unknown } | undefined)?.user_id;
    return { ok: true, ownerId: typeof owner === "string" ? owner : null };
  } catch {
    return { ok: false, ownerId: null };
  }
}

/**
 * Everyone in a pack, with the names to show for them.
 *
 * Two reads rather than an embedded `profiles(...)`: the service role is
 * reading here, so an embed would work, but `readProfiles` is the one place in
 * this codebase that knows what to do about duplicate profile rows, and picking
 * a name with whichever row PostgREST returned first is how the leaderboard
 * used to show the wrong plan.
 *
 * A failed profile read is not a failed member read. The list still renders,
 * with unnamed members — being unable to put a name to someone is a worse
 * screen than nothing at all, but it is a much better one than an owner who
 * cannot see that anybody is in their pack.
 */
export async function readMembers(
  db: SupabaseClient,
  packId: number,
): Promise<{ ok: boolean; members: PackMember[] }> {
  try {
    // Paged: a shared pack's roster is a list that only grows, and PostgREST
    // stops a select at 1000 rows without saying so. A truncated roster is the
    // one failure this function exists to avoid — an owner looking at a panel
    // of members and unable to find the one they came to remove — so a read
    // that didn't finish is answered the same way a failed one is.
    const { rows: data, complete, error } = await fetchAllRows<MemberRow>(
      () => db.from("pack_members").select("user_id, created_at").eq("pack_id", packId),
      "id",
    );
    if (error || !complete) return { ok: false, members: [] };

    const rows = data;
    const ids = rows.map((r) => r.user_id).filter((v): v is string => typeof v === "string");
    // `profiles`, not the view the browser reads other students through, and
    // on purpose: `plan` is the first thing a member's duplicate rows are
    // ranked by, and the view leaves it out because who pays is not other
    // students' business. This is the service role, behind a route that has
    // already checked the caller owns the pack, and `toMemberList` hands back
    // a name and never the plan it was ranked by.
    const { rows: profiles, error: profilesError } = await readProfiles<{ user_id: string; username?: unknown }>(
      db, ids, "user_id, username, plan", { relation: "profiles" },
    );
    // A missing profile row and a failed profiles read are not the same thing,
    // and only the first is one `toMemberList` can render honestly. Its null
    // username draws "no username set" beside a Remove button — fine for one
    // person who never picked a name, and a whole panel of interchangeable
    // strangers when the read dropped. The route answers `ok: false` with a
    // 503 the owner can retry, which is the true answer: we know who is in the
    // pack and can't say who they are.
    if (profilesError) return { ok: false, members: [] };
    return { ok: true, members: toMemberList(rows, profiles) };
  } catch {
    return { ok: false, members: [] };
  }
}

/**
 * Take one person out of one pack.
 *
 * @returns `removed` is how many rows stopped existing, and it is the answer
 *   the caller has to look at. PostgREST reports a DELETE that matched nothing
 *   as a success, so "they're out" and "they are exactly as in as they were"
 *   arrive identically unless the rows are counted. Telling an owner someone is
 *   gone while they still hold the pack is the one mistake here they would
 *   never think to check.
 *
 * Filtered on both columns for the same reason lib/pack-invite.ts is: `user_id`
 * alone would remove that person from every pack they have ever joined.
 */
export async function deleteMember(
  db: SupabaseClient,
  packId: number,
  userId: string,
): Promise<{ ok: boolean; removed: number }> {
  try {
    const { data, error } = await db
      .from("pack_members")
      .delete()
      .eq("pack_id", packId)
      .eq("user_id", userId)
      .select("id");
    if (error) return { ok: false, removed: 0 };
    return { ok: true, removed: data?.length ?? 0 };
  } catch {
    return { ok: false, removed: 0 };
  }
}
