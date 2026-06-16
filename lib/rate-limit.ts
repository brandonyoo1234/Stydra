/**
 * Server-side fair-use + burst rate limiting for expensive API routes.
 *
 * Protects your Anthropic / ElevenLabs bill from abuse — including "unlimited"
 * Max users — without changing the product's unlimited marketing. Limits are
 * generous enough that real students never hit them.
 *
 * Usage (after requireAuth):
 *   const limited = await enforceRateLimit(req, user.id, "generate");
 *   if (limited) return limited;
 *
 * Requires the `api_usage` table (see the migration shared with this change).
 * All counting is done with the caller's JWT, and the table has no UPDATE/DELETE
 * policy, so usage rows can't be tampered with to reset a count.
 */
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

export type RouteName = "generate" | "podcast" | "solve" | "deepdive" | "quiz" | "chat" | "grade";

type Limit = { perMinute: number; perMonth: number };

// Per-route ceilings. perMonth is the hidden fair-use cap (applies to every
// plan, including Max). perMinute stops burst/script abuse.
// Numbers tuned conservatively for free-tier budgets — bump them up once
// revenue justifies paid Anthropic/ElevenLabs plans.
const LIMITS: Record<RouteName, Limit> = {
  generate: { perMinute: 4, perMonth: 50 }, // study packs (Haiku, core feature)
  podcast: { perMinute: 3, perMonth: 30 }, // now free browser voice — only Haiku script cost
  solve: { perMinute: 4, perMonth: 40 }, // photo solver (Opus — expensive)
  deepdive: { perMinute: 4, perMonth: 40 },
  quiz: { perMinute: 6, perMonth: 80 },
  chat: { perMinute: 10, perMonth: 300 }, // AI tutor (Haiku — cheap, chatty)
  grade: { perMinute: 30, perMonth: 2000 }, // recall-mode answer grading (Haiku, one call per card)
};

// Plan-based monthly pack quota. Counted from api_usage (generations), NOT
// from current pack count — so deleting packs can't reset it. Shared with the
// client for accurate UI. Max relies on the fair-use cap above.
export const PLAN_PACK_QUOTA: Record<string, number> = {
  free: 3,
  pro: 10,
  max: Infinity,
};

export async function enforceRateLimit(
  req: Request,
  userId: string,
  route: RouteName
): Promise<Response | null> {
  const limit = LIMITS[route];
  if (!limit) return null;

  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null; // auth already enforced upstream

  try {
    // Client authenticated as the caller so RLS scopes everything to their rows.
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
      }
    );

    const minuteAgo = new Date(Date.now() - 60_000).toISOString();
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);

    // Burst check
    const { count: recent } = await supabase
      .from("api_usage")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("route", route)
      .gte("created_at", minuteAgo);

    if ((recent ?? 0) >= limit.perMinute) {
      return NextResponse.json(
        { error: "You're going a bit fast — wait a few seconds and try again." },
        { status: 429 }
      );
    }

    // Monthly fair-use check
    const { count: month } = await supabase
      .from("api_usage")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("route", route)
      .gte("created_at", monthStart.toISOString());

    if ((month ?? 0) >= limit.perMonth) {
      return NextResponse.json(
        {
          error:
            "You've reached this month's fair-use limit for this feature. It resets on the 1st — reach out if you genuinely need more.",
        },
        { status: 429 }
      );
    }

    // Log the request so it counts toward future checks.
    await supabase.from("api_usage").insert({ user_id: userId, route });
  } catch {
    // Fail open — a limiter error must never block a paying user's request.
    return null;
  }

  return null;
}

/**
 * Enforce the plan-based monthly pack quota (free 3, pro 10, max unlimited),
 * counting generations from api_usage so deleting packs can't reset it.
 * Call this in the generate route BEFORE enforceRateLimit (which logs usage).
 */
export async function enforceGenerateQuota(
  req: Request,
  userId: string
): Promise<Response | null> {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;

  try {
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
      }
    );

    const { data: profile } = await supabase
      .from("profiles")
      .select("plan")
      .eq("user_id", userId)
      .single();
    const plan = profile?.plan ?? "free";
    const quota = PLAN_PACK_QUOTA[plan] ?? PLAN_PACK_QUOTA.free;
    if (!isFinite(quota)) return null; // max — fair-use cap handles it

    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);

    const { count } = await supabase
      .from("api_usage")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("route", "generate")
      .gte("created_at", monthStart.toISOString());

    if ((count ?? 0) >= quota) {
      return NextResponse.json(
        {
          error:
            plan === "free"
              ? "You've used all 3 free packs this month. Upgrade to Pro or Max for more — and don't worry, your existing packs are safe."
              : "You've reached your 10 packs for this month on Pro. Upgrade to Max for unlimited packs.",
        },
        { status: 403 }
      );
    }
  } catch {
    return null; // fail open
  }

  return null;
}
