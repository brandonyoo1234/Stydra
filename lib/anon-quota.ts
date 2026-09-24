import { createHash } from "crypto";
import { type SupabaseClient } from "@supabase/supabase-js";
import { adminClient } from "@/lib/supabase-admin";
import { countedRows } from "@/lib/supabase-errors";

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
 * most one row to put their account's name on.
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
 * A typical demo is one to three cents (measured 2026-09-25: $0.012 for an
 * English lecture, $0.021-0.027 in Sinhala). The ceiling per demo is about
 * $0.026 for English prose and about $0.07 for a script that asks for Sinhala
 * and sends the heaviest input the excerpt lets through (9,005 tokens in, 3,000
 * out — max_tokens is capped at 3,000 in app/api/try, so no language goes past
 * it). So a scripted drain costs 200/day ≈ $5-14 and 500/day ≈ $13 (en) to
 * ~$36 (si). 0 closes the demo — pick the number the ad budget can survive
 * losing, and keep it finite. It is the circuit breaker, not a formality.
 */
export function globalPerDay(raw: string | undefined): number {
  return capFromEnv(raw, DEFAULT_GLOBAL_PER_DAY);
}

/**
 * The one parser behind every cap the environment can set. Plain digits or
 * the fallback — see `globalPerDay` for why nothing looser is allowed.
 */
function capFromEnv(raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const digits = raw.trim();
  if (!/^\d+$/.test(digits)) return fallback;
  const n = Number(digits);
  // Past 2^53 the digits stop round-tripping, so the number would no longer be
  // the one that was typed. Refusing is the closed direction.
  if (!Number.isSafeInteger(n)) return fallback;
  return n;
}

export const GLOBAL_PER_DAY = globalPerDay(process.env.ANON_TRY_GLOBAL_PER_DAY);

/**
 * How many demos one IP may start in an hour, once the cap has a better
 * identity than an IP to count on.
 *
 * With the cookie switched on, `ip_hash` stops being the lifetime key and
 * becomes a velocity ceiling — the thing that stops a script, rather than the
 * thing that decides who has already had their demo. The cookie is minted by
 * this server, but a script that simply never sends it back is handed a fresh
 * one on every request, so for a script the IP ceilings are the only caps
 * there are. At twenty-five an hour one address could drain the whole day's
 * global pool in eight hours, and every real visitor after that would be told
 * the demo had hit today's limit.
 *
 * Five an hour still clears an honest carrier or campus address at the spend
 * this is built for (a handful of ad clicks a day in total), and the photo
 * reads share it: a visitor who photographs two pages and builds their pack
 * is three rows.
 *
 * Raise it with `ANON_TRY_IP_PER_HOUR` if a campaign is big enough to bump it.
 * The budget math is the global ceiling's, not this one's: `GLOBAL_PER_DAY` is
 * what bounds the day's spend, and this only decides how fast one address may
 * spend a share of it.
 *
 * Parsed the same way, for the same reason: a value this cannot read is not a
 * reason to lift a cap, so it lands on the default.
 */
export const DEFAULT_IP_PER_HOUR = 5;

export function ipPerHour(raw: string | undefined): number {
  return capFromEnv(raw, DEFAULT_IP_PER_HOUR);
}

export const IP_PER_HOUR = ipPerHour(process.env.ANON_TRY_IP_PER_HOUR);

/**
 * How many demos (and photo reads) one IP may start in a rolling day.
 *
 * The hourly ceiling alone let a patient script take five an hour, all day —
 * 120 rows, most of the global pool, from one address. The day's ceiling is
 * what makes draining the pool cost a script twenty addresses instead of two.
 * Ten rather than five because the photo reads count here too and a campus
 * shares one address; raise it with `ANON_TRY_IP_PER_DAY`.
 *
 * Same parser, same one-way rule: nothing unreadable lifts it.
 */
export const DEFAULT_IP_PER_DAY = 10;

export function ipPerDay(raw: string | undefined): number {
  return capFromEnv(raw, DEFAULT_IP_PER_DAY);
}

export const IP_PER_DAY = ipPerDay(process.env.ANON_TRY_IP_PER_DAY);

/**
 * Say so, loudly, when the global ceiling turns a visitor away.
 *
 * Every refusal after that point is a paid click that saw nothing, and the
 * owner can only fix it (raise `ANON_TRY_GLOBAL_PER_DAY`, or find the script)
 * if something tells them. There is no pager in this app, so the alert is a
 * log line with a fixed tag a Vercel log alert can match on. Throttled per
 * instance so a script hammering a closed demo cannot bury the logs in it.
 * `now` is a parameter so the throttle can be tested without waiting on it.
 */
export const CEILING_ALERT_EVERY_MS = 5 * 60 * 1000;
let lastCeilingAlert = 0;

export function alertGlobalCeiling(route: "try" | "try-photo", now = Date.now()): void {
  if (now - lastCeilingAlert < CEILING_ALERT_EVERY_MS) return;
  lastCeilingAlert = now;
  console.error(
    `[try] ALERT demo_day_global: the global demo ceiling (${GLOBAL_PER_DAY}/day) is refusing ` +
      `visitors on /api/${route === "try" ? "try" : "try/photo"} — raise ANON_TRY_GLOBAL_PER_DAY ` +
      "or look for one address draining the pool",
  );
}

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

const DEFAULT_IP_SALT = "stydra-anon-try";
let warnedDefaultSalt = false;

/**
 * Salted so the table never holds a reversible IP. The salt is stable per
 * deployment; ANON_IP_SALT is optional but recommended — without it the default
 * above is public knowledge, and an IP is a small enough space to walk.
 *
 * Missing in production, that is said out loud, once per instance, rather
 * than refused: the default still meters the demo correctly, and refusing
 * would take down the page paid clicks land on. Nor is the default changed —
 * a new salt re-buckets every visitor, which hands each of them another demo.
 */
export function hashIp(ip: string): string {
  const configured = process.env.ANON_IP_SALT;
  const salt = configured ?? DEFAULT_IP_SALT;
  if (!configured && process.env.NODE_ENV === "production" && !warnedDefaultSalt) {
    warnedDefaultSalt = true;
    console.error("[anon-quota] ANON_IP_SALT is not set: demo IP hashes use the public default salt and can be reversed");
  }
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
  /** The rolling-day ceiling on one address. Worn the same way as the hourly one. */
  | { status: "ip_daily" }
  | { status: "unavailable" };

/**
 * Log this visitor's demo and then count it against every cap, in that order.
 *
 * The attempt is logged BEFORE the model is called, so a crash mid-generation
 * still counts — otherwise the cap is bypassed by hanging up early. The route
 * hands it back on the paths where nothing was spent.
 *
 * The row is also written before the counts are read, and the counts include
 * it. This is the same correction lib/rate-limit.ts already made for the
 * signed-in path: count-then-insert let every request in a parallel burst read
 * the same count before any of them had landed, so a dozen requests fired
 * together at a cap of one all passed. Here that meant one visitor could take
 * a dozen Sonnet calls out of the day's 200-call pool at once, and the next
 * real visitor off an advert was told the demo had hit today's limit.
 *
 * With the row first, the k-th request to be counted always sees at least k
 * rows, so no burst gets more than the cap through, and every comparison is
 * `>` where it used to be `>=`. A refused attempt gives its row straight back
 * — unlike the signed-in limiter, the cap here is one-per-visitor-for-ever, so
 * a row left behind would not cost somebody a minute, it would cost them the
 * only demo they will ever be offered.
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

  // Outside the try, because the catch has to be able to give it back: an
  // outage between the write and the counts is a demo nobody spent, and a
  // lifetime cap that kept it would be a visitor refused for ever over a
  // request that never reached the model.
  let attemptId: number | null = null;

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

    // The row before the counts — see the docblock. supabase-js returns
    // { error } rather than throwing, and an unchecked insert that failed would
    // leave the demo uncapped for this visitor and globally, on the one
    // endpoint that spends tokens with no account behind it.
    const row: { ip_hash: string; anon_id?: string } = { ip_hash: ipHash };
    if (cookieCap) row.anon_id = anonId as string;

    const { data: logged, error: logErr } = await supabase
      .from("anon_try_usage")
      .insert(row)
      .select("id");
    // A database that has not had db/anon-try-cookie.sql run on it refuses the
    // column, and a migration that has not happened is not a reason to turn the
    // demo off. Nothing was written, so there is nothing to give back.
    if (cookieCap && missingColumn(logErr)) {
      console.warn("[try] anon_try_usage.anon_id is missing on write — run db/anon-try-cookie.sql");
      return claimDemo(ipHash, null, supabase);
    }
    if (logErr) throw logErr;

    // The id is what makes a refund possible, and every refusal below needs
    // one. An insert that came back without one still counted — that is the
    // safe direction for the cap, and the visitor loses a demo they were about
    // to be refused anyway.
    const insertedId = logged?.[0]?.id;
    attemptId = typeof insertedId === "number" ? insertedId : null;

    /** Hand the row back and answer. Every refusal below goes through here. */
    const refuse = async (status: Exclude<DemoClaim["status"], "ok">): Promise<DemoClaim> => {
      await refundDemo(attemptId, supabase);
      return { status } as DemoClaim;
    };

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
      // The row is already written, and the call below writes its own. Give
      // this one back first or the retry counts the same visitor twice — on
      // the IP-only path that is the whole lifetime cap, so they would be
      // refused the demo they are still in the middle of asking for.
      await refundDemo(attemptId, supabase);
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
    // Both counts include this request's own row now, so the limit is the last
    // count that passes: `>` where the old count-then-insert said `>=`.
    if (globalCount > GLOBAL_PER_DAY) {
      alertGlobalCeiling("try");
      return refuse("global_limit");
    }
    if (ownCount > ANON_PACKS_PER_IP) return refuse("ip_limit");

    // The address ceilings, and only on the cookie path: without a cookie the
    // lifetime cap above is one-per-IP-ever, which is stricter than any hourly
    // or daily number could be, so asking would be round trips to learn nothing.
    if (cookieCap) {
      const address = await addressCounts(supabase, ipHash, hourAgo, dayAgo);
      if (address !== "ok") return refuse(address);
    }

    return { status: "ok", attemptId };
  } catch (error) {
    // The way the whole funnel goes dark, and the one that used to be silent:
    // no anon_try_usage table (db/anon-try.sql never run), a policy change,
    // Supabase down. Failing closed is right; failing closed without a word is
    // how it stays broken.
    console.error("[try] metering unavailable — demo disabled:", error);
    // Nothing was generated, and the row is now the only trace of a request
    // that never reached the model. Leaving it would charge a lifetime cap for
    // an outage: the visitor sees "try again", tries again, and is told they
    // have already had their one demo. Best effort, and it runs on its own
    // error handling, so a refund that also fails still answers "unavailable".
    await refundDemo(attemptId, supabase);
    return { status: "unavailable" };
  }
}

/**
 * The two ceilings on one address — this hour and this rolling day — asked
 * together, because both routes that spend ask both.
 *
 * Throws rather than answering on anything unreadable: both callers already
 * turn a throw into "unavailable", which is the fail-closed direction.
 */
async function addressCounts(
  supabase: SupabaseClient,
  ipHash: string,
  hourAgo: string,
  dayAgo: string,
): Promise<"ok" | "ip_velocity" | "ip_daily"> {
  const [{ count: burst, error: burstErr }, { count: daily, error: dailyErr }] =
    await Promise.all([
      supabase
        .from("anon_try_usage")
        .select("id", { count: "exact", head: true })
        .eq("ip_hash", ipHash)
        .gte("created_at", hourAgo),
      supabase
        .from("anon_try_usage")
        .select("id", { count: "exact", head: true })
        .eq("ip_hash", ipHash)
        .gte("created_at", dayAgo),
    ]);
  if (burstErr || dailyErr) throw burstErr ?? dailyErr;
  // A count nobody could read is not a count of zero — see claimDemo.
  if (!countedRows(burst) || !countedRows(daily)) {
    throw new Error(
      `anon_try_usage answered without a usable address count (hour=${burst}, day=${daily})`,
    );
  }
  // Both callers write their row before they ask, so these counts include the
  // request being decided and the limit is the last count that passes.
  if (burst > IP_PER_HOUR) return "ip_velocity";
  if (daily > IP_PER_DAY) return "ip_daily";
  return "ok";
}

/**
 * The other thing the demo spends money on: reading a photo of somebody's
 * notes before a single card exists.
 *
 * `/try` used to take a paste and nothing else, which meant the visitor whose
 * notes are a photograph — most of the phone audience an advert delivers — had
 * no way through the demo at all. The photo path fixes that and costs a vision
 * call, on the same unauthenticated endpoint, so it needs a cap of its own.
 *
 * It cannot be `claimDemo`. That one charges the lifetime cap, and the lifetime
 * cap is the pack: a visitor who photographs a page and then presses the button
 * would be told they had already used the free demo they were in the middle of
 * using. So this charges the two ceilings that bound the *spend* — the day's
 * global budget and the hourly one on the address — and never the one that
 * bounds the *visit*. The row it writes carries no `anon_id`, which is exactly
 * the shape `releaseDemo` leaves behind, minted that way instead of undone
 * afterwards.
 *
 * The address ceilings are asked unconditionally here, unlike in `claimDemo`,
 * where the no-cookie path is already one-per-IP-ever and more queries would
 * learn nothing. There is no lifetime cap on this path at all, so the hourly
 * and daily numbers are the only things standing between a script and a
 * vision bill.
 *
 * Fails closed, for the reason at the top of this file.
 */
export type DemoReadClaim =
  | { status: "ok"; attemptId: number | null }
  | { status: "global_limit" }
  | { status: "ip_velocity" }
  | { status: "ip_daily" }
  | { status: "unavailable" };

export async function claimDemoRead(
  ipHash: string,
  db?: SupabaseClient | null,
): Promise<DemoReadClaim> {
  const supabase = db === undefined ? adminClient("try-photo") : db;
  if (!supabase) return { status: "unavailable" };

  const dayAgo = new Date(Date.now() - DAY_MS).toISOString();
  const hourAgo = new Date(Date.now() - HOUR_MS).toISOString();

  // See claimDemo: outside the try so the catch can give it back.
  let attemptId: number | null = null;

  try {
    // The row first, then the counts that include it — the same correction as
    // claimDemo, and it matters more here. This path has no lifetime cap at
    // all, so the hourly and daily address ceilings are the only thing between
    // a script and a vision bill, and count-then-insert let a burst read the
    // same number and all pass it.
    //
    // `ip_hash` only. Writing `anon_id: null` explicitly would refuse the whole
    // request on a database that has not had db/anon-try-cookie.sql run on it,
    // and the column's default is already the value this row wants.
    const { data: logged, error: logErr } = await supabase
      .from("anon_try_usage")
      .insert({ ip_hash: ipHash })
      .select("id");
    if (logErr) throw logErr;

    const insertedId = logged?.[0]?.id;
    attemptId = typeof insertedId === "number" ? insertedId : null;

    /** Hand the row back and answer. Every refusal below goes through here. */
    const refuse = async (status: Exclude<DemoReadClaim["status"], "ok">): Promise<DemoReadClaim> => {
      await refundDemo(attemptId, supabase);
      return { status } as DemoReadClaim;
    };

    const [{ count: globalCount, error: globalErr }, address] = await Promise.all([
      supabase
        .from("anon_try_usage")
        .select("id", { count: "exact", head: true })
        .gte("created_at", dayAgo),
      addressCounts(supabase, ipHash, hourAgo, dayAgo),
    ]);

    if (globalErr) throw globalErr;
    // A count nobody could read is not a count of zero — see claimDemo.
    if (!countedRows(globalCount)) {
      throw new Error(`anon_try_usage answered without a usable count (global=${globalCount})`);
    }

    // Includes this request's own row, so `>` — see claimDemo.
    if (globalCount > GLOBAL_PER_DAY) {
      alertGlobalCeiling("try-photo");
      return refuse("global_limit");
    }
    if (address !== "ok") return refuse(address);

    return { status: "ok", attemptId };
  } catch (error) {
    console.error("[try] metering unavailable — photo reading disabled:", error);
    // Nothing was read, so the row is a vision call nobody made — see claimDemo.
    await refundDemo(attemptId, supabase);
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
 * Give a visitor their one demo back without giving the budget its money back.
 *
 * The case is narrow and it is the most expensive one in the funnel: the 200
 * went out, the stream opened, and then it carried no usable card — the
 * provider dropped after its headers, or iOS suspended the backgrounded
 * Instagram webview mid-flight. The page tells them "that didn't work, please
 * try again", which is an invitation, and the retry is met with "You've
 * already used your free demo pack" for a pack they never saw. That is a paid
 * click refused by a sentence that reads as a lie.
 *
 * `refundDemo` above is the wrong tool for it. That one deletes the row, and
 * the row is four counters at once: the lifetime cap, the hourly and daily
 * ceilings on the IP, and the global daily ceiling that bounds the day's AI
 * spend. Deleting it is only safe where nothing was spent — a refused body, a
 * missing key, an upstream that said no — which is exactly what the file
 * header promises: "to move the counter back you have to make requests that
 * cost us nothing to begin with". An empty stream is not one of those. It
 * costs tokens, and a visitor who could delete the row by making the model
 * emit nothing would have an unmetered public endpoint.
 *
 * So this gives back one of the four. Clearing `anon_id` drops the row out of
 * the lifetime count, which is `eq("anon_id", …)` — the visitor may try again.
 * `ip_hash` and `created_at` are untouched, so the address ceilings and the
 * global daily ceiling all still count it: a script looping on empty output
 * spends its hourly and daily allowance exactly as before, and gets nothing
 * back for it.
 *
 * It does nothing without the cookie (`ANON_COOKIE_SECRET` unset, or
 * db/anon-try-cookie.sql not yet run), because on that path the lifetime cap
 * is counted on `ip_hash` and there is no way to release it that does not also
 * release the velocity ceiling this depends on. That path is one demo per IP
 * ever — the carrier-NAT problem the cookie exists to fix — so the fix for the
 * visitor there is the migration, not a wider refund here.
 *
 * Best effort, like the refund: a release that fails costs the visitor a retry
 * and nothing else, and the request it belongs to has already been answered.
 */
export async function releaseDemo(
  attemptId: number | null,
  anonId: string | null | undefined,
  db?: SupabaseClient | null,
): Promise<void> {
  if (attemptId === null) return;
  // Nothing to clear: see above. Checked before the client is built so the
  // no-cookie path costs no round trip at all.
  if (typeof anonId !== "string" || anonId.length === 0) return;
  const supabase = db === undefined ? adminClient("try-release") : db;
  if (!supabase) return;

  const { error } = await supabase
    .from("anon_try_usage")
    .update({ anon_id: null })
    .eq("id", attemptId);
  if (!error) return;
  // The claim can have fallen back to the IP-only path mid-request when the
  // column turned out to be missing (see claimDemo), in which case there was
  // never an anon_id on this row and this write was never going to land.
  // Already said once, loudly, by the fallback itself.
  if (missingColumn(error)) return;
  console.error("[try] couldn't release attempt", attemptId, error);
}

/**
 * Put the name of the account a visitor went on to make on their one
 * anonymous demo row — and nothing more.
 *
 * It used to do more. It wrote a "generate" row into `api_usage` for the
 * claimed demo, so the free plan's monthly packs began with one already used.
 * That made "one free pack — no signup" a sentence with a catch in it: the
 * demo plus the same notes built properly was two used, which is exactly where
 * the upgrade nudge fires, on an account whose first real pack had just
 * arrived. The demo is a preview of the first pack, not one of the free plan's
 * packs, and the abuse it was charged to prevent is already bounded where it
 * belongs — by `claimDemo`'s one-per-visitor lifetime cap and the address and
 * global ceilings above. The row stays in `anon_try_usage` for those; nothing
 * here touches a quota any more.
 *
 * By the cap cookie and nothing else. It also used to fall back to the IP,
 * and on campus wifi or a carrier's NAT — where most of this app's students
 * are — the oldest unclaimed row behind an IP is usually somebody else's. A
 * fallback that finds a stranger's demo is worse than finding none, so a
 * visitor whose cookie did not make the trip (the Instagram webview to Safari
 * hop) simply has no row claimed. The only thing lost is a join for analytics.
 *
 * What the claim is still for: `claimed_by` is how a demo is read back as the
 * account it became. The `claimed_by is null` filter decides a race the same
 * way it always did — the second update matches nothing, and matching nothing
 * is losing, not an error. No pre-read of "have I claimed one already": a row
 * this account claimed is no longer unclaimed, so the lookup below already
 * finds nothing, and a request without the cookie costs no round trip at all.
 *
 * Fails OPEN top to bottom, unlike claimDemo above: everyone here has an
 * account, and bookkeeping must never block a generation.
 */
export async function claimAnonPack(
  userId: string,
  anonId: string | null | undefined,
  db?: SupabaseClient | null,
): Promise<void> {
  // Checked before the client is built, so the common request — no cap
  // cookie — costs nothing.
  if (typeof anonId !== "string" || anonId.length === 0) return;
  const supabase = db === undefined ? adminClient("try-claim") : db;
  if (!supabase) return;

  try {
    const { data, error: findErr } = await supabase
      .from("anon_try_usage")
      .select("id")
      .eq("anon_id", anonId)
      .is("claimed_by", null)
      .order("created_at", { ascending: true })
      .limit(1);
    if (findErr) {
      // A database that has not had db/anon-try-cookie.sql run on it has no
      // cookie rows to claim, which is the same as having none.
      if (missingColumn(findErr)) return;
      throw findErr;
    }
    const id = data?.[0]?.id;
    if (typeof id !== "number") return;

    const { error: claimErr } = await supabase
      .from("anon_try_usage")
      .update({ claimed_by: userId })
      .eq("id", id)
      .is("claimed_by", null)
      .select("id");
    if (claimErr) throw claimErr;
  } catch (error) {
    console.error("[try] couldn't link the anon demo to", userId, error);
  }
}
