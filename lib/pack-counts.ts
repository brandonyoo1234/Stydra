/**
 * How many cards a pack has, without downloading the cards.
 *
 * Some reads in this app want a number and nothing else — the leaderboard's
 * tally, the dashboard's shared-pack cards, /knowledge's subject list, the quiz
 * picker, and the invite link a stranger opens. None of them renders a question
 * or an answer. Every one of them asked PostgREST for the `flashcards` column
 * anyway, because a jsonb array has no length you can select — so every one of
 * them fetched, transferred and parsed every card of every pack to call
 * `.length` on the result.
 *
 * How many there are is not written down here on purpose. It was, and it went
 * out of date the first time a fifth one appeared; the list that is checked is
 * the one tests/pack-counts.test.ts derives from the tree.
 *
 * The expensive one is the leaderboard. It runs on the service role over every
 * friend of whoever is looking, and `PackRow` in lib/leaderboard.ts has said
 * "Never the cards themselves" since it was written. Thirty friends with eight
 * packs each is about a megabyte of other people's flashcards moving through a
 * serverless function to produce thirty integers — which is not only slow, it
 * is a lot of material with no reason to be in that process's memory at all.
 *
 * db/pack-card-count.sql adds `packs.card_count`, a stored generated column
 * holding exactly what `storedCardCount` computes. Postgres keeps it correct;
 * nothing here writes it.
 *
 * The awkward part is the in-between. That migration is a file somebody pastes
 * into a SQL editor, and the app has to be correct on both sides of the moment
 * they do — before it, `select("card_count")` is an error that would empty
 * every one of those screens. So `readCounted` asks for the new column, recognises the specific
 * error that means it isn't there yet, remembers the answer, and re-reads the
 * old way. One wasted round trip per process, once, and none after the
 * migration lands. `cardCount` then reads whichever of the two columns actually
 * came back, so no call site has to know which world it is in.
 */
import { storedCardCount } from "@/lib/pack-shape";

/** The generated column, and the column it is generated from. */
export const COUNT_COLUMN = "card_count";
export const CARDS_COLUMN = "flashcards";

/**
 * One of those two names, and never a `string`.
 *
 * This narrowness is load-bearing rather than tidy. supabase-js types a read
 * from the *text* of its select — `select("id, title, flashcards")` is what
 * gives `data` a shape — by parsing that string in the type system. A `string`
 * interpolated into it parses to a `ParserError` and the whole read comes back
 * untyped; a union of two literals parses to a union of two row shapes, which
 * is exactly what a caller of `readCounted` is being handed.
 */
export type CountColumn = typeof COUNT_COLUMN | typeof CARDS_COLUMN;

/**
 * A pack row read for its size. Both columns optional, because exactly one of
 * them arrives and which one depends on whether a migration has been run.
 */
export type CountedPack = { card_count?: unknown; flashcards?: unknown };

/**
 * The card count of a row, from whichever column it came back with.
 *
 * `card_count` is trusted only when it is a whole number that isn't negative —
 * not because Postgres would send anything else, but because this is the value
 * every XP total, level and card badge in the product is computed from, and the
 * fallback beside it is free.
 */
export function cardCount(row: CountedPack): number {
  const counted = row.card_count;
  return typeof counted === "number" && Number.isInteger(counted) && counted >= 0
    ? counted
    : storedCardCount(row.flashcards);
}

/**
 * Codes for "you asked for a column that does not exist".
 *
 * `42703` is Postgres's own undefined_column, which is what PostgREST passes
 * through when it builds a SELECT naming a column the table hasn't got.
 * `PGRST204` is PostgREST answering from its cached schema instead — the same
 * fact, decided one layer earlier, and the one that shows up in the window
 * between the migration running and the cache reloading.
 *
 * Anything else is a real failure and has to stay one: retrying a timeout or a
 * policy denial against a second column turns one failed read into two, and
 * hands the caller the second error while hiding the first.
 */
const MISSING_COLUMN = new Set(["42703", "PGRST204"]);

export function isMissingColumn(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && MISSING_COLUMN.has(code);
}

/**
 * Whether this process has learned that `packs.card_count` is not there yet.
 *
 * One direction only, and that is the honest shape of it: on a database that
 * has the column every first read succeeds, so a "yes" would be state nothing
 * ever consults. The "no" is what is worth keeping — otherwise every screen
 * that counts cards pays a failed round trip, forever, on a database where the
 * migration is simply never run.
 *
 * Deliberately module state and not a parameter: the point is that the extra
 * round trip is paid once — per serverless instance, per browser tab — rather
 * than on every screen. And it is only ever set from the one error that means
 * the column is missing.
 */
let columnMissing = false;

/** Forget what was learned. For tests, which need to start from either side. */
export function forgetCountColumn(): void {
  columnMissing = false;
}

/**
 * Run a read against the count column, falling back to the cards themselves.
 *
 * `run` takes a column name and returns whatever that read returns — this is
 * generic over the result rather than over the row type so that it wraps a
 * plain `.select()` and a paged `fetchAllIn` equally, both of which report
 * failure in an `error` property rather than by throwing.
 *
 * Only the missing-column error teaches it anything. A timeout, a dropped
 * connection or a policy denial says nothing about the schema, so it is handed
 * straight back: falling back on one would double the cost of a failing request
 * and report the second error instead of the first.
 */
export async function readCounted<R extends { error: unknown }>(
  run: (column: CountColumn) => PromiseLike<R>,
): Promise<R> {
  if (columnMissing) return run(CARDS_COLUMN);

  const counted = await run(COUNT_COLUMN);
  if (!isMissingColumn(counted.error)) return counted;

  columnMissing = true;
  return run(CARDS_COLUMN);
}
