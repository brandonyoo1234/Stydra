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

export type RouteName =
  | "generate"
  | "podcast"
  | "solve"
  | "deepdive"
  | "quiz"
  | "quiz-explain"
  | "study-plan"
  | "chat"
  | "grade"
  | "extract"
  | "youtube";

type Limit = { perMinute: number; perMonth: number };

// Per-route ceilings. perMonth is the hidden fair-use cap (applies to every
// plan, including Max). perMinute stops burst/script abuse.
// Numbers tuned conservatively for free-tier budgets — bump them up once
// revenue justifies paid Anthropic/ElevenLabs plans.
const LIMITS: Record<RouteName, Limit> = {
  generate: { perMinute: 4, perMonth: 50 }, // study packs (Haiku, core feature)
  podcast: { perMinute: 3, perMonth: 30 }, // now free browser voice — only Haiku script cost
  solve: { perMinute: 4, perMonth: 40 }, // photo solver (Haiku vision)
  // Vision extraction: photos of notes and scanned PDFs. Only charged when the
  // cheap text-layer path fails, but a 40-page scan is many image tokens, so
  // this cap is tighter than generate's.
  extract: { perMinute: 3, perMonth: 30 },
  deepdive: { perMinute: 4, perMonth: 40 },
  quiz: { perMinute: 6, perMonth: 80 },
  // One Haiku call per wrong quiz answer. Generous because getting things wrong
  // is the point of the feature — but not unbounded, which is what it was.
  "quiz-explain": { perMinute: 15, perMonth: 600 },
  // One call per pack per exam. Nobody legitimately plans 60 exams a month.
  "study-plan": { perMinute: 3, perMonth: 60 },
  chat: { perMinute: 10, perMonth: 300 }, // AI tutor (Haiku — cheap, chatty)
  grade: { perMinute: 30, perMonth: 2000 }, // recall-mode answer grading (Haiku, one call per card)
  // Transcript fetches. Costs no Anthropic tokens but burns the Supadata quota,
  // which is a third-party plan with its own hard ceiling — running it dry
  // breaks YouTube import for everyone, not just the user who did it.
  youtube: { perMinute: 4, perMonth: 60 },
};

// Plan-based monthly pack quota. Counted from api_usage (generations), NOT
// from current pack count — so deleting packs can't reset it. Shared with the
// client for accurate UI. Pro and Max rely on the fair-use caps above.
export const PLAN_PACK_QUOTA: Record<string, number> = {
  free: 3,
  pro: Infinity,
  max: Infinity,
};

// Photo problem-solver is a vision call — by far the most expensive thing a
// free user can do, and the one with the least retention value (they solve one
// problem and leave). Cap it per plan so it stops subsidising non-converters
// and becomes an actual reason to upgrade.
export const PLAN_SOLVE_QUOTA: Record<string, number> = {
  free: 5,
  pro: 40,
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
        {
          error: "You're going a bit fast — wait a few seconds and try again.",
          code: "rate_burst",
        },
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
          code: "rate_month",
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
 * Shared plan-quota check: counts this month's calls to `route` from api_usage
 * (not from current rows the user owns, so deleting content can't reset it) and
 * refuses once the caller's plan quota is spent.
 * Call this BEFORE enforceRateLimit, which logs the usage row.
 */
async function enforcePlanQuota(
  req: Request,
  userId: string,
  route: RouteName,
  quotas: Record<string, number>,
  describe: (plan: string, quota: number) => { error: string; code: string }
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
    const quota = quotas[plan] ?? quotas.free;
    if (!isFinite(quota)) return null; // unlimited — fair-use cap handles it

    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);

    const { count } = await supabase
      .from("api_usage")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("route", route)
      .gte("created_at", monthStart.toISOString());

    if ((count ?? 0) >= quota) {
      // `code` is what clients branch on and translate; `error` is the English
      // fallback for a caller that isn't our UI. Never match on `error`'s text.
      // `vars` carries the numbers the sentence needs, so the translated string
      // can say "all 5 free solves" without the client hardcoding 5.
      const { error, code } = describe(plan, quota);
      return NextResponse.json({ error, code, vars: { quota } }, { status: 403 });
    }
  } catch {
    return null; // fail open — never block a paying user on a limiter error
  }

  return null;
}

/**
 * Monthly study-pack quota: free 3, Pro and Max unlimited (fair-use capped).
 *
 * Only the free plan has a finite pack quota, and enforcePlanQuota returns early
 * on an infinite one — so this branch is reachable on the free plan alone, and
 * there is no paid-plan code to emit.
 */
export async function enforceGenerateQuota(
  req: Request,
  userId: string
): Promise<Response | null> {
  return enforcePlanQuota(req, userId, "generate", PLAN_PACK_QUOTA, (_plan, quota) => ({
    error: `You've used all ${quota} free packs this month. Upgrade to Pro for unlimited packs — and don't worry, your existing packs are safe.`,
    code: "quota_packs_free",
  }));
}

/**
 * Monthly photo-solve quota: free 5, Pro 40, Max unlimited (fair-use capped).
 */
export async function enforceSolveQuota(
  req: Request,
  userId: string
): Promise<Response | null> {
  return enforcePlanQuota(req, userId, "solve", PLAN_SOLVE_QUOTA, (plan, quota) =>
    plan === "free"
      ? {
          error: `You've used all ${quota} free problem solves this month. Upgrade to Pro for 40 a month — your packs and progress stay exactly as they are.`,
          code: "quota_solve_free",
        }
      : {
          error: `You've reached this month's ${quota} problem solves on Pro. Upgrade to Max for unlimited.`,
          code: "quota_solve_plan",
        }
  );
}
