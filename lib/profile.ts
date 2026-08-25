import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import type { ReadFailure } from "@/lib/supabase-errors";
import { updateOrInsert } from "@/lib/upsert";
import { PLANS, planRank } from "@/lib/plan";
import { chunkIds } from "@/lib/paged";

/**
 * The caller's column list, plus `plan` if it wasn't already asked for.
 *
 * `*` already has it. Anything else is a comma-separated list of plain column
 * names on this table — no aliases, no embedded resources — so the boundaries
 * are commas and the ends of the string.
 */
const withPlan = (columns: string) =>
  columns === "*" || /(^|,)\s*plan\s*(,|$)/.test(columns) ? columns : `${columns}, plan`;

/**
 * The columns that decide which of a user's duplicate rows is *them*, in order.
 *
 * Taken from db/profiles-unique.sql, which collapses the duplicates and picks
 * the survivor by plan, then by whether the row actually holds profile data —
 * "prefer the one that actually has profile data, then the oldest". These are
 * that middle clause, in the order it lists them, and
 * tests/duplicate-profile-order.test.ts reads the migration to check they still
 * are. The two have to agree: if the app shows one row and the merge keeps the
 * other, a student's name and avatar change on the day somebody runs a SQL file.
 *
 * That test reads the migration for these three column *names*. The rest of the
 * ORDER BY — the plan buckets above them, the emptiness test inside each of
 * them, the age and the key below them — is read by
 * tests/duplicate-profile-merge.test.ts, which runs the whole clause against
 * `compareProfileRows` over a corpus of duplicates. Three rungs had drifted by
 * the time anybody looked.
 */
const FILLED_FIRST = ["username", "avatar_url", "customer_portal_url"] as const;

/** A column that answers something, as opposed to one that is simply blank. */
const filled = (value: unknown) => value !== null && value !== undefined && value !== "";

/**
 * Ascending, and total: `undefined` sorts last, so a column nobody asked for
 * cannot decide anything.
 *
 * Compared rather than subtracted. `a - b` is the ordinary spelling and it has
 * a hole in it exactly where this file needs one least: `planRank` answers
 * `Infinity` for a tier this repo has never heard of, and `Infinity - Infinity`
 * is `NaN`, which is neither less than nor greater than zero. Two rows on a
 * plan sold after this code was written would have compared "no answer" and
 * fallen straight back to the order they arrived in.
 */
function ascending(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === undefined || a === null) return 1;
  if (b === undefined || b === null) return -1;
  if (typeof a === "number" && typeof b === "number") return a < b ? -1 : a > b ? 1 : 0;
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}

/**
 * Which of two rows for the same user is the one to show. Negative means `a`.
 *
 * A duplicate profile row is a real state — four writers create profiles and
 * none of them could rely on a unique index until db/profiles-unique.sql was
 * run — so something has to choose, and the one thing it must not choose by is
 * the order the rows arrived in. PostgREST promises no order without an ORDER
 * BY, and an UPDATE writes the new tuple at the end of the heap, so "first row
 * wins" means a friend is drawn as "ana" with her avatar on one load and as
 * "No username set" with the mortarboard on the next — and can be named one
 * thing on the leaderboard and another on the friends list in the same minute.
 * On the leaderboard the name is also the tie-break, so two friends level on XP
 * swap places between loads for a reason the board cannot name.
 *
 * Ranking by plan alone was that same bug wearing a fix. `readProfiles` ranked
 * duplicates with `planRank(row.plan)`, but none of its three callers selects
 * `plan` — another student's tier is deliberately none of this browser's
 * business — so every row ranked equal, the strict `>` never fired, and the
 * winner was whichever row PostgREST happened to return first. A test that
 * passed `plan` explicitly checked a call the app never makes.
 *
 * So: plan first, exactly as before; then the row that actually says something,
 * because a blank duplicate beside a filled one is not evidence that the
 * student cleared their name; then the oldest, which is the row the rest of
 * their history was written alongside; then the row itself, so that whatever
 * this is given, the answer does not depend on the order it was given in.
 */
export function compareProfileRows<T extends Record<string, unknown>>(a: T, b: T): number {
  // Descending: the strongest plan first. Through `ascending` for the reason
  // written on it — two unrecognised tiers subtract to NaN.
  const byPlan = -ascending(planRank(a.plan), planRank(b.plan));
  if (byPlan !== 0) return byPlan;

  for (const column of FILLED_FIRST) {
    const byFilled = -ascending(Number(filled(a[column])), Number(filled(b[column])));
    if (byFilled !== 0) return byFilled;
  }

  const byAge = ascending(a.created_at, b.created_at);
  if (byAge !== 0) return byAge;
  const byId = ascending(a.id, b.id);
  if (byId !== 0) return byId;

  // Last resort, and the reason there is one: two rows can be equal under every
  // key above — a pair of blank rows on no plan is the commonest duplicate
  // there is — and falling back to arrival order there is the whole defect,
  // reached by a caller doing nothing wrong.
  return ascending(JSON.stringify(a), JSON.stringify(b));
}

/**
 * Read a user's profile. The single sanctioned way to do it from the client.
 *
 * Deliberately not .single(). PostgREST answers .single() with PGRST116 for
 * "more than one row" exactly as it does for "no rows", so every screen that
 * used it read a user with duplicate profile rows as having no profile at all
 * — which for a plan check means showing a paying subscriber the upgrade wall
 * for the features they bought, on every screen at once, with nothing logged.
 *
 * When there are duplicates the strongest plan wins. A paid row is evidence of
 * a purchase; a free row sitting next to it is not evidence of a refund. An
 * unrecognised plan name outranks Max for the same reason: a tier added later
 * should not lock its subscribers out until this file learns about it. Two rows
 * on the same plan are decided by `compareProfileRows` rather than by which one
 * arrived first — a `reduce` keeping `best` on a tie is arrival order spelled
 * as arithmetic.
 *
 * `plan` is added to `columns` if the caller left it out, because otherwise
 * that ordering is over a column nobody asked for: every row ranks the same and
 * the winner is whichever one PostgREST returned first. Three screens had left
 * it out — the language a student picked, and the username check that decides
 * whether they are marched back through onboarding — and none of them had any
 * reason to know that reading one more column was what made the read
 * deterministic. This is one user's own row, which is the only reason adding a
 * column here is free: `readProfiles` reads other people's and deliberately
 * doesn't.
 *
 * A null row with a null error means the user genuinely has no profile yet.
 */
export async function readProfile<T extends Record<string, unknown>>(
  client: SupabaseClient,
  userId: string,
  columns = "*"
): Promise<{ row: T | null; error: PostgrestError | null }> {
  const { data, error } = await client
    .from("profiles")
    .select(withPlan(columns))
    .eq("user_id", userId);
  if (error) return { row: null, error };

  const rows = (data ?? []) as unknown as T[];
  if (rows.length === 0) return { row: null, error: null };

  return {
    row: rows.reduce((best, row) => (compareProfileRows(row, best) < 0 ? row : best)),
    error: null,
  };
}

/**
 * The same read for several users at once, keyed by user id.
 *
 * The friends list called `readProfile` once per row, awaited in sequence — one
 * network round trip per friend, in order, before the list could render. The
 * leaderboard already batched the same read with `.in(...)`, but then picked a
 * row with `.find()`, which takes whichever duplicate PostgREST happened to
 * return first. Same read, two behaviours, neither matching `readProfile`.
 *
 * Duplicates resolve exactly as they do above, through `compareProfileRows` —
 * and that mattered here first. This is the read that never asks for `plan`, so
 * ranking by plan was ranking by nothing, and the row a friend was drawn from
 * was still whichever one PostgREST returned first.
 *
 * `columns` must include `user_id` — that's the key. Asking for a column list
 * without it gets you an empty map, not an exception, which is the failure this
 * sentence exists to prevent.
 *
 * Chunked, because every id is named in the request URL and this is the read
 * whose id list grows with how popular someone is: it is called with a friend
 * list, a leaderboard's worth of people, and a pack's members. See ID_CHUNK.
 */
export async function readProfiles<T extends Record<string, unknown>>(
  client: SupabaseClient,
  userIds: readonly string[],
  columns = "*"
): Promise<{ rows: Map<string, T>; error: PostgrestError | null }> {
  const ids = [...new Set(userIds)];
  // `chunkIds` of nothing is no chunks, so an empty input costs no request:
  // `.in("user_id", [])` is a valid query that always matches nothing — a round
  // trip to learn what the empty input already said.
  const best = new Map<string, T>();

  for (const chunk of chunkIds(ids)) {
    const { data, error } = await client.from("profiles").select(columns).in("user_id", chunk);
    // The map is dropped rather than returned half-filled. Every caller now
    // treats an error as "I don't know who these people are" and says so; a
    // partial map alongside an error invites reading the part that arrived,
    // and a missing entry here renders as "No username set".
    if (error) return { rows: new Map(), error };

    for (const row of (data ?? []) as unknown as T[]) {
      if (typeof row.user_id !== "string") continue;
      const current = best.get(row.user_id);
      if (!current || compareProfileRows(row, current) < 0) best.set(row.user_id, row);
    }
  }

  return { rows: best, error: null };
}

/**
 * One row per person, in the order the people were first seen.
 *
 * The friends search matches on the name, not the id: `ilike` on `username`,
 * so it doesn't know which ids it will get back and it cannot key the read by
 * them. What it gets back for a student with duplicate profile rows is two
 * rows for one person — two cards, two Add buttons of which the second appears
 * to do nothing, and two of the ten result slots — so something has to collapse
 * them, and this is it.
 *
 * Which of the two survives is the part that used to be left to chance. This
 * kept the first row it walked, and its reasoning was that the search must not
 * ask for `plan` — another student's tier is not this browser's business — so
 * there was nothing to rank by. That was true of the plan-only ranking it was
 * written beside, and `compareProfileRows` exists because it was the same bug
 * wearing a fix: it ranks by plan *and then* by which row actually says
 * something, by age, and finally by the rows' own contents, so a read that
 * never asked for `plan` still gets a decision made out of what it did ask for.
 *
 * So the search now draws a person from the same row `readProfiles` draws them
 * from on the friends list two panels away, and the same row
 * db/profiles-unique.sql keeps when the duplicates are collapsed. Before, it
 * drew them from whichever row PostgREST returned first — and PostgREST
 * promises no order without an ORDER BY, while an UPDATE writes the new tuple
 * at the end of the heap. So the person a student was looking for came up as
 * "ana" with her avatar in the search and "No username set" with the
 * mortarboard on the friends list in the same minute, and swapped over on the
 * next search of the same name. The card's position moved with it: the list is
 * ranked by how well the drawn row's name answers the query and then cut to
 * ten, so an exact match surviving as the other row's partial one is the
 * student being told nobody has the username they just typed.
 *
 * The output order is left alone — first seen, first drawn — because the caller
 * ranks this list afterwards and must still be handed the list it read.
 *
 * Rows with no usable `user_id` are dropped rather than kept: that field is the
 * React key, and it is what the Add button sends back.
 */
export function oneRowPerUser<T extends Record<string, unknown>>(rows: readonly T[]): T[] {
  const best = new Map<string, T>();
  for (const row of rows) {
    const id = row.user_id;
    if (typeof id !== "string" || !id) continue;
    const held = best.get(id);
    // set() on a key the map already holds keeps its position, so the people
    // still come back in the order they were first seen in.
    if (!held || compareProfileRows(row, held) < 0) best.set(id, row);
  }
  return [...best.values()];
}

/**
 * The user's plan, defaulting to free. Null only when the read itself failed —
 * which callers should treat as "unknown", never as "free". Locking someone out
 * of what they pay for because a query timed out is the worse mistake.
 *
 * A string, not a `Plan`. What is in that column is whatever the Lemon Squeezy
 * webhook wrote, and `as Plan` was a promise this function is in no position to
 * make: it made every screen's `plan === "pro" || plan === "max"` look like it
 * covered every case, so a tier sold before this repo heard of it was padlocked
 * out of the features it was sold, offered a second checkout for the plan it
 * already had, and labelled Free on its own profile. `isPlan` in lib/plan.ts is
 * the narrowing, for the labels that genuinely need one; `planRank` is what
 * decides access, and it has an answer for a name nobody here recognises.
 */
export async function readPlan(
  client: SupabaseClient,
  userId: string
): Promise<string | null> {
  const { row, error } = await readProfile<{ plan?: string }>(client, userId, "plan");
  if (error) return null;
  return row?.plan || "free";
}

/** Postgres unique violation. `profiles.username` has its own unique index, so
 *  a write can still lose the race a check-first read said it had won. */
export const DUPLICATE_KEY = "23505";

/**
 * Is this username already somebody else's?
 *
 * Both callers used `.single()` for this, which is wrong twice over. PostgREST
 * answers it with PGRST116 for "more than one row" as well as "no rows", so a
 * name already held twice reported as free; and the read's error was dropped,
 * so a timeout also reported as free. Both then failed on the unique index with
 * a message the user couldn't act on.
 *
 * Matching is exact, like the index — checking case-insensitively here would
 * promise a uniqueness the database doesn't enforce.
 *
 * A failed read is reported, not swallowed: the caller can't tell the user a
 * name is available when it doesn't know.
 */
export async function isUsernameTaken(
  client: SupabaseClient,
  username: string,
  exceptUserId?: string
): Promise<{ taken: boolean; error: PostgrestError | null }> {
  // One row is the whole answer, and `.limit(1)` is what says so. The caller
  // asks whether the name is free, not how many people have it, and there is no
  // unique index on `profiles.username` to make the answer one row anyway — so
  // without the bound this is a read of every profile sharing a name, fetched
  // in full to be counted and thrown away. Written as two chains rather than one
  // with a branch in the middle because `.limit()` hands back a builder that has
  // no `.neq()` on it, and the bound has to be last.
  const rows = exceptUserId
    ? client.from("profiles").select("user_id").eq("username", username)
        .neq("user_id", exceptUserId).limit(1)
    : client.from("profiles").select("user_id").eq("username", username).limit(1);
  const { data, error } = await rows;
  if (error) return { taken: false, error };
  return { taken: (data ?? []).length > 0, error: null };
}

/**
 * Write fields onto a user's profile, creating the row if it isn't there yet.
 *
 * The single sanctioned way to write `profiles` — a bare insert or update from
 * a page is how the duplicate rows got there. Four places used to do it by
 * hand, and buying Pro with the profile page open was enough to leave a user
 * with two rows, which silently voids the subscription on every surface at
 * once. See lib/upsert.ts for the mechanism and db/profiles-unique.sql for the
 * full chain.
 *
 * `created` is only meaningful when `error` is null.
 */
export async function saveProfile(
  client: SupabaseClient,
  userId: string,
  fields: Record<string, unknown>
): Promise<{ error: ReadFailure | null; created: boolean }> {
  return updateOrInsert(client, "profiles", { user_id: userId }, fields);
}

/**
 * PostgREST for a column that isn't there — 42703 from Postgres when it's named
 * in a filter, PGRST204 from the client's schema cache when it's in the payload.
 * Either one means a migration this deployment expects hasn't been run yet.
 */
const NO_SUCH_COLUMN = new Set(["42703", "PGRST204"]);

/**
 * Write a profile with some columns that may not exist yet.
 *
 * `fields` is what the caller came to write; `optional` is what it would like
 * to write alongside — today, the attribution columns db/profile-attribution.sql
 * adds. One call when the columns are there, which is the point: the username
 * and the campaign that produced it land in the same write, so onboarding never
 * touches `profiles` twice and never races itself into a duplicate row.
 *
 * When the migration has not been run, PostgREST refuses the whole payload
 * (`PGRST204` from the schema cache, `42703` from Postgres) and the write that
 * mattered would fail with it — a deploy that reached production before the SQL
 * did would refuse every new account a username. So that one error, and only
 * that one, is retried with the optional half dropped. Every other failure is
 * the caller's to handle exactly as before.
 *
 * `degraded` says the retry happened, so the caller can say which file to run.
 */
export async function saveProfileWithOptional(
  client: SupabaseClient,
  userId: string,
  fields: Record<string, unknown>,
  optional: Record<string, unknown>,
): Promise<{ error: ReadFailure | null; created: boolean; degraded: boolean }> {
  if (Object.keys(optional).length === 0) {
    return { ...(await saveProfile(client, userId, fields)), degraded: false };
  }
  const first = await saveProfile(client, userId, { ...fields, ...optional });
  if (!first.error || !NO_SUCH_COLUMN.has(first.error.code ?? "")) {
    return { ...first, degraded: false };
  }
  return { ...(await saveProfile(client, userId, fields)), degraded: true };
}

/** The column db/plan-updated-at.sql adds. Named once: the filter and the
 *  payload below have to agree, and a typo in either is silent. */
export const PLAN_UPDATED_AT = "plan_updated_at";

/** The column db/plan-subscription.sql adds, for the same reason. */
export const PLAN_SUBSCRIPTION_ID = "plan_subscription_id";

/**
 * "This event still owns the plan, or it isn't taking anything away."
 *
 * The watermark orders events inside one subscription and is exactly wrong
 * across two. A student on Pro who buys Max from an upgrade wall has two, and
 * cancelling the Pro one then sends an expiry whose timestamp is genuinely the
 * newest thing on the row — so it passes the watermark and sets a Max customer
 * to free. A Pro renewal does the same thing more quietly, demoting them a
 * tier without anybody cancelling anything.
 *
 * So an event may lower the plan only when it comes from the subscription that
 * granted it. Two deliberate escapes, both fail-open:
 *
 *   - A null id means we don't know which subscription this plan came from,
 *     which is true of every row predating db/plan-subscription.sql and of any
 *     plan set by hand. Refusing those would keep cancelled accounts paid-up
 *     forever.
 *   - An event that grants the same tier or a stronger one is never checked at
 *     all, so an upgrade is never held back by the subscription it replaces —
 *     and it takes over the record, which is what makes the next expiry from
 *     the old one land on the right side of this.
 *
 * `plan` is the tier the event grants; the recorded plan is compared against
 * the plans that tier is at least as strong as. A name planRank doesn't know
 * ranks above max, so it is in no list and the check passes — a tier added
 * above Max must not have its subscribers downgraded by this file's ignorance.
 */
function ownsOrRaises(subscriptionId: string, plan: string): string {
  const notStronger = PLANS.filter((p) => planRank(p) <= planRank(plan));
  return (
    `${PLAN_SUBSCRIPTION_ID}.is.null,${PLAN_SUBSCRIPTION_ID}.eq."${subscriptionId}",` +
    `plan.is.null,plan.in.(${notStronger.map((p) => `"${p}"`).join(",")})`
  );
}

/**
 * Write a subscription's effect on a profile, unless something newer is already
 * recorded there.
 *
 * The Lemon Squeezy webhook used to apply whatever arrived. Lemon Squeezy
 * retries a failed delivery by re-sending the original payload, so an expiry
 * that failed can land *after* the resubscription that replaced it and set a
 * paying customer to free — nothing corrects that until the next renewal weeks
 * later. See db/plan-updated-at.sql for the full sequence.
 *
 * `at` is the event's own timestamp (subscriptionUpdatedAt in lib/subscription).
 * It is compared inside the UPDATE's filter, not read first and compared here,
 * so two deliveries racing can't both decide they're the newer one.
 *
 * `subscriptionId` is the subscription the event is about, and adds the second
 * guard: an event from a different subscription may not lower the plan. See
 * ownsOrRaises above and db/plan-subscription.sql.
 *
 * `ungated` and `unlinked` say which comparison didn't happen because its
 * column doesn't exist yet. The write still goes through — a deploy that
 * reached production before the SQL did must not start refusing purchases —
 * and the caller logs which file to run. They are separate because the two
 * migrations are, and telling somebody to run the one they already ran is how
 * a warning gets ignored.
 */
export async function saveProfileIfNewer(
  client: SupabaseClient,
  userId: string,
  fields: Record<string, unknown>,
  at: string,
  subscriptionId?: string | null
): Promise<{
  error: ReadFailure | null;
  created: boolean;
  skipped: boolean;
  ungated: boolean;
  unlinked: boolean;
}> {
  // "nothing applied yet, or something older". A row whose watermark is null has
  // never had a subscription event written to it, and every event is newer than
  // that. `lt` and not `lte`: an event equal to the one already applied is the
  // re-delivery this exists to refuse.
  const newer = `${PLAN_UPDATED_AT}.is.null,${PLAN_UPDATED_AT}.lt."${at}"`;

  // Only when the write touches the plan. A payload that just refreshes the
  // portal URL can't take a tier away, so there is nothing to own.
  const owns =
    subscriptionId && typeof fields.plan === "string"
      ? ownsOrRaises(subscriptionId, fields.plan)
      : null;

  let unlinked = false;
  if (owns) {
    const linked = await updateOrInsert(
      client,
      "profiles",
      { user_id: userId },
      { ...fields, [PLAN_UPDATED_AT]: at, [PLAN_SUBSCRIPTION_ID]: subscriptionId },
      [newer, owns]
    );
    if (!linked.error || !NO_SUCH_COLUMN.has(linked.error.code ?? "")) {
      return { ...linked, ungated: false, unlinked: false };
    }
    // The column isn't there. Nothing was written — a statement naming a column
    // that doesn't exist fails whole — so fall through to the watermark alone.
    unlinked = true;
  }

  const guarded = await updateOrInsert(
    client,
    "profiles",
    { user_id: userId },
    { ...fields, [PLAN_UPDATED_AT]: at },
    [newer]
  );
  if (!guarded.error || !NO_SUCH_COLUMN.has(guarded.error.code ?? "")) {
    return { ...guarded, ungated: false, unlinked };
  }

  const plain = await saveProfile(client, userId, fields);
  return { ...plain, skipped: false, ungated: true, unlinked };
}

/**
 * Store the exam date for one of a user's packs.
 *
 * Same shape, same reason: this was a check-then-insert too, and the pack page
 * reads the date back with .single(). A second row makes the countdown and the
 * study plan both behave as though no date was ever set.
 */
export async function saveExamDate(
  client: SupabaseClient,
  userId: string,
  packId: number,
  examDate: string
): Promise<{ error: ReadFailure | null }> {
  const { error } = await updateOrInsert(
    client,
    "exam_dates",
    { user_id: userId, pack_id: packId },
    { exam_date: examDate }
  );
  return { error };
}
