import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { adminClient } from "@/lib/supabase-admin";
import { deletePack } from "@/lib/pack-delete";

/**
 * Deleting a pack.
 *
 * On the server for the same reason app/api/pack/[id]/members/route.ts is:
 * `pack_members` and `pack_invites` are select-only to the browser under
 * db/invite-tokens.sql, so a pack cannot be fully removed by the client that
 * owns it. Doing half of it from the browser and half from here would be worse
 * than doing all of it in one place.
 *
 * See lib/pack-delete.ts for what gets deleted and in what order.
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

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const packId = packIdFrom((await params).id);
  if (packId === null) return BAD_ID();

  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  const db = adminClient("pack-delete");
  if (!db) {
    return NextResponse.json(
      { error: "Couldn't delete that pack", code: "pack_delete_failed" },
      { status: 503 },
    );
  }

  const result = await deletePack(db, packId, user.id);
  if (!result.ok) {
    // A pack that isn't there and a pack that isn't yours answer identically:
    // the difference is only interesting to someone walking pack ids.
    if (result.reason === "not_owner") {
      return NextResponse.json(
        { error: "Only the pack's owner can delete it", code: "not_pack_owner" },
        { status: 403 },
      );
    }
    console.error(`[pack-delete] pack ${packId} not deleted: ${result.reason}`);
    return NextResponse.json(
      { error: "Couldn't delete that pack", code: "pack_delete_failed" },
      { status: 503 },
    );
  }

  // The pack is gone either way; these are rows nothing reads, and the only
  // record that they were left behind is this line.
  if (result.orphans.length > 0) {
    console.error(`[pack-delete] pack ${packId} left rows in ${result.orphans.join(", ")}`);
  }

  return NextResponse.json({ removed: result.removed });
}
