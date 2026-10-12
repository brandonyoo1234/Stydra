/**
 * The two bounds on AI spend that are not about any one account: a switch that
 * stops every model call, and a ceiling on what one UTC day may cost before the
 * free plan is asked to wait.
 *
 * Every other limit in the app is per account (lib/rate-limit.ts) or belongs to
 * the anonymous demo (lib/anon-quota.ts). One free account can spend about $19
 * of model tokens inside its own caps, N accounts spend N times that, and
 * nothing added those up. Twice (2026-09-24, 2026-10-12) the provider's credit
 * ran out and every AI route was down for every visitor, subscribers included,
 * for hours. The ceiling here is what keeps a day of free traffic from being
 * the thing that takes a paying student's product away; the switch is what the
 * owner reaches for instead of deleting the API key.
 *
 * Nothing in this file touches the database. The two counts the estimate is
 * made from are read by lib/rate-limit.ts, which stays the one file that
 * queries `api_usage` (tests/usage-month.test.ts holds that line), and handed
 * in as a function.
 */
import { NextResponse } from "next/server";
import type { RouteName } from "@/lib/rate-limit";

/**
 * `AI_PAUSED` is on for exactly "1" or "true". Anything else, a typo included,
 * is off: a switch that turns the product off must not be reachable by
 * accident, which is the opposite direction from the caps below.
 *
 * Read on every call rather than once at import, so the answer is the
 * environment's and a test can set it.
 */
export function aiPaused(raw: string | undefined = process.env.AI_PAUSED): boolean {
  const value = raw?.trim().toLowerCase();
  return value === "1" || value === "true";
}

const PAUSE_NOTE_EVERY_MS = 5 * 60 * 1000;
let lastPauseNote = 0;

/**
 * What a model route answers while `AI_PAUSED` is set: the sentence and code a
 * student already gets when the provider cannot be reached, which is what this
 * is from where they stand. No new code, so no dictionary has to learn one.
 *
 * Says so in the log, throttled, because a switch left on by mistake is an
 * outage nobody is paged for.
 */
export function aiPausedResponse(route: string, now = Date.now()): NextResponse {
  if (now - lastPauseNote >= PAUSE_NOTE_EVERY_MS) {
    lastPauseNote = now;
    console.error(`[ai] AI_PAUSED is set: refusing /${route} and every other model route without calling the model`);
  }
  return NextResponse.json(
    { error: "Couldn't reach the AI just now. Try again in a moment.", code: "ai_unavailable" },
    { status: 502 },
  );
}

/**
 * What a free caller is told once the day's estimate is past the budget: the
 * provider's own "at capacity" answer. It is retryable, it is true of the free
 * plan at that moment, and every client already draws it.
 */
export function dayBudgetRefusal(): NextResponse {
  return NextResponse.json(
    { error: "The AI is at capacity right now. Give it a minute and try again.", code: "ai_busy" },
    { status: 503 },
  );
}

export const DEFAULT_DAY_BUDGET_USD = 15;

/**
 * The day's budget in dollars, from `AI_DAY_BUDGET_USD`.
 *
 * One-way, like `capFromEnv` in lib/anon-quota.ts: plain digits or the
 * default. Unlike the demo's caps, zero lands on the default too. There, zero
 * closes a demo; here it would refuse every free account in the product, and
 * `AI_PAUSED` is the switch for stopping things. So the variable can lower the
 * ceiling or raise it and cannot remove it.
 */
export function dayBudgetUsd(raw: string | undefined = process.env.AI_DAY_BUDGET_USD): number {
  if (raw === undefined) return DEFAULT_DAY_BUDGET_USD;
  const digits = raw.trim();
  if (!/^\d+$/.test(digits)) return DEFAULT_DAY_BUDGET_USD;
  const n = Number(digits);
  if (!Number.isSafeInteger(n) || n <= 0) return DEFAULT_DAY_BUDGET_USD;
  return n;
}

/**
 * What one metered row is assumed to have cost, in cents.
 *
 * An estimate, on purpose: the real number is on the provider's invoice and
 * arrives too late to refuse anything. 19 is the ceiling of one pack on the
 * generate model and stands for the three routes that can send a whole
 * document's worth of tokens; 2 is a generous Haiku turn. Zero is a route that
 * calls no model, and so one neither bound in this file applies to: Office
 * text, YouTube captions, and the sign-in handoff, which must keep working
 * while the AI is paused.
 *
 * A Record over `RouteName`, so a route added to the limiter does not compile
 * until somebody has said what it costs.
 */
export const ROW_COST_CENTS: Record<RouteName, number> = {
  generate: 19,
  extract: 19,
  podcast: 19,
  solve: 2,
  deepdive: 2,
  quiz: 2,
  "quiz-explain": 2,
  "study-plan": 2,
  chat: 2,
  grade: 2,
  doc: 0,
  youtube: 0,
  handoff: 0,
};

export const HEAVY_CENTS = 19;
export const LIGHT_CENTS = 2;

/** Whether a metered route reaches a model at all. */
export const spendsOnAi = (route: RouteName): boolean => ROW_COST_CENTS[route] > 0;

/**
 * The `api_usage.route` values at one price, voided attempts included: a void
 * gives the student their quota back, the tokens are spent all the same.
 * `:void` is `VOID_SUFFIX` in lib/rate-limit.ts, spelled here because that file
 * imports this one (tests/ai-day-budget.test.ts holds the two together).
 */
export function routesCosting(cents: number): string[] {
  return (Object.keys(ROW_COST_CENTS) as RouteName[])
    .filter((route) => ROW_COST_CENTS[route] === cents)
    .flatMap((route) => [route, `${route}:void`]);
}

/** Midnight UTC of the day `now` is in. */
export function dayStartIso(now = Date.now()): string {
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

export type DayCounts = { heavy: number; light: number };

export function estimateCents(counts: DayCounts): number {
  return counts.heavy * HEAVY_CENTS + counts.light * LIGHT_CENTS;
}

/**
 * Rows on `routes` since `sinceIso`, across every account, or null when that
 * could not be read.
 */
export type DayCountReader = (routes: string[], sinceIso: string) => Promise<number | null>;

/** How long one instance trusts its last estimate. */
export const DAY_ESTIMATE_TTL_MS = 30_000;
/**
 * How long a metered request will wait on the estimate before going ahead
 * without it. The count is across the whole table and has no index of its own
 * yet; the day it is slow must cost a request this long, once per TTL, and not
 * the eight seconds the database client allows.
 */
export const DAY_ESTIMATE_DEADLINE_MS = 1_500;

let memo: { at: number; cents: Promise<number | null> } | null = null;

/** Forget the remembered estimate and the alert throttles. For tests. */
export function resetDayBudget(): void {
  memo = null;
  lastAlert = { 80: 0, 100: 0 };
  lastPauseNote = 0;
}

async function readCents(read: DayCountReader, now: number): Promise<number | null> {
  const since = dayStartIso(now);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), DAY_ESTIMATE_DEADLINE_MS);
  });
  try {
    const counts = Promise.all([read(routesCosting(HEAVY_CENTS), since), read(routesCosting(LIGHT_CENTS), since)]).then(
      ([heavy, light]) => (heavy === null || light === null ? null : estimateCents({ heavy, light })),
    );
    return await Promise.race([counts, late]);
  } catch (error) {
    console.error("[ai] couldn't estimate the day's spend:", error);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Today's estimated spend in cents, or null when it could not be read.
 *
 * Remembered for `DAY_ESTIMATE_TTL_MS` per instance, the failed read included,
 * and shared by requests that arrive together: this sits in front of every
 * metered model request, and two table-wide counts each is not a price worth
 * paying for a number that moves by cents.
 */
export function dayEstimateCents(read: DayCountReader, now = Date.now()): Promise<number | null> {
  if (memo && now - memo.at < DAY_ESTIMATE_TTL_MS && now >= memo.at) return memo.cents;
  const cents = readCents(read, now);
  memo = { at: now, cents };
  return cents;
}

export const BUDGET_ALERT_EVERY_MS = 5 * 60 * 1000;
let lastAlert: Record<80 | 100, number> = { 80: 0, 100: 0 };

const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/**
 * Say so when the day's estimate reaches 80% of the budget, and again at 100%.
 *
 * The shape of `alertGlobalCeiling` in lib/anon-quota.ts: a log line with a
 * fixed tag a Vercel log alert can match on (`ALERT ai_day_budget`), throttled
 * per instance and per level so a busy afternoon cannot bury the logs in it.
 */
export function alertDayBudget(cents: number, budgetUsd: number, now = Date.now()): void {
  const budget = budgetUsd * 100;
  const level: 80 | 100 | null = cents > budget ? 100 : cents >= budget * 0.8 ? 80 : null;
  if (level === null) return;
  if (now - lastAlert[level] < BUDGET_ALERT_EVERY_MS) return;
  lastAlert[level] = now;
  console.error(
    `[ai] ALERT ai_day_budget ${level}%: today's estimated AI spend is ${usd(cents)} of the ${usd(budget)} day budget` +
      (level === 100
        ? " — free accounts are being told the AI is busy until 00:00 UTC; paid plans are unaffected. "
        : " — free accounts will be told the AI is busy once it is passed. ") +
      "Raise AI_DAY_BUDGET_USD, or look for the accounts spending it",
  );
}

/**
 * Whether the day's estimate is past the budget. False when the estimate could
 * not be read: every per-account cap still holds without it, and an outage of
 * one count must not become an outage of the product.
 */
export async function overDayBudget(read: DayCountReader, now = Date.now()): Promise<boolean> {
  const cents = await dayEstimateCents(read, now);
  if (cents === null) return false;
  const budgetUsd = dayBudgetUsd();
  alertDayBudget(cents, budgetUsd, now);
  return cents > budgetUsd * 100;
}
