import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { updateOrInsert } from "@/lib/upsert";
import { planRank, type Plan } from "@/lib/plan";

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
 * should not lock its subscribers out until this file learns about it.
 *
 * `columns` must include `plan` for that ordering to mean anything; when it
 * doesn't, any row will do and the order is arbitrary.
 *
 * A null row with a null error means the user genuinely has no profile yet.
 */
export async function readProfile<T extends Record<string, unknown>>(
  client: SupabaseClient,
  userId: string,
  columns = "*"
): Promise<{ row: T | null; error: PostgrestError | null }> {
  const { data, error } = await client.from("profiles").select(columns).eq("user_id", userId);
  if (error) return { row: null, error };

  const rows = (data ?? []) as unknown as T[];
  if (rows.length === 0) return { row: null, error: null };

  return {
    row: rows.reduce((best, row) => (planRank(row.plan) > planRank(best.plan) ? row : best)),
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
 * Duplicates resolve exactly as they do above: strongest plan wins.
 *
 * `columns` must include `user_id` — that's the key. Asking for a column list
 * without it gets you an empty map, not an exception, which is the failure this
 * sentence exists to prevent.
 */
export async function readProfiles<T extends Record<string, unknown>>(
  client: SupabaseClient,
  userIds: readonly string[],
  columns = "*"
): Promise<{ rows: Map<string, T>; error: PostgrestError | null }> {
  const ids = [...new Set(userIds)];
  // `.in("user_id", [])` is a valid query that always matches nothing — a round
  // trip to learn what the empty input already said.
  if (ids.length === 0) return { rows: new Map(), error: null };

  const { data, error } = await client.from("profiles").select(columns).in("user_id", ids);
  if (error) return { rows: new Map(), error };

  const best = new Map<string, T>();
  for (const row of (data ?? []) as unknown as T[]) {
    if (typeof row.user_id !== "string") continue;
    const current = best.get(row.user_id);
    if (!current || planRank(row.plan) > planRank(current.plan)) best.set(row.user_id, row);
  }
  return { rows: best, error: null };
}

/**
 * The user's plan, defaulting to free. Null only when the read itself failed —
 * which callers should treat as "unknown", never as "free". Locking someone out
 * of what they pay for because a query timed out is the worse mistake.
 */
export async function readPlan(
  client: SupabaseClient,
  userId: string
): Promise<Plan | null> {
  const { row, error } = await readProfile<{ plan?: string }>(client, userId, "plan");
  if (error) return null;
  return (row?.plan as Plan) || "free";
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
  const base = client.from("profiles").select("user_id").eq("username", username);
  const { data, error } = await (exceptUserId ? base.neq("user_id", exceptUserId) : base);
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
): Promise<{ error: PostgrestError | null; created: boolean }> {
  return updateOrInsert(client, "profiles", { user_id: userId }, fields);
}

/** The column db/plan-updated-at.sql adds. Named once: the filter and the
 *  payload below have to agree, and a typo in either is silent. */
export const PLAN_UPDATED_AT = "plan_updated_at";

/**
 * PostgREST for a column that isn't there — 42703 from Postgres when it's named
 * in a filter, PGRST204 from the client's schema cache when it's in the payload.
 * Either one means db/plan-updated-at.sql hasn't been run on this database yet.
 */
const NO_SUCH_COLUMN = new Set(["42703", "PGRST204"]);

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
 * `ungated` says the comparison didn't happen because the column doesn't exist
 * yet. The write still goes through — a deploy that reached production before
 * the SQL did must not start refusing purchases — and the caller logs it.
 */
export async function saveProfileIfNewer(
  client: SupabaseClient,
  userId: string,
  fields: Record<string, unknown>,
  at: string
): Promise<{ error: PostgrestError | null; created: boolean; skipped: boolean; ungated: boolean }> {
  // "nothing applied yet, or something older". A row whose watermark is null has
  // never had a subscription event written to it, and every event is newer than
  // that. `lt` and not `lte`: an event equal to the one already applied is the
  // re-delivery this exists to refuse.
  const onlyIf = `${PLAN_UPDATED_AT}.is.null,${PLAN_UPDATED_AT}.lt."${at}"`;

  const guarded = await updateOrInsert(
    client,
    "profiles",
    { user_id: userId },
    { ...fields, [PLAN_UPDATED_AT]: at },
    onlyIf
  );
  if (!guarded.error || !NO_SUCH_COLUMN.has(guarded.error.code)) {
    return { ...guarded, ungated: false };
  }

  const plain = await saveProfile(client, userId, fields);
  return { ...plain, skipped: false, ungated: true };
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
): Promise<{ error: PostgrestError | null }> {
  const { error } = await updateOrInsert(
    client,
    "exam_dates",
    { user_id: userId, pack_id: packId },
    { exam_date: examDate }
  );
  return { error };
}
