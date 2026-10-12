import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildReviewQueue,
  dueCards,
  dueCardsByPack,
  flattenCards,
  oneRowPerCard,
  ratedCards,
  ratedCardsByPack,
  unseenCards,
  NEW_CARDS_PER_SESSION,
  type QueuePack,
  type QueueProgress,
} from "../lib/review-queue";
import { EASES, getReadinessScore, gradeCard, type Ease } from "../lib/spaced-repetition";
import { sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const DASHBOARD = src("app/dashboard/page.tsx");
const PACK = src("app/pack/[id]/page.tsx");
const WEAK = src("app/weak-spots/page.tsx");

const TODAY = "2026-07-01";

/** A pack of `n` cards, numbered so a card can be identified in the queue. */
function pack(id: number, n: number, title = `Pack ${id}`): QueuePack {
  return {
    id,
    title,
    flashcards: Array.from({ length: n }, (_, i) => ({
      question: `q${id}.${i}`,
      answer: `a${id}.${i}`,
    })),
  };
}

function row(packId: number, cardIndex: number, nextReview?: string, reviewCount = 1): QueueProgress {
  return { pack_id: packId, card_index: cardIndex, next_review: nextReview, review_count: reviewCount };
}

/** A rated row. `next_review` is beside the point here, so it is left unset. */
function rated(packId: number, cardIndex: number, ease: Ease, reviewCount = 1): QueueProgress {
  return { pack_id: packId, card_index: cardIndex, ease, review_count: reviewCount };
}

/** Pinned so a test asserts on the queue and not on Math.random. */
const fixed = { random: () => 0 };

test("a pack that has never been rated still gives the student cards to review", () => {
  // The bug this whole module exists for: the queue was built from
  // card_progress alone, so a freshly uploaded pack produced an empty session
  // and the home screen congratulated the student for being ahead.
  const queue = buildReviewQueue([pack(1, 5)], [], TODAY, fixed);

  assert.equal(queue.length, 5);
  assert.ok(queue.every((c) => c.isNew));
  assert.deepEqual(
    queue.map((c) => c.cardIndex).sort((a, b) => a - b),
    [0, 1, 2, 3, 4]
  );
});

test("a new card is marked so its rating gets inserted, not written into nothing", () => {
  // `update` against a card with no row matches zero rows and reports success,
  // so without this flag the rating disappears and the card is new again
  // tomorrow. It cannot be inferred from reviewCount, which is 0 both for a
  // card never seen and for one that was just failed.
  const queue = buildReviewQueue([pack(1, 2)], [row(1, 0, TODAY, 0)], TODAY, fixed);

  const seen = queue.find((c) => c.cardIndex === 0);
  const unseen = queue.find((c) => c.cardIndex === 1);
  assert.equal(seen?.reviewCount, 0);
  assert.equal(seen?.isNew, false);
  assert.equal(unseen?.reviewCount, 0);
  assert.equal(unseen?.isNew, true);
});

test("due cards come before new ones", () => {
  // What's already been learned and is about to be forgotten is worth more
  // than what hasn't been started.
  const queue = buildReviewQueue(
    [pack(1, 6)],
    [row(1, 0, TODAY), row(1, 1, "2026-06-20"), row(1, 2, "2026-07-09")],
    TODAY,
    fixed
  );

  const firstNew = queue.findIndex((c) => c.isNew);
  assert.equal(firstNew, 2, "two cards are due");
  assert.ok(queue.slice(firstNew).every((c) => c.isNew));
  assert.equal(queue.length, 5, "the card due in nine days is not offered");
});

test("a card already scheduled is never offered as new", () => {
  const progress = [row(1, 0, "2026-08-01"), row(1, 1, "2026-09-01")];
  const queue = buildReviewQueue([pack(1, 3)], progress, TODAY, fixed);

  assert.deepEqual(queue.map((c) => c.cardIndex), [2]);
  assert.equal(queue[0].isNew, true);
});

test("a 300-card upload does not open as a 300-card session", () => {
  const queue = buildReviewQueue([pack(1, 300)], [], TODAY, fixed);

  assert.equal(queue.length, NEW_CARDS_PER_SESSION);
  assert.equal(new Set(queue.map((c) => c.cardIndex)).size, NEW_CARDS_PER_SESSION);
});

test("the cap applies to new cards only — everything due is still offered", () => {
  const due = Array.from({ length: 40 }, (_, i) => row(1, i, "2026-06-30"));
  const queue = buildReviewQueue([pack(1, 100)], due, TODAY, { ...fixed, newLimit: 5 });

  assert.equal(queue.filter((c) => !c.isNew).length, 40);
  assert.equal(queue.filter((c) => c.isNew).length, 5);
});

test("new cards are taken in pack order, so a session stays on one subject", () => {
  // Callers sort `packs`; /review sorts newest first, which is the pack the
  // student most likely just uploaded.
  const queue = buildReviewQueue([pack(1, 3), pack(2, 3)], [], TODAY, { ...fixed, newLimit: 4 });

  assert.equal(queue.filter((c) => c.packId === 1).length, 3);
  assert.equal(queue.filter((c) => c.packId === 2).length, 1);
});

test("a card with a blank side is skipped without shifting the ones after it", () => {
  // coerceStoredCards keeps the slot so card_progress indexes stay aligned;
  // the queue just has nothing to ask.
  const broken: QueuePack = {
    id: 1,
    title: "Broken",
    flashcards: [{ question: "q", answer: "a" }, { question: "only a question" }, null, { question: "q3", answer: "a3" }],
  };
  const queue = buildReviewQueue([broken], [], TODAY, fixed);

  assert.deepEqual(queue.map((c) => c.cardIndex).sort((a, b) => a - b), [0, 3]);
  assert.equal(queue.find((c) => c.cardIndex === 3)?.question, "q3");
});

test("progress left behind by a card that no longer exists is ignored", () => {
  // Regenerating a pack can leave rows pointing past the end of the deck.
  const queue = buildReviewQueue([pack(1, 2)], [row(1, 7, TODAY), row(9, 0, TODAY)], TODAY, fixed);

  assert.equal(queue.length, 2);
  assert.ok(queue.every((c) => c.isNew));
});

test("a pack column that isn't a list of cards contributes nothing rather than crashing", () => {
  const queue = buildReviewQueue(
    [{ id: 1, title: "Bad", flashcards: "not a deck" }, pack(2, 2)],
    [],
    TODAY,
    fixed
  );

  assert.equal(queue.length, 2);
  assert.ok(queue.every((c) => c.packId === 2));
});

test("a new card graded easy comes back in three days, not seven", () => {
  // The queue hands the scheduler reviewCount 0, which is the rung the
  // scheduler reserves for a first sighting. Getting this wrong is what made
  // every card skip its first interval.
  const [card] = buildReviewQueue([pack(1, 1)], [], TODAY, fixed);
  const graded = gradeCard("easy", card.reviewCount, new Date(2026, 6, 1));

  assert.equal(graded.nextReview, "2026-07-04");
  assert.equal(graded.reviewCount, 1);
});

test("nothing to do is still nothing to do", () => {
  const progress = [row(1, 0, "2026-08-01"), row(1, 1, "2026-08-02")];
  assert.deepEqual(buildReviewQueue([pack(1, 2)], progress, TODAY, fixed), []);
  assert.deepEqual(buildReviewQueue([], [], TODAY, fixed), []);
});

// ── one row per card ────────────────────────────────────────────────────────

test("two rows for the same card are one card", () => {
  // `card_progress` gets its unique index on (user, pack, card) from
  // db/one-row-per-key.sql, which has been applied — and only where it has, so
  // two tabs rating the same card at the same instant can still leave two
  // rows. Every reader that walked rows rather than cards turned that into a
  // second copy of one card.
  const rows = [row(1, 0, TODAY, 4), row(1, 0, TODAY), row(1, 1, TODAY)];
  // Which copy wins is the migration's own order — see
  // tests/duplicate-progress-order.test.ts. Not the first one read: two copies
  // due the same day are settled by the one claiming the least progress,
  // because that count is what the next interval is graded from.
  assert.deepEqual(oneRowPerCard(rows), [rows[1], rows[2]], "the copy the database would keep wins");
});

test("the same index in two different packs is two different cards", () => {
  const rows = [row(1, 0, TODAY), row(2, 0, TODAY)];
  assert.deepEqual(oneRowPerCard(rows), rows);
});

test("nothing to de-duplicate is left alone, in order", () => {
  const rows = [row(1, 2, TODAY), row(1, 0, TODAY), row(1, 1, TODAY)];
  assert.deepEqual(rows.map((r) => r.card_index), [2, 0, 1], "and the fixture is not already sorted");
  assert.deepEqual(oneRowPerCard(rows), rows);
  assert.deepEqual(oneRowPerCard([]), []);
});

// ── what "due today" means ──────────────────────────────────────────────────

test("the badge counts the cards the session will actually offer", () => {
  // Four rows, three of which the daily review has always thrown away: a
  // second copy of card 0, a row pointing past the end of the deck, and a row
  // for a card that has since gone blank. The dashboard used to count all
  // four and put "5 due" on a pack with two cards to review.
  const deck: QueuePack = {
    id: 1,
    title: "Deck",
    flashcards: [{ question: "q0", answer: "a0" }, { question: "only a question" }, { question: "q2", answer: "a2" }],
  };
  const progress = [
    row(1, 0, TODAY),
    row(1, 0, "2026-06-01"),
    row(1, 1, TODAY),
    row(1, 9, TODAY),
    row(1, 2, TODAY),
  ];

  assert.equal(progress.length, 5, "the number the badge used to show");
  assert.equal(oneRowPerCard(progress).length, 4, "one of the five is a second copy");

  const due = dueCardsByPack([deck], progress, TODAY).get(1) ?? [];
  assert.deepEqual(due.map((c) => c.cardIndex), [0, 2]);
  assert.equal(due.length, buildReviewQueue([deck], progress, TODAY, fixed).filter((c) => !c.isNew).length);
});

test("a card is due if any of its rows says so", () => {
  // De-duplicating before the date is checked would drop the copy that
  // answered yes and hide the card from its own review.
  const progress = [row(1, 0, "2026-12-01"), row(1, 0, TODAY)];

  assert.deepEqual((dueCardsByPack([pack(1, 2)], progress, TODAY).get(1) ?? []).map((c) => c.cardIndex), [0]);
});

test("a card not due yet is not on the badge", () => {
  assert.deepEqual([...dueCardsByPack([pack(1, 2)], [row(1, 0, "2026-08-01")], TODAY).keys()], []);
  assert.deepEqual([...dueCardsByPack([pack(1, 2)], [], TODAY).keys()], []);
});

test("each pack gets its own count, in card order", () => {
  const byPack = dueCardsByPack(
    [pack(1, 4), pack(2, 4)],
    [row(2, 3, TODAY), row(1, 2, TODAY), row(1, 0, TODAY), row(2, 1, TODAY)],
    TODAY
  );

  assert.deepEqual((byPack.get(1) ?? []).map((c) => c.cardIndex), [0, 2]);
  assert.deepEqual((byPack.get(2) ?? []).map((c) => c.cardIndex), [1, 3]);
  assert.equal(byPack.get(1)?.[0].packTitle, "Pack 1");
});

test("a due card carries what the scheduler needs to grade it", () => {
  const [card] = dueCardsByPack([pack(1, 1)], [row(1, 0, TODAY, 3)], TODAY).get(1) ?? [];

  assert.equal(card.isNew, false, "it has a row, so the rating updates rather than inserts");
  assert.equal(card.reviewCount, 3);
  assert.equal(card.question, "q1.0");
  assert.equal(card.answer, "a1.0");
});

test("the pack screen asks the same question without a pack_id to ask it with", () => {
  // It reads card_progress already filtered to its own pack, so its rows have
  // no pack_id column at all.
  const scoped = [
    { card_index: 0, next_review: TODAY, review_count: 2 },
    { card_index: 0, next_review: TODAY, review_count: 9 },
    { card_index: 1, next_review: "2026-08-01", review_count: 0 },
  ];

  assert.deepEqual(dueCards(pack(1, 2), scoped, TODAY).map((c) => c.cardIndex), [0]);
  assert.deepEqual(dueCards(pack(1, 2), [], TODAY), []);
});

test("a duplicated row does not ask the student the same card twice", () => {
  // The symptom: rate the card, and it is immediately the next card.
  const queue = buildReviewQueue([pack(1, 3)], [row(1, 0, TODAY), row(1, 0, TODAY)], TODAY, fixed);

  assert.equal(queue.filter((c) => !c.isNew).length, 1);
  assert.equal(new Set(queue.map((c) => `${c.packId}:${c.cardIndex}`)).size, queue.length);
});

test("everything due is offered, not just the first pack's", () => {
  // The queue flattens a map now, and a map is the one shape where "take the
  // cards" and "take the first pack's cards" look alike.
  const queue = buildReviewQueue(
    [pack(1, 2), pack(2, 2)],
    [row(1, 0, TODAY), row(2, 0, TODAY)],
    TODAY,
    { ...fixed, newLimit: 0 }
  );

  assert.deepEqual(queue.map((c) => c.packId).sort(), [1, 2]);
});

// ── what a rating means ─────────────────────────────────────────────────────

test("a card rated hard twice is one weak spot", () => {
  // The dashboard button said "Practice 2 weak spots" over one card.
  const rows = [rated(1, 0, "hard"), rated(1, 0, "hard", 4)];
  assert.equal(rows.length, 2, "two rows for the one card");

  assert.deepEqual(flattenCards(ratedCardsByPack([pack(1, 2)], rows, "hard")).map((c) => c.cardIndex), [0]);
});

test("a card counts under the rating it was last given, and only that one", () => {
  const packs = [pack(1, 3)];
  const progress = [rated(1, 0, "hard"), rated(1, 1, "medium"), rated(1, 2, "easy")];

  const counted = EASES.map((ease) => flattenCards(ratedCardsByPack(packs, progress, ease)).length);
  assert.deepEqual(counted, [1, 1, 1], "one each, in EASES order");
  assert.equal(counted.reduce((a, b) => a + b, 0), progress.length, "and no card counted twice");
});

test("a card edited down to nothing stops being a weak spot", () => {
  // The pack screen lets a student clear either side of a card. The progress
  // row survives that, and the weak-spot session used to open on the blank.
  const deck: QueuePack = {
    id: 1,
    title: "Deck",
    flashcards: [{ question: "q0", answer: "a0" }, { question: "", answer: "a1" }],
  };

  const progress = [rated(1, 0, "hard"), rated(1, 1, "hard")];
  assert.equal(progress.length, 2, "both cards were rated hard");
  assert.deepEqual(
    flattenCards(ratedCardsByPack([deck], progress, "hard")).map((c) => c.cardIndex),
    [0],
    "and only one of them is still a card"
  );
});

test("a rating left behind by a deleted pack is not a weak spot", () => {
  // lib/pack-delete.ts clears the child tables best-effort and says so, on the
  // understanding that what survives is rows nothing reads. The dashboard read
  // them: it offered "Practice 1 weak spot" over a link to a page that then
  // said the student had none.
  const orphan = [rated(7, 0, "hard")];

  assert.deepEqual(flattenCards(ratedCardsByPack([pack(1, 2)], orphan, "hard")), []);
  assert.deepEqual(flattenCards(ratedCardsByPack([], orphan, "hard")), []);
});

test("a weak card carries what a session needs to ask and grade it", () => {
  const [card] = flattenCards(ratedCardsByPack([pack(1, 1)], [rated(1, 0, "hard", 6)], "hard"));

  assert.equal(card.packTitle, "Pack 1");
  assert.equal(card.question, "q1.0");
  assert.equal(card.answer, "a1.0");
  assert.equal(card.reviewCount, 6);
  assert.equal(card.isNew, false, "it came from a row, so the rating updates it");
});

test("the pack screen counts its own weak cards without a pack_id to count by", () => {
  const scoped = [
    { card_index: 0, ease: "hard" as Ease, review_count: 2 },
    { card_index: 0, ease: "hard" as Ease, review_count: 9 },
    { card_index: 1, ease: "easy" as Ease, review_count: 3 },
  ];
  assert.equal(scoped.length, 3, "three rows over two cards");

  assert.deepEqual(ratedCards(pack(1, 2), scoped, "hard").map((c) => c.cardIndex), [0]);
  assert.deepEqual(ratedCards(pack(1, 2), scoped, "easy").map((c) => c.cardIndex), [1]);
  assert.deepEqual(ratedCards(pack(1, 2), scoped, "medium"), []);
});

test("a deck's ratings never add up to more cards than the deck holds", () => {
  // What the study plan sends the model: it subtracts the three from the deck
  // size to get "unstudied", so a row counted twice made that number a lie and
  // enough of them made it negative.
  const deck = pack(1, 3);
  const scoped = [
    { card_index: 0, ease: "hard" as Ease },
    { card_index: 0, ease: "hard" as Ease },
    { card_index: 1, ease: "easy" as Ease },
    { card_index: 9, ease: "easy" as Ease },
  ];
  assert.equal(scoped.length, 4, "four rows: a second copy of one card, and one card that is gone");

  const rated3 = EASES.reduce((n, ease) => n + ratedCards(deck, scoped, ease).length, 0);
  assert.equal(rated3, 2);
  assert.equal(3 - rated3, 1, "one card of the three has never been rated");
});

test("flattening keeps pack order and then deck order", () => {
  const flat = flattenCards(
    ratedCardsByPack(
      [pack(2, 3), pack(1, 3)],
      [rated(1, 1, "hard"), rated(2, 2, "hard"), rated(1, 0, "hard"), rated(2, 0, "hard")],
      "hard"
    )
  );

  assert.deepEqual(flat.map((c) => `${c.packId}.${c.cardIndex}`), ["2.0", "2.2", "1.0", "1.1"]);
  assert.deepEqual(flattenCards(new Map()), []);
});

test("a full readiness bar means a deck the student actually knows", () => {
  // The number under a pack, beside its exam countdown, the one a student
  // reads to decide whether to keep studying. Five cards; two of them rated
  // easy and nothing else, so two fifths of the way there.
  const flashcards = [
    { question: "q0", answer: "a0" },
    { question: "q1", answer: "a1" },
    // Edited blank since it was rated: nothing left to ask.
    { question: "", answer: "a2" },
    { question: "q3", answer: "a3" },
    { question: "q4", answer: "a4" },
  ];
  const deck: QueuePack = { id: 1, title: "Deck", flashcards };
  assert.equal(flashcards.length, 5, "a five-card deck");
  const progress = [
    // Two tabs, one card, twice over.
    rated(1, 0, "easy"), rated(1, 0, "easy", 3),
    rated(1, 1, "easy"), rated(1, 1, "easy", 3),
    rated(1, 2, "easy"),
    // Left behind by a deck that was regenerated shorter.
    rated(1, 9, "easy"),
  ];
  assert.equal(progress.length, 6, "six rows over the two cards that are still cards");

  const rowCount = progress.filter((r) => r.ease === "easy").length;
  assert.equal(rowCount, 6);
  assert.equal(
    getReadinessScore(flashcards.length, rowCount, 0), 100,
    "counting rows fills the bar over a deck three fifths unlearned"
  );

  const cardCount = ratedCardsByPack([deck], progress, "easy").get(1)?.length ?? 0;
  assert.equal(cardCount, 2);
  assert.equal(getReadinessScore(flashcards.length, cardCount, 0), 40);
});

test("only one file decides which rows a rating is about", () => {
  // Four screens counted ratings, each with its own `.filter` on the column,
  // and the fifth was found only after the other four were fixed: it filtered
  // an intermediate rather than the state, so a search for the state's name
  // could not see it. There is one filter now, and this is what keeps a sixth
  // from being written beside the readiness bar the way the fifth was.
  const filters = sources()
    .filter(([, code]) => /\.filter\(\(\w+\) => \w+\.ease\b/.test(withoutComments(code)))
    .map(([rel]) => rel)
    .sort();
  assert.deepEqual(filters, ["lib/review-queue.ts"]);
});

// ── the screens go through it ───────────────────────────────────────────────

test("the dashboard badge is the shared answer, not its own", () => {
  assert.match(DASHBOARD, /const dueByPack = dueCardsByPack\(packs, cardProgress, today\);/);
  assert.match(DASHBOARD, /dueByPack\.get\(packId\)\?\.length \?\? 0/);
  assert.doesNotMatch(DASHBOARD, /isDue/, "counting rows by hand is what put a wrong number on the badge");
});

test("the pack screen's due button is the shared answer too", () => {
  assert.match(PACK, /const packRow = \{ id: packId \?\? 0, title, flashcards \};/);
  assert.match(PACK, /dueCards\(packRow, cardProgress, today\)/);
  // Comments stripped, which the other two lines do not need: this one is
  // about what the screen computes, and `isDue` is also the name the prose on
  // that screen uses to explain why the shared answer is the right one. A rule
  // that forbids a word from appearing in a sentence is not the rule anyone
  // meant to write.
  assert.doesNotMatch(withoutComments(PACK), /isDue/, "`.find` over the rows reads the first one, not the due one");
});

test("the pill over the pack list counts the pack list", () => {
  // Three honest numbers, one word. `totalDue` is the daily review — due cards
  // plus a run of never-seen ones — and it belongs on the button that opens
  // that session. `packsDue` is what the list below is holding, which is the
  // sum of the badges on it. The pill heading that list printed `totalDue`, so
  // it read "29 cards due today" over badges of seven and two, and the twenty
  // cards making up the difference were ones the student had never seen — the
  // one thing "due" cannot mean.
  assert.match(DASHBOARD, /const packsDue = flattenCards\(dueByPack\)\.length;/);
  // Hidden when the list below has nothing due, rather than when the session
  // has nothing to offer: a student whose cards are all unseen would otherwise
  // get a pill reading "0 cards due today" over three packs.
  assert.match(DASHBOARD, /\{packsDue > 0 && \(/);
  // The third is the goal's, and it used to be `totalDue` as well. That is the
  // one number of the three that can grow while the student is working — the
  // never-seen cards are capped per session, so twenty cleared is twenty back —
  // and a goal computed from it moved every time it was approached. What the
  // ring measures is what today asked for; tests/goal-reachable.test.ts is
  // about that, and this line is only here so the two can't drift apart again.
  // Whatever gates the count — tests/unknown-queue-ring.test.ts is about the
  // "did all of it arrive" question that now sits in front of it — the number
  // behind the gate is still what today asked for and not the session's size.
  assert.match(DASHBOARD, /dailyGoal\(reviewedToday, [^)]*scheduledToday\(studyPacks, cardProgress, today\)/);

  // Every counted sentence on the screen and the number it is about, read out
  // of the source rather than looked up two at a time — a new one that reaches
  // for the wrong count is then a line to explain here, not a check nobody
  // thought to add.
  const counted = [
    ...new Set(
      [...DASHBOARD.matchAll(/t\("dashboard\.(\w+)", \{ count: ([\w.()]+) \}\)/g)]
        .map((m) => `${m[1]} = ${m[2]}`)
    ),
  ].sort();
  assert.deepEqual(counted, [
    "currentStreak = streak",
    "dailyReview = totalDue",
    "dayUnit = streak",
    "dueBadge = getDueCount(pack.id)",
    "dueLine = totalDue",
    "dueTodayLong = packsDue",
    "dueTodayShort = packsDue",
    // One key, two expressions, and that is the honest state of the screen:
    // the owned packs arrive with their cards because the review queue is
    // built from them, and the shared ones arrive as a number because nothing
    // here opens them. Both say "N cards"; see lib/pack-counts.ts.
    "flashcardsCount = cardCount(pack)",
    "flashcardsCount = cardsLeft(pack.flashcards)",
    "milestoneShareText = days",
    "milestoneTitle = days",
    "studiedOn = studiedDates.size",
    // Not `packs.length`, which is the size of the array the screen is holding
    // — zero before the read, zero after a failed one, and a prefix after one
    // that stopped short. `packTotal` is `null` until the library has actually
    // been counted, and the header draws nothing while it is.
    // See tests/library-total-counted.test.ts.
    "totalPacks = packTotal",
    "weakSpotsCta = weakCount",
  ]);
});

test("the dashboard's two rating counts are cards too", () => {
  // The weak one is a button that opens /weak-spots; the mastered one is a stat
  // and the value behind two achievements. Both were `.filter(...).length` over
  // the rows, which counts a duplicate twice and counts a pack that is gone.
  //
  // Read out of the source rather than looked for one rating at a time: a
  // rating that stops going through `ratedCardsByPack` is then a missing entry
  // here, rather than a check nobody remembered to write.
  const declared = [
    ...DASHBOARD.matchAll(/const (\w+)ByPack = ratedCardsByPack\((\w+), cardProgress, "(\w+)"\);/g),
  ];
  assert.deepEqual(declared.map((m) => m[3]).sort(), [...EASES].sort());
  assert.deepEqual(
    declared.map((m) => m[1]), declared.map((m) => m[3]),
    "and each map is named after the rating it holds"
  );
  // Which pack list each one ranges over, pinned rather than left to whichever
  // name is in scope. `hard` is the union of owned and joined packs because it
  // is only ever read as the number on the "Practice N weak spots" button, and
  // /weak-spots shows that union — a button that promises fewer cards than the
  // screen behind it holds is the same broken promise as one that promises more.
  // `easy` is the mastered stat and the value behind two achievements, and
  // `medium` feeds the readiness bar on an owned pack's card, so both stay on
  // the library the student actually owns: joining a pack somebody else made is
  // not an achievement, and it must not move a leaderboard.
  assert.deepEqual(
    Object.fromEntries(declared.map((m) => [m[3], m[2]])),
    { easy: "packs", medium: "packs", hard: "studyPacks" },
    "a rating count changed which packs it ranges over",
  );
  assert.match(DASHBOARD, /masteredCount = flattenCards\(easyByPack\)\.length/);
  assert.match(DASHBOARD, /weakCount = flattenCards\(hardByPack\)\.length/);
});

test("the readiness bar is cards over cards", () => {
  // The last of the five readers, and the worst of them: the other four put a
  // wrong count on a button, and this one put a wrong percentage under a pack
  // with an exam date on it. `getReadinessScore` clamps at 100, so enough
  // stale rows read as a deck learned rather than as a number out of range.
  assert.match(
    DASHBOARD,
    // Over the cards the pack holds, not its slots: the numerator passes over
    // a removed card, so the denominator has to (tests/removed-card-counts.test.ts).
    /getReadinessScore\(\s*cardsLeft\(pack\.flashcards\),\s*easyByPack\.get\(pack\.id\)\?\.length \?\? 0,\s*mediumByPack\.get\(pack\.id\)\?\.length \?\? 0\s*\)/
  );
});

test("the four numbers the pack screen prints add up to the deck", () => {
  // Easy, Medium, Hard and Unseen sit in one four-cell row under the study
  // plan, and the same four go to the model that writes it. Three of them were
  // row counts against a deck size, so the row did not add up.
  for (const ease of ["hard", "medium", "easy"]) {
    assert.match(PACK, new RegExp(`ratedCards\\(packRow, cardProgress, "${ease}"\\)`));
  }
  // Against the cards the pack holds, not its slots: a removed card keeps its
  // slot and is none of the four (tests/pack-remove-card.test.ts).
  assert.match(PACK, /unseenCount = cardCount - \(hardCardPairs\.length \+ mediumCount \+ easyCount\)/);
  assert.doesNotMatch(PACK, /cardProgress\.filter\(\(p\) => p\.ease/);
});

test("the weak-spot list is one card per card", () => {
  assert.match(WEAK, /flattenCards\(ratedCardsByPack\(packs, progress, "hard"\)\)/);
  assert.doesNotMatch(WEAK, /packs\.find\(/, "walking the packs by hand is what let a blank card in");
});

test("the migration that stops the duplicate being made covers this table", () => {
  // The de-duplication above is what keeps a duplicate off the screen; this is
  // what stops it existing. lib/card-progress.ts points here for it.
  const sql = src("db/one-row-per-key.sql");
  assert.match(sql, /create unique index if not exists card_progress_user_pack_card_key\s*\n\s*on card_progress \(user_id, pack_id, card_index\);/);
  assert.match(sql, /partition by user_id, pack_id, card_index/, "and de-duplicates what is already there");
});


test("the cards never studied are the ones with no row at all", () => {
  // The other half of what a study plan is told to prioritise. `hardCount` had
  // a list behind it and `unstudied` was a subtraction, so the plan's prompt
  // could name a number of unstudied cards without anything being able to say
  // which ones they were.
  const cards = unseenCards(pack(1, 5), [rated(1, 1, "hard"), rated(1, 3, "easy")]);
  assert.deepEqual(cards.map((c) => c.cardIndex), [0, 2, 4]);
  assert.ok(cards.every((c) => c.isNew), "a card with no row is new by definition");
  assert.deepEqual(cards.map((c) => c.question), ["q1.0", "q1.2", "q1.4"]);
});

test("a row with review_count 0 is studied, not unseen", () => {
  // The distinction QueuedCard.isNew is about, from the other side: since the
  // scheduler started resetting the count on a lapse, 0 means "got it wrong
  // just now" as often as it means anything. Reading it as never-studied would
  // put the card a student has just failed into the list of ones they have not
  // opened — the two halves of the plan's prompt, swapped.
  assert.deepEqual(
    unseenCards(pack(1, 3), [row(1, 0, undefined, 0)]).map((c) => c.cardIndex),
    [1, 2],
  );
});

test("a card edited to nothing is not offered as something to study", () => {
  // Same rule cardsForRows applies to the rated lists, so the three lists a
  // plan is built from agree about what a card is.
  const blank = { id: 1, title: "Pack 1", flashcards: [
    { question: "q0", answer: "a0" },
    { question: "", answer: "a1" },
    { question: "q2", answer: "" },
    { question: "q3", answer: "a3" },
  ] };
  assert.deepEqual(unseenCards(blank, []).map((c) => c.cardIndex), [0, 3]);
});

test("a duplicate row still only marks its card studied once", () => {
  assert.deepEqual(
    unseenCards(pack(1, 3), [rated(1, 0, "hard"), rated(1, 0, "easy")]).map((c) => c.cardIndex),
    [1, 2],
  );
});

test("a row pointing past the end of the deck hides no card", () => {
  // The rows outlive the deck they were written against — an edit that removes
  // cards leaves them behind — so a stale index must not silently take a real
  // card out of the list by matching nothing.
  assert.deepEqual(unseenCards(pack(1, 2), [rated(1, 9, "hard")]).map((c) => c.cardIndex), [0, 1]);
});

test("an unreadable deck has no cards to study rather than throwing", () => {
  // `flashcards` is jsonb and unvalidated, the same reason coerceStoredCards
  // exists. This runs on the pack screen while a plan is being generated.
  assert.deepEqual(unseenCards({ id: 1, title: "x", flashcards: "not a deck" }, []), []);
});

/* ------------------------------------------- new cards for the nearest exam first */

// The 20 new cards a session offers were taken from the packs in the order
// the page read them, newest upload first. A student with an exam on Friday
// who uploaded next month's reading on Tuesday was dealt twenty cards of the
// reading and none for Friday. The packs with an exam still ahead now go
// first, the soonest of them first.

/** A random that is the same sequence every time it is asked for. */
function seeded(seed = 7) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** The pack each new card of a deal came from, counted. */
const newFrom = (queue: { packId: number; isNew: boolean }[]) => {
  const from: Record<number, number> = {};
  for (const c of queue) if (c.isNew) from[c.packId] = (from[c.packId] ?? 0) + 1;
  return from;
};

// The page's order: the newer upload (9) ahead of the older pack (4).
const TWO = [pack(9, 30, "Next month's reading"), pack(4, 30, "Friday's exam")];

test("with an exam in three days, the twenty new cards are that pack's and not the newest upload's", () => {
  const queue = buildReviewQueue(TWO, [], TODAY, { random: seeded(), examDates: new Map([[4, "2026-07-04"]]) });
  assert.equal(queue.length, NEW_CARDS_PER_SESSION);
  assert.deepEqual(newFrom(queue), { 4: 20 }, "new cards were dealt from a pack with no exam ahead of the one with an exam on Friday");
  assert.deepEqual(queue.map((c) => c.cardIndex).sort((a, b) => a - b), Array.from({ length: 20 }, (_, i) => i));
});

test("an exam today still counts as ahead", () => {
  const queue = buildReviewQueue(TWO, [], TODAY, { random: seeded(), examDates: new Map([[4, TODAY]]) });
  assert.deepEqual(newFrom(queue), { 4: 20 });
});

test("an exam date as the database stores it, with a time on it, is read the same", () => {
  const queue = buildReviewQueue(TWO, [], TODAY, { random: seeded(), examDates: new Map([[4, "2026-07-04T00:00:00+00:00"]]) });
  assert.deepEqual(newFrom(queue), { 4: 20 });
});

test("an exam already sat, a date that is not one, an empty map or none at all deal exactly what they did", () => {
  const before = buildReviewQueue(TWO, [], TODAY, { random: seeded() });
  assert.deepEqual(newFrom(before), { 9: 20 }, "this case needs the unsorted deal to start with the first pack");
  for (const [name, examDates] of [
    ["yesterday's exam", new Map([[4, "2026-06-30"]])],
    ["last year's exam", new Map([[4, "2025-07-04"]])],
    ["a date that is not one", new Map([[4, "soon"]])],
    ["an empty date", new Map([[4, ""]])],
    ["an empty map", new Map<number, string>()],
    ["an exam for a pack that is not here", new Map([[777, "2026-07-04"]])],
  ] as const) {
    assert.deepEqual(
      buildReviewQueue(TWO, [], TODAY, { random: seeded(), examDates }), before,
      `${name} changed the deal`,
    );
  }
  assert.deepEqual(buildReviewQueue(TWO, [], TODAY, { random: seeded(), examDates: undefined }), before);
});

test("of two exams the sooner pack is dealt first, and the rest of the twenty come from the next", () => {
  const packs = [pack(9, 30), pack(4, 30), pack(2, 12)];
  const queue = buildReviewQueue(packs, [], TODAY, {
    random: seeded(),
    examDates: new Map([[4, "2026-07-20"], [2, "2026-07-03"]]),
  });
  assert.deepEqual(newFrom(queue), { 2: 12, 4: 8 });
});

test("packs with the same exam day, and packs with none, keep the order they were read in", () => {
  const packs = [pack(9, 5), pack(4, 5), pack(2, 5), pack(1, 5), pack(3, 30)];
  const same = new Map([[2, "2026-07-10"], [4, "2026-07-10"]]);
  const queue = buildReviewQueue(packs, [], TODAY, { random: seeded(), examDates: same });
  // 4 and 2 (both on the 10th, 4 read first), then 9 and 1 as they came.
  assert.deepEqual(newFrom(queue), { 4: 5, 2: 5, 9: 5, 1: 5 });
  const order = buildReviewQueue(packs, [], TODAY, { random: seeded(), examDates: same, newLimit: 7 });
  assert.deepEqual(newFrom(order), { 4: 5, 2: 2 });
});

test("an exam moves no due card: everything due is still offered, in the same order, ahead of the new", () => {
  const progress = [row(9, 0, "2026-06-01"), row(9, 1, "2026-06-20"), row(4, 3, "2026-06-28"), row(4, 4, "2099-01-01")];
  const exam = new Map([[4, "2026-07-04"]]);
  const plain = buildReviewQueue(TWO, progress, TODAY, { random: seeded() });
  const first = buildReviewQueue(TWO, progress, TODAY, { random: seeded(), examDates: exam });
  const due = (q: typeof plain) => q.filter((c) => !c.isNew).map((c) => `${c.packId}:${c.cardIndex}`);
  assert.deepEqual(due(first), due(plain));
  assert.equal(due(first).length, 3);
  assert.ok(first.slice(0, 3).every((c) => !c.isNew), "a new card was dealt ahead of a due one");
  assert.deepEqual(newFrom(first), { 4: 20 });
  assert.ok(!first.some((c) => c.packId === 4 && (c.cardIndex === 3 || c.cardIndex === 4) && c.isNew), "a rated card was offered as new");
});

test("the exam order is the queue's own, and /review hands it the dates it already read", () => {
  const lib = withoutComments(src("lib/review-queue.ts"));
  assert.match(lib, /examDates\?: ReadonlyMap<number, string>/);
  assert.match(lib, /for \(const \[packId, pack\] of examFirst\(\[\.\.\.byId\], examDates, today\)\)/);
  const page = withoutComments(src("app/review/page.tsx"));
  assert.match(page, /buildReviewQueue\([\s\S]{0,200}?\{ progressComplete: progressRes\.complete, examDates: exams \},?\s*\);/);
});
