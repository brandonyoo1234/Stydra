import { createHash } from "crypto";
import { type SupabaseClient } from "@supabase/supabase-js";
import { adminClient } from "@/lib/supabase-admin";
import { PER_IP_PER_DAY } from "@/lib/demo-limits";

/**
 * The spending cap on the free demo — the only place in this app that calls a
 * paid model with no account behind it.
 *
 * Every other limiter here fails OPEN, so a hiccup never blocks a paying
 * customer. This one fails CLOSED, and the asymmetry is the whole point: an
 * unmetered public AI endpoint is a billing incident waiting to happen, and the
 * cost of being wrong in the other direction is a visitor seeing "temporarily
 * unavailable" on a free demo. That inversion is easy to undo by accident while
 * "fixing" an error path to match the routes next door, which is why the
 * branches are tested rather than just commented.
 *
 * Lives apart from app/api/try/route.ts so the caps can be exercised without a
 * live database. The route keeps the wording of every refusal; this file only
 * decides which refusal it is.
 */

/**
 * The per-visitor cap is defined in lib/demo-limits.ts and re-exported here, so
 * every caller that already reads it from this module keeps working.
 *
 * It moved because it is the one cap the page says out loud — "no account
 * needed, N free demos a day", under the button — so /try has to be able to
 * read it, and /try is a client component. This module cannot be imported from
 * one: it reaches the service-role Supabase client. Copying the number into a
 * client-safe file would be two rules again, which is the whole thing
 * lib/demo-limits.ts exists to stop.
 *
 * The global ceiling stays here. Nothing tells a visitor what it is — "the free
 * demo has hit today's limit" names no number — so no screen depends on it.
 */
export { PER_IP_PER_DAY };
export const GLOBAL_PER_DAY = 200;

const DAY_MS = 24 * 60 * 60 * 1000;

/** First hop in x-forwarded-for is the real client on Vercel. */
export function clientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

/**
 * Salted so the table never holds a reversible IP. The salt is stable per
 * deployment; ANON_IP_SALT is optional but recommended — without it the default
 * below is public knowledge, and an IP is a small enough space to walk.
 */
export function hashIp(ip: string): string {
  const salt = process.env.ANON_IP_SALT ?? "stydra-anon-try";
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex");
}

/**
 * Is this an answer a cap can be compared against? Only a finite number is —
 * `null` (no readable Content-Range) and NaN (a total of `*`) are both the
 * database declining to say, and comparing either one lets everybody through.
 */
function counted(count: number | null): count is number {
  return typeof count === "number" && Number.isFinite(count);
}

export type DemoClaim =
  | { status: "ok"; attemptId: number | null }
  | { status: "global_limit" }
  | { status: "ip_limit" }
  | { status: "unavailable" };

/**
 * Count this visitor's demo against both caps and log it, in that order.
 *
 * The attempt is logged BEFORE the model is called, so a crash mid-generation
 * still counts — otherwise the cap is bypassed by hanging up early. The route
 * hands it back on the paths where nothing was spent.
 *
 * @param db the seam for tests. Callers leave it out and get the service-role
 *   client; passing null is how a test says "the environment has no key".
 */
export async function claimDemo(
  ipHash: string,
  db?: SupabaseClient | null,
): Promise<DemoClaim> {
  // `??` would be wrong: an explicit null means "no credentials", not "use the
  // default". With no way to meter, we don't spend.
  const supabase = db === undefined ? adminClient("try") : db;
  if (!supabase) return { status: "unavailable" };

  const dayAgo = new Date(Date.now() - DAY_MS).toISOString();

  try {
    const [{ count: ipCount, error: ipErr }, { count: globalCount, error: globalErr }] =
      await Promise.all([
        supabase
          .from("anon_try_usage")
          .select("id", { count: "exact", head: true })
          .eq("ip_hash", ipHash)
          .gte("created_at", dayAgo),
        supabase
          .from("anon_try_usage")
          .select("id", { count: "exact", head: true })
          .gte("created_at", dayAgo),
      ]);

    if (ipErr || globalErr) throw ipErr ?? globalErr;

    // A count nobody could read is not a count of zero. supabase-js doesn't
    // count anything itself — it asks for `Prefer: count=exact` and parses the
    // total out of the Content-Range header. A response without a readable one
    // is `{ count: null, error: null }`, and a header whose total is `*` parses
    // to NaN, which is a `number` and still not an answer. Neither says the
    // table is empty; both say nobody could see how full it is. Read as zero,
    // the caps below became "0 >= 200" and "0 >= 3" — false, and false — so
    // every visitor passed, on the one endpoint in this app that spends money
    // with no account behind it, for as long as the header stayed unreadable.
    // That is the fail-open this file exists not to be.
    //
    // The rule is the one the comparisons need, not a list of bad values: a cap
    // can only be enforced against a finite number.
    //
    // Thrown rather than returned, because the catch below is where "we can't
    // meter, so we don't spend" already lives, log and all.
    if (!counted(ipCount) || !counted(globalCount)) {
      throw new Error(
        `anon_try_usage answered without a usable count (ip=${ipCount}, global=${globalCount})`,
      );
    }

    // Global first: when the whole day's budget is gone it doesn't matter whose
    // IP this is, and the message that says so is the more useful one.
    if (globalCount >= GLOBAL_PER_DAY) return { status: "global_limit" };
    if (ipCount >= PER_IP_PER_DAY) return { status: "ip_limit" };

    // This row is the only thing that moves either counter, and supabase-js
    // returns { error } rather than throwing — an unchecked insert that failed
    // would leave the demo uncapped for this IP and globally, on the one
    // endpoint that spends tokens with no account behind it.
    const { data: logged, error: logErr } = await supabase
      .from("anon_try_usage")
      .insert({ ip_hash: ipHash })
      .select("id");
    if (logErr) throw logErr;

    // The id is what makes a refund possible. If the insert somehow came back
    // without one the attempt still counted — that's the safe direction.
    const id = logged?.[0]?.id;
    return { status: "ok", attemptId: typeof id === "number" ? id : null };
  } catch (error) {
    // The way the whole funnel goes dark, and the one that used to be silent:
    // no anon_try_usage table (db/anon-try.sql never run), a policy change,
    // Supabase down. Failing closed is right; failing closed without a word is
    // how it stays broken.
    console.error("[try] metering unavailable — demo disabled:", error);
    return { status: "unavailable" };
  }
}

/** Give back an attempt that provably spent nothing. Best effort. */
export async function refundDemo(
  attemptId: number | null,
  db?: SupabaseClient | null,
): Promise<void> {
  if (attemptId === null) return;
  const supabase = db === undefined ? adminClient("try-refund") : db;
  if (!supabase) return;

  const { error } = await supabase.from("anon_try_usage").delete().eq("id", attemptId);
  // Failing to refund is not a failure of the request — the visitor still gets
  // their error message, just with one demo fewer. Worth knowing about, though:
  // silently, it would look like the cap counting attempts nobody made.
  if (error) console.error("[try] couldn't refund attempt", attemptId, error);
}
