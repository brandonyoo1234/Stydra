/**
 * Counting a pack's cards without fetching them.
 *
 * Four screens print a number off a pack row and nothing else, and until now
 * all four asked PostgREST for the `flashcards` column to get it — because a
 * jsonb array has no length you can select. The leaderboard is the one that
 * matters: it runs on the service role over every friend of whoever is looking,
 * and `PackRow` in lib/leaderboard.ts has said "Never the cards themselves"
 * since it was written while the request underneath it fetched exactly them.
 *
 * db/pack-card-count.sql adds the column that makes that honest. The awkward
 * part is that a migration is a file somebody pastes into a SQL editor, so the
 * app has to be right on both sides of the moment they do — which is what
 * `readCounted` is, and what most of this file is about. The fallback is the
 * dangerous half: it has to fire for the one error that means "no such column"
 * and for nothing else, because retrying a timeout against a second column
 * turns one failed read into two and hands back the second error while hiding
 * the first.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  cardCount,
  isMissingColumn,
  readCounted,
  forgetCountColumn,
  COUNT_COLUMN,
  CARDS_COLUMN,
} from "../lib/pack-counts";
import { storedCardCount } from "../lib/pack-shape";
import { sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── the number, from whichever column carried it ────────────────────────────

test("a row that came back counted is read from the count", () => {
  assert.equal(cardCount({ card_count: 24 }), 24);
  assert.equal(cardCount({ card_count: 0 }), 0);
  // Both columns present is what the window between the two worlds looks like
  // if a caller ever selects them together. The count wins, and it agrees.
  assert.equal(cardCount({ card_count: 2, flashcards: [{}, {}] }), 2);
  // Including when the count is zero. An empty pack is a real thing — the
  // upload screen makes one every time a generation comes back empty — and a
  // count of zero has to read as the answer rather than as no answer.
  assert.equal(cardCount({ card_count: 0, flashcards: [{}, {}] }), 0);
});

test("a row that came back with cards is counted the way the app has always counted them", () => {
  const cards = [{ question: "a", answer: "1" }, { question: "b", answer: "2" }];
  assert.equal(cardCount({ flashcards: cards }), 2);
  assert.equal(cardCount({ flashcards: [] }), 0);
  assert.equal(cardCount({}), 0);
  // Not a bare `.length`: a JSON string would report its characters, which is
  // the bug lib/pack-shape.ts's `storedCardCount` exists to not have.
  assert.equal(cardCount({ flashcards: '[{"question":"a","answer":"1"}]' }), 0);
  assert.equal(cardCount({ flashcards: null }), 0);
  assert.equal(cardCount({ flashcards: { question: "a" } }), 0);
});

test("the fallback is the app's own counter, not a second implementation of it", () => {
  // Same input, same answer, for every shape a jsonb column can hold. The two
  // are allowed to be one line each; they are not allowed to disagree, because
  // every XP total and card badge in the product is built on this number.
  for (const value of [null, undefined, [], [{}], [{}, {}], "[]", 7, { a: 1 }]) {
    assert.equal(cardCount({ flashcards: value }), storedCardCount(value), `for ${JSON.stringify(value)}`);
  }
});

test("a count that isn't a whole number of cards falls through to the cards", () => {
  // Postgres would not send any of these off an `integer` column. The check is
  // free and the value is load-bearing, so it happens anyway — and what it
  // falls through to is the count the app computed for itself.
  assert.equal(cardCount({ card_count: -1, flashcards: [{}, {}] }), 2);
  assert.equal(cardCount({ card_count: 1.5, flashcards: [{}, {}] }), 2);
  assert.equal(cardCount({ card_count: NaN, flashcards: [{}, {}] }), 2);
  assert.equal(cardCount({ card_count: "3", flashcards: [{}, {}] }), 2);
  assert.equal(cardCount({ card_count: null, flashcards: [{}, {}] }), 2);
  // And with nothing to fall through to, it is zero rather than a negative
  // number of flashcards on somebody's leaderboard row.
  assert.equal(cardCount({ card_count: -5 }), 0);
});

// ── which failure means "run the migration" ─────────────────────────────────

test("the two codes for a column that isn't there are recognised", () => {
  // 42703 is Postgres's undefined_column, which is what comes back when
  // PostgREST builds a SELECT naming a column the table hasn't got. PGRST204
  // is PostgREST answering from its cached schema instead — the same fact one
  // layer earlier, and the one that appears in the window between the
  // migration running and the cache reloading.
  assert.equal(isMissingColumn({ code: "42703" }), true);
  assert.equal(isMissingColumn({ code: "PGRST204" }), true);
});

test("nothing else is", () => {
  // Every one of these is a real failure, and treating it as a missing column
  // would re-run the read, return the second error and drop the first.
  for (const code of ["42501", "PGRST116", "PGRST301", "57014", "08006", "", "42703 "]) {
    assert.equal(isMissingColumn({ code }), false, `code ${JSON.stringify(code)}`);
  }
  assert.equal(isMissingColumn(null), false);
  assert.equal(isMissingColumn(undefined), false);
  assert.equal(isMissingColumn("42703"), false, "a string is not an error object");
  assert.equal(isMissingColumn({}), false);
  assert.equal(isMissingColumn({ code: 42703 }), false, "the code arrives as a string");
  assert.equal(isMissingColumn(new Error("column packs.card_count does not exist")), false);
});

// ── the read, on both sides of the migration ────────────────────────────────

const MISSING = { code: "42703", message: 'column packs.card_count does not exist' };

/** A read that records what it was asked for and answers from a script. */
function reader(answers: Record<string, { error: unknown; rows?: number }>) {
  const asked: string[] = [];
  const run = async (column: string) => {
    asked.push(column);
    return answers[column] ?? { error: null };
  };
  return { asked, run };
}

test("the count column is what gets asked for first", async () => {
  forgetCountColumn();
  const { asked, run } = reader({ [COUNT_COLUMN]: { error: null, rows: 3 } });
  const res = await readCounted(run);
  assert.deepEqual(asked, [COUNT_COLUMN]);
  assert.deepEqual(res, { error: null, rows: 3 });
});

test("a database without the column is read the old way, in the same call", async () => {
  forgetCountColumn();
  const { asked, run } = reader({
    [COUNT_COLUMN]: { error: MISSING },
    [CARDS_COLUMN]: { error: null, rows: 3 },
  });
  const res = await readCounted(run);
  assert.deepEqual(asked, [COUNT_COLUMN, CARDS_COLUMN]);
  // The caller gets the read that worked, not the one that proved the schema.
  assert.deepEqual(res, { error: null, rows: 3 });
});

test("and every read after it goes straight there", async () => {
  // The whole reason the answer is remembered: without this, every screen that
  // counts cards pays a failed round trip, forever, on a database where the
  // migration is simply never run.
  forgetCountColumn();
  const first = reader({ [COUNT_COLUMN]: { error: MISSING }, [CARDS_COLUMN]: { error: null } });
  await readCounted(first.run);
  assert.deepEqual(first.asked, [COUNT_COLUMN, CARDS_COLUMN]);

  const second = reader({ [CARDS_COLUMN]: { error: null } });
  await readCounted(second.run);
  assert.deepEqual(second.asked, [CARDS_COLUMN], "the missing column was asked for twice");
});

test("a migrated database stops being asked to prove it", async () => {
  forgetCountColumn();
  const first = reader({ [COUNT_COLUMN]: { error: null } });
  await readCounted(first.run);
  const second = reader({ [COUNT_COLUMN]: { error: null } });
  await readCounted(second.run);
  assert.deepEqual(second.asked, [COUNT_COLUMN]);
});

test("any other failure is handed back, not retried against a second column", async () => {
  // The one that matters. A timeout, a dropped connection or an RLS denial
  // says nothing about the schema — and re-running the read against
  // `flashcards` would double the cost of a failing request and report the
  // second error instead of the first.
  forgetCountColumn();
  const denied = { code: "42501", message: "permission denied for table packs" };
  const { asked, run } = reader({
    [COUNT_COLUMN]: { error: denied },
    [CARDS_COLUMN]: { error: null, rows: 99 },
  });
  const res = await readCounted(run);
  assert.deepEqual(asked, [COUNT_COLUMN]);
  assert.equal(res.error, denied);
});

test("a failure teaches it nothing, so the next read still asks for the count", async () => {
  // One error means "run the migration"; every other one means nothing at all.
  // A network blip on the first read of a process would otherwise be recorded
  // as proof the column is missing and pin that in for the life of it.
  forgetCountColumn();
  const first = reader({ [COUNT_COLUMN]: { error: new Error("fetch failed") } });
  await readCounted(first.run);
  const second = reader({ [COUNT_COLUMN]: { error: null, rows: 1 } });
  await readCounted(second.run);
  assert.deepEqual(second.asked, [COUNT_COLUMN]);
});

test("the fallback read's own failure is the one the caller sees", async () => {
  forgetCountColumn();
  const dropped = { message: "network error" };
  const { asked, run } = reader({
    [COUNT_COLUMN]: { error: MISSING },
    [CARDS_COLUMN]: { error: dropped },
  });
  const res = await readCounted(run);
  assert.deepEqual(asked, [COUNT_COLUMN, CARDS_COLUMN]);
  assert.equal(res.error, dropped);
  // And a fallback that failed is still the fallback: what was learned was
  // that the column is missing, which the failed read did not contradict.
  const next = reader({ [CARDS_COLUMN]: { error: null } });
  await readCounted(next.run);
  assert.deepEqual(next.asked, [CARDS_COLUMN]);
});

test("PostgREST's cached-schema version of the same answer works the same way", async () => {
  forgetCountColumn();
  const { asked, run } = reader({
    [COUNT_COLUMN]: { error: { code: "PGRST204" } },
    [CARDS_COLUMN]: { error: null, rows: 5 },
  });
  const res = await readCounted(run);
  assert.deepEqual(asked, [COUNT_COLUMN, CARDS_COLUMN]);
  assert.deepEqual(res, { error: null, rows: 5 });
});

// ── the call sites ──────────────────────────────────────────────────────────

/** Every file that reads a pack through the count wrapper. */
function countedReads(): string[] {
  const files = sources();
  assert.ok(files.length > 100, `only ${files.length} source files — the walk is not walking`);
  return files
    .filter(([rel]) => rel !== "lib/pack-counts.ts")
    .filter(([, raw]) => /\breadCounted\(/.test(withoutComments(raw)))
    .map(([rel]) => rel)
    .sort();
}

test("the reads that want a number and nothing else all go through the wrapper", () => {
  assert.deepEqual(countedReads(), [
    "app/api/leaderboard/route.ts",
    "app/dashboard/page.tsx",
    "app/deepdive/page.tsx",
    "app/knowledge/page.tsx",
    "app/podcast/page.tsx",
    "app/quiz/page.tsx",
  ], "one more is one more place to forget, and one missing is a screen back on the cards");
});

test("every one of them puts the column it was handed into the request", () => {
  // The failure this catches is a silent one: a call site that spells
  // `card_count` into its own select still reads correctly on a migrated
  // database and fails outright on one that hasn't been migrated — which is
  // every database until somebody pastes the file, including production.
  for (const rel of countedReads()) {
    const code = withoutComments(src(rel));
    assert.match(
      code, /\.select\(`[^`]*\$\{column\}[^`]*`\)/,
      `${rel} calls readCounted without interpolating the column it was given`,
    );
    assert.doesNotMatch(
      code, new RegExp(`select\\("[^"]*\\b${COUNT_COLUMN}\\b`),
      `${rel} names ${COUNT_COLUMN} in a fixed select, which fails until the migration runs`,
    );
  }
});

test("the screens that count cards don't also ask for them", () => {
  // Four screens draw a list of packs from a title and a number. The dashboard
  // and the leaderboard have a second, legitimate read of the cards themselves
  // — the review queue is built from card text — so they are not held to this.
  //
  // The check is on the select and not on the word, because two of these do
  // read cards: /podcast and /deepdive generate from the one pack a student
  // picked, and fetch that pack's text through lib/pack-content.ts when they
  // do. What none of them may do is name the column in a read of their own,
  // which on all four of these screens is a read of the whole library.
  for (const rel of [
    "app/deepdive/page.tsx", "app/knowledge/page.tsx",
    "app/podcast/page.tsx", "app/quiz/page.tsx",
  ]) {
    assert.doesNotMatch(
      withoutComments(src(rel)), new RegExp(`\\.select\\([^)]*\\b${CARDS_COLUMN}\\b`),
      `${rel} shows a card count and is downloading the cards to get it`,
    );
  }
});

// ── and the migration that makes the first branch worth taking ──────────────

test("the migration adds the column this file reads, from the column it falls back to", () => {
  const file = src("db/pack-card-count.sql");
  // The DDL, not the paragraph above it. That docblock quotes the very
  // expression this is checking for, so reading the file whole would let the
  // statement underneath say something else and still look right.
  const sql = file.split("\n").filter((line) => !line.trim().startsWith("--")).join("\n");
  assert.match(sql, new RegExp(`add column ${COUNT_COLUMN} integer`));
  assert.match(sql, new RegExp(`generated always as \\(`));
  // Both json and jsonb, because which one `packs.flashcards` is was decided
  // by whoever created the table and the function names differ between them.
  // Each branch is read on its own: they are two spellings of one rule, and a
  // sweep of the whole file lets either of them drift behind the other.
  for (const type of ["json", "jsonb"]) {
    const at = sql.indexOf(`${type}_typeof(${CARDS_COLUMN}) = 'array'`);
    assert.notEqual(at, -1, `the migration has no ${type} branch`);
    const branch = sql.slice(at, at + 200);
    assert.ok(
      branch.includes(`${type}_array_length(${CARDS_COLUMN})`),
      `the ${type} branch tests the column and then counts something else`,
    );
    // `else 0` is the whole equivalence to `storedCardCount`: a SQL null, a
    // JSON null, an object and a string that happens to hold JSON count zero.
    // `else null` instead would leave `cardCount` falling back to cards that
    // aren't there and reporting every one of those packs as empty.
    assert.match(branch, /else 0 end/, `the ${type} branch leaves a non-array uncounted`);
  }
  // Idempotent, and it says so — this is a file a person pastes, possibly twice.
  assert.match(file, /Safe to run more than once/);
  assert.match(sql, new RegExp(`attname = '${COUNT_COLUMN}'`));
});
