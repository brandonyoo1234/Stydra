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
 * Nothing in this file touches the database. The day's rows are read by
 * lib/rate-limit.ts, which stays the one file that queries `api_usage`
 * (tests/usage-month.test.ts holds that line), and handed in as a function.
 * Nor does it import lib/ai-spend.ts, whose table of route costs the prices
 * below are taken from: that file imports lib/rate-limit.ts, which imports this
 * one. tests/ai-day-budget.test.ts imports both and holds them together.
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
 * What one metered row is assumed to have cost, in tenths of a cent.
 *
 * An estimate, on purpose: the real number is on the provider's invoice and
 * arrives too late to refuse anything. Each price is the ceiling of one row on
 * that route, `ROUTE_COST[route].high` in lib/ai-spend.ts, which is arithmetic
 * on the caps the route enforces: $0.191 for a pack down to half a cent for a
 * graded answer. Before w57 there were two prices, 19 cents for generate,
 * extract and podcast and 2 cents for everything else, which read a podcast as
 * nine times what it can cost and a tutor turn as under a quarter of it: 79
 * podcasts closed the free plan for $1.66 of tokens, and 168 full tutor turns
 * spent the whole budget while the estimate said $3.36.
 *
 * Zero is a route that calls no model, and so one neither bound in this file
 * applies to: Office text, YouTube captions, and the sign-in handoff, which
 * must keep working while the AI is paused.
 *
 * A Record over `RouteName`, so a route added to the limiter does not compile
 * until somebody has said what it costs.
 */
export const ROW_COST_TENTHS: Record<RouteName, number> = {
  generate: 191,
  extract: 140,
  chat: 89,
  quiz: 26,
  podcast: 21,
  solve: 19,
  "study-plan": 17,
  "quiz-explain": 16,
  deepdive: 12,
  grade: 5,
  doc: 0,
  youtube: 0,
  handoff: 0,
};

/** Whether a metered route reaches a model at all. */
export const spendsOnAi = (route: RouteName): boolean => ROW_COST_TENTHS[route] > 0;

/** Midnight UTC of the day `now` is in. */
export function dayStartIso(now = Date.now()): string {
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

/**
 * Today's rows on the free plan, an entry per account and route. A voided
 * attempt is under its route's own name here: a void gives the student their
 * quota back, the tokens are spent all the same. Paying accounts are not in
 * it: the budget is what free traffic may cost before it is asked to wait, and
 * a subscriber's packs are paid for.
 */
export type DayRows = Array<{ userId: string; route: RouteName; n: number }>;

/** The day's rows since `sinceIso`, or null when they could not be read. */
export type DayRowsReader = (sinceIso: string) => Promise<DayRows | null>;

/**
 * No one account counts for more than this share of the budget.
 *
 * A free account inside its own fair-use caps can write a thousand small rows
 * in a day (600 explanations and 400 grades come to $11.60 at the ceilings
 * above). Uncapped, that one account is most of the budget, and the free plan
 * closes for everybody else until midnight on one student's revision or one
 * script's loop. At a third it takes four accounts to pass the budget, and
 * each of them is still held by its own caps.
 */
export const ACCOUNT_SHARE = 1 / 3;

/** What each account's rows come to at the prices above, in tenths of a cent. */
export function accountTenths(rows: DayRows): number[] {
  const byAccount = new Map<string, number>();
  for (const { userId, route, n } of rows) {
    byAccount.set(userId, (byAccount.get(userId) ?? 0) + n * (ROW_COST_TENTHS[route] ?? 0));
  }
  return [...byAccount.values()];
}

function centsOf(accounts: number[], budgetUsd: number): number {
  const most = budgetUsd * 1000 * ACCOUNT_SHARE;
  return accounts.reduce((sum, tenths) => sum + Math.min(tenths, most), 0) / 10;
}

/** The day's estimate in cents: every account's cost, each held to its share. */
export function estimateCents(rows: DayRows, budgetUsd = dayBudgetUsd()): number {
  return centsOf(accountTenths(rows), budgetUsd);
}

/** How long one instance trusts its last read of the day. */
export const DAY_ESTIMATE_TTL_MS = 30_000;
/**
 * How long a metered request will wait on the estimate before going ahead
 * without it. The read is of the day's rows across the whole table and has no
 * index of its own yet; the day it is slow must cost a request this long, once
 * per TTL, and not the eight seconds the database client allows.
 */
export const DAY_ESTIMATE_DEADLINE_MS = 1_500;

let memo: { at: number; accounts: Promise<number[] | null> } | null = null;

/** Forget the remembered read, as 30 seconds do. For tests. */
export function forgetDayEstimate(): void {
  memo = null;
}

/** Forget the remembered read and the log throttles. For tests. */
export function resetDayBudget(): void {
  memo = null;
  lastAlert = { 80: 0, 100: 0 };
  lastNote = { unread: 0, paid: 0 };
  lastPauseNote = 0;
}

export const BUDGET_NOTE_EVERY_MS = 5 * 60 * 1000;
let lastNote: Record<"unread" | "paid", number> = { unread: 0, paid: 0 };

/**
 * Say so when the budget is not doing its job, once per five minutes per
 * instance and not once per read.
 *
 * `unread`: the day's rows could not be read (no service key, a failed or a
 * slow query), so nobody is being held to the budget. Before w57 the slow read
 * said nothing at all and a missing key said so on every read, without the tag
 * a log alert matches on: a ceiling that could be off for a month unnoticed.
 * `paid`: the list of paying accounts could not be read, so their rows are
 * being counted against the free plan's day.
 */
export function noteDayBudget(kind: "unread" | "paid", reason: string, now = Date.now()): void {
  if (now - lastNote[kind] < BUDGET_NOTE_EVERY_MS) return;
  lastNote[kind] = now;
  console.error(
    kind === "unread"
      ? `[ai] ALERT ai_day_budget unread: ${reason}. The day budget is not being applied; every per-account cap still is`
      : `[ai] ai_day_budget: ${reason}. Paying accounts' rows are being counted against the free plan's day`,
  );
}

const LATE = Symbol("late");

async function readAccounts(read: DayRowsReader, now: number): Promise<number[] | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<typeof LATE>((resolve) => {
    timer = setTimeout(() => resolve(LATE), DAY_ESTIMATE_DEADLINE_MS);
  });
  try {
    const rows = await Promise.race([read(dayStartIso(now)), late]);
    if (rows === LATE) {
      noteDayBudget("unread", `the day's usage took longer than ${DAY_ESTIMATE_DEADLINE_MS} ms to read`);
      return null;
    }
    if (rows === null) {
      // Throttled, so the reader's own line, which knows why, is the one kept.
      noteDayBudget("unread", "the day's usage could not be read");
      return null;
    }
    return accountTenths(rows);
  } catch (error) {
    noteDayBudget("unread", `reading the day's usage threw: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Today's estimated spend in cents, or null when it could not be read.
 *
 * The read is remembered for `DAY_ESTIMATE_TTL_MS` per instance, the failed
 * one included, and shared by requests that arrive together: this sits in
 * front of every metered model request, and a read of the day's rows each is
 * not a price worth paying for a number that moves by cents.
 */
export async function dayEstimateCents(read: DayRowsReader, now = Date.now()): Promise<number | null> {
  if (!(memo && now - memo.at < DAY_ESTIMATE_TTL_MS && now >= memo.at)) {
    memo = { at: now, accounts: readAccounts(read, now) };
  }
  const accounts = await memo.accounts;
  return accounts === null ? null : centsOf(accounts, dayBudgetUsd());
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
export async function overDayBudget(read: DayRowsReader, now = Date.now()): Promise<boolean> {
  const cents = await dayEstimateCents(read, now);
  if (cents === null) return false;
  const budgetUsd = dayBudgetUsd();
  alertDayBudget(cents, budgetUsd, now);
  return cents > budgetUsd * 100;
}
