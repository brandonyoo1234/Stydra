import { createHash } from "crypto";
import { type SupabaseClient } from "@supabase/supabase-js";
import { adminClient } from "@/lib/supabase-admin";
import { countedRows } from "@/lib/supabase-errors";
import { chargeUsage } from "@/lib/rate-limit";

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
 * One demo pack per visitor, ever — not per day.
 *
 * It used to be three a rolling day, which quietly made the demo an unlimited
 * free tier: nothing stopped a visitor generating three packs every day forever
 * and never signing up. One is a product decision the copy leans on — every
 * dictionary says "one free demo pack" in words, singular, so this is not a
 * knob to turn without rewriting ten languages of grammar. That is also why no
 * sentence interpolates it any more, and why it lives here rather than in
 * lib/demo-limits.ts: no client component needs the number, only the enforcer
 * does. `claimAnonPack` below also leans on it being one — a visitor has at
 * most one row to carry into their account.
 *
 * The global ceiling is still daily, and unlike this one it IS a knob: nothing
 * tells a visitor what it is — "the free demo has hit today's limit" names no
 * number — so no screen and no dictionary depends on it, and it can be raised
 * from the environment when a day's ad budget needs more headroom. See
 * `globalPerDay` below.
 */
export const ANON_PACKS_PER_IP = 1;

/** The ceiling used when nothing in the environment says otherwise. */
export const DEFAULT_GLOBAL_PER_DAY = 200;

/**
 * Read the global daily ceiling out of `ANON_TRY_GLOBAL_PER_DAY`.
 *
 * Split out as a pure function for one reason that is not style:
 * `tests/anon-quota.test.ts` imports `GLOBAL_PER_DAY` at module level, so the
 * const is fixed the moment the module is first loaded and no test can vary
 * the environment around it. The parser can be given every input directly, so
 * that is where the matrix lives.
 *
 * It reads plain digits and nothing else. Not `Number()`, which answers
 * `Infinity` to the string "Infinity" and turns the one limiter in this app
 * that fails closed into the one that spends without a ceiling; not
 * `parseInt`, which reads "200abc" as 200 and a stray unit as a number the
 * owner did not type. A value this cannot make sense of is not a reason to
 * lift the cap, so every one of them lands back on the default — the same
 * number that was hardcoded here before the variable existed, which is what
 * makes an unset (or fat-fingered) variable byte-identical to yesterday.
 *
 * Zero is accepted, and is the one value that reads as an instruction rather
 * than a mistake: it closes the demo entirely, which is the safe direction and
 * a kill switch the owner can reach without a code change.
 *
 * Budget math for whoever sets it: the ceiling times the cost of one demo
 * generation is the worst-case daily AI spend on the unauthenticated route.
 * At roughly a cent or two per pack, 200 is a few dollars a day and 500 is
 * under ten — pick the number the ad budget can survive losing, and keep it
 * finite. It is the circuit breaker, not a formality.
 */
export function globalPerDay(raw: string | undefined): number {
  if (raw === undefined) return DEFAULT_GLOBAL_PER_DAY;
  const digits = raw.trim();
  if (!/^\d+$/.test(digits)) return DEFAULT_GLOBAL_PER_DAY;
  const n = Number(digits);
  // Past 2^53 the digits stop round-tripping, so the number would no longer be
  // the one that was typed. Refusing is the closed direction.
  if (!Number.isSafeInteger(n)) return DEFAULT_GLOBAL_PER_DAY;
  return n;
}

export const GLOBAL_PER_DAY = globalPerDay(process.env.ANON_TRY_GLOBAL_PER_DAY);

/**
 * How many demos one IP may start in an hour, once the cap has a better
 * identity than an IP to count on.
 *
 * With the cookie switched on, `ip_hash` stops being the lifetime key and
 * becomes a velocity ceiling — the thing that stops a script, rather than the
 * thing that decides who has already had their demo. So it has to clear the
 * busiest honest minute this route will ever see: a mobile carrier's egress
 * address, carrying every ad click from that region at once. Twenty-five an
 * hour is far above any real burst at the spend this is built for and far
 * below what a loop would do in a minute.
 *
 * Raise it with `ANON_TRY_IP_PER_HOUR` if a campaign is big enough to bump it.
 * The budget math is the global ceiling's, not this one's: `GLOBAL_PER_DAY` is
 * what bounds the day's spend, and this only decides how fast one address may
 * spend a share of it.
 *
 * Parsed the same way, for the same reason: a value this cannot read is not a
 * reason to lift a cap, so it lands on the default.
 */
export const DEFAULT_IP_PER_HOUR = 25;

export function ipPerHour(raw: string | undefined): number {
  if (raw === undefined) return DEFAULT_IP_PER_HOUR;
  const digits = raw.trim();
  if (!/^\d+$/.test(digits)) return DEFAULT_IP_PER_HOUR;
  const n = Number(digits);
  if (!Number.isSafeInteger(n)) return DEFAULT_IP_PER_HOUR;
  return n;
}

export const IP_PER_HOUR = ipPerHour(process.env.ANON_TRY_IP_PER_HOUR);

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/**
 * The PostgREST answers that mean "this database has not had
 * db/anon-try-cookie.sql run on it yet".
 *
 * A deploy can reach production before the SQL does — it always can here,
 * because the SQL is a file the owner pastes into a dashboard. Refusing every
 * demo in between would turn a migration that hasn't happened yet into an
 * outage on the one page paid clicks land on. So a missing column falls back
 * to the IP-only cap, which is exactly what this route did yesterday.
 *
 * Only these two codes, and only these two: anything else is a database that
 * is answering, refusing, and meaning it.
 */
const NO_SUCH_COLUMN = new Set(["42703", "PGRST204"]);

function missingColumn(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && NO_SUCH_COLUMN.has(code);
}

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

export type DemoClaim =
  | { status: "ok"; attemptId: number | null }
  | { status: "global_limit" }
  | { status: "ip_limit" }
  /**
   * The hourly ceiling on one address, which is a different refusal from
   * "you have had your demo" and must not wear its sentence. The person it
   * catches has generally never seen this site: they are behind the same
   * carrier NAT as somebody who is looping. The route answers them with the
   * global-limit wording, which is true enough — a limit was hit and it was
   * not theirs — and our own log records which one it really was.
   */
  | { status: "ip_velocity" }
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
  anonId?: string | null,
  db?: SupabaseClient | null,
): Promise<DemoClaim> {
  // `??` would be wrong: an explicit null means "no credentials", not "use the
  // default". With no way to meter, we don't spend.
  const supabase = db === undefined ? adminClient("try") : db;
  if (!supabase) return { status: "unavailable" };

  const dayAgo = new Date(Date.now() - DAY_MS).toISOString();
  const hourAgo = new Date(Date.now() - HOUR_MS).toISOString();

  try {
    // Which identity the lifetime cap is counted on, and what the IP is then
    // for. Two shapes, and the second one is what this route has always done:
    //
    //   - With a cookie, the lifetime count is the visitor's own id and the IP
    //     is a velocity ceiling. This is what lets two people behind one
    //     carrier each have their demo.
    //   - Without one — `ANON_COOKIE_SECRET` unset, or a database that has not
    //     had db/anon-try-cookie.sql run on it — the lifetime count is the IP,
    //     with no hourly window and no second query. Byte for byte yesterday.
    const cookieCap = typeof anonId === "string" && anonId.length > 0;

    const lifetime = cookieCap
      ? supabase
          .from("anon_try_usage")
          .select("id", { count: "exact", head: true })
          .eq("anon_id", anonId)
      : // The per-IP count is deliberately NOT windowed: one demo per visitor,
        // ever. A rolling day here would re-open the demo every midnight, and
        // "more requires signup" would be a sentence with a 24-hour hole in it.
        // A claimed row (see claimAnonPack) still counts — carrying the demo
        // into an account is not the IP getting a fresh one.
        supabase
          .from("anon_try_usage")
          .select("id", { count: "exact", head: true })
          .eq("ip_hash", ipHash);

    const [{ count: ownCount, error: ownErr }, { count: globalCount, error: globalErr }] =
      await Promise.all([
        lifetime,
        supabase
          .from("anon_try_usage")
          .select("id", { count: "exact", head: true })
          .gte("created_at", dayAgo),
      ]);

    // The column isn't there yet. Everything below this line is the IP-only
    // path, so the way to run it is to call ourselves without the cookie.
    if (cookieCap && missingColumn(ownErr)) {
      console.warn("[try] anon_try_usage.anon_id is missing — run db/anon-try-cookie.sql; " +
        "until then the demo cap is one per IP, which is one per mobile carrier");
      return claimDemo(ipHash, null, supabase);
    }

    if (ownErr || globalErr) throw ownErr ?? globalErr;

    // A count nobody could read is not a count of zero. Read as zero, the caps
    // below became "0 >= 200" and "0 >= 1" — false, and false — so every
    // visitor passed, on the one endpoint in this app that spends money with no
    // account behind it, for as long as the header stayed unreadable. That is
    // the fail-open this file exists not to be.
    //
    // The rule lives in lib/supabase-errors.ts now, because it was true of this
    // file and false of every other counter in the app: the same response that
    // stops the demo dead was read by lib/usage-month.ts as a month with
    // nothing used in it. One response, one meaning.
    //
    // Thrown rather than returned, because the catch below is where "we can't
    // meter, so we don't spend" already lives, log and all.
    if (!countedRows(ownCount) || !countedRows(globalCount)) {
      throw new Error(
        `anon_try_usage answered without a usable count (own=${ownCount}, global=${globalCount})`,
      );
    }

    // Global first: when the whole day's budget is gone it doesn't matter whose
    // IP this is, and the message that says so is the more useful one.
    if (globalCount >= GLOBAL_PER_DAY) return { status: "global_limit" };
    if (ownCount >= ANON_PACKS_PER_IP) return { status: "ip_limit" };

    // The velocity ceiling, and only on the cookie path: without a cookie the
    // lifetime cap above is one-per-IP-ever, which is stricter than any hourly
    // number could be, so asking would be a second round trip to learn nothing.
    if (cookieCap) {
      const { count: burst, error: burstErr } = await supabase
        .from("anon_try_usage")
        .select("id", { count: "exact", head: true })
        .eq("ip_hash", ipHash)
        .gte("created_at", hourAgo);
      if (burstErr) throw burstErr;
      if (!countedRows(burst)) {
        throw new Error(`anon_try_usage answered without a usable velocity count (${burst})`);
      }
      if (burst >= IP_PER_HOUR) return { status: "ip_velocity" };
    }

    // This row is the only thing that moves either counter, and supabase-js
    // returns { error } rather than throwing — an unchecked insert that failed
    // would leave the demo uncapped for this IP and globally, on the one
    // endpoint that spends tokens with no account behind it.
    const row: { ip_hash: string; anon_id?: string } = { ip_hash: ipHash };
    if (cookieCap) row.anon_id = anonId as string;

    const { data: logged, error: logErr } = await supabase
      .from("anon_try_usage")
      .insert(row)
      .select("id");
    // Same fallback as the count above, and it has to be here too: a database
    // can refuse the column on the write even though the read got as far as
    // answering. Retried without the cookie rather than refused, because a
    // migration that has not happened is not a reason to turn the demo off.
    if (cookieCap && missingColumn(logErr)) {
      console.warn("[try] anon_try_usage.anon_id is missing on write — run db/anon-try-cookie.sql");
      return claimDemo(ipHash, null, supabase);
    }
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

/**
 * Fold a visitor's one anonymous demo pack into the account they went on to
 * make, so the free plan's monthly quota includes it.
 *
 * Without this, "try one free, then sign up" is quietly "try one free, then
 * sign up for three more" — the demo becomes a fourth free pack instead of a
 * preview of the first. The link is the IP: the anon table deliberately holds
 * nothing else a signup could be matched on. The generate route calls this
 * before its quota check, so the first pack after signup is when the demo
 * starts counting.
 *
 * How it settles, in order, each step a reason to stop quietly:
 *   1. A row already claimed by this user means the folding has happened —
 *      this is the every-request path, one indexed read.
 *   2. Otherwise the oldest unclaimed row for this IP is claimed, with the
 *      `claimed_by is null` filter doing the racing: two accounts signing up
 *      behind one NAT can both reach for the same row, and the second's update
 *      matches nothing. Matching nothing is losing, not an error.
 *   3. Only a claim that stuck writes the `api_usage` row — a "generate" like
 *      any other, which is what every quota and meter in the app reads. Claim
 *      first, charge second: if the charge fails the demo goes uncounted and
 *      the margin is ours to lose, where the other order can charge a student
 *      for a pack somebody else made.
 *
 * Fails OPEN top to bottom, unlike claimDemo above: everyone here has an
 * account, and bookkeeping must never block a generation. Same IP caveat as
 * any IP link — a visitor who tried on hotel wifi and signed up at home is
 * never matched, and their demo goes uncounted. That direction is fine.
 */
export async function claimAnonPack(
  userId: string,
  ipHash: string,
  anonId?: string | null,
  db?: SupabaseClient | null,
): Promise<void> {
  const supabase = db === undefined ? adminClient("try-claim") : db;
  if (!supabase) return;

  try {
    const { data: mine, error: mineErr } = await supabase
      .from("anon_try_usage")
      .select("id")
      .eq("claimed_by", userId)
      .limit(1);
    if (mineErr) throw mineErr;
    if (mine && mine.length > 0) return;

    // The cookie first, the IP second, and the second one is not a formality.
    //
    // An HttpOnly cookie set inside Instagram's in-app browser does not exist
    // in Safari on the same phone, and this app actively sends people through
    // that hop — the demo is generated in the webview and the account is made
    // in the real browser, which is two cookie jars and one person. The IP
    // fallback is what folds their demo in anyway. It is also the only path
    // that works for rows written before the cookie existed.
    //
    // Both lookups stay under the same `claimed_by is null` filter below, so
    // the race between two accounts signing up behind one NAT is decided the
    // same way it always was: by the update matching nothing.
    let id = anonId ? await oldestUnclaimed(supabase, "anon_id", anonId) : undefined;
    if (id === undefined) id = await oldestUnclaimed(supabase, "ip_hash", ipHash);
    if (id === undefined || id === null) return;

    const { data: claimed, error: claimErr } = await supabase
      .from("anon_try_usage")
      .update({ claimed_by: userId })
      .eq("id", id)
      .is("claimed_by", null)
      .select("id");
    if (claimErr) throw claimErr;
    if (!claimed || claimed.length === 0) return;

    const { error: chargeErr } = await chargeUsage(supabase, userId, "generate");
    if (chargeErr) throw chargeErr;
  } catch (error) {
    // Open, and out loud: a claim that silently stopped working is the demo
    // silently becoming a free extra pack again.
    console.error("[try] couldn't fold the anon demo into", userId, error);
  }
}

/**
 * The oldest row for one column's value that nobody has claimed, or undefined.
 *
 * Split out because it is called twice with different keys and the shape has
 * to be identical both times — including the `claimed_by is null` filter,
 * which is what stops the fallback handing back a row the cookie lookup has
 * already given to somebody else.
 *
 * A column the database doesn't have yet answers 42703, and that reads the
 * same as "nothing to claim": the caller falls through to the IP lookup, which
 * is what it would have done anyway.
 */
async function oldestUnclaimed(
  supabase: SupabaseClient,
  column: "anon_id" | "ip_hash",
  value: string,
): Promise<number | undefined> {
  const { data, error } = await supabase
    .from("anon_try_usage")
    .select("id")
    .eq(column, value)
    .is("claimed_by", null)
    .order("created_at", { ascending: true })
    .limit(1);
  if (error) {
    if (column === "anon_id" && missingColumn(error)) return undefined;
    throw error;
  }
  const id = data?.[0]?.id;
  return typeof id === "number" ? id : undefined;
}
