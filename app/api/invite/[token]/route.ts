import { NextResponse } from "next/server";
import { type SupabaseClient } from "@supabase/supabase-js";
import { adminClient } from "@/lib/supabase-admin";
import { displayText } from "@/lib/model-json";
import { cardCount, readCounted, type CountColumn, type CountedPack } from "@/lib/pack-counts";
import { inviteIsOwners } from "@/lib/pack-invite";
import { deadlinePassed } from "@/lib/dates";

/**
 * An invite link, read and redeemed on the server.
 *
 * The page did both from the browser with the visitor's own credentials, and
 * neither worked the way it looked like it did:
 *
 *  - `packs` is owner-and-member-only under RLS, so the embedded
 *    `packs(title, flashcards, user_id)` came back as null for exactly the
 *    person an invite exists for. Verified against the live project with the
 *    publishable key: the invite row reads fine, `packs` is null. Every
 *    invitee got a crash on `pack.title`, so the collaboration loop has never
 *    worked from the outside.
 *  - `pack_invites` itself was readable by anyone holding that key, which
 *    ships inside the client bundle. Every token in the project could be
 *    listed and redeemed by a stranger who had never been sent a link.
 *
 * So the token is only ever handled here. GET answers with what the page
 * renders — a title and a card count — and never the cards themselves: an
 * invite is a door, not a copy of what's behind it. POST decides membership
 * itself instead of trusting the browser to have held a valid token at all.
 *
 * db/invite-tokens.sql closes the read on the table; this route is what makes
 * closing it possible.
 */

/** The service-role client, or null when the deployment has no key for it. */

const notFound = () => NextResponse.json({ error: "not_found" }, { status: 404 });
const expired = () => NextResponse.json({ error: "expired" }, { status: 410 });

/** Who is asking, from the bearer token, or null for a signed-out visitor. */
async function readViewer(req: Request, db: SupabaseClient): Promise<string | null> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data } = await db.auth.getUser(token);
  return data?.user?.id ?? null;
}

/**
 * The pack columns each verb needs, and nothing past them.
 *
 * Neither verb renders a card, and until now both read every one of them. POST
 * wants a single fact — whether the person joining already owns the pack — and
 * was fetching the array to throw it away, on the Join click, whose pack is by
 * definition somebody's full set of cards. GET prints a count, and arrived at
 * it by fetching the array and calling `.length`: on the service role, for a
 * stranger holding a link, because a jsonb array has no length PostgREST can be
 * asked for. The docblock above says an invite is a door and not a copy of
 * what's behind it. That was true of what went back and not of what came in.
 *
 * `packs.card_count` is that length as a column — see lib/pack-counts.ts, which
 * asks for it and falls back to the array until db/pack-card-count.sql has been
 * run, so this is the same number on both sides of that migration. The count is
 * a parameter rather than a name here because the fallback has to be able to
 * change it: the render list is the same list either way apart from that word.
 */
const PACK_COLUMNS: Record<"render" | "join", (column: CountColumn) => string> = {
  render: (column) => `title, ${column}, user_id`,
  join: () => "user_id",
};

/** What each column list actually hands back, so a narrower read can't be read wide. */
type EmbeddedPack = {
  render: { title?: unknown; user_id?: string } & CountedPack;
  join: { user_id?: string };
};

/**
 * The invite and the pack it points at, or a response saying why not.
 *
 * Both verbs need exactly this, and both have to answer a stale token the same
 * way — a link that 404s on load must not 200 on the join.
 */
async function loadInvite<K extends keyof typeof PACK_COLUMNS>(
  db: SupabaseClient,
  token: string,
  need: K,
): Promise<
  | { failure: NextResponse; packId?: undefined; pack?: undefined }
  | { failure: null; packId: number; pack: EmbeddedPack[K] }
> {
  if (!token || token.length > 64) return { failure: notFound() };

  // The row shape is stated rather than inferred. supabase-js parses the column
  // string at the type level, and it can only do that for a literal — a list
  // chosen at the call site leaves it with an unresolved conditional, and every
  // field on `data` goes away. The embedded pack is `unknown` either way: what
  // comes back depends on which list was asked for, which is what `EmbeddedPack`
  // below is for.
  //
  // Through `readCounted`, which is what makes the count column safe to name
  // before the migration that adds it: a column PostgREST hasn't got answers
  // 42703, and without this that error would arrive here as `!data` and turn
  // every invite link in the project into a dead one. Verified against the live
  // project — the embedded form reports it too, as `packs_1.card_count does not
  // exist`. The join path ignores the column it is handed, so it is one query
  // either way and there is no branch to keep in step.
  const { data, error } = await readCounted((column) => db
    .from("pack_invites")
    .select(`pack_id, expires_at, created_by, packs(${PACK_COLUMNS[need](column)})`)
    .eq("token", token)
    .single<{ pack_id: number; expires_at: unknown; created_by: unknown; packs: unknown }>());
  if (error || !data) return { failure: notFound() };

  // PostgREST returns an embedded row as an object or a one-element array
  // depending on how it reads the relationship.
  const pack = (Array.isArray(data.packs) ? data.packs[0] : data.packs) as
    | EmbeddedPack[K]
    | null
    | undefined;
  // The invite outlived the pack it points at. From the visitor's side that is
  // a dead link, not an error.
  if (!pack) return { failure: notFound() };

  // Whoever opened this door has to have been standing inside it.
  //
  // db/invite-tokens.sql took the join away from the browser because "anyone
  // could join any pack by posting a row with the id they wanted". It left the
  // same shape one table over: the insert policy on `pack_invites` is
  // `with check (created_by = auth.uid())`, which constrains who is named as
  // the creator and says nothing at all about which pack. The publishable key
  // ships in the client bundle, and pack ids are small positive integers.
  //
  // So a signed-in student could post an invite for a pack id they picked,
  // read their own token back through the creator-reads policy, and walk it
  // through this route — which asked only that the invite existed, hadn't
  // expired, and wasn't their own pack. Membership is what `packs` grants read
  // on, so that is every card, the study guide and the quiz, in a stranger's
  // pack. The owner couldn't even take it back: `revokeInvites` filters on
  // `created_by`, so their Cancel button doesn't match somebody else's row.
  //
  // The panel that makes invites is behind `isOwner`, so a real invite always
  // has these two equal. Answered as a dead link rather than a refusal: it is
  // one to the only person who could ever see it legitimately, and a forgery
  // learns nothing about whether the pack exists.
  if (!inviteIsOwners(data.created_by, pack.user_id)) {
    console.error(`[invite] token for pack ${data.pack_id} was not created by its owner`);
    return { failure: notFound() };
  }

  // An expiry this code can't read is an expiry, not a licence — see
  // deadlinePassed. The comparison here used to be the plain one, which turns
  // an unreadable timestamp into a token that works forever.
  if (deadlinePassed(data.expires_at)) return { failure: expired() };

  return { failure: null, packId: data.pack_id, pack };
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const db = adminClient("invite");
  if (!db) return NextResponse.json({ error: "not_configured" }, { status: 500 });

  const invite = await loadInvite(db, token, "render");
  if (invite.failure) return invite.failure;

  const viewer = await readViewer(req, db);
  const isOwner = viewer !== null && invite.pack.user_id === viewer;

  // A list read, not .single(): PostgREST answers .single() with an error for
  // "no rows" AND for "more than one row", so a duplicated membership read as
  // "not a member" and put the Join button back in front of someone already in.
  let alreadyMember = false;
  if (viewer && !isOwner) {
    const { data: existing } = await db
      .from("pack_members")
      .select("id")
      .eq("pack_id", invite.packId)
      .eq("user_id", viewer);
    alreadyMember = (existing?.length ?? 0) > 0;
  }

  return NextResponse.json({
    packId: invite.packId,
    title: displayText(invite.pack.title) ?? "",
    // The count, not the cards — and now the count without them.
    cardCount: cardCount(invite.pack),
    isOwner,
    alreadyMember,
  });
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const db = adminClient("invite");
  if (!db) return NextResponse.json({ error: "not_configured" }, { status: 500 });

  // Re-read rather than trusting anything the GET told the browser. An invite
  // page left open past its expiry still had a working Join button, and
  // someone who went off to sign in and came back had been away for exactly as
  // long as that takes.
  const invite = await loadInvite(db, token, "join");
  if (invite.failure) return invite.failure;

  const viewer = await readViewer(req, db);
  if (!viewer) {
    return NextResponse.json({ error: "auth_required" }, { status: 401 });
  }

  // Joining your own pack is a no-op, not a failure.
  if (invite.pack.user_id === viewer) {
    return NextResponse.json({ packId: invite.packId });
  }

  const { error } = await db
    .from("pack_members")
    .insert({ pack_id: invite.packId, user_id: viewer, invited_by: null });

  // 23505 is the unique violation — they're already a member, which is a
  // success from here. Matching the word "duplicate" in the message meant
  // relying on wording Postgres is free to change, and every other kind of
  // failure that happened to mention it was swallowed as success.
  //
  // What raises it is pack_members_pack_id_user_id_key — `unique (pack_id,
  // user_id)`, put on the table when it was created and never written down
  // anywhere in this repo, which is why db/pack-members-unique.sql now records
  // it. Dropping that constraint doesn't break this line, it makes it dead:
  // the second join succeeds, a duplicate row lands, and the only sign is the
  // four read sites that de-duplicate by hand covering for it.
  if (error && error.code !== "23505") {
    console.error(`[invite] join failed for pack ${invite.packId}: ${error.message}`);
    return NextResponse.json({ error: "join_failed" }, { status: 500 });
  }

  return NextResponse.json({ packId: invite.packId });
}
