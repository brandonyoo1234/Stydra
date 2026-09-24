/**
 * When "this month" starts, and how much of it a student has spent.
 *
 * The window was written out four times — twice on the server in
 * lib/rate-limit.ts, and twice in the browser on /upload and /podcast — and
 * every copy said the same thing:
 *
 *     const m = new Date(); m.setDate(1); m.setHours(0, 0, 0, 0);
 *
 * which is midnight on the 1st *in whatever timezone the code is running in*.
 * On Vercel that is UTC. In a browser it is the student's own, and the two are
 * not a few hours apart at the boundary — they are a whole month apart:
 *
 *   Tokyo, 02:00 on the 1st. The browser's window opened two hours ago and
 *   counts nothing, so /upload says "0 of 3 packs used" and lets the student
 *   paste a lecture in. The server is still on the 31st, counts all of last
 *   month, and answers 403.
 *
 *   Los Angeles, 18:00 on the 31st. The browser is still in last month and
 *   counts all of it, so /upload refuses and offers an upgrade — for packs the
 *   server reset six hours ago and would have generated.
 *
 * So the window is UTC here, stated rather than inherited from the process, and
 * both sides read it from this file. UTC is also what the sentence beside it
 * has always promised: "Resets on the 1st" is only one moment if everybody
 * agrees which 1st.
 *
 * Nothing here reaches for lib/rate-limit.ts, and it must not start: a screen
 * has to be able to show a student the same number the route will enforce, and
 * that file pulls in the service-role client. Everything below it imports —
 * lib/plan.ts and lib/profile.ts — is safe in a browser bundle.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { quotaFor } from "@/lib/plan";
import { readPlan } from "@/lib/profile";
import { countedRows, unreadableCount, type ReadFailure } from "@/lib/supabase-errors";

/**
 * Midnight UTC on the 1st of `now`'s month, as the ISO string PostgREST
 * compares `created_at` against.
 */
export function monthStartIso(now: Date = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

/**
 * Requests this account has made on `route` since the month opened.
 *
 * `used` is null when the read failed, never 0 — supabase-js reports a failure
 * in `error` rather than by throwing, and a count that came back null and was
 * then `?? 0`'d is a month with everything still available. The server refuses
 * to charge a quota it couldn't count; a screen has to refuse to draw one.
 *
 * `error` was the only way a read could fail here, and it isn't one. This is a
 * `head: true` request: nothing comes back but headers, and the count is one of
 * them, so it can be absent — or a star instead of a total — while `error` stays
 * null. `?? 0` read every one of those as an untouched month. `countedRows` is
 * the same rule /api/try has enforced since it was written, and the two counters
 * now answer the same response the same way. See lib/supabase-errors.ts.
 *
 * The two fields are a union rather than two independent nullables, so a caller
 * that checks `error` has a plain number afterwards, and one that forgets to
 * check gets a type error instead of a plausible-looking zero.
 */
export async function countThisMonth(
  client: SupabaseClient,
  userId: string,
  route: string,
  now?: Date,
): Promise<{ used: number; error: null } | { used: null; error: ReadFailure }> {
  const { count, error } = await client
    .from("api_usage")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("route", route)
    .gte("created_at", monthStartIso(now));
  if (error) return { used: null, error };
  if (!countedRows(count)) return { used: null, error: unreadableCount("api_usage", count) };
  return { used: count, error: null };
}

/**
 * True only when this account has never had a pack generated — so the next one
 * it builds is its first, at Pro size (lib/plan.ts, FIRST_PACK_TERMS).
 *
 * The one count here that is not over the month, and here anyway: this is the
 * file both the server and a screen may count `api_usage` from, and the two
 * have to agree on what "first" means. `isFirstFreePack` in lib/rate-limit.ts
 * decides the size of the pack with it; the pack screen decides whether to say
 * so before the student presses. A screen with its own copy of the query is a
 * sentence promising a 25-card pack that the route, counting differently, then
 * builds at 10.
 *
 * All-time, because "your first pack" is a fact about an account — a monthly
 * window would hand out a Pro-size pack every January. `.eq("route",
 * "generate")` is exact on purpose: a `generate:void` row is a generation the
 * student didn't get, and a claimed /try demo writes no row at all, so neither
 * spends the first pack.
 *
 * Every uncertainty reads as "not the first": a failed read, or a count the
 * HEAD request didn't come back with. The other direction would, on the
 * server, build every request at Pro size during an outage, and on a screen
 * promise a free pack the route then builds at the free size.
 */
export async function neverGenerated(client: SupabaseClient, userId: string): Promise<boolean> {
  const { count, error } = await client
    .from("api_usage")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("route", "generate");
  if (error || !countedRows(count)) return false;
  return count === 0;
}

/** This month's spend against this plan's ceiling, for a meter to draw. */
export type Allowance = { used: number; quota: number };

/**
 * The meter after one more request went out — and after one that was refunded.
 *
 * Every metered screen draws its bar from a count taken before the request it
 * is about to make, so the moment a route accepts one the number on screen is
 * a behind. All three said so the same way, in the same expression written
 * three times:
 *
 *     setUsage((u) => u && { ...u, used: u.used + 1 });
 *
 * `refundOne` is its other half and had no copies at all, because until now no
 * screen took one back. /upload's streaming generation is where that stopped
 * being true: the route bills when it accepts the request and refunds when
 * nothing worth keeping reached the browser, and the screen that is about to
 * say "we couldn't build a pack from that" was still holding the increment.
 *
 * Both take and return the nullable the state holds, so a caller passes the
 * function itself to `setUsage` rather than restating the null check. A null
 * allowance is a count that couldn't be taken (see `readAllowance`) and stays
 * null: a screen with nothing honest to draw does not start guessing at 1.
 *
 * The floor is not decoration. A meter cannot go below nothing used, the
 * sentence beside it would read "-1 of 3", and the bar's width is computed as
 * `used / quota` — a negative there is a CSS length no browser accepts, so the
 * bar would stop rendering rather than look wrong.
 */
export function spendOne(a: Allowance | null): Allowance | null {
  return a && { ...a, used: a.used + 1 };
}

/** @see spendOne — this is the half that gives one back. */
export function refundOne(a: Allowance | null): Allowance | null {
  return a && { ...a, used: Math.max(0, a.used - 1) };
}

/**
 * What a student has left of a monthly allowance — or nothing honest to say.
 *
 * `allowance` is null in three different situations, and they collapse here on
 * purpose, because every caller does the same thing with all three: draw
 * nothing and let the server have the last word.
 *
 *   - The plan couldn't be read. Guessing "free" would tell a subscriber they
 *     had run out of free packs they don't have and hand them an upgrade button
 *     for their own plan.
 *   - The plan's quota is infinite. "1 of ∞" is noise, and a bar that never
 *     fills invents a ceiling the plan doesn't have. Returning before the count
 *     also saves a query nobody would read.
 *   - The count failed. A count that didn't come back is not a month with
 *     nothing used, and the reassuring reading of it — "0 of 3 used" — is the
 *     one that costs the student the work they were about to do.
 *
 * Only the third is worth a line in the log, so it comes back in `error` and
 * the caller names its own screen in the message.
 *
 * `plan` comes back too, and is what a local refusal should branch on rather
 * than the finiteness of the quota. They agree today — free is the only plan
 * with a finite pack quota — but the sentence a refusal shows says "free packs"
 * and offers the free plan's upgrade, so the day a paid tier gets a finite
 * ceiling the copy has to be able to tell the difference.
 *
 * The three steps were written out on /upload and /solve and missing entirely
 * on /notes, which is the other screen that spends a pack: a free student
 * recorded a lecture that happens once and met the cap as a 403 afterwards.
 */
export async function readAllowance(
  client: SupabaseClient,
  userId: string,
  route: string,
  quotas: Record<string, number>,
): Promise<{ allowance: Allowance | null; plan: string | null; error: ReadFailure | null }> {
  const plan = await readPlan(client, userId);
  if (plan === null) return { allowance: null, plan: null, error: null };
  const quota = quotaFor(quotas, plan);
  if (!isFinite(quota)) return { allowance: null, plan, error: null };
  const { used, error } = await countThisMonth(client, userId, route);
  if (error) return { allowance: null, plan, error };
  return { allowance: { used, quota }, plan, error: null };
}
