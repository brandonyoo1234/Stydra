import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSharedPack } from "@/lib/shared-pack";

/**
 * Shared-pack access, gated by sign-in.
 *
 * Packs are protected by RLS (owner-only), so the share page can't read them
 * with the visitor's credentials. The read lives in lib/shared-pack.ts, shared
 * with the page metadata and the OG image so one link can't have three
 * different answers. This route decides what the visitor gets:
 *   - any signed-in user (valid bearer token) → the full pack
 *   - anonymous visitor → 401 with a teaser (title + card count) so the page
 *     can render a "sign in to view" gate
 *   - unknown share_id → 404
 *   - a lookup we couldn't complete → 503, which is not the same as 404 and
 *     the page renders as "couldn't load, retry" rather than "no such pack"
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ share_id: string }> }
) {
  const { share_id } = await params;
  const result = await readSharedPack("share-api", share_id);

  if (result.status === "unavailable") {
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
  if (result.status === "missing") {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  const { id, title, cardCount, flashcards } = result.pack;

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (token) {
    // Verifying a token is an auth-server call, not a table read, so it needs
    // no privilege beyond the publishable key.
    const auth = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } }
    );
    const { data: userData } = await auth.auth.getUser(token);
    if (userData?.user) {
      return NextResponse.json({ pack: { id, title, flashcards } });
    }
  }

  return NextResponse.json({ requiresAuth: true, title, cardCount }, { status: 401 });
}
