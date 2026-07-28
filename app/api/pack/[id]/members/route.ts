import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { adminClient } from "@/lib/supabase-admin";
import {
  deleteMember,
  mayRemoveMember,
  readMembers,
  readPackOwner,
} from "@/lib/pack-members";

/**
 * Who is in a pack, and taking someone out of one.
 *
 * Both have to happen here rather than in the browser. db/invite-tokens.sql
 * leaves `pack_members` with select policies and nothing else, deliberately:
 * the invite page used to insert its own membership row, which meant the token
 * was decoration and anyone could join any pack by posting the id they wanted.
 * A delete policy written to let an owner tidy up would have to be `using
 * (auth.uid() = user_id or auth.uid() = (select user_id from packs ...))`, and
 * a policy that has to reach into another table to decide is a policy worth
 * reading twice; the same rule is one function here, with tests on it.
 *
 * The listing is owner-only. Accepting an invite to study someone's notes is
 * not consent to have your name shown to everyone else who accepted, and
 * leaving doesn't need the list — you already know who you are.
 *
 * See lib/pack-members.ts for the decisions; this file is the door they sit
 * behind.
 */

const BAD_ID = () =>
  NextResponse.json({ error: "Unknown pack", code: "bad_request" }, { status: 400 });

/** The pack id from the path, or null when it isn't one. */
function packIdFrom(raw: string): number | null {
  // Number() rather than parseInt(): parseInt("12abc") is 12, and a route that
  // quietly reinterprets its own path is a route that can be aimed.
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const packId = packIdFrom((await params).id);
  if (packId === null) return BAD_ID();

  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  const db = adminClient("pack-members");
  if (!db) {
    return NextResponse.json(
      { error: "Member list unavailable", code: "members_unavailable" },
      { status: 503 },
    );
  }

  const owner = await readPackOwner(db, packId);
  if (!owner.ok) {
    return NextResponse.json(
      { error: "Couldn't check that pack", code: "members_unavailable" },
      { status: 503 },
    );
  }
  // A pack that isn't there and a pack that isn't yours answer identically.
  // The difference is only interesting to someone walking pack ids.
  if (owner.ownerId !== user.id) {
    return NextResponse.json(
      { error: "Only the pack's owner can see who has joined", code: "not_pack_owner" },
      { status: 403 },
    );
  }

  const { ok, members } = await readMembers(db, packId);
  if (!ok) {
    return NextResponse.json(
      { error: "Couldn't load who is in this pack", code: "members_unavailable" },
      { status: 503 },
    );
  }

  return NextResponse.json({ members });
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const packId = packIdFrom((await params).id);
  if (packId === null) return BAD_ID();

  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = null;
  }
  const target = (body as { userId?: unknown } | null)?.userId;
  // 64 is well past a uuid and short enough that nothing interesting fits.
  if (typeof target !== "string" || !target || target.length > 64) return BAD_ID();

  const db = adminClient("pack-members");
  if (!db) {
    return NextResponse.json(
      { error: "Couldn't change who is in this pack", code: "member_remove_failed" },
      { status: 503 },
    );
  }

  const owner = await readPackOwner(db, packId);
  // A failed read is not permission to delete, and it is not a refusal either —
  // 503 says "ask again", which is the truth and is also what stops the page
  // telling someone they have left a pack they are still in.
  if (!owner.ok) {
    return NextResponse.json(
      { error: "Couldn't change who is in this pack", code: "member_remove_failed" },
      { status: 503 },
    );
  }
  if (!mayRemoveMember(owner.ownerId, user.id, target)) {
    return NextResponse.json(
      { error: "Only the pack's owner can remove someone", code: "not_pack_owner" },
      { status: 403 },
    );
  }

  const { ok, removed } = await deleteMember(db, packId, target);
  // Zero rows is a failure to the caller. Both callers are looking at a name,
  // or at a pack on their own dashboard, and both are about to be told it is
  // gone; a delete the database filtered to nothing must not produce that
  // sentence. It is not an error the student caused, so it logs.
  if (!ok || removed === 0) {
    console.error(
      `[pack-members] remove matched ${removed} rows on pack ${packId}`,
      ok ? "(no such membership)" : "(read failed)",
    );
    return NextResponse.json(
      { error: "Couldn't change who is in this pack", code: "member_remove_failed" },
      { status: ok ? 409 : 503 },
    );
  }

  return NextResponse.json({ removed });
}
