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
 * Requires the `api_usage` table. All counting is done with the caller's JWT,
 * and the table has no UPDATE/DELETE policy, so usage rows can't be tampered
 * with to reset a count.
 *
 * db/api-usage-index.sql is the index those counts stand on. Until it is run
 * every one of them is a sequential scan of a table that only ever grows, and
 * the way this file fails means that gets expensive quietly — see meterRequest.
 */
import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adminClient } from "@/lib/supabase-admin";
import { serverFetch } from "@/lib/supabase-deadline";
import { NextResponse } from "next/server";
import { fetchAllRows } from "@/lib/paged";
import {
  planRank,
  quotaFor,
  PLANS,
  FAIR_USE_HEADROOM,
  PLAN_CHAT_QUOTA,
  PLAN_PACK_QUOTA,
  PLAN_PODCAST_QUOTA,
  PLAN_SOLVE_QUOTA,
  type Plan,
} from "@/lib/plan";
import { countThisMonth, monthStartIso, neverGenerated } from "@/lib/usage-month";
import { countedRows, unreadableCount, type ReadFailure } from "@/lib/supabase-errors";
import {
  aiPaused,
  aiPausedResponse,
  dayBudgetRefusal,
  noteDayBudget,
  overDayBudget,
  spendsOnAi,
  type DayRows,
} from "@/lib/ai-budget";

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
  | "doc"
  | "youtube"
  | "handoff";

/**
 * The route value a spent attempt is moved to when the work it paid for never
 * reached the student.
 *
 * One `api_usage` row is three meters at once: the plan's monthly quota
 * (`countThisMonth` in lib/usage-month.ts, which is also the number on the
 * student's screen), the per-minute burst cap, and the monthly fair-use
 * ceiling. `refundRateLimit` deletes the row, which hands back all three — and
 * that is only honest where the attempt provably cost nothing: an upstream that
 * said no, a missing key, a body we refused before calling anybody.
 *
 * A generation that ran and produced no keepable pack is not one of those. The
 * tokens were spent, and the caller's own source material is the thing that
 * steers what comes back — lib/anon-quota.ts already reasoned this out for the
 * anonymous demo and refused to hand the row back there for exactly this
 * reason: "refund me when the output was empty" *is* the lever an abuser pulls.
 * On this route the lever was worth more, because /api/generate is the Sonnet
 * one: with the row deleted, neither `LIMITS.generate.perMinute` nor the
 * fair-use ceiling nor the free plan's three packs ever moves, and one free
 * account can loop empty generations without bound.
 *
 * So the row is moved rather than deleted. `countThisMonth` filters on the
 * exact route name, so a voided row drops straight out of the plan quota and
 * off the student's meter — they are not charged a pack they never got. The
 * spend meters below count the whole family (`spendRoutes`), so the attempt
 * still burns a slot in the minute and in the month's fair use: a caller
 * looping on empty output gets their packs back and still runs out of road at
 * the burst cap and the month's fair-use ceiling, the property lib/anon-quota.ts
 * spells out for the demo.
 */
export const VOID_SUFFIX = ":void";

/** Where a spent-but-undelivered attempt on `route` is parked. */
export const voidRoute = (route: RouteName): string => `${route}${VOID_SUFFIX}`;

/**
 * Every route value that counts as spend on `route`.
 *
 * The burst and fair-use counts read this; the plan quota deliberately does
 * not. Written as a function so the two can never be spelled out separately and
 * drift — a spend meter that forgot the voided half would restore the lever
 * this whole mechanism exists to close, and would do it silently.
 */
export const spendRoutes = (route: RouteName): string[] => [route, voidRoute(route)];

/**
 * Routes whose voided attempts stay on the minute and come off the month.
 *
 * A void keeps a failed attempt on both spend meters because it spent model
 * tokens the student never got anything for. A YouTube import spends none: what
 * a failed one cost is a transcript lookup, and it fails for reasons the
 * student cannot steer and often cannot see — captions off, a private video,
 * our own provider down. This route's only monthly count is the fair-use
 * ceiling, ten for a free account, so with the failures on it ten bad links, or
 * ten honest retries through one outage of ours, closed YouTube import until
 * the 1st with nothing delivered.
 *
 * So the month counts imports that worked. The minute still counts every
 * attempt, and that is then the only bound on an account looping a link that
 * can never work: `LIMITS.youtube.perMinute` lookups a minute. That is the
 * trade taken here, in the open. Generate and quiz are deliberately not in this
 * list — their voids are spent tokens, and stay on both meters.
 */
export const MONTH_FORGIVES_FAILURE: readonly RouteName[] = ["youtube"];

type Limit = {
  perMinute: number;
  /**
   * The free tier's monthly fair-use ceiling — and the base every paid tier
   * scales from. See `fairUseCap`.
   */
  perMonth: number;
  /** Routes whose paid ceilings aren't the default scaling. */
  paidPerMonth?: Partial<Record<Plan, number>>;
};

// Per-route ceilings. perMonth is the hidden fair-use cap. perMinute stops
// burst/script abuse and is the same for everyone — a burst is a script either
// way, and no plan is sold on how fast you may click.
// Numbers tuned conservatively for free-tier budgets — bump them up once
// revenue justifies paid Anthropic/ElevenLabs plans.
export const LIMITS: Record<RouteName, Limit> = {
  // Study packs (Sonnet 4.6, the core feature). Free is bounded by its 3-pack
  // quota; its 10 here is how many voided attempts it can spend on top.
  //
  // The paid ceilings are set by hand, and the reason is the opposite of the
  // one `extract` gave up its override for. There, 3× and 8× the base was a
  // number that could be defended. Here it was a number that contradicted the
  // product: 3 × 10 is 30 packs a month, voided attempts included, while the
  // wall, the nudge, the home banner and /upgrade all tell Pro "no pack limit"
  // and "Unlimited study packs". 30 is one pack a day with nothing left for a
  // retry — a student who builds a pack after each lecture on a three-lecture
  // day is refused before the month is out. So the override is here to keep a
  // sentence on the pricing page true, and tests/fair-use-vs-plan.test.ts holds
  // Pro at 60 or more: two packs every day of the month, every month.
  //
  // How high it can go is the cost test in the same file, and that test is
  // about English only. An English pack at its worst is MAX_NOTES_CHARS of
  // English notes (80k characters at the measured 3.67 a token, 21.8k tokens)
  // plus a 2k-token allowance for the prompt in at $3/M, and 8000 tokens out at
  // $15/M:
  //   ((21,798 + 2,000) × $3 + 8,000 × $15) / 1,000,000 = $0.191 a pack.
  // Pro's first, discounted month pays $13.99: 70 packs is $13.40 and 80 would
  // be $15.31. Max's pays $27.99: 140 is $26.80 and 150 would be $28.71. These
  // are the largest multiples of ten under each, so Pro is about 2.3 packs a
  // day and Max 4.7.
  //
  // In any other language a subscriber at the ceiling can cost more than their
  // first month pays, and no ceiling of 60 or more fixes that. The route asks
  // for up to outputTokens(8000, language), which lets a pack in a denser
  // script run longer before it is cut off. With the notes still English:
  //
  //   pack written in   worst pack   Pro at 70   Max at 140
  //   en                $0.191       $13.40      $26.80
  //   es fr pt zh       $0.251       $17.60      $35.20
  //   de ja             $0.287       $20.12      $40.24
  //   ko                $0.335       $23.48      $46.96
  //   hi                $0.419       $29.36      $58.72
  //   si                $0.539       $37.76      $75.52
  //
  // Only English is under the first payments. Against a steady month net of
  // Lemon Squeezy's 5% + 50¢ ($18.49 and $37.49), es, fr, pt and zh are under
  // too; de, ja, ko, hi and si are not. Sinhala at the old ceiling of 30 was
  // $16.18, under that net, and at 70 it is twice it. Notes pasted in a dense
  // script make every row worse again, in any output language: 80k characters
  // of Korean, Chinese or Sinhala is roughly 70k tokens rather than 22k, about
  // 15 cents more a pack (estimated from lib/demo-packs, not measured on real
  // notes).
  //
  // Whether that is acceptable is a pricing decision, not a number this file
  // can pick: .claude/million/OWNER-DO-THIS.md item 8d. The options are a
  // locale-aware price, a shorter pack for dense scripts (ECONOMICS #7 caps the
  // output at 16,000 tokens, which still leaves Sinhala Pro at about $21.80),
  // or tail risk no account has come near. tests/fair-use-vs-plan.test.ts
  // recomputes the table from these numbers and fails when it drifts.
  generate: { perMinute: 4, perMonth: 10, paidPerMonth: { pro: 70, max: 140 } },
  podcast: { perMinute: 3, perMonth: 30 }, // now free browser voice — only Haiku script cost
  solve: { perMinute: 4, perMonth: 40 }, // photo solver (Haiku vision)
  // Vision extraction: photos of notes and scanned PDFs. Only charged when the
  // cheap text-layer path fails, but a 40-page scan is many image tokens, and
  // the ceiling was the largest single line of unbudgeted tail risk we had —
  // Pro 90 scans is $8.10 of vision against $7.09 of net revenue at the old
  // $7.99 price (now $18.49 at $19.99), i.e. one subscriber could be
  // underwater on this route alone.
  //
  // It used to carry `paidPerMonth: { pro: 90, max: 240 }`. That override was
  // added when the free base was cut to 10, to keep subscribers where they
  // already were — 9× and 24× the base rather than the 3×/8× everything else
  // gets. Cutting it to a defensible 30/80 lands exactly on FAIR_USE_HEADROOM,
  // so the override has no job left and is gone rather than restated: 30
  // scanned PDFs a month is one a day, which no student does, and the number
  // is now derived from the same table as every other route's.
  extract: { perMinute: 3, perMonth: 10 },
  // .docx/.pptx text extraction. Costs no model tokens — this is a burst guard
  // only. Unzipping and parsing a 25 MB archive is real function time, and the
  // route had no limit at all, so one signed-in account looping uploads could
  // spend the whole serverless allowance. Generous enough that a student
  // uploading a semester of lecture decks never notices.
  doc: { perMinute: 10, perMonth: 500 },
  deepdive: { perMinute: 4, perMonth: 40 },
  quiz: { perMinute: 6, perMonth: 80 },
  // One Haiku call per wrong quiz answer. Generous because getting things wrong
  // is the point of the feature — but not unbounded, which is what it was.
  "quiz-explain": { perMinute: 15, perMonth: 600 },
  // One call per pack per exam. Nobody legitimately plans 60 exams a month.
  "study-plan": { perMinute: 3, perMonth: 60 },
  // AI tutor (Haiku — cheap per turn, and the only route with no natural end).
  // 150/month is 450 turns for Pro and 1,200 for Max: 15 a day and 40 a day.
  // It was 300, which is 900 and 2,400 — $17.10 and $45.60 of tail risk
  // against $7.09 and $23.24 of net revenue at the old $7.99/$24.99 prices
  // (now $18.49 and $37.49), so Max was underwater on this one route. Chat is
  // called "the headline Pro feature" at app/api/chat/route.ts,
  // so this is the first ceiling to revisit if a real power user ever appears
  // — but nobody has come close, and an unreachable ceiling that bankrupts us
  // in the one case it is reached is not a feature.
  chat: { perMinute: 10, perMonth: 150 },
  // Recall-mode answer grading (Haiku, one call per card). 400/month is 13
  // graded cards a day, which is above a real study session and well above
  // anything measured. It was 2,000 — 6,000 cards for Pro and 16,000 for Max,
  // $12.00 and $32.00 of grading against $7.09 and $23.24 of net revenue at
  // the old $7.99/$24.99 prices (now $18.49 and $37.49).
  // Nothing about grading justified eight times the headroom of generating.
  grade: { perMinute: 30, perMonth: 400 },
  // Transcript fetches. Costs no Anthropic tokens but burns the Supadata quota,
  // which is a third-party plan with its own hard ceiling — running it dry
  // breaks YouTube import for everyone, not just the user who did it. So its
  // paid ceilings are set rather than scaled: what bounds it isn't our margin,
  // it's somebody else's plan, and 8× on a shared allowance is one Max
  // subscriber taking the month from everybody. Free gets 10, not a share of it.
  youtube: { perMinute: 4, perMonth: 10, paidPerMonth: { pro: 120, max: 240 } },
  // One-time sign-in links, minted by the "open in Chrome/Safari" press in an
  // app's in-app browser (app/api/handoff/route.ts). No model cost; what this
  // bounds is how often one account can replace its own outstanding sign-in
  // tokens — every mint overwrites the last, a pending password reset's
  // included. A student needs one or two; three a minute is a double tap and
  // a retry, and the month is a burst guard, not a product limit.
  handoff: { perMinute: 3, perMonth: 30 },
};

/**
 * The hidden monthly ceiling for a route, for the plan the caller is on.
 *
 * A plan name this file doesn't recognise, and a plan read that failed
 * outright, both get the most generous cap. That is the same call `cardTarget`
 * and `enforcePlanFeature` already make, for the same reason: a tier added to
 * Lemon Squeezy before it is added here, or a Supabase hiccup, should cost us
 * margin rather than cost a subscriber the thing they paid for. It reads the
 * other way from `quotaFor`, deliberately — that one decides what to *advertise*
 * and must not promise more than was sold, this one decides when to refuse.
 */
export function fairUseCap(route: RouteName, plan: string | null | undefined): number {
  const limit = LIMITS[route];
  const known = (PLANS as readonly string[]).includes(plan ?? "");
  const tier = (known ? plan : "max") as Plan;
  return limit.paidPerMonth?.[tier] ?? limit.perMonth * FAIR_USE_HEADROOM[tier];
}

/** Bearer token from the request, or null. Auth is enforced upstream. */
function bearer(req: Request): string | null {
  return req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null;
}

/** Supabase client authenticated as the caller, so RLS scopes it to their rows. */
function callerClient(token: string) {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      // The clock sits beside the caller's token, not in place of it: a count
      // that stalls answers `{ error }` at 8 s, as a failed count already did.
      global: { headers: { Authorization: `Bearer ${token}` }, fetch: serverFetch() },
      auth: { persistSession: false, autoRefreshToken: false },
    }
  );
}

/**
 * The caller's plan, or null when the read itself failed.
 *
 * The distinction matters and used to be lost: supabase-js doesn't throw on a
 * failed query, it returns `{ data: null, error }`. So a `?? "free"` on the
 * data turned every outage into "everyone is on the free plan" — which for a
 * gate means locking subscribers out of what they pay for, and for a quota
 * means telling them they've used up three packs they never made. Null is the
 * caller's cue to say it couldn't tell: the plan gate lets the request through,
 * and the quota and fair-use checks answer `usage_unavailable`.
 *
 * "No rows" is not a failure: an account with no profile row genuinely has no
 * plan, and free is the correct reading of that.
 *
 * This deliberately doesn't use .single(). PostgREST answers .single() with
 * PGRST116 for "more than one row" as well as for "no rows", so a user with
 * duplicate profile rows was read as having no profile at all — and refused,
 * on the server, the plan they were paying for. db/profiles-unique.sql stops
 * new duplicates; reading every row means one that already exists doesn't cost
 * a subscriber their subscription in the meantime.
 */
async function planOf(token: string, userId: string): Promise<string | null> {
  const { data, error } = await callerClient(token)
    .from("profiles")
    .select("plan")
    .eq("user_id", userId);
  if (error) return null;
  if (!data || data.length === 0) return "free";

  // The strongest plan across the rows wins. A paid row is evidence of a
  // purchase; a free row sitting next to it is not evidence of a refund.
  return data.reduce<string>((best, row) => {
    const plan = typeof row.plan === "string" && row.plan ? row.plan : "free";
    return planRank(plan) > planRank(best) ? plan : best;
  }, "free");
}

/**
 * The caller's plan for a route that needs to know it, or null if the read
 * failed. Pass the result back into the quota check so the profiles row is read
 * once per request rather than once per thing that asks about it.
 */
export async function callerPlan(req: Request, userId: string): Promise<string | null> {
  const token = bearer(req);
  if (!token) return null;
  return planOf(token, userId);
}

/**
 * True only when this request is a free account's very first generation.
 *
 * What the first-pack-at-Pro-size rule needs (lib/plan.ts, FIRST_PACK_TERMS).
 * Both halves of the decision are made here rather than in the route: the count
 * has to be the caller's own api_usage rows under RLS, which needs the `bearer`
 * and `callerClient` this file keeps private, and a plan compared against a
 * literal in a route is a paywall parked where no test is looking for one.
 *
 * The count itself is `neverGenerated` in lib/usage-month.ts — all-time, and
 * exact on the route name; its comment says why. It lives there because the
 * pack screen asks the same question before the student presses, to tell a
 * claimed /try demo that the pack they build next is the 25-card one. One
 * query, so the sentence and the size cannot disagree.
 *
 * Only free, because nothing above it needs the offer: Pro already builds 25
 * and Max is unlimited, so upgrading a paid caller here could only ever make
 * their pack smaller. A plan that couldn't be read is not free — it is refused
 * outright by the quota check a few lines later — and asking for it anyway
 * would spend a Pro-size generation on a request that is about to be turned
 * down.
 *
 * Every uncertainty reads as "not the first" — no token here, and a failed or
 * unreadable count in `neverGenerated`. The generous direction spends real
 * money on every request during an outage, and the cost of being wrong is one
 * free pack that is 10 cards instead of 25.
 *
 * Must be called before `enforceRateLimit`, which writes this request's own row.
 */
export async function isFirstFreePack(
  req: Request,
  userId: string,
  plan: string | null
): Promise<boolean> {
  if (plan !== "free") return false;
  const token = bearer(req);
  if (!token) return false;
  return neverGenerated(callerClient(token), userId);
}

/** What metering decided, and whether a usage row came of it. */
export type Metered = {
  /**
   * `unavailable` is "couldn't tell": the row didn't land, a count didn't come
   * back, or the plan needed at the ceiling couldn't be read. What that means
   * for the request is `enforceRateLimit`'s call, per route.
   */
  verdict: "ok" | "burst" | "month" | "unavailable";
  /**
   * True when this request was written to `api_usage`, which now happens
   * before anything is counted. A refusal with `logged: true` has a row that
   * has to be given back — `enforceRateLimit` does that — and `logged: false`
   * means the write itself failed.
   */
  logged: boolean;
};

/**
 * Count one request against the caller's allowance and say whether it may go
 * ahead.
 *
 * Split out from `enforceRateLimit` so these paths can be tested without a
 * database; the wrapper below turns the verdict into an HTTP response.
 *
 * The row is written FIRST and the counts include it. Count-then-insert let
 * every request in a parallel burst read the same count before any of them
 * had landed, so ten requests fired together at a limit of four all passed.
 * With the insert first, the k-th request to be counted always sees at least
 * k rows, so no burst gets more than the limit through; the worst a race can
 * do is refuse one too many. A refused request's row is handed back by
 * `enforceRateLimit` rather than here, because the refund needs the service
 * role and this function is handed the caller's client.
 *
 * It used to fail open on every step. It no longer decides that: a count or
 * a row it can't vouch for comes back `unavailable`, and `enforceRateLimit`
 * refuses that on every route that spends model tokens. An outage that turns
 * off the limiter is exactly the window a scripted caller would spend in.
 *
 * It also doesn't fail SILENTLY, which is a different thing and is the one
 * that could actually cost money. supabase-js does not throw on
 * a query error — it resolves with `{ error }` — and all three results here
 * used to be destructured without it. A count that failed came back `null`,
 * `?? 0` read that as "no usage yet", and a log write that failed vanished
 * without trace. So one wrong policy on `api_usage`, or the table not existing
 * in an environment nobody has migrated, turned the limiter into a no-op that
 * kept answering "under the limit" forever. Nothing in the product would look
 * wrong. The bill would be the first sign.
 *
 * The two counts are independent, so a failure in the burst read doesn't skip
 * the monthly one — the expensive cap is the monthly one, and it may well be
 * readable when the other isn't. Being independent, they are also asked at the
 * same time. Awaiting them one after the other put two serial round trips in
 * front of every metered request in the app to preserve an ordering that was
 * never load-bearing: the burst verdict still wins, it just no longer has to
 * arrive before the monthly question is allowed to be asked. The only caller
 * that pays for the pairing is one already over its burst cap, and that request
 * is refused either way and spends nothing.
 *
 * What both of them cost is the other half of this change. `api_usage` gains a
 * row per API call and loses none, and a count over three predicates with no
 * index behind it reads the whole table — before any work starts, on every
 * metered request, getting slower for the life of the product. The day those
 * counts reach a statement timeout, every model route starts answering 503.
 * db/api-usage-index.sql.
 *
 * `whoPays` is how the caller's plan gets in, and it is a function rather than
 * a value on purpose. The cap only differs by plan at the ceiling, so the plan
 * only has to be known at the ceiling — which is a place approximately nobody
 * reaches. Reading it eagerly would put a third round trip in front of every
 * metered request in the app to answer a question that changes nothing for all
 * but the last one of them. Omitted entirely, the free ceiling applies, which
 * is what this function did before there were any others.
 */
export async function meterRequest(
  client: SupabaseClient,
  userId: string,
  route: RouteName,
  whoPays?: () => Promise<string | null>
): Promise<Metered> {
  const limit = LIMITS[route];
  const note = (what: string, error: ReadFailure) =>
    console.error(`[rate-limit] ${what} for ${route} / ${userId}: ${error.message}`);

  /**
   * Requests on this route since `since`, or null if we couldn't find out.
   * `routes` is which rows count: the whole family unless the caller says
   * otherwise, and only the month's count for `MONTH_FORGIVES_FAILURE` does.
   */
  async function used(since: string, routes: string[] = spendRoutes(route)): Promise<number | null> {
    // `in`, not `eq`: an attempt that was spent and voided (see `spendRoutes`)
    // still counts here. It has been taken off the plan quota because the
    // student never got a pack out of it, but the tokens are gone, and the
    // burst cap and the fair-use ceiling are the two meters that bound what
    // this route can cost us. Counting only the un-voided half is the same
    // no-op limiter the docblock above is about, reached by a caller who can
    // make every generation come back empty.
    //
    // The one narrower read is the month of a route in `MONTH_FORGIVES_FAILURE`,
    // which passes its own name alone. The minute never does.
    const { count, error } = await client
      .from("api_usage")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .in("route", routes)
      .gte("created_at", since);
    if (error) {
      note("couldn't count usage", error);
      return null;
    }
    // And the other way this read comes back without a number. `head: true`
    // means the count is a response header, so it can be missing — or a star
    // instead of a total — with `error` still null. `?? 0` handed both to the
    // comparisons below as "nothing used this minute, nothing used this month",
    // which is the silent no-op limiter the docblock above is about, reached
    // without any error to log. See lib/supabase-errors.ts.
    if (!countedRows(count)) {
      note("couldn't count usage", unreadableCount("api_usage", count));
      return null;
    }
    return count;
  }

  // The row first — see the docblock. A request that can't be written can't be
  // counted, by this check or by the next one.
  const { error } = await client.from("api_usage").insert({ user_id: userId, route });
  if (error) {
    note("couldn't log usage", error);
    return { verdict: "unavailable", logged: false };
  }

  // See lib/usage-month.ts. The month this counts has to be the month the
  // student's screen counts, and "midnight on the 1st" is two different
  // instants in two different timezones.
  const [recent, month] = await Promise.all([
    used(new Date(Date.now() - 60_000).toISOString()),
    MONTH_FORGIVES_FAILURE.includes(route) ? used(monthStartIso(), [route]) : used(monthStartIso()),
  ]);

  // Both counts include this request now, so the limit is the last count that
  // passes: `>` where the old count-then-insert said `>=`.
  //
  // Burst first, which is the order the serial version decided in and the order
  // the two sentences are written for: "you're going a bit fast, wait a few
  // seconds" is the true thing to say to someone who is also out of monthly
  // quota, and "reach out if you genuinely need more" is not.
  if (recent !== null && recent > limit.perMinute) return { verdict: "burst", logged: true };
  // The free ceiling is the cheap question and the one almost every request
  // gets to ask alone: under it, no plan can raise it, so nobody is charged a
  // profiles read to find that out. Over it is where a subscription starts
  // meaning something, and only there is the plan worth going and getting.
  if (month !== null && month > limit.perMonth) {
    const plan = whoPays ? await whoPays() : "free";
    // A plan that couldn't be read at the ceiling is not a reason to hand out
    // Max's: the ceiling is the one place the answer changes.
    if (plan === null) return { verdict: "unavailable", logged: true };
    if (month > fairUseCap(route, plan)) return { verdict: "month", logged: true };
  }

  if (recent === null || month === null) return { verdict: "unavailable", logged: true };
  return { verdict: "ok", logged: true };
}

/**
 * One usage row with no request behind it — how `claimAnonPack` in
 * lib/anon-quota.ts charges a folded demo pack to the account that claimed it.
 * Lives here rather than there so this file and lib/usage-month.ts stay the
 * only ones that touch `api_usage` (tests/usage-month.test.ts holds that line).
 * The caller decides what a failure means; this just says whether the row landed.
 */
export async function chargeUsage(
  client: SupabaseClient,
  userId: string,
  route: RouteName,
): Promise<{ error: { message: string } | null }> {
  const { error } = await client.from("api_usage").insert({ user_id: userId, route });
  return { error };
}

/**
 * The metered routes that never reach a model: Office text extraction and
 * YouTube captions. A usage check that can't be read lets these through, since
 * an unmetered one costs us nothing but a request. Every other route refuses
 * it — see `usageUnavailable`.
 */
const NO_MODEL_COST: readonly RouteName[] = ["doc", "youtube"];

/**
 * The answer when the usage this request would be charged against can't be
 * read: a plan, a count, or the usage row itself.
 *
 * Fails closed, on purpose, on routes that spend model tokens. It used to fail
 * open everywhere, on the reasoning that an outage shouldn't block a paying
 * customer — but a Supabase outage that leaves the app able to call Anthropic
 * is the window where every limit in this file is off at once, and a scripted
 * caller who finds it has no ceiling at all. A 503 is retryable and says so.
 * Reuses the "couldn't reach Stydra" sentence, because from the student's side
 * that is exactly what happened.
 */
function usageUnavailable(): Response {
  return NextResponse.json(
    {
      error: "Couldn't check your usage just now — try again in a moment.",
      code: "usage_unavailable",
    },
    { status: 503 }
  );
}

/**
 * The plan quota a request passed in `enforcePlanQuota`, held until the row is
 * written so it can be asked again.
 *
 * The quota check has to come before `enforceRateLimit` writes the row (a
 * refusal must not spend an attempt), which leaves the same race the fair-use
 * counts had: three free requests fired together at two packs used all read 2
 * and all pass. Recounting once the row has landed closes it, for the same
 * reason insert-first does in `meterRequest`. Keyed on the Request so no route
 * has to thread anything through: the two calls already share it.
 */
const PASSED_ALLOWANCE = new WeakMap<Request, { route: RouteName; quota: number; refuse: () => Response }>();

/** The held quota refusal, if this request's own row put it over. */
async function recheckQuota(
  req: Request,
  token: string,
  userId: string,
  route: RouteName
): Promise<Response | null> {
  const held = PASSED_ALLOWANCE.get(req);
  if (!held || held.route !== route) return null;
  PASSED_ALLOWANCE.delete(req);

  const { used, error } = await countThisMonth(callerClient(token), userId, route);
  if (error) {
    console.error(`[rate-limit] couldn't recount ${route} quota for ${userId}: ${error.message}`);
    return usageUnavailable();
  }
  return used > held.quota ? held.refuse() : null;
}

/** The most rows one request for the day's usage asks for, and how many requests it makes. */
const DAY_PAGE_ROWS = 1000;
const DAY_PAGES = 5;

/**
 * The accounts on a paid plan, for leaving their rows out of the free plan's
 * day. An empty set when that could not be read, which counts everybody, as
 * the budget did before it knew the difference: the paying caller still
 * passes (`overBudgetRefusal`), the day just fills sooner.
 */
/** The message on whatever a failed page came back with, if it has one. */
function messageOf(error: unknown): string | null {
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") return error.message;
  return null;
}

async function paidAccounts(admin: SupabaseClient): Promise<Set<string>> {
  const paid = new Set<string>();
  try {
    // Paged on the primary key, as every paged read here is: PostgREST stops at a
    // thousand rows without saying so, and the thousand-and-first subscriber
    // would have been counted against the free plan's day. A page that failed
    // leaves the accounts already read left out, which is still true of them.
    const { rows, error, complete } = await fetchAllRows<{ user_id?: unknown; plan?: unknown }>(
      () => admin.from("profiles").select("user_id,plan").neq("plan", "free"),
      "id",
    );
    if (!complete) {
      noteDayBudget("paid", `couldn't read the paying accounts: ${messageOf(error) ?? "no rows came back"}`);
    }
    for (const row of rows) {
      if (typeof row.user_id === "string" && planRank(typeof row.plan === "string" ? row.plan : null) > planRank("free")) paid.add(row.user_id);
    }
  } catch (error) {
    noteDayBudget("paid", `reading the paying accounts threw: ${error instanceof Error ? error.message : String(error)}`);
  }
  return paid;
}

/**
 * Today's model rows by account and route, paying accounts left out: the one
 * read in this file that is not the caller's own, so it is made with the
 * service role (RLS shows a caller only their rows). What it is for is
 * lib/ai-budget.ts; it lives here because this file is where `api_usage` is
 * queried.
 *
 * Rows, not a count, since w57: a count cannot say whose the rows are, and the
 * budget needs that twice, to leave a subscriber's packs out and to keep one
 * account from being the whole day. Read a page at a time and at most
 * `DAY_PAGES` of them; a day with more rows than that is estimated from the
 * ones read, and so is one whose later page failed.
 *
 * Null when nothing could be read, and never a throw: the caller reads null
 * as "couldn't tell" and lets the request through.
 */
async function rowsToday(since: string): Promise<DayRows | null> {
  // Asked here and not left to `adminClient`, which says so on every call: a
  // deployment without the key would write that line every 30 seconds for as
  // long as nobody read it. This one is throttled and carries the alert's tag.
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL) {
    noteDayBudget("unread", "SUPABASE_SERVICE_ROLE_KEY or NEXT_PUBLIC_SUPABASE_URL is not set");
    return null;
  }
  const admin = adminClient("ai-day-budget");
  if (!admin) return null;

  const routes = (Object.keys(LIMITS) as RouteName[]).filter(spendsOnAi).flatMap(spendRoutes);
  const paying = paidAccounts(admin);
  const tally = new Map<string, Map<RouteName, number>>();

  for (let page = 0; page < DAY_PAGES; page++) {
    const { data, error } = await admin
      .from("api_usage")
      .select("route,user_id")
      .in("route", routes)
      .gte("created_at", since)
      .order("created_at")
      .range(page * DAY_PAGE_ROWS, (page + 1) * DAY_PAGE_ROWS - 1);
    if (error || !Array.isArray(data)) {
      if (page > 0) break;
      noteDayBudget("unread", `couldn't count the day's usage: ${error?.message ?? "no rows came back"}`);
      return null;
    }
    for (const row of data) {
      if (typeof row.route !== "string" || typeof row.user_id !== "string") continue;
      const route = (row.route.endsWith(VOID_SUFFIX) ? row.route.slice(0, -VOID_SUFFIX.length) : row.route) as RouteName;
      if (!LIMITS[route]) continue;
      const mine = tally.get(row.user_id) ?? new Map<RouteName, number>();
      mine.set(route, (mine.get(route) ?? 0) + 1);
      tally.set(row.user_id, mine);
    }
    if (data.length < DAY_PAGE_ROWS) break;
  }

  const paid = await paying;
  const rows: DayRows = [];
  for (const [userId, mine] of tally) {
    if (paid.has(userId)) continue;
    for (const [route, n] of mine) rows.push({ userId, route, n });
  }
  return rows;
}

/**
 * The day budget's verdict on a request whose own caps have all passed: a
 * refusal for a free caller once the day's estimated spend is over the budget,
 * null for everyone else. See lib/ai-budget.ts.
 *
 * Paid plans always pass, and the plan is only read once the day is over, so
 * on an ordinary day this costs nobody a profiles read. A plan that couldn't be
 * read there is answered the way the fair-use ceiling answers it.
 */
async function overBudgetRefusal(plan: () => Promise<string | null>): Promise<Response | null> {
  if (!(await overDayBudget(rowsToday))) return null;
  const tier = await plan();
  if (tier === null) return usageUnavailable();
  return planRank(tier) > planRank("free") ? null : dayBudgetRefusal();
}

/**
 * `knownPlan` is the plan when the route has already read it — same contract as
 * `enforcePlanQuota`: `undefined` means nobody has looked, `null` means somebody
 * looked and the read failed, and looking again won't help.
 */
export async function enforceRateLimit(
  req: Request,
  userId: string,
  route: RouteName,
  knownPlan?: string | null
): Promise<Response | null> {
  if (!LIMITS[route]) return null;

  // The owner's switch, before anything is written: a paused request has no
  // row to give back and reaches no model. Only routes that spend on one, so
  // a sign-in handoff or a captions read is not taken down with the AI.
  if (spendsOnAi(route) && aiPaused()) return aiPausedResponse(route);

  const token = bearer(req);
  if (!token) return null; // auth already enforced upstream

  const failsClosed = !NO_MODEL_COST.includes(route);

  let metered: Metered;
  try {
    metered = await meterRequest(callerClient(token), userId, route, () =>
      knownPlan === undefined ? planOf(token, userId) : Promise.resolve(knownPlan)
    );
  } catch (error) {
    // No refund: nothing says the row landed, and a refund with no row behind
    // it hands back some earlier attempt instead.
    console.error(`[rate-limit] metering ${route} for ${userId} threw`, error);
    return failsClosed ? usageUnavailable() : null;
  }

  if (metered.verdict === "ok") {
    let refused: Response | null;
    try {
      refused = await recheckQuota(req, token, userId, route);
    } catch (error) {
      console.error(`[rate-limit] recounting ${route} quota for ${userId} threw`, error);
      refused = usageUnavailable();
    }
    // Last, and only for a request everything above let through: the day's
    // spend across every account. Anything it throws is "couldn't tell", which
    // here means go ahead — the caps above are the ones that fail closed.
    if (!refused && spendsOnAi(route)) {
      try {
        refused = await overBudgetRefusal(() =>
          knownPlan === undefined ? planOf(token, userId) : Promise.resolve(knownPlan)
        );
      } catch (error) {
        console.error(`[rate-limit] checking the day budget for ${route} threw`, error);
      }
    }
    if (refused) await refundRateLimit(userId, route);
    return refused;
  }

  if (metered.verdict === "unavailable" && !failsClosed) return null;

  // Every refusal from here on was counted with its own row in, so it hands
  // that row back: a refused request costs nothing. Which row goes doesn't
  // matter under overlap, only how many remain — see `refundRateLimit`.
  if (metered.logged) await refundRateLimit(userId, route);

  if (metered.verdict === "unavailable") return usageUnavailable();

  if (metered.verdict === "burst") {
    return NextResponse.json(
      {
        error: "You're going a bit fast — wait a few seconds and try again.",
        code: "rate_burst",
      },
      { status: 429 }
    );
  }

  return NextResponse.json(
    {
      error:
        "You've reached this month's fair-use limit for this feature. It resets on the 1st — reach out if you genuinely need more.",
      code: "rate_month",
    },
    { status: 429 }
  );
}

/**
 * Give back one metered attempt on `route` that provably spent nothing.
 *
 * The counter has to move before the work starts, or two requests in flight at
 * once both see a count that hasn't caught up. The cost of that ordering is
 * that a request we then refuse ourselves — a body over the size cap, a missing
 * API key, an upstream 500 — still spends the attempt. On the free plan, where
 * a month is three packs, our own outage taking a third of someone's allowance
 * is not a rounding error.
 *
 * Deletes with the service role on purpose. `api_usage` has no DELETE policy
 * precisely so a user can't clear their own counter, and that property is worth
 * keeping: the refund is a server decision about a request the server knows
 * cost nothing, not something the caller can ask for.
 *
 * It removes the newest matching row rather than one identified by id. Which
 * row disappears doesn't matter — only how many remain — so when two requests
 * overlap and one fails, the count still lands where it should.
 *
 * The window matters, though. `enforceRateLimit` still lets a no-model route
 * through when its insert failed; without a lower bound this would then claw back
 * some unrelated attempt from earlier in the month. Nothing older than the
 * longest a request could plausibly have been running is eligible.
 *
 * Best effort. A refund that fails is worth logging and nothing more: the
 * user's request has already been answered, and failing it a second time over
 * bookkeeping helps nobody.
 */
const REFUND_WINDOW_MS = 15 * 60_000;

/**
 * The newest attempt on `route` this user could still plausibly be inside.
 *
 * Both the refund and the void need the same row, found the same way and
 * bounded by the same window, and two copies of that read is two places for the
 * window to drift. Returns null when there is nothing eligible, which is not an
 * error: `enforceRateLimit` lets a no-model route through when its insert
 * failed, so the row being refunded or voided may simply never have existed.
 */
async function newestAttempt(
  admin: SupabaseClient,
  userId: string,
  route: RouteName,
): Promise<number | string | null> {
  const { data, error } = await admin
    .from("api_usage")
    .select("id")
    // The un-voided row only: a voided attempt has already been settled, and
    // settling it twice would take a second, real attempt off the meter.
    .eq("user_id", userId)
    .eq("route", route)
    .gte("created_at", new Date(Date.now() - REFUND_WINDOW_MS).toISOString())
    .order("created_at", { ascending: false })
    .limit(1);

  if (error) throw error;
  const id = data?.[0]?.id;
  return id === undefined || id === null ? null : id;
}

export async function refundRateLimit(userId: string, route: RouteName): Promise<void> {
  const admin = adminClient("rate-limit-refund");
  if (!admin) return;

  try {
    const id = await newestAttempt(admin, userId, route);
    if (id === null) return;

    const { error } = await admin.from("api_usage").delete().eq("id", id);
    if (error) throw error;
  } catch (error) {
    console.error(`[rate-limit] couldn't refund ${route} for ${userId}`, error);
  }
}

/**
 * Give back the plan quota for one attempt that was spent and delivered
 * nothing, without giving back the spend.
 *
 * `refundRateLimit`'s poorer cousin, and the difference is the whole of
 * `VOID_SUFFIX` above: this moves the row to `<route>:void` instead of deleting
 * it. The student stops being charged a pack for a generation they never got —
 * `countThisMonth` filters on the exact name, so the row leaves the quota and
 * the meter on their screen at the same time — while `spendRoutes` keeps the
 * burst cap and the fair-use ceiling counting it, because the tokens are gone
 * whatever the output looked like.
 *
 * Falls back to the plain refund when the write is refused. A database that
 * will not take the voided value — a check constraint on `route` nobody in this
 * repo can see, since `api_usage` predates db/ — would otherwise leave the row
 * standing as a normal attempt, and the student would be charged a pack for our
 * bookkeeping. Degrading to exactly what this route did before is the honest
 * direction for them; it cannot hand an abuser anything, because the fallback
 * is all-or-nothing for everybody rather than something a caller can provoke.
 *
 * Best effort past that, like the refund: the request has already been
 * answered, and failing it a second time over bookkeeping helps nobody.
 */
export async function voidRateLimit(userId: string, route: RouteName): Promise<void> {
  const admin = adminClient("rate-limit-void");
  if (!admin) return;

  let id: number | string | null;
  try {
    id = await newestAttempt(admin, userId, route);
  } catch (error) {
    console.error(`[rate-limit] couldn't find an attempt to void on ${route} for ${userId}`, error);
    return;
  }
  if (id === null) return;

  // In a try, like everything else here that talks to the database. A route
  // calls this on its way out with nothing around it (/api/extract-youtube's
  // fall-through does), so a write that throws instead of answering `{ error }`
  // would replace the answer the student was about to get with a bare 500.
  // tests/escaped-throw.test.ts excuses this call from its rule on the strength
  // of that, and checks it.
  let failure: unknown;
  try {
    const { error } = await admin
      .from("api_usage")
      .update({ route: voidRoute(route) })
      .eq("id", id)
      // The id already came from a read filtered on this user, so this changes
      // nothing about which row is written. It says whose row it is in the write
      // itself, which is what tests/owned-writes.test.ts asks of every write to a
      // table with an owner column — an id on its own leaves the answer in a
      // policy that isn't in this repo, and this runs as the service role, where
      // there is no policy at all.
      .eq("user_id", userId);
    failure = error;
  } catch (error) {
    failure = error;
  }
  if (!failure) return;

  console.error(
    `[rate-limit] couldn't void ${route} for ${userId} — refunding instead`,
    failure,
  );
  await refundRateLimit(userId, route);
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
  describe: (plan: string, quota: number) => { error: string; code: string; vars?: Record<string, number> },
  knownPlan?: string | null
): Promise<Response | null> {
  const token = bearer(req);
  if (!token) return null;

  // Every route with a plan quota spends model tokens, so a quota that can't be
  // read is refused rather than waved through — see `usageUnavailable`. Never
  // charged on a guess either way: a 503 costs the student no attempt.
  try {
    const supabase = callerClient(token);
    // `undefined` means nobody has looked yet; `null` means somebody looked and
    // the read failed, which is not a reason to look again.
    const plan = knownPlan === undefined ? await planOf(token, userId) : knownPlan;
    if (plan === null) {
      console.error(`[rate-limit] couldn't read the plan for the ${route} quota of ${userId}`);
      return usageUnavailable();
    }
    const quota = quotaFor(quotas, plan);
    if (!isFinite(quota)) return null; // unlimited — fair-use cap handles it

    // The same count, over the same window, that the screen drew its meter
    // from — see lib/usage-month.ts.
    const { used: count, error: countError } = await countThisMonth(supabase, userId, route);

    // Same rule `planOf` above already follows, applied to the other half of
    // the sum: never charge a quota on a guess. Without the error, a failed
    // count came back null, `?? 0` made it "nothing used this month", and the
    // quota silently stopped existing.
    if (countError) {
      console.error(
        `[rate-limit] couldn't count ${route} quota for ${userId}: ${countError.message}`
      );
      return usageUnavailable();
    }

    const refuse = () => {
      // `code` is what clients branch on and translate; `error` is the English
      // fallback for a caller that isn't our UI. Never match on `error`'s text.
      // `vars` carries the numbers the sentence needs, so the translated string
      // can say "all 5 free solves" without the client hardcoding 5. `quota` is
      // the one every refusal has; a sentence that also names the plan being
      // sold — "Pro gives you 40 a month" — sends that number itself, because
      // the alternative is ten translations of a figure that goes stale the day
      // PLAN_SOLVE_QUOTA changes and lies in nine languages nobody here reads.
      const { error, code, vars } = describe(plan, quota);
      return NextResponse.json({ error, code, vars: { quota, ...vars } }, { status: 403 });
    };
    if (count >= quota) return refuse();
    // Passed on a count taken before this request's row exists. Asked again
    // once it does — see PASSED_ALLOWANCE.
    PASSED_ALLOWANCE.set(req, { route, quota, refuse });
  } catch (error) {
    console.error(`[rate-limit] checking ${route} quota for ${userId} threw`, error);
    return usageUnavailable();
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
  userId: string,
  knownPlan?: string | null
): Promise<Response | null> {
  return enforcePlanQuota(
    req,
    userId,
    "generate",
    PLAN_PACK_QUOTA,
    (_plan, quota) => ({
      // The wait, before the offer. A monthly quota with no date on it reads
      // as a wall, and the reader's next move is to decide whether this app is
      // worth $19.99 — which is the wrong question to be asked by a refusal
      // that expires. The podcast quota above has said so all along; this one
      // was the only monthly cap in the app that didn't.
      //
      // And the offer leads with the pack limit, because that is what the
      // reader just asked for: this sentence is only ever the answer to "build
      // me another pack", so the first thing it says about Pro is that Pro has
      // no such limit. It used to lead with cards, on the reasoning that most
      // people who make one pack never want a second — true of the people who
      // never get here, and backwards for the one who has just asked for a
      // fourth. "Doesn't count packs" was the old way of saying it, and it read
      // as a detail of billing rather than the answer.
      //
      // Cards still lead in the ask that comes before the limit is reached:
      // `nudge.body` on the home screen, after pack two, where PLAN_CARDS is the
      // limit that bites. It names the pack limit second. Both sentences stay
      // wordless about the numbers they do not receive — the allowance arrives
      // as `quota`, the card count lives in lib/plan.ts, and neither is typed
      // into the prose (tests/plan-quota.test.ts, tests/plan-cards.test.ts).
      error: `You've used this month's ${quota} free packs (resets on the 1st). Pro has no pack limit — build this one now. Your existing packs are safe.`,
      code: "quota_packs_free",
    }),
    knownPlan
  );
}

/**
 * Counted from api_usage like every other quota. The route used to keep its own
 * podcast_usage table, read with an anonymous client that carried no JWT: under
 * a user-scoped RLS policy that select matches nothing, so the cap counted zero
 * however many recaps had been made, and the insert that was meant to move the
 * count couldn't write either. Both discarded their errors, so neither said so.
 */
export async function enforcePodcastQuota(
  req: Request,
  userId: string
): Promise<Response | null> {
  return enforcePlanQuota(req, userId, "podcast", PLAN_PODCAST_QUOTA, (_plan, quota) => ({
    error: `You've used all ${quota} audio recaps for this month. Resets on the 1st.`,
    code: "quota_podcast",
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
          error: `You've used all ${quota} free problem solves this month. Pro gives you ${PLAN_SOLVE_QUOTA.pro} solves a month — your packs and progress stay exactly as they are.`,
          code: "quota_solve_free",
          vars: { pro: PLAN_SOLVE_QUOTA.pro },
        }
      : {
          error: `You've reached this month's ${quota} problem solves on Pro. Upgrade to Max for unlimited.`,
          code: "quota_solve_plan",
        }
  );
}

/**
 * Monthly AI-tutor quota: free 10, Pro and Max unlimited (fair-use capped).
 *
 * This route used to be `enforcePlanFeature(req, user.id, "tutor")` — a 403
 * that said "That's a Pro feature" to everybody who had not paid. See
 * PLAN_CHAT_QUOTA in lib/plan.ts for why it is metered now: a feature nobody
 * has seen work is a price quoted for an unknown, and this is the one route
 * where a refusal arrives at the exact moment somebody is getting value.
 *
 * Only the free plan has a finite chat quota, so — as with the pack quota —
 * this branch is reachable on free alone and there is no paid-plan sentence to
 * write. The paid ceiling is the fair-use one, on LIMITS.chat.perMonth.
 */
export async function enforceChatQuota(
  req: Request,
  userId: string
): Promise<Response | null> {
  return enforcePlanQuota(req, userId, "chat", PLAN_CHAT_QUOTA, (_plan, quota) => ({
    error: `You've used all ${quota} free tutor replies this month. Upgrade to Pro for unlimited tutoring — your packs and progress stay exactly as they are.`,
    code: "quota_chat_free",
  }));
}

/**
 * Features the plan gate is the whole product for: deep dives and podcast
 * recaps. Both are already refused to free accounts by the UI — and only by the
 * UI. The routes behind them asked for a valid token and nothing else, so
 * anyone with a free account and a copy of their own JWT could spend our
 * Anthropic budget on exactly the features being sold as the reason to pay. A
 * paywall drawn only in the browser isn't one.
 *
 * The tutor was the third, until 2026-09-07. It is metered rather than gated
 * now — `enforceChatQuota` above — because a feature a free account can never
 * see work is one the pricing card is asking to be taken on trust. What is
 * gated is a list, not a rule: a feature belongs here when showing it once
 * would not sell it.
 *
 * Deliberately not applied to /api/quiz-explain. Quiz explanations are free and
 * meant to be: the comparison page's FAQ promises them to free accounts by name,
 * the quiz screen has never gated them, and a free tier that's a real product
 * rather than a trial is the whole positioning. The pricing table used to claim
 * them for Pro; the table was what was wrong, and it's been fixed. This is the
 * cheapest route in the app — Haiku, 200 tokens — so it costs little to give.
 */
export type GatedFeature = "deepdive" | "podcast";

/**
 * The plan each feature is sold on — it has to match what the UI shows.
 * /podcast puts up an UpgradeWall at `plan !== "max"` and Max is priced on
 * audio recaps being exclusive to it, so a free/paid split isn't the gate:
 * it let a Pro subscriber call the route directly and take the $39.99
 * feature on a $19.99 plan.
 */
const FEATURE_PLAN: Record<GatedFeature, "pro" | "max"> = {
  deepdive: "pro",
  podcast: "max",
};

export async function enforcePlanFeature(
  req: Request,
  userId: string,
  feature: GatedFeature
): Promise<Response | null> {
  const token = bearer(req);
  if (!token) return null;

  let plan: string | null;
  try {
    plan = await planOf(token, userId);
  } catch {
    return null;
  }
  // A plan we couldn't read is allowed through. A Supabase hiccup must never
  // lock a paying subscriber out of the thing they pay for, and the UI gate
  // still stands, so the only requests reaching here are already off the
  // normal path. A plan name we don't recognise is allowed through for the
  // same reason: adding a tier above Max shouldn't lock its subscribers out
  // of everything until this table is updated.
  if (plan === null) return null;
  const required = FEATURE_PLAN[feature];
  if (planRank(plan) >= planRank(required)) return null;

  // The UI blocks these before a request is made, so this response is only
  // ever read by a stale client or a direct caller — but it still has to name
  // the right plan. "That's a Pro feature" is no help to a Pro subscriber.
  //
  // And no `vars`. `feature` is "tutor" | "deepdive" | "podcast" — the word
  // this file indexes a table with, not a word for a student — and neither
  // sentence has a hole to put it in. Sending it anyway wrote it into the
  // SENT_VARS table as a value the sentence may use, which is an invitation:
  // the first translator to accept it ships an English identifier into ten
  // languages, and every check passes, because it really was sent.
  return NextResponse.json(
    required === "max"
      ? { error: "That's a Max feature. Upgrade to unlock it.", code: "max_required" }
      : { error: "That's a Pro feature. Upgrade to unlock it.", code: "pro_required" },
    { status: 403 }
  );
}

/**
 * The route name the whiteboard's rows are written under (w67, SPEC67 5).
 *
 * Deliberately not a `RouteName`: no meter, quota, fair-use cap or day budget
 * reads it. It is how a free account's one full board is remembered, and how
 * board use is counted, and nothing else. lib/ai-spend.ts prices an unknown
 * route as nothing, which is right: the board rides a turn already counted.
 */
const BOARD_ROUTE = "board";

/**
 * Whether this reply's board goes out whole. "paid": Pro or Max, always whole,
 * inside the chat and solve quotas the turn already spent. "full": a free
 * account that has never been shown a whole board. "first": everyone else,
 * including any account whose plan or count could not be read, because a
 * locked board is the safe side of an outage and the reply still arrives.
 *
 * Started beside the model call, so it costs the turn no time.
 */
export async function boardAllowance(req: Request, userId: string): Promise<"paid" | "full" | "first"> {
  try {
    const token = bearer(req);
    if (!token) return "first";
    const plan = await planOf(token, userId);
    if (plan === null) return "first";
    if (planRank(plan) > planRank("free")) return "paid";
    const { count, error } = await callerClient(token)
      .from("api_usage")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("route", BOARD_ROUTE);
    if (error || !countedRows(count)) return "first";
    return count === 0 ? "full" : "first";
  } catch {
    return "first";
  }
}

/** One board row for the caller. True when it landed; never throws. */
export async function logBoard(req: Request, userId: string): Promise<boolean> {
  try {
    const token = bearer(req);
    if (!token) return false;
    const { error } = await callerClient(token)
      .from("api_usage")
      .insert({ user_id: userId, route: BOARD_ROUTE });
    return !error;
  } catch {
    return false;
  }
}
