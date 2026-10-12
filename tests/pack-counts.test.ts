/**
 * Counting a pack's cards without fetching them.
 *
 * Several reads print a number off a pack row and nothing else, and every one
 * of them asked PostgREST for the `flashcards` column to get it — because a
 * jsonb array has no length you can select. The leaderboard is the one that
 * matters most: it runs on the service role over every friend of whoever is
 * looking, and `PackRow` in lib/leaderboard.ts has said "Never the cards
 * themselves" since it was written while the request underneath it fetched
 * exactly them.
 *
 * How many there are is not a number written down anywhere, here or in
 * lib/pack-counts.ts. It was four, then five, and each time the count moved the
 * prose in three files went stale together. The last section of this file scans
 * the tree for the reads that still ask for the cards instead, and makes each
 * one say why — a list that cannot go stale, because it is measured.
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
    // The invite route was here, and left for the opposite of the usual
    // reason. It now shows a link holder the opening of the pack rather than
    // only describing it, so the cards are in hand on that request anyway and
    // `sharedCardCount` reads the number off the array it already has. Going
    // through the wrapper as well would have named `flashcards` in the select
    // twice and asked the database to generate a number beside it.
    "app/api/leaderboard/route.ts",
    // The dashboard was here for its joined packs, which it read as a title and
    // a count. That is the read that made a shared pack's due cards unreachable
    // — a count cannot be joined to a progress row — so it reads the cards now,
    // through lib/study-packs.ts, and pays what the owned read has always paid.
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
    // `${column}` or `${SOMETHING(column)}`: the invite route picks its list by
    // verb and calls it with the name, so the interpolation there is a call and
    // not the bare identifier. What has to be true is that the name reaches the
    // select — spelling it into the template by hand is what this catches.
    assert.match(
      code, /\.select\(`[^`]*\$\{[^}]*\bcolumn\b[^}]*\}[^`]*`\)/,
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

// ── and the reads that still ask for the cards ──────────────────────────────

/**
 * A PostgREST column list, or null for a string that only looks like one.
 *
 * The list is what a read is: `"id, title, flashcards"` names three columns and
 * `"flashcards"` names one, but so does the word "flashcards" in a page title,
 * an error label and a type argument. Every part has to parse as a column name
 * — lowercase, no spaces — or an interpolation, which is how the count column's
 * name reaches a select. A parenthesis is an embedded table and separates parts
 * like a comma does, so `packs(title, card_count)` is read as a list too.
 *
 * The alternative was a list of files to skip, which is a list that goes stale
 * the moment somebody writes the fifth `checkCards(cards, …, "flashcards")`.
 */
function columnList(text: string): string[] | null {
  // Interpolations are set aside first, because one can hold parentheses of
  // its own — `packs(${PACK_COLUMNS[need](column)})`, which is how the invite
  // route named its columns while it was picking them by verb and by column
  // both — and the paren-splitting below would tear that in half, fail to
  // parse the halves, and quietly declare the whole string not a column list.
  // Which is the read this section exists to be able to see. Still allowed for
  // though no select in the tree is written that way today: the rule is that
  // an interpolation is opaque, and it was a call before it was a lookup.
  const holes: string[] = [];
  const flat = text.replace(/\$\{[^{}]*\}/g, (hole) => `$${holes.push(hole) - 1}$`);
  const parts = flat.replace(/[()]/g, ",").split(",").map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return null;
  if (!parts.every((p) => /^(?:[a-z][a-z0-9_]*|\$\d+\$)$/.test(p))) return null;
  return parts.map((p) => (/^\$\d+\$$/.test(p) ? holes[Number(p.slice(1, -1))] : p));
}

/** Quoted strings and template literals, which is where a column list lives. */
const LITERAL = /`(?:[^`\\]|\\.)*`|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g;

/**
 * Every place in app/ and lib/ that asks a pack row for its cards, by file.
 *
 * Two rules, because one of them alone misses a real read. A list of two or
 * more columns is taken wherever it appears, not only next to `.select(`: the
 * invite route named its columns in a module constant and interpolated the
 * constant into the select, which a scan anchored on `.select(` cannot see —
 * and that read was on the service role, for a stranger holding a link. A
 * one-word list is only taken as a read when it is the argument of `.select(`,
 * because on its own `"flashcards"` is as likely to be a label as a column.
 */
function cardReads(): Record<string, number> {
  const found: Record<string, number> = {};
  const files = sources();
  assert.ok(files.length > 100, `only ${files.length} source files — the walk is not walking`);
  for (const [rel, raw] of files) {
    if (!/^(app|lib)\//.test(rel)) continue;
    const code = withoutComments(raw);
    for (const m of code.matchAll(LITERAL)) {
      const parts = columnList(m[0].slice(1, -1));
      if (!parts?.includes(CARDS_COLUMN)) continue;
      const selected = /\.select\(\s*$/.test(code.slice(Math.max(0, m.index - 40), m.index));
      if (parts.length < 2 && !selected) continue;
      found[rel] = (found[rel] ?? 0) + 1;
    }
  }
  return found;
}

/**
 * Why each of them is allowed to, and how many times.
 *
 * Downloading a pack's cards is the right thing to do when the cards are what
 * the screen is for. It is the wrong thing to do to produce an integer, and the
 * two are indistinguishable at the read — which is why the reason is written
 * down here rather than inferred. `reads` is part of it: a second read added to
 * a file that already has a justified one is a new decision, and it should not
 * inherit the old one's excuse by being in the same file.
 */
const WANTS_THE_CARDS: Record<string, { reads: number; why: string }> = {
  "app/ai-tutor-chrome.tsx": { reads: 1, why: "the tutor answers out of the student's own cards" },
  "app/profile/page.tsx": { reads: 1, why: "a rating is only real if the card it names exists" },
  // The four screens that used to have an entry each — the home, the dashboard,
  // /review and /weak-spots — read their packs through this now, and it names
  // its columns in a module constant the way the invite route does. One entry
  // covering four screens is not four excuses collapsed into one: every one of
  // them is a screen whose whole job is the cards, and the reason the constant
  // carries `flashcards` at all is the shared-pack half of it. There is no
  // counting a due card without the deck it is in, and the dashboard's joined
  // packs used to arrive as a count alone — which is exactly why a member's
  // ratings on them were never offered back.
  "lib/study-packs.ts": { reads: 1, why: "the queue, the weak spots and the counts are all card-level" },
  // Twice: the load, and Edit's read of the one row before the editor opens,
  // so a page left open rewrites the cards as they are now (lib/pack-edit.ts).
  "app/pack/[id]/page.tsx": { reads: 2, why: "the study screen renders every one of them, and the editor opens on them as they are now" },
  "app/quiz/[id]/page.tsx": { reads: 1, why: "the questions are made from the cards" },
  "lib/account-export.ts": { reads: 2, why: "the export is the student's cards; the type and the value" },
  "lib/pack-content.ts": { reads: 2, why: "what the model is given to write from" },
  "lib/shared-pack.ts": { reads: 1, why: "a shared link opens onto the cards" },
  // The newest entry, and the one that reverses a decision this file made.
  // The invite route counted through `readCounted` precisely so a stranger's
  // page view wouldn't drag a whole deck across the wire — and then the page
  // it fed showed that stranger four bullet points promising what was in the
  // pack, which is the party asking for the signup vouching for itself. It
  // sends the opening of the deck now: the first few cards, capped in the
  // route, question and answer both. That is a read of the cards in order to
  // render cards, which is the one reason this table accepts — but it is paid
  // for on an unauthenticated request, so the cap lives on the server and the
  // test below is what holds it there.
  "app/api/invite/[token]/route.ts": { reads: 1, why: "the invite shows the opening of the pack, not a list of promises" },
  "lib/unsaved-pack.ts": { reads: 1, why: "/upload opening on a pack whose save was never answered renders the one row that save left, as the library holds it now" },
};

test("a column list is told apart from a sentence with the same word in it", () => {
  // The parser above is the whole population, so what it calls a list decides
  // what gets audited. "flashcards" is also a route segment, a dictionary key,
  // a page title and an argument that labels an error — forty-odd strings in
  // this tree contain the word and thirteen of them are reads.
  assert.deepEqual(columnList("id, title, flashcards"), ["id", "title", "flashcards"]);
  assert.deepEqual(columnList("flashcards"), ["flashcards"]);
  // An embedded table: PostgREST spells a join as `table(col, col)`, and those
  // are columns of a read like any other — the invite route's pack arrives
  // through exactly this shape.
  assert.deepEqual(columnList("packs(title, flashcards)"), ["packs", "title", "flashcards"]);
  // A name handed in rather than written down, which is how the count column
  // reaches a select before anyone knows which of the two it will be.
  assert.deepEqual(columnList("title, ${column}, user_id"), ["title", "${column}", "user_id"]);
  // And one holding parentheses, which is the shape the invite route's select
  // was written in. Splitting on those before the hole is set aside makes that
  // list unparseable, and an unparseable list is never audited — which is how
  // a read on the service role, for a stranger holding a link, stayed out of
  // this audit until the parser learned the shape.
  assert.deepEqual(
    columnList("pack_id, packs(${PACK_COLUMNS[need](column)}, flashcards)"),
    ["pack_id", "packs", "${PACK_COLUMNS[need](column)}", "flashcards"],
  );

  // Whitespace around a part is a select someone wrote with a space in it, not
  // a sentence — `.select("id, title ")` is a real read and reads the same.
  assert.deepEqual(columnList(" flashcards "), ["flashcards"]);

  for (const notAList of [
    "Flashcards from your notes", "/pdf-to-flashcards", "landing.preview.flashcards",
    "flash cards", "", "  ", "Flashcards", "flashcards[]", "row.flashcards",
  ]) {
    assert.equal(columnList(notAList), null, `${JSON.stringify(notAList)} parsed as a column list`);
  }
});

test("every read of the whole card array is a read that needs the whole card array", () => {
  // The failure this catches has no symptom. A screen that counts cards by
  // fetching them is correct, and stays correct, and costs a megabyte of other
  // people's flashcards per page view to print a number nobody notices came
  // from anywhere. It is only visible as a line of source, so it is checked as
  // one — and the fix is `readCounted`, which is the rest of this file.
  const found = cardReads();
  assert.ok(
    Object.keys(found).length > 5,
    `only ${Object.keys(found).length} files read the cards — the scan stopped seeing them`,
  );

  for (const [rel, reads] of Object.entries(found)) {
    const justified = WANTS_THE_CARDS[rel];
    assert.ok(
      justified,
      `${rel} downloads every card of every pack it reads. If it renders them, say so here. ` +
      `If it wants a number, lib/pack-counts.ts is how to get one without them.`,
    );
    assert.equal(
      reads, justified.reads,
      `${rel} reads the cards ${reads}× and is justified for ${justified.reads}: ${justified.why}`,
    );
  }

  // The other direction. An entry left behind after its read is gone is an
  // excuse waiting for the next read to be written under it.
  for (const rel of Object.keys(WANTS_THE_CARDS)) {
    assert.ok(rel in found, `${rel} no longer reads the cards — delete its entry`);
  }
});

/**
 * A select that names no columns, in a query chain — which is a select that
 * asks for all of them.
 *
 * The audit above reads column lists out of string literals, so it can only see
 * a read that says what it wants. Neither of the two ways of not saying leaves
 * a list behind: `.select()` with an empty argument list, and `.select("*")`,
 * which parses as a list of one part that isn't a column name. Five writes were
 * spelled the first way, and every card, the whole study guide and every key
 * concept of the pack they had just written came back out of the database
 * behind them. Not one appeared in `cardReads()`. The hole was the shape of the
 * scan, not an oversight in the list it checks.
 *
 * Both spellings, because they are one decision. Three separate comments in
 * this tree already warn against `select("*")` — the dashboard's, the quiz
 * picker's, /deepdive's — and nothing checked; a fix written as `.select("*")`
 * is the same row over the same wire with a star in front of it.
 *
 * Anchored on the closing paren, because a PostgREST `.select()` always follows
 * a call — `.from(…)`, `.insert(…)`, `.update(…)` — and `field.select()` in
 * lib/clipboard.ts follows an identifier. That is a DOM method that highlights
 * text in an input, and it is the reason this cannot simply grep for the word.
 *
 * The star has one honest use and the empty list has none, which is why they
 * are two patterns rather than one. `head: true` asks PostgREST for the count
 * and no rows at all, so the columns named are the columns of a row that never
 * comes back — lib/upsert.ts asks whether a row exists that way, against
 * `profiles`, which is the widest table in the app.
 */
const NAMES_NOTHING = /\)\s*\.select\(\s*\)/g;
const NAMES_EVERYTHING = /\)\s*\.select\(\s*["'`]\s*\*\s*["'`]([^)]*)\)/g;

function selectsEverything(): string[] {
  const found: string[] = [];
  const files = sources();
  assert.ok(files.length > 100, `only ${files.length} source files — the walk is not walking`);
  for (const [rel, raw] of files) {
    if (!/^(app|lib)\//.test(rel)) continue;
    const code = withoutComments(raw);
    for (let n = code.match(NAMES_NOTHING)?.length ?? 0; n > 0; n--) found.push(rel);
    for (const m of code.matchAll(NAMES_EVERYTHING)) {
      if (!/head:\s*true/.test(m[1])) found.push(rel);
    }
  }
  return found;
}

test("both ways of naming no columns are the same read", () => {
  // The population this test works over, on a sample of each spelling. A regex
  // that stopped matching would leave the assertion below passing over an empty
  // tree, which is the one failure a scan like this can't feel.
  assert.equal("q.insert(row).select()".match(NAMES_NOTHING)?.length, 1);
  assert.equal('q.insert(row).select("*")'.match(NAMES_EVERYTHING)?.length, 1);
  // And the DOM method that shares the name. lib/clipboard.ts calls it on an
  // input to highlight what's in it before copying — no paren in front of it,
  // and nothing to do with a database.
  assert.equal("field.select()".match(NAMES_NOTHING), null);
  // A named column is a read that says what it wants, whatever it asks for.
  assert.equal('q.select("id")'.match(NAMES_NOTHING), null);
  assert.equal('q.select("id")'.match(NAMES_EVERYTHING), null);
  // The star that fetches nothing. It is the argument list that decides, not
  // the star: the same call without `head` returns every column of every
  // matching row and is exactly the read this test is about.
  const counted = 'c.from(t).select("*", { count: "exact", head: true })';
  assert.equal(/head:\s*true/.test([...counted.matchAll(NAMES_EVERYTHING)][0][1]), true);
  const rows = 'c.from(t).select("*", { count: "exact" })';
  assert.equal(/head:\s*true/.test([...rows.matchAll(NAMES_EVERYTHING)][0][1]), false);
});

test("no write asks for back what it just sent", () => {
  // Every one of these was an insert whose caller reads `.id` and nothing else,
  // on the slowest path in the app: the pack goes up, and the same pack comes
  // straight back down before the screen will say it saved. On /notes that
  // round trip stands between a lecture that happened once and the moment the
  // draft holding the only other copy is allowed to clear.
  //
  // The count is not asserted, and there is no exemption table. A row that a
  // caller genuinely needs whole can name its columns like every other read
  // here does, and then the audit above can see it.
  assert.deepEqual(
    selectsEverything(), [],
    "a select with no columns asks for all of them, and nothing upstream can tell",
  );
});

test("the invite a stranger opens shows the opening of the pack, not the pack", () => {
  // This test used to say the route must never name the card column at all,
  // and that was the right rule for a page that described the pack in bullet
  // points. The page shows cards now, so the rule it needs is the other one:
  // the deck is read, and a bounded piece of it is what leaves.
  //
  // Everything turns on where that bound is applied. The token is a bearer
  // credential, so anyone holding a forwarded link is inside this code path —
  // no account, no membership, and nothing rate-limiting them but the
  // platform. A cap applied by the page would be no cap at all: the body is
  // what the network sees, and the page is a file a reader can decline to run.
  // So the slice happens in the route, and `previewCards` is the only field
  // the body carries any of the deck in.
  const code = withoutComments(src("app/api/invite/[token]/route.ts"));

  // A named constant rather than a digit, and a small one. That number is the
  // whole of what this route promises an owner who shared a link.
  const cap = /const PREVIEW_CARDS = (\d+);/.exec(code);
  assert.ok(cap, "the route has no named cap on how much of the pack it sends");
  const cards = Number(cap[1]);
  assert.ok(cards >= 1 && cards <= 5, `the invite sends ${cards} cards, which is not a sample`);

  // And the cap is applied on the way into the body, by the one function that
  // builds the field. A `.slice` somewhere else in the file would not be this.
  assert.match(
    code, /previewCards: openingCards\(invite\.pack\.flashcards\)/,
    "the sample the body carries is not the one that stops at the cap",
  );
  const walk = code.indexOf("function openingCards(");
  assert.ok(walk > 0, "the sample is not built by a function that can stop");
  const body = code.slice(walk, code.indexOf("\n}", walk));
  assert.match(
    body, /length === PREVIEW_CARDS\) break;/,
    "the walk over the deck does not stop at the cap, so the cap is a slice of a full read",
  );

  // The count is still a count and not the sample's length: a pack of forty
  // has to read as forty under a preview of three, or the page's own "and N
  // more" is arithmetic on a number that already lied. Off the whole column,
  // less the slots its owner emptied (`sharedCardCount`, lib/shared-deck.ts).
  assert.match(
    code, /cardCount: sharedCardCount\(invite\.pack\.flashcards\),/,
    "the count it prints is being arrived at some other way",
  );

  // The half that has not changed. POST joins somebody to a pack and has no
  // business reading what is in it, so the two verbs still ask for different
  // columns and only one of them asks for these.
  assert.match(code, /join: "user_id"/, "the join read has grown a reason to see the cards");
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
