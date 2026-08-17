import type { SupabaseClient } from "@supabase/supabase-js";
import { countedRows, unreadableCount, type ReadFailure } from "@/lib/supabase-errors";

/** Postgres unique violation — someone inserted the row between our two calls. */
const DUPLICATE = "23505";

/**
 * Write fields onto the row matching `match`, creating it if it isn't there.
 *
 * Every place in this app that stores one row per user did the same thing by
 * hand: select the row, then insert if nothing came back. Two of those
 * overlapping — two tabs, or a webhook landing while a page is open — leaves a
 * duplicate, and a duplicate is not cosmetic here. Reads use .single(), which
 * PostgREST answers with PGRST116 for "more than one row" exactly as it does
 * for "no rows", so the second row makes the value read as *missing*: the plan
 * reads as free, the exam date disappears, and nothing logs an error.
 *
 * Updating first and inserting only when nothing matched closes most of the
 * window. A unique index on the match columns closes the rest — two writers
 * that both find nothing will both try to insert, and the loser is told so
 * rather than quietly creating the second row, so it can apply its fields to
 * the row that won. See db/profiles-unique.sql.
 *
 * It also fixes a quieter bug in update-only callers. An UPDATE matching no
 * rows is not an error, so those reported success and saved nothing whenever
 * the row didn't exist yet.
 *
 * `onlyIf` is a list of PostgREST `or()` expressions added to the UPDATE's
 * filter — conditions the existing row must also meet, evaluated by the
 * database as part of the same statement. Its caller is the Lemon Squeezy
 * webhook, which must not apply a subscription event older than the one
 * already recorded, nor one from a subscription that no longer holds the plan;
 * doing those comparisons here rather than as a read followed by a write is
 * what stops two deliveries in flight from both passing them. Nothing else
 * needs it, and a caller that doesn't pass it gets exactly the behaviour above.
 *
 * They are separate expressions and not one, because each is itself a
 * disjunction and the two have to be ANDed. PostgREST conjoins its query
 * parameters, and postgrest-js appends rather than replaces, so two `or()`
 * calls are two `or=` parameters and the row must satisfy both.
 *
 * `created` and `skipped` are only meaningful when `error` is null.
 */
export async function updateOrInsert(
  client: SupabaseClient,
  table: string,
  match: Record<string, unknown>,
  fields: Record<string, unknown>,
  onlyIf: readonly string[] = []
): Promise<{ error: ReadFailure | null; created: boolean; skipped: boolean }> {
  // Aim an UPDATE at the matched row, and at `onlyIf` on top of it. Both filters
  // in one pass rather than two composed helpers: PostgREST's builder type is
  // deep enough that inferring it through a second generic call is a compile
  // error rather than a slow one.
  const aim = <T extends { eq(col: string, val: unknown): T; or(filters: string): T }>(q: T): T => {
    const scoped = Object.entries(match).reduce((acc, [col, val]) => acc.eq(col, val), q);
    return onlyIf.reduce((acc, filter) => acc.or(filter), scoped);
  };

  // Neither of the two updates here reads a row it gets back — both results
  // are used for their length, to tell "the update matched something" from "it
  // matched nothing". So they ask for the columns already being filtered on,
  // which exist on the table by construction, rather than for `*`. profiles is
  // the widest table this runs against and the one carrying the Lemon Squeezy
  // subscription fields, and it is written on nearly every settings save.
  const probe = Object.keys(match).join(", ") || "*";

  const { data: updated, error: updateError } = await aim(
    client.from(table).update(fields)
  ).select(probe);

  if (updateError) return { error: updateError, created: false, skipped: false };
  if (updated && updated.length > 0) return { error: null, created: false, skipped: false };

  // Nothing matched. Without a guard that means the row isn't there. With one it
  // can equally mean the row is there and the guard refused it, and those need
  // opposite answers — create it, or leave it alone. So ask, rather than let the
  // insert below find out: without db/profiles-unique.sql installed — it is
  // installed on ours, but this helper is written for the table, not for one
  // database — an insert aimed at a row that already exists succeeds, and the
  // duplicate profile it leaves behind reads as an unsubscribed account on
  // every screen at once.
  if (onlyIf.length > 0) {
    // `head` asks for the count without the rows: whether the row is there is
    // the entire question, and profiles is wide.
    let read = client.from(table).select("*", { count: "exact", head: true });
    for (const [col, val] of Object.entries(match)) read = read.eq(col, val);
    const { count, error: readError } = await read;
    if (readError) return { error: readError, created: false, skipped: false };
    // A `head: true` read carries its count in a response header, so "no error"
    // is not "no rows": an absent header answers `count: null` and a star for a
    // total answers NaN, both with `error` null. `(count ?? 0) > 0` read either
    // as "the row isn't there" and fell through to the INSERT below — which, on
    // a database without db/profiles-unique.sql, is the duplicate profile row
    // the docblock above is about, created by a check that never happened.
    // Refusing is the honest answer: the caller retries, and the Lemon Squeezy
    // delivery this runs under is retried for it. See lib/supabase-errors.ts.
    if (!countedRows(count)) {
      return {
        error: unreadableCount(table, count),
        created: false,
        skipped: false,
      };
    }
    if (count > 0) return { error: null, created: false, skipped: true };
  }

  const { error: insertError } = await client.from(table).insert({ ...match, ...fields });

  if (!insertError) return { error: null, created: true, skipped: false };
  // Not a lost race — a real failure. profiles.username has its own unique
  // index, so 23505 doesn't always mean "someone created the row first", and
  // the caller needs "that name is taken" to survive the retry below.
  if (insertError.code !== DUPLICATE) return { error: insertError, created: false, skipped: false };

  const { data: retried, error: retryError } = await aim(
    client.from(table).update(fields)
  ).select(probe);

  if (retryError) return { error: retryError, created: false, skipped: false };
  // The row appeared between the read above and the insert. Whoever created it
  // may already have written something newer, so the guard decides again.
  return { error: null, created: false, skipped: onlyIf.length > 0 && (retried ?? []).length === 0 };
}
