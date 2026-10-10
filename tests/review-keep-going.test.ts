/**
 * The end of a daily review that held cards back.
 *
 * A session introduces twenty never-seen cards and no more
 * (`NEW_CARDS_PER_SESSION`). A student with a thirty-card pack rated twenty,
 * read "Daily review complete", and was offered one way on: back to the
 * dashboard. The other ten had never been shown. They have no `card_progress`
 * row, so the due count does not include them and no reminder is ever sent
 * about them; the only way to reach them was to leave and come back in.
 *
 * The rule: the queue's builder can say how many unseen cards it left out, the
 * page counts them when it builds the queue, and the summary offers them with
 * one button that waits for the session's own writes before the queue is
 * rebuilt. Never over a queue that is knowingly short, and never on
 * /weak-spots.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  NEW_CARDS_PER_SESSION,
  buildReviewQueue,
  moreToOffer,
  unseenBeyond,
  withRatedHere,
  type QueuePack,
  type QueueProgress,
} from "../lib/review-queue";
import { KEEP_GOING_ARRIVAL_MS, markKeepGoing, takeKeepGoingArrival } from "../lib/keep-going-arrival";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { blockEnd, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const TODAY = "2026-10-02";
const cards = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ question: `Q${i}`, answer: `A${i}` }));
const pack = (id: number, n: number): QueuePack => ({ id, title: `Pack ${id}`, flashcards: cards(n) });
const rated = (packId: number, indexes: number[]): QueueProgress[] =>
  indexes.map((card_index) => ({ pack_id: packId, card_index, review_count: 1, next_review: "2026-10-09" }));
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

// ── unseenBeyond ────────────────────────────────────────────────────────────

test("nothing is left over when the session dealt every unseen card", () => {
  const packs = [pack(1, 12)];
  const queue = buildReviewQueue(packs, [], TODAY);
  assert.equal(queue.length, 12);
  assert.equal(unseenBeyond(packs, [], queue), 0);
});

test("nothing is left over when every card already has a row", () => {
  const packs = [pack(1, 8)];
  const progress = rated(1, range(8));
  assert.equal(unseenBeyond(packs, progress, buildReviewQueue(packs, progress, TODAY)), 0);
});

test("twenty-five unseen cards leave five beyond a session of twenty", () => {
  const packs = [pack(1, 25)];
  const queue = buildReviewQueue(packs, [], TODAY);
  assert.equal(queue.length, NEW_CARDS_PER_SESSION);
  assert.equal(unseenBeyond(packs, [], queue), 5);
});

test("the left-over count is across packs, less the cards already rated", () => {
  const packs = [pack(1, 15), pack(2, 15)];
  const progress = rated(1, [0, 1, 2]);
  const queue = buildReviewQueue(packs, progress, TODAY);
  // 27 unseen, 20 dealt.
  assert.equal(queue.filter((c) => c.isNew).length, 20);
  assert.equal(unseenBeyond(packs, progress, queue), 7);
});

test("a card with a blank side is not counted as one still to come", () => {
  const deck = cards(25);
  deck[22] = { question: "Q22", answer: "" };
  deck[23] = { question: "", answer: "A23" };
  const packs: QueuePack[] = [{ id: 1, title: "Pack 1", flashcards: deck }];
  const queue = buildReviewQueue(packs, [], TODAY);
  assert.equal(unseenBeyond(packs, [], queue), 3);
});

test("a progress read that stopped partway offers nothing more", () => {
  const packs = [pack(1, 40)];
  const queue = buildReviewQueue(packs, [], TODAY, { progressComplete: false });
  assert.equal(queue.length, 0);
  assert.equal(unseenBeyond(packs, [], queue, { progressComplete: false }), 0);
  // The same rows after a read that finished: all forty are unseen.
  assert.equal(unseenBeyond(packs, [], [], { progressComplete: true }), 40);
});

test("a due card in the queue does not hide an unseen one", () => {
  const packs = [pack(1, 30)];
  const progress: QueueProgress[] = [{ pack_id: 1, card_index: 0, review_count: 2, next_review: TODAY }];
  const queue = buildReviewQueue(packs, progress, TODAY);
  assert.equal(queue.length, 21);
  assert.equal(unseenBeyond(packs, progress, queue), 9);
});

test("thirty cards are dealt as twenty, then ten, with none shown twice", () => {
  const packs = [pack(1, 30)];
  const first = buildReviewQueue(packs, [], TODAY);
  assert.equal(first.length, 20);
  assert.equal(unseenBeyond(packs, [], first), 10);

  // Every rating of the first session landed before the queue is rebuilt.
  const progress = rated(1, first.map((c) => c.cardIndex));
  const second = buildReviewQueue(packs, progress, TODAY);
  assert.equal(second.length, 10);
  const shown = new Set([...first, ...second].map((c) => c.cardIndex));
  assert.equal(shown.size, 30, "a card of the first session came back in the second");
  assert.equal(unseenBeyond(packs, progress, second), 0, "the second summary offers a third session of nothing");
});

// ── withRatedHere ───────────────────────────────────────────────────────────

test("a card rated a moment ago is not dealt again while its row is still on the way", () => {
  const packs = [pack(1, 30)];
  const first = buildReviewQueue(packs, [], TODAY);
  // Fifteen of the twenty writes landed before the queue was read again.
  const landed = rated(1, first.slice(0, 15).map((c) => c.cardIndex));

  // What the read alone says: five of the first session are new again.
  const naive = buildReviewQueue(packs, landed, TODAY);
  assert.equal(naive.length, 15);

  const progress = withRatedHere(landed, first);
  assert.equal(progress.length, 20);
  const second = buildReviewQueue(packs, progress, TODAY);
  assert.equal(second.length, 10);
  const firstKeys = new Set(first.map((c) => c.cardIndex));
  assert.deepEqual(second.filter((c) => firstKeys.has(c.cardIndex)), [], "a card of the first session came back");
  assert.ok(second.every((c) => c.isNew));
  assert.equal(unseenBeyond(packs, progress, second), 0);
});

test("a stand-in never replaces a real row, and with nothing rated here the rows are as read", () => {
  const real: QueueProgress[] = [{ pack_id: 1, card_index: 0, review_count: 3, next_review: TODAY }];
  assert.deepEqual(withRatedHere(real, []), real);
  const out = withRatedHere(real, [{ packId: 1, cardIndex: 0 }, { packId: 1, cardIndex: 4 }, { packId: 1, cardIndex: 4 }]);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], real[0]);
  assert.equal(out[1].card_index, 4);
  // The real row is still due today; the stand-in is not.
  const queue = buildReviewQueue([pack(1, 5)], out, TODAY);
  assert.deepEqual(queue.filter((c) => !c.isNew).map((c) => c.cardIndex), [0]);
  assert.deepEqual(queue.filter((c) => c.isNew).map((c) => c.cardIndex).sort(), [1, 2, 3]);
});

// ── moreToOffer ─────────────────────────────────────────────────────────────

test("the offer is the count, and nothing over a queue that is knowingly short", () => {
  assert.equal(moreToOffer(10, false), 10);
  assert.equal(moreToOffer(1, false), 1);
  assert.equal(moreToOffer(10, true), 0);
  assert.equal(moreToOffer(0, false), 0);
  assert.equal(moreToOffer(undefined, false), 0);
  assert.equal(moreToOffer(null, false), 0);
  assert.equal(moreToOffer(-3, false), 0);
  assert.equal(moreToOffer(Number.NaN, false), 0);
});

// ── the summary ─────────────────────────────────────────────────────────────

const SESSION = withoutComments(src("components/ReviewSession.tsx"));
const PAGE = withoutComments(src("app/review/page.tsx"));

/** The `if (finished) { … }` branch: the completion panel, and only that. */
function completion(): string {
  const at = SESSION.indexOf("if (finished) {");
  assert.ok(at >= 0, "the review no longer has a completion branch");
  const open = SESSION.indexOf("{", at);
  return SESSION.slice(open, blockEnd(SESSION, open));
}

test("the summary draws Keep going only when there are cards to offer", () => {
  const body = completion();
  const at = body.indexOf("data-keep-going");
  assert.ok(at >= 0, "a session that held cards back ends on nothing but Back to dashboard");
  assert.equal(SESSION.split("data-keep-going").length, 2, "the offer is drawn more than once, or outside the summary");

  const open = body.lastIndexOf("<button", at);
  const guard = body.slice(Math.max(0, open - 40), open);
  assert.match(guard, /\{moreCount > 0 && \(\s*$/, "the button is drawn whatever the count is");
  assert.match(
    SESSION,
    /const moreCount = moreToOffer\(more\?\.count, queueIncomplete\);/,
    "the count the button is gated on no longer answers to queueIncomplete",
  );

  const button = tag(body, open);
  assert.match(button, /onClick=\{keepGoing\}/);
  assert.match(button, /\bmin-h-11\b/, "44 px, like every control on this panel");
  assert.match(button, /\bbtn-ghost\b/, "Back to dashboard keeps the glow; this is the second button");
  assert.match(button, /type="button"/);

  const label = body.slice(open, body.indexOf("</button>", open));
  assert.match(label, /t\("review\.keepGoing", \{ count: moreCount \}\)/);

  assert.ok(open < body.indexOf('href="/dashboard"'), "Keep going sits above the way back to the dashboard");
  assert.ok(open < body.indexOf("<PushAsk"), "Keep going sits above what is about another day");
});

// Measured at 320x568 against a fake Supabase with 25 new cards and 20 rated:
// under the tally the button's top was 513 in de and si, and 481 in en, with
// the bottom tab bar's top at 503 — drawn behind the bar in all three.
test("Keep going sits above the tally, under the warnings, full width on a phone", () => {
  const body = completion();
  const open = body.lastIndexOf("<button", body.indexOf("data-keep-going"));
  const tally = body.indexOf('t("review.reviewed")');
  assert.ok(tally >= 0, "the summary no longer draws the reviewed count");
  assert.ok(open < tally, "Keep going is drawn under the tally, behind the tab bar on a 320x568 phone");
  assert.ok(open < body.indexOf('t("review.mastered")'));

  const warnings = body.indexOf("{shortQueue}{notice}");
  assert.ok(warnings >= 0 && warnings < open, "the warnings that explain an unsaved session are read after the offer");

  const button = tag(body, open);
  assert.match(button, /\bw-full\b/, "a long label wraps onto lines of its own and pushes the button down");
  assert.match(button, /\bsm:w-auto\b/, "the button stretches across a desktop panel");
  assert.match(button, /\bmin-h-11\b/);
});

test("the session dealt by Keep going puts focus on its first card", () => {
  const at = SESSION.indexOf("const keepGoing = useCallback(");
  const body = SESSION.slice(at, SESSION.indexOf("}, [", at));
  const mark = body.indexOf("markKeepGoing()");
  assert.ok(mark >= 0, "the press leaves no note for the session that mounts next, so focus lands on <body>");
  assert.ok(mark < body.indexOf("onMore()"), "the note is left after the page has already unmounted this session");

  // Read on mount, and only on mount.
  const read = /useEffect\(\(\) => \{\s*if \(takeKeepGoingArrival\(\)\) firstCard\.current\?\.focus\(\);\s*\}, \[\]\);/;
  assert.match(SESSION, read, "nothing reads the note when the next session mounts");
  assert.equal(SESSION.split("takeKeepGoingArrival(").length, 2, "the note is read somewhere other than on mount");
  // The two focuses that do not scroll are the card after a rating, which is
  // where the last card was (tests/review-session.test.ts), and the card when
  // Show answer is pressed, which has not moved
  // (tests/review-reveal-focus.test.ts). This one is a new screen, and the
  // pattern above holds it to a plain focus().
  assert.equal(SESSION.split("preventScroll").length, 3, "the card is focused where the student cannot see it");

  // The ref is on the card itself — the first control of the dealt session.
  const card = SESSION.indexOf("onClick={() => setSession(flipCard)} aria-expanded={flipped}");
  assert.ok(card >= 0);
  assert.match(tag(SESSION, SESSION.lastIndexOf("<button", card)), /ref=\{firstCard\}/);
  assert.equal(SESSION.split("ref={firstCard}").length, 2);
});

test("the note is answered once, and only while it is fresh", () => {
  const now = 1_000_000;
  assert.equal(takeKeepGoingArrival(now), false, "nothing was pressed");

  markKeepGoing(now);
  assert.equal(takeKeepGoingArrival(now + 400), true);
  assert.equal(takeKeepGoingArrival(now + 500), false, "a second session took focus from the same press");

  markKeepGoing(now);
  assert.equal(takeKeepGoingArrival(now + KEEP_GOING_ARRIVAL_MS), true);
  markKeepGoing(now);
  assert.equal(takeKeepGoingArrival(now + KEEP_GOING_ARRIVAL_MS + 1), false, "a stale press moved focus on a later screen");
  assert.equal(takeKeepGoingArrival(now + 1), false, "a stale note was left behind after being read");

  markKeepGoing(now);
  assert.equal(takeKeepGoingArrival(now - 1), false, "a clock that went backwards");
  assert.ok(KEEP_GOING_ARRIVAL_MS >= 10_000 && KEEP_GOING_ARRIVAL_MS <= 60_000);
});

test("Keep going waits for the ratings in flight before the queue is rebuilt", () => {
  const at = SESSION.indexOf("const keepGoing = useCallback(");
  assert.ok(at >= 0);
  const body = SESSION.slice(at, SESSION.indexOf("}, [", at));
  assert.match(body, /if \(leaving \|\| !onMore\) return;/, "a second press starts a second reload");
  assert.match(body, /setLeaving\(true\);/);
  assert.match(
    body,
    /settleWithin\(saves\.current, EXIT_WAIT_MS\)\.then\(\(\) => \{\s*markKeepGoing\(\);\s*onMore\(\);\s*\}\)/,
    "the reload does not wait on the writes `leave` waits on, so the last card is dealt again as new",
  );
  assert.equal(body.split("onMore").length, 3, "onMore is called somewhere other than after the wait");
});

test("/review counts the cards its queue left out and rebuilds on Keep going", () => {
  assert.match(
    PAGE,
    /setMoreNew\(unseenBeyond\(\s*packsRes\.rows,\s*known,\s*dealt,\s*\{ progressComplete: progressRes\.complete \},?\s*\)\);/,
    "the count is not taken from the queue that was dealt",
  );
  assert.match(PAGE, /const progress = withRatedHere\(\s*progressRes\.rows\.map\(\(row\) => \(\{ \.\.\.row, ease: toEase\(row\.ease\) \}\)\),\s*ratedHere\.current,\s*\);/);
  assert.match(PAGE, /const dealt = buildReviewQueue\(\s*packsRes\.rows,\s*known,/);
  assert.match(PAGE, /setQueue\(dealt\);/);
  assert.match(PAGE, /more=\{loadFailed \? undefined : \{ count: moreNew, onMore: keepGoing \}\}/);

  const at = PAGE.indexOf("const keepGoing = () => {");
  assert.ok(at >= 0);
  const body = PAGE.slice(at, blockEnd(PAGE, PAGE.indexOf("{", at)));
  assert.match(body, /ratedHere\.current = \[\.\.\.ratedHere\.current, \.\.\.queue\];/, "a slow write deals a rated card again");
  assert.match(body, /setLoading\(true\);/, "the finished session stays mounted, and its state with it");
  assert.match(body, /setReloadKey\(\(k\) => k \+ 1\);/);
});

test("/weak-spots offers no further run of new cards", () => {
  const page = withoutComments(src("app/weak-spots/page.tsx"));
  const at = page.indexOf("<ReviewSession");
  assert.ok(at >= 0);
  assert.doesNotMatch(tag(page, at), /\bmore=/);
});

test("every language says how many cards Keep going brings", async () => {
  await Promise.all(LOCALES.map((locale) => loadDictionary(locale)));
  for (const locale of LOCALES) {
    for (const count of [1, 2, 10, 21]) {
      const said = translate(locale, "review.keepGoing", { count });
      assert.notEqual(said, "review.keepGoing", `${locale} has no review.keepGoing`);
      assert.doesNotMatch(said, /\{count\}/, `${locale} left the placeholder in`);
      assert.match(said, /\p{Nd}/u, `${locale} does not say how many`);
    }
  }
  assert.equal(translate("en", "review.keepGoing", { count: 10 }), "Keep going — 10 more new cards");
  assert.equal(translate("en", "review.keepGoing", { count: 1 }), "Keep going — 1 more new card");
});
