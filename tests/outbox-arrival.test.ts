/**
 * The first screen opened after the tunnel.
 *
 * w43 kept the ratings and the study day a review couldn't send and sends them
 * once the browser is back online (tests/rating-outbox.test.ts). What it left:
 * the screen the student arrives on reads `card_progress` and `study_sessions`
 * before that flush has written anything. /review dealt the offline-rated
 * cards again as due, and the second rating replaced the first; /weak-spots
 * listed a card already rated Easy; the dashboard kept the streak a day short
 * and the cards due until a reload.
 *
 * Now /weak-spots reads its rows through `withQueuedRatings` and /review takes
 * the answered cards out of the queue it dealt (`withoutQueuedRated`), so a
 * queued rating counts as given with no request and no waiting, and the
 * dashboard lays the box over the rows and the days its loader read
 * (`withQueuedRatings`, `withQueuedDays`) and counts the queued day into the
 * streak the loader set (`streakWithQueuedDays`).
 * None of the three asks for anything it did not ask for before.
 *
 * /review at first filtered only after the deal. That was not enough for a
 * deal with a cap on it: a session introduces twenty new cards at most, and a
 * student who rated a whole session of new cards in the tunnel was dealt the
 * same twenty from a table with no row for them, had all twenty filtered out,
 * and read "all caught up" over the unseen cards behind them. So the deal now
 * reads the box too (`known`, below; run for real, both boxes, through the
 * page's own load in tests/review-load.test.ts), and the filter stays as the
 * second check. The dashboard reads nothing again because every read on it is
 * inventoried (tests/paged.test.ts, tests/unbounded-reads.test.ts,
 * tests/streak.test.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeWriteClient, type Result } from "./fake-write-client";
import type { CardRating } from "../lib/card-progress";
import { flushOutbox } from "../lib/outbox-flush";
import {
  pending, queueRating, queueStudyDay, readOutbox, streakWithQueuedDays, withQueuedDays, withQueuedRatings,
  withoutQueuedRated,
  type Outbox, type QueuedRating,
} from "../lib/rating-outbox";
import { buildReviewQueue, isDue, ratedCardsByPack, unseenBeyond, NEW_CARDS_PER_SESSION, type QueueProgress } from "../lib/review-queue";
import { streakFromDays } from "../lib/dates";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const TODAY = "2026-10-05";
const entry = (over: Partial<QueuedRating> = {}): QueuedRating => ({
  packId: 7, cardIndex: 2, ease: "easy", reviewCount: 3, nextReview: "2026-10-12", ratedAt: 1000, ...over,
});
const box = (...entries: QueuedRating[]): Outbox => ({
  ratings: Object.fromEntries(entries.map((e) => [`${e.packId}/${e.cardIndex}`, e])),
  days: [],
});
const row = (card_index: number, over: Partial<QueueProgress> = {}): QueueProgress => ({
  pack_id: 7, card_index, review_count: 0, next_review: "2026-10-04", ease: "hard", ...over,
});

test("a queued rating replaces its card's row and leaves every other row alone", () => {
  const rows = [row(1), row(2), row(3)];
  const out = withQueuedRatings(rows, box(entry()));
  assert.deepEqual(out, [
    row(1),
    { pack_id: 7, card_index: 2, review_count: 3, next_review: "2026-10-12", ease: "easy" },
    row(3),
  ]);
  assert.equal(out[0], rows[0], "an untouched row is the row that was read");
  assert.deepEqual(rows[1], row(2), "the rows that were read are not written to");
});

test("a replaced row keeps the columns a rating has no word on", () => {
  const [out] = withQueuedRatings([{ ...row(2), id: 91 }], box(entry()));
  assert.deepEqual(out, { id: 91, pack_id: 7, card_index: 2, review_count: 3, next_review: "2026-10-12", ease: "easy" });
});

test("a queued rating for a card with no row adds one", () => {
  const out = withQueuedRatings([row(1)], box(entry({ cardIndex: 5 })));
  assert.deepEqual(out, [
    row(1),
    { pack_id: 7, card_index: 5, review_count: 3, next_review: "2026-10-12", ease: "easy" },
  ]);
});

test("another pack's entry for the same card number touches nothing of this pack's", () => {
  const out = withQueuedRatings([row(2)], box(entry({ packId: 8 })));
  assert.deepEqual(out[0], row(2));
  assert.deepEqual(out.filter((r) => r.pack_id === 7), [row(2)]);
  // And with both packs' rows read, only the entry's own pack is spoken for.
  const both = withQueuedRatings([row(2), row(2, { pack_id: 8 })], box(entry({ packId: 8 })));
  assert.deepEqual(both, [
    row(2),
    { pack_id: 8, card_index: 2, review_count: 3, next_review: "2026-10-12", ease: "easy" },
  ]);
});

test("every row a card has is replaced, so a duplicate can't deal it anyway", () => {
  const out = withQueuedRatings([row(2), row(2)], box(entry()));
  assert.deepEqual(out.map((r) => r.next_review), ["2026-10-12", "2026-10-12"]);
  assert.equal(out.length, 2);
});

test("an empty box gives the rows back as they were", () => {
  const rows = [row(1), row(2)];
  assert.deepEqual(withQueuedRatings(rows, box()), rows);
  assert.deepEqual(withQueuedRatings(rows), rows);
});

test("of two boxes the newer entry for a card speaks, whichever is given first", () => {
  const older = box(entry({ ease: "hard", reviewCount: 0, nextReview: "2026-10-06", ratedAt: 1000 }));
  const newer = box(entry({ ease: "easy", reviewCount: 4, nextReview: "2026-10-20", ratedAt: 2000 }));
  for (const boxes of [[older, newer], [newer, older]]) {
    const [out] = withQueuedRatings([row(2)], ...boxes);
    assert.equal(out.next_review, "2026-10-20");
    assert.equal(out.ease, "easy");
  }
});

test("an entry that vanished from the later box still counts: its write may not be in the rows yet", () => {
  // The box before the read held the rating; a flush wrote it and emptied the
  // box while the read was out with the old row.
  const [out] = withQueuedRatings([row(2)], box(entry()), box());
  assert.equal(out.next_review, "2026-10-12");
});

test("a mangled entry in storage is passed over, not dealt from", () => {
  const junk = { ratings: { "7/2": { packId: "7", cardIndex: 2 }, "7/3": null, "7/4": "x" } } as unknown as Outbox;
  assert.deepEqual(withQueuedRatings([row(2)], junk), [row(2)]);
});

const PACK = {
  id: 7, title: "Biology",
  flashcards: Array.from({ length: 6 }, (_, i) => ({ question: `q${i}`, answer: `a${i}` })),
};

test("the review no longer deals the cards rated offline", () => {
  // Four due cards, two never seen. The four were rated in the tunnel.
  const rows = [0, 1, 2, 3].map((i) => row(i));
  const queued = box(...[0, 1, 2, 3].map((i) => entry({ cardIndex: i, nextReview: "2026-10-08" })));
  const before = buildReviewQueue([PACK], rows, TODAY);
  assert.deepEqual(before.filter((c) => !c.isNew).map((c) => c.cardIndex).sort(), [0, 1, 2, 3]);
  const after = buildReviewQueue([PACK], withQueuedRatings(rows, queued), TODAY);
  assert.deepEqual(after.filter((c) => !c.isNew), [], "an offline-rated card was dealt again");
  assert.deepEqual(after.map((c) => c.cardIndex).sort(), [4, 5], "the never-seen cards are still offered");
});

test("a never-seen card rated offline is not offered as new again", () => {
  const queued = box(entry({ cardIndex: 4, nextReview: "2026-10-08" }));
  const after = buildReviewQueue([PACK], withQueuedRatings([], queued), TODAY);
  assert.ok(!after.some((c) => c.cardIndex === 4));
  assert.equal(after.length, 5);
});

test("the mistake journal drops a card rated Easy offline and lists one rated Forgot there", () => {
  const hard = [row(0), row(1)];
  const queued = box(entry({ cardIndex: 0, ease: "easy" }), entry({ cardIndex: 3, ease: "hard", reviewCount: 0 }));
  const list = ratedCardsByPack([PACK], withQueuedRatings(hard, queued), "hard").get(7) ?? [];
  assert.deepEqual(list.map((c) => c.cardIndex).sort(), [1, 3]);
});

test("a queued day joins the days on record, and the streak counted from them has it", () => {
  const read = new Set(["2026-10-03", "2026-10-04"]);
  const out = withQueuedDays(read, { days: [TODAY] });
  assert.deepEqual([...(out ?? [])].sort(), ["2026-10-03", "2026-10-04", TODAY]);
  assert.equal(read.size, 2, "the set that was read is not written to");
  const noon = new Date(2026, 9, 5, 12);
  assert.equal(streakFromDays([...read], noon), 2);
  assert.equal(streakFromDays([...(out ?? [])], noon), 3);
});

test("days nobody could read stay unknown, and nothing to add gives the same set back", () => {
  assert.equal(withQueuedDays(null, { days: [TODAY] }), null);
  const read = new Set([TODAY]);
  assert.equal(withQueuedDays(read, { days: [] }), read);
  assert.equal(withQueuedDays(read, { days: [TODAY] }), read);
  assert.equal(withQueuedDays(read), read);
  assert.deepEqual([...(withQueuedDays(read, { days: ["2026-10-04"] }, { days: ["2026-10-04", "2026-10-03"] }) ?? [])].sort(),
    ["2026-10-03", "2026-10-04", TODAY]);
});

const FOUND: Result = { data: [{ user_id: "x" }] };
let n = 0;
const rating = (over: Partial<CardRating> = {}): CardRating => ({
  userId: `arrival-${++n}`, packId: 7, cardIndex: 2, ease: "medium", reviewCount: 2, nextReview: "2026-10-09", ...over,
});

test("a box read before the flush still speaks after the flush has emptied the one in storage", async () => {
  // The dashboard's order: the box is read in a render, the flush runs in the
  // effect after it, and the loader's rows may be from either side of it.
  const r = rating({ ease: "easy", nextReview: "2026-10-12", reviewCount: 3 });
  queueRating(r, 5000);
  queueStudyDay(r.userId, TODAY);
  const held = readOutbox(r.userId);
  await flushOutbox(fakeWriteClient([FOUND, FOUND, FOUND, FOUND]).client, r.userId);
  assert.deepEqual(pending(r.userId).ratings, 0);
  const [out] = withQueuedRatings([row(2)], held);
  assert.equal(out.next_review, "2026-10-12");
  assert.ok(withQueuedDays(new Set<string>(), held)?.has(TODAY));
});

test("what the box holds is what the helper reads: queueRating in, a replaced row out", () => {
  const r = rating({ ease: "easy", nextReview: "2026-10-12", reviewCount: 3 });
  queueRating(r, 5000);
  queueStudyDay(r.userId, TODAY);
  const [out] = withQueuedRatings([row(2)], readOutbox(r.userId));
  assert.deepEqual(out, { pack_id: 7, card_index: 2, review_count: 3, next_review: "2026-10-12", ease: "easy" });
});

const REVIEW = withoutComments(src("app/review/page.tsx"));
const WEAK = withoutComments(src("app/weak-spots/page.tsx"));
const DASH = withoutComments(src("app/dashboard/page.tsx"));

const card = (cardIndex: number, packId = 7) => ({ packId, cardIndex, question: `q${packId}/${cardIndex}` });

test("a dealt card a queued rating has answered is taken out, and only that card", () => {
  const dealt = [card(1), card(2), card(3), card(2, 8)];
  const out = withoutQueuedRated(dealt, isDue, TODAY, box(entry()));
  assert.deepEqual(out, [card(1), card(3), card(2, 8)]);
  assert.equal(dealt.length, 4, "the queue that was dealt is not written to");
});

test("a queued rating that has come due again leaves its card in the queue", () => {
  // Queued on an earlier day and never sent: the card is due today by the
  // entry's own date, so the student is owed it.
  const dealt = [card(2)];
  assert.deepEqual(withoutQueuedRated(dealt, isDue, TODAY, box(entry({ nextReview: TODAY }))), dealt);
  assert.deepEqual(withoutQueuedRated(dealt, isDue, TODAY, box(entry({ nextReview: "2026-10-01" }))), dealt);
  assert.deepEqual(withoutQueuedRated(dealt, isDue, TODAY, box(entry({ nextReview: "2026-10-06" }))), []);
});

test("with nothing queued for these cards the queue given is the queue returned", () => {
  const dealt = [card(1), card(2)];
  assert.equal(withoutQueuedRated(dealt, isDue, TODAY, box()), dealt);
  assert.equal(withoutQueuedRated(dealt, isDue, TODAY), dealt);
  assert.equal(withoutQueuedRated(dealt, isDue, TODAY, box(entry({ cardIndex: 9 }))), dealt);
});

test("across two boxes the newest entry decides, and a mangled one decides nothing", () => {
  const dealt = [card(2)];
  const later = entry({ nextReview: TODAY, ratedAt: 2000 });
  assert.deepEqual(withoutQueuedRated(dealt, isDue, TODAY, box(entry()), box(later)), dealt);
  assert.deepEqual(withoutQueuedRated(dealt, isDue, TODAY, box(later), box(entry())), dealt);
  const mangled = { ratings: { "7/2": { packId: 7, cardIndex: 2 } } } as unknown as Outbox;
  assert.equal(withoutQueuedRated(dealt, isDue, TODAY, mangled), dealt);
});

test("/review hands the session the dealt queue without the cards the outbox has answered", () => {
  assert.match(
    REVIEW,
    /const sessionCards = useMemo\(\s*\(\) => \(userId\s*\? withoutQueuedRated\(queue, isDue, localDateKey\(\), readOutbox\(userId\)\)\s*: queue\),\s*\[queue, userId\],\s*\);/,
  );
  // Worked out when the queue is dealt and not again: the box is emptied by
  // the session's own flush a moment after it mounts.
  assert.match(REVIEW, /cards=\{sessionCards\}/);
  assert.ok(!/cards=\{queue\}/.test(REVIEW), "the session is not given the queue as dealt");
  assert.ok(
    REVIEW.indexOf("const sessionCards = useMemo(") < REVIEW.indexOf("if (loading) {"),
    "a hook, so above the spinner's return",
  );
});

test("a filter after a capped deal leaves nothing; a deal that read the box reaches the cards behind", () => {
  // Thirty cards nobody has a row for, the first session's worth rated in the
  // tunnel. This is why /review cannot only filter what it dealt.
  const deep = { ...PACK, flashcards: Array.from({ length: 30 }, (_, i) => ({ question: `q${i}`, answer: `a${i}` })) };
  const queued = box(...Array.from({ length: NEW_CARDS_PER_SESSION }, (_, i) =>
    entry({ cardIndex: i, reviewCount: 1, nextReview: "2026-10-08", ratedAt: 1000 + i })));

  const fromTable = buildReviewQueue([deep], [], TODAY);
  assert.equal(fromTable.length, NEW_CARDS_PER_SESSION);
  assert.deepEqual(withoutQueuedRated(fromTable, isDue, TODAY, queued), [],
    "the case this test is about: the cap was spent on exactly the cards the box has answered");
  assert.equal(unseenBeyond([deep], [], fromTable), 10, "and ten cards were waiting behind them");

  const known = withQueuedRatings([], queued);
  const dealt = buildReviewQueue([deep], known, TODAY);
  assert.deepEqual(dealt.map((c) => c.cardIndex).sort((a, b) => a - b), [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]);
  assert.equal(withoutQueuedRated(dealt, isDue, TODAY, queued), dealt, "the second check has nothing left to take out");
  assert.equal(unseenBeyond([deep], known, dealt), 0, "the summary does not offer the twenty as more new cards");
});

test("/review deals from rows that have been through the outbox, both boxes, and counts what it held back from the same rows", () => {
  const load = REVIEW.slice(REVIEW.indexOf("async function load()"), REVIEW.indexOf("load().catch("));
  assert.ok(load.length > 500, "could not find /review's load");
  // The box as it stood when the reads left, read where they are started...
  assert.match(load, /const readAll = async \(uid: string\) => \{\s*const waiting = readOutbox\(uid\);\s*const \[packsRes, progressRes, exams, planRead\] = await Promise\.all\(/);
  assert.match(load, /return \{ packsRes, progressRes, exams, waiting, planRead \};/);
  assert.match(load, /const \{ packsRes, progressRes, exams, waiting, planRead \} = await reads\(userData\.user\.id\);/);
  // ...and the box as it stands when they are back, both laid over the rows.
  assert.match(load, /const known = withQueuedRatings\(progress, waiting, readOutbox\(userData\.user\.id\)\);/);
  const merged = load.indexOf("const known = withQueuedRatings(");
  assert.ok(merged > load.indexOf("const progress = withRatedHere("), "the box is laid over the rows this screen stood in for, not under them");
  assert.ok(merged < load.indexOf("buildReviewQueue("), "the deal is built before the box is read");
  assert.match(load, /buildReviewQueue\(\s*packsRes\.rows,\s*known,/);
  assert.match(load, /unseenBeyond\(\s*packsRes\.rows,\s*known,\s*dealt,/);
  assert.ok(!/(buildReviewQueue|unseenBeyond)\(\s*packsRes\.rows,\s*progress,/.test(load), "something still reads the rows without the box");
});

test("the box is sent from the empty state by the session's own flush, so the page mounts none of its own", () => {
  // Measured on main before this change: /review with twenty queued ratings
  // and the false "all caught up" on screen wrote all twenty and the day, and
  // a reload dealt the ten. The session's hooks run above its early return
  // for an empty queue; a second mount on the page would send nothing more.
  const SESSION = withoutComments(src("components/ReviewSession.tsx"));
  const hook = SESSION.indexOf("useOutboxFlush(\n    supabase,\n    userId,");
  const emptyReturn = SESSION.indexOf("if (total === 0 && !finished) return <>{empty}</>;");
  assert.ok(hook > 0, "the session no longer sends the outbox");
  assert.ok(emptyReturn > 0, "the session no longer draws the empty state it is given");
  assert.ok(hook < emptyReturn, "the flush is mounted below the empty state's return, so an empty queue never sends the box");
  assert.match(REVIEW, /<ReviewSession\s+userId=\{userId\}/);
  assert.ok(!REVIEW.includes("useOutboxFlush"), "a second flush mount on the page; see the note above before adding one");
});

test("/weak-spots lists from rows that have been through the outbox, both boxes", () => {
  assert.ok(
    WEAK.indexOf("const waiting = readOutbox(userData.user.id);") > 0 &&
      WEAK.indexOf("const waiting = readOutbox(userData.user.id);") < WEAK.indexOf("Promise.all("),
    "the box is read before the rows are asked for",
  );
  assert.match(
    WEAK,
    /const progress = withQueuedRatings\(\s*progressRes\.rows\.map\(\(row\) => \(\{ \.\.\.row, ease: toEase\(row\.ease\) \}\)\),\s*waiting,\s*readOutbox\(userData\.user\.id\),\s*\);/,
  );
  assert.match(WEAK, /ratedCardsByPack\(packs, progress, "hard"\)/);
});

test("a queued day is counted into a streak that was read, and counting it twice changes nothing", () => {
  // Counted as of the clock, so the days are built from it.
  const day = (back: number) => {
    const d = new Date();
    d.setDate(d.getDate() - back);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const read = new Set([day(2), day(1)]);
  assert.equal(streakFromDays([...read]), 2);
  const once = streakWithQueuedDays(2, read, { days: [day(0)] });
  assert.equal(once, 3);
  assert.equal(streakWithQueuedDays(once, read, { days: [day(0)] }), 3);
  assert.equal(read.size, 2, "the set that was read is not written to");
  // Two boxes, the day in the second.
  assert.equal(streakWithQueuedDays(2, read, { days: [] }, { days: [day(0)] }), 3);
});

test("a streak nobody could count stays unknown, and with no day to add the streak given is the streak returned", () => {
  const read = new Set(["2026-10-03", "2026-10-04"]);
  assert.equal(streakWithQueuedDays(null, read, { days: [TODAY] }), null);
  assert.equal(streakWithQueuedDays(2, null, { days: [TODAY] }), 2);
  // 41 is not what these days count to: nothing was added, so nothing is recounted.
  assert.equal(streakWithQueuedDays(41, read, { days: [] }), 41);
  assert.equal(streakWithQueuedDays(41, read, { days: ["2026-10-04"] }), 41);
  assert.equal(streakWithQueuedDays(41, read), 41);
});

test("the dashboard counts from rows and days that have been through the outbox, and asks for nothing", () => {
  // The states hold what was read; the names the screen counts from are the
  // read with the box laid over it.
  assert.match(DASH, /const \[progressRead, setCardProgress\] = useState<CardProgress\[\]>\(\[\]\);/);
  assert.match(DASH, /const \[datesRead, setStudiedDates\] = useState<Set<string> \| null>\(null\);/);
  // Read in a render, once the account is known (an effect, the flush's among
  // them, runs after it), and never for the `?mock` preview.
  assert.match(DASH, /const outboxUser = userId === "mock" \? null : userId;\s*const queued = useMemo\(\(\) => \(outboxUser \? readOutbox\(outboxUser\) : null\), \[outboxUser\]\);/);
  assert.match(
    DASH,
    /const cardProgress = useMemo\(\s*\(\) => \(queued && Object\.keys\(queued\.ratings\)\.length > 0\s*\? withQueuedRatings\(progressRead, queued\) as CardProgress\[\]\s*: progressRead\),\s*\[progressRead, queued\],\s*\);/,
  );
  assert.match(
    DASH,
    /const studiedDates = useMemo\(\s*\(\) => \(queued \? withQueuedDays\(datesRead, queued\) : datesRead\),\s*\[datesRead, queued\],\s*\);/,
  );
  // The streak is the loader's state: the queued day is counted into it each
  // time the days are read, from the days as read, in a turn of its own.
  assert.match(
    DASH,
    /useEffect\(\(\) => \{\s*if \(!queued \|\| queued\.days\.length === 0 \|\| datesRead === null\) return;\s*queueMicrotask\(\(\) => setStreak\(\(read\) => streakWithQueuedDays\(read, datesRead, queued\)\)\);\s*\}, \[queued, datesRead\]\);/,
  );
  // Nothing after that counts from the bare read.
  const below = DASH.slice(DASH.indexOf("}, [queued, datesRead]);"));
  assert.ok(below.length > 1000 && !/\b(progressRead|datesRead)\b/.test(below.slice(24)));
  assert.ok(/\bcardProgress\b/.test(below) && /\bstudiedDates\b/.test(below));
  // And no second read: each table is still named once on this screen.
  assert.equal(DASH.match(/from\("card_progress"\)/g)?.length, 1);
  assert.equal(DASH.match(/"study_sessions"/g)?.length, 1);
  assert.equal(DASH.match(/readOutbox\(/g)?.length, 1);
});
