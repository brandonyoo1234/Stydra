import { NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { displayText } from "@/lib/model-json";
import { storedCardCount } from "@/lib/pack-shape";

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
function adminClient(): SupabaseClient | null {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!serviceKey || !url) {
    // Invites go dark without a word otherwise — and this failure looks
    // exactly like a bad token from the outside.
    console.error(
      "[invite] no service credentials — invites disabled:",
      !url ? "NEXT_PUBLIC_SUPABASE_URL" : "SUPABASE_SERVICE_ROLE_KEY",
      "is not set",
    );
    return null;
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const notFound = () => NextResponse.json({ error: "not_found" }, { status: 404 });
const expired = () => NextResponse.json({ error: "expired" }, { status: 410 });

/** Who is asking, from the bearer token, or null for a signed-out visitor. */
async function readViewer(req: Request, db: SupabaseClient): Promise<string | null> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data } = await db.auth.getUser(token);
  return data?.user?.id ?? null;
}

type EmbeddedPack = { title?: unknown; flashcards?: unknown; user_id?: string };

/**
 * The invite and the pack it points at, or a response saying why not.
 *
 * Both verbs need exactly this, and both have to answer a stale token the same
 * way — a link that 404s on load must not 200 on the join.
 */
async function loadInvite(db: SupabaseClient, token: string) {
  if (!token || token.length > 64) return { failure: notFound() } as const;

  const { data, error } = await db
    .from("pack_invites")
    .select("pack_id, expires_at, packs(title, flashcards, user_id)")
    .eq("token", token)
    .single();
  if (error || !data) return { failure: notFound() } as const;

  // PostgREST returns an embedded row as an object or a one-element array
  // depending on how it reads the relationship.
  const pack = (Array.isArray(data.packs) ? data.packs[0] : data.packs) as
    | EmbeddedPack
    | null
    | undefined;
  // The invite outlived the pack it points at. From the visitor's side that is
  // a dead link, not an error.
  if (!pack) return { failure: notFound() } as const;

  if (new Date(data.expires_at) < new Date()) return { failure: expired() } as const;

  return { failure: null, packId: data.pack_id as number, pack } as const;
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const db = adminClient();
  if (!db) return NextResponse.json({ error: "not_configured" }, { status: 500 });

  const invite = await loadInvite(db, token);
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
  const db = adminClient();
  if (!db) return NextResponse.json({ error: "not_configured" }, { status: 500 });

  // Re-read rather than trusting anything the GET told the browser. An invite
  // page left open past its expiry still had a working Join button, and
  // someone who went off to sign in and came back had been away for exactly as
  // long as that takes.
  const invite = await loadInvite(db, token);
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
