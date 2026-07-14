import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

/**
 * Shared-pack access, gated by sign-in.
 *
 * Packs are protected by RLS (owner-only), so the share page can't read them
 * with the visitor's credentials. This route reads with the service role and
 * decides what the visitor gets:
 *   - any signed-in user (valid bearer token) → the full pack
 *   - anonymous visitor → 401 with a teaser (title + card count) so the page
 *     can render a "sign in to view" gate
 *   - unknown share_id → 404
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ share_id: string }> }
) {
  const { share_id } = await params;
  if (!share_id || share_id.length > 64) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) {
    return NextResponse.json({ error: "not_configured" }, { status: 500 });
  }
  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    serviceKey,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );

  const { data: pack, error } = await admin
    .from("packs")
    .select("id, title, flashcards")
    .eq("share_id", share_id)
    .single();

  if (error || !pack) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (token) {
    const { data: userData } = await admin.auth.getUser(token);
    if (userData?.user) {
      return NextResponse.json({ pack });
    }
  }

  return NextResponse.json(
    {
      requiresAuth: true,
      title: pack.title,
      cardCount: Array.isArray(pack.flashcards) ? pack.flashcards.length : 0,
    },
    { status: 401 }
  );
}
