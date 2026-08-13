/**
 * "You have 30 cards due" — about a pack the student was removed from.
 *
 * The daily reminder counted `card_progress` rows: one `select("user_id")` over
 * the whole table, one bump per row. A progress row is not a card, and
 * lib/review-queue.ts has said so at length ever since `oneRowPerCard` was
 * written — db/one-row-per-key.sql indexes the table now, and only on a
 * database it has been run against, so two tabs racing on one card can still
 * leave two rows, and every screen in the app de-duplicates before counting.
 * The email didn't, so the number it advertised was one the queue behind it
 * disagreed with, and the student who clicked through found the gap themselves.
 *
 * The row that outlives its pack is the half that costs the list. Nothing
 * deletes a `card_progress` row when somebody is removed from a shared pack,
 * and lib/pack-delete.ts sweeps the child tables best-effort "on the
 * understanding that what is left is rows nothing reads". This read them. A
 * student dropped from a study group kept every row they had rated in its pack,
 * each with a `next_review` receding further into the past, and was told they
 * had cards waiting every single morning — for a queue that opens empty, and
 * that they cannot clear, because the cards are not theirs. The only thing in
 * that email that works is the unsubscribe link.
 *
 * So the count is now the app's count: one entry per (student, pack, card), in
 * packs that student can still open — their own and the ones they joined, which
 * is the same union lib/study-packs.ts assembles for every screen. What it
 * still can't check is that the index points at a card with both sides, since
 * that means reading the `flashcards` of every pack in the system inside one
 * cron invocation. That gap is bounded and tested for direction below: the
 * email may promise a card a trimmed deck no longer has, and may never promise
 * fewer than the queue holds.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { dueByUser, type DueRow, type PackAccess } from "../lib/reminder-queue";
import { dueCardsByPack, type QueuePack, type QueueProgress } from "../lib/review-queue";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const CRON = withoutComments(readFileSync(join(ROOT, "app/api/cron/reminders/route.ts"), "utf8"));
const QUEUE_LIB = readFileSync(join(ROOT, "lib/reminder-queue.ts"), "utf8");

const ANA = "11111111-1111-1111-1111-111111111111";
const BEN = "22222222-2222-2222-2222-222222222222";
const TODAY = "2026-08-13";

const row = (user: string, pack: number, card: number): DueRow => ({
  user_id: user,
  pack_id: pack,
  card_index: card,
});

test("two rows for one card are one card", () => {
  // The race db/one-row-per-key.sql indexes against where it has been run: two
  // tabs rating the same card leave two rows that agree on everything but
  // interval.
  const counts = dueByUser(
    [row(ANA, 1, 0), row(ANA, 1, 0), row(ANA, 1, 1)],
    { owned: [{ id: 1, user_id: ANA }], joined: [] },
  );
  assert.equal(counts.get(ANA), 2);
});

test("a pack the student can no longer open is not cards they have due", () => {
  const access: PackAccess = { owned: [{ id: 7, user_id: BEN }], joined: [] };
  // Ana rated four cards in Ben's pack while she was in the study group, and
  // was then removed. The rows are still hers; the pack is not.
  const counts = dueByUser(
    [row(ANA, 7, 0), row(ANA, 7, 1), row(ANA, 7, 2), row(ANA, 7, 3)],
    access,
  );
  assert.equal(counts.get(ANA), undefined, "this is the email that arrives every morning forever");
  assert.equal(counts.size, 0, "and it is nobody else's either — the pack is Ben's, the rows are Ana's");
});

test("a pack the student joined is cards they have due", () => {
  // The other half of the same rule, and the one lib/study-packs.ts exists for:
  // a member's progress in a shared pack is their own progress.
  const counts = dueByUser(
    [row(ANA, 7, 0), row(ANA, 7, 1)],
    { owned: [{ id: 7, user_id: BEN }], joined: [{ pack_id: 7, user_id: ANA }] },
  );
  assert.equal(counts.get(ANA), 2);
});

test("a membership is one student's, not the pack's", () => {
  const counts = dueByUser(
    [row(ANA, 7, 0), row(BEN, 7, 0)],
    { owned: [{ id: 9, user_id: BEN }], joined: [{ pack_id: 7, user_id: BEN }] },
  );
  assert.equal(counts.get(BEN), 1);
  assert.equal(counts.get(ANA), undefined, "Ben's membership is not Ana's");
});

test("the same card index in two packs is two cards", () => {
  const counts = dueByUser(
    [row(ANA, 1, 0), row(ANA, 2, 0)],
    { owned: [{ id: 1, user_id: ANA }, { id: 2, user_id: ANA }], joined: [] },
  );
  assert.equal(counts.get(ANA), 2, "the key collapsed two packs into one");
});

test("a pack with nobody on it is reachable by nobody", () => {
  // The empty string is a key like any other, and the two blanks agree with
  // each other: a pack whose owner column came back empty, and a progress row
  // whose student did, make a matching pair and count each other into a
  // recipient named "". Guarding the rows instead of the packs looks like the
  // same fix and isn't — an unowned pack in the set is what makes the pair.
  const counts = dueByUser(
    [{ user_id: "", pack_id: 2, card_index: 0 } as DueRow, row(ANA, 1, 0)],
    { owned: [{ id: 1, user_id: ANA }, { id: 2, user_id: "" }], joined: [] },
  );
  assert.deepEqual([...counts], [[ANA, 1]]);
});

test("a membership with nobody on it is reachable by nobody", () => {
  const counts = dueByUser(
    [{ user_id: "", pack_id: 3, card_index: 0 } as DueRow, row(ANA, 1, 0)],
    { owned: [{ id: 1, user_id: ANA }], joined: [{ pack_id: 3, user_id: "" }] },
  );
  assert.deepEqual([...counts], [[ANA, 1]]);
});

// ── the number in the email is the number in the queue ──

const deck = (n: number): QueuePack["flashcards"] =>
  Array.from({ length: n }, (_, i) => ({ question: `q${i}`, answer: `a${i}` }));

/** What /review would actually offer, for the cards that have a date on them. */
function queueCount(packs: QueuePack[], progress: QueueProgress[]): number {
  let total = 0;
  for (const cards of dueCardsByPack(packs, progress, TODAY).values()) total += cards.length;
  return total;
}

test("the count in the email is the count in the queue", () => {
  // Two packs, one shared, a duplicate row, and a row for a pack that is gone.
  const packs: QueuePack[] = [
    { id: 1, title: "Anatomy", flashcards: deck(3) },
    { id: 7, title: "Study group", flashcards: deck(2) },
  ];
  const progress: QueueProgress[] = [
    { pack_id: 1, card_index: 0, next_review: "2026-08-12" },
    { pack_id: 1, card_index: 0, next_review: "2026-08-12" },
    { pack_id: 1, card_index: 1, next_review: TODAY },
    { pack_id: 1, card_index: 2, next_review: "2026-09-01" },
    { pack_id: 7, card_index: 0, next_review: "2026-08-01" },
    { pack_id: 404, card_index: 0, next_review: "2026-01-01" },
  ];
  const due = progress.filter((p) => (p.next_review ?? "") <= TODAY);

  const emailed = dueByUser(
    due.map((p) => row(ANA, p.pack_id, p.card_index)),
    { owned: [{ id: 1, user_id: ANA }], joined: [{ pack_id: 7, user_id: ANA }] },
  );
  assert.equal(emailed.get(ANA), queueCount(packs, progress));
  assert.equal(emailed.get(ANA), 3, "two cards in Anatomy and one in the shared pack");
});

test("the email never promises fewer cards than the queue holds", () => {
  // The one rule `cardsForRows` applies that this count cannot: the index has
  // to still point at a card with both sides. Reading that means the
  // `flashcards` of every pack in the system, which is the read this job has
  // always refused — so the difference is left, and pinned to the harmless
  // direction. A student who trimmed their own deck may be offered a card that
  // isn't there; a student with cards waiting is never told there are none.
  const packs: QueuePack[] = [{ id: 1, title: "Trimmed", flashcards: deck(1) }];
  const progress: QueueProgress[] = [
    { pack_id: 1, card_index: 0, next_review: "2026-08-01" },
    { pack_id: 1, card_index: 5, next_review: "2026-08-01" },
  ];
  const emailed = dueByUser(
    progress.map((p) => row(ANA, p.pack_id, p.card_index)),
    { owned: [{ id: 1, user_id: ANA }], joined: [] },
  ) .get(ANA) ?? 0;
  assert.ok(emailed >= queueCount(packs, progress), "an undercount is a student who hears nothing");
  assert.equal(emailed, 2);
  assert.equal(queueCount(packs, progress), 1);
});

// ── the cron asks for what the count needs ──

test("the cron reads every column the count is made of", () => {
  // Derived from the type rather than listed here: widen `DueRow` and this
  // fails until the read widens with it. `select("user_id")` was the whole
  // defect, and it typechecked.
  const decl = /export type DueRow = \{([^}]*)\}/.exec(QUEUE_LIB);
  assert.ok(decl, "DueRow moved — this guard is reading nothing");
  const columns = [...decl[1].matchAll(/(\w+)\s*:/g)].map((m) => m[1]);
  assert.ok(columns.length >= 3, `only found ${columns.join(", ")}`);

  const read = /from\("card_progress"\)\s*\.select\("([^"]*)"\)/.exec(CRON);
  assert.ok(read, "the cron's card_progress read moved");
  for (const column of columns) {
    assert.ok(read[1].includes(column), `the due count reads ${column}, the cron doesn't select it`);
  }
});

test("the cron reads which packs each student can still open", () => {
  // Both halves of the union, because a count over one of them is the bug in
  // the other direction: owned-only drops the shared packs /review offers, and
  // that is the same mistake lib/study-packs.ts was written to end.
  assert.match(CRON, /from\("packs"\)/, "without the pack list, every row looks reachable");
  assert.match(CRON, /from\("pack_members"\)/, "without memberships, a shared pack looks like one you left");
  // And a run that couldn't read them says so rather than reporting a quiet
  // day: with no pack list at all, every count is zero and every student is
  // filed under "nothing due", which is what an ordinary Sunday looks like.
  // The condition, not only the sentence — a message in a branch nothing
  // reaches is a comment with a status code in it.
  const guard = /\bif \(([^)]*\bdueRead\.complete\b[^)]*)\) \{([\s\S]{0,500}?)\n  \}/.exec(CRON);
  assert.ok(guard, "nothing in the run turns on whether the due count was read in full");
  assert.match(guard[2], /could not read the pack list/);
  assert.match(guard[2], /status: 500/, "a cheerful zero doesn't appear in the cron's history");
});
