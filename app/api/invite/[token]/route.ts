import { NextResponse } from "next/server";
import { type SupabaseClient } from "@supabase/supabase-js";
import { adminClient } from "@/lib/supabase-admin";
import { displayText } from "@/lib/model-json";
import { storedCardCount } from "@/lib/pack-shape";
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
 * `flashcards` is the whole card array — every question and every answer in the
 * pack, as jsonb. GET has to have it, because the card count it prints is only
 * derivable by counting the cards until `packs` grows a column holding the
 * number. POST wants one fact off the pack: whether the person joining already
 * owns it. It was reading the array too, and throwing it away — on the Join
 * click, which is the one request in this route that a real invite always
 * makes, and the one whose pack is by definition somebody's full set of cards.
 */
const PACK_COLUMNS = {
  render: "title, flashcards, user_id",
  join: "user_id",
} as const;

/** What each column list actually hands back, so a narrower read can't be read wide. */
type EmbeddedPack = {
  render: { title?: unknown; flashcards?: unknown; user_id?: string };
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
  const { data, error } = await db
    .from("pack_invites")
    .select(`pack_id, expires_at, packs(${PACK_COLUMNS[need]})`)
    .eq("token", token)
    .single<{ pack_id: number; expires_at: unknown; packs: unknown }>();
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
    // The count, not the cards.
    cardCount: storedCardCount(invite.pack.flashcards),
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
  if (error && error.code !== "23505") {
    console.error(`[invite] join failed for pack ${invite.packId}: ${error.message}`);
    return NextResponse.json({ error: "join_failed" }, { status: 500 });
  }

  return NextResponse.json({ packId: invite.packId });
}
