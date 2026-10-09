/**
 * What the end of a daily review says, held to what is true.
 *
 * Three things were off on the screen a student who came back lands on:
 *
 * 1. The next-review day was folded over this session's ratings only. Twenty
 *    cards rated into Sunday beside four already waiting for Saturday read
 *    "Next review: Sun (8 cards)", went into the calendar as Sunday, and the
 *    home said Saturday one tap later.
 * 2. Both card faces were drawn as stored, so TeX delimiters and bold markers
 *    showed as backslashes and stars, on a card the pack page drew clean.
 * 3. Day 3, 7, 14 and 30 of a streak read exactly like day 4.
 *
 * The fold and the milestone are pure and tested as functions. The mounts are
 * pinned from source, which is where a type check cannot see them.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { finishNextReview, scheduledElsewhereOf } from "../lib/finish-next-review";
import { isStreakMilestone } from "../lib/finish-milestone";
import { nextReview, nextReviewAcross } from "../lib/next-review";
import { STREAK_MILESTONES } from "../lib/daily";
import { LOCALES } from "../lib/i18n";
import en from "../lib/i18n/dictionaries/en";
import si from "../lib/i18n/dictionaries/si";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import pt from "../lib/i18n/dictionaries/pt";
import de from "../lib/i18n/dictionaries/de";
import hi from "../lib/i18n/dictionaries/hi";
import zh from "../lib/i18n/dictionaries/zh";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";

const src = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

const TODAY = "2026-10-08";
const D2 = "2026-10-10";
const D3 = "2026-10-11";

/** A queue of `n` cards of one pack, and the rows a session that rated all of them wrote. */
const queueOf = (packId: number, n: number) => Array.from({ length: n }, (_, i) => ({ packId, cardIndex: i }));
const landedOn = (n: number, day: string) => Array.from({ length: n }, (_, i) => ({ card_index: i, next_review: day }));

// ── 1. The day, over every card ─────────────────────────────────────────────

test("a card scheduled sooner elsewhere is the day the finish names, with its own count", () => {
  const dealt = queueOf(1, 8);
  const elsewhere = [8, 9, 10, 11].map((card_index) => ({ pack_id: 1, card_index, next_review: D2 }));
  assert.deepEqual(finishNextReview(landedOn(8, D3), dealt, elsewhere, TODAY), { day: D2, count: 4 });
  // The session's own fold alone is what the finish used to print.
  assert.deepEqual(nextReview(landedOn(8, D3), TODAY), { day: D3, count: 8 });
});

test("cards elsewhere on the same day as this session's are added to its count, never merged into it", () => {
  // Card 0 of another pack and queue position 0 are two cards.
  const elsewhere = [{ pack_id: 2, card_index: 0, next_review: D3 }, { pack_id: 2, card_index: 1, next_review: D3 }];
  assert.deepEqual(finishNextReview(landedOn(3, D3), queueOf(1, 3), elsewhere, TODAY), { day: D3, count: 5 });
  // And a duplicated row for one card elsewhere is still one card.
  const twice = [...elsewhere, { pack_id: 2, card_index: 1, next_review: D3 }];
  assert.deepEqual(finishNextReview(landedOn(3, D3), queueOf(1, 3), twice, TODAY), { day: D3, count: 5 });
});

test("a card dealt in this session never counts from its row of before the session", () => {
  const dealt = queueOf(1, 3);
  // The rows the queue was built from: all three were due, two days ago.
  const stale = dealt.map((c) => ({ pack_id: c.packId, card_index: c.cardIndex, next_review: "2026-10-06" }));
  // All three rated: the day is the one this session wrote, not today.
  assert.deepEqual(finishNextReview(landedOn(3, D3), dealt, stale, TODAY), { day: D3, count: 3 });
  // Two rated on a paused session, or one write failed: the third card's
  // stale row still says nothing.
  assert.deepEqual(finishNextReview(landedOn(2, D3), dealt, stale, TODAY), { day: D3, count: 2 });
});

test("a card that was not dealt and is due today or earlier reads as today, as the home reads it", () => {
  const elsewhere = [{ pack_id: 2, card_index: 0, next_review: "2026-10-01" }, { pack_id: 2, card_index: 1, next_review: TODAY }];
  const said = finishNextReview(landedOn(2, D3), queueOf(1, 2), elsewhere, TODAY);
  assert.deepEqual(said, { day: TODAY, count: 2 });
  // The home's fold over the same table once the session's rows are in it.
  const packs = [
    { id: 1, title: "a", flashcards: [{ question: "q", answer: "a" }, { question: "q", answer: "a" }] },
    { id: 2, title: "b", flashcards: [{ question: "q", answer: "a" }, { question: "q", answer: "a" }] },
  ];
  const table = [
    { pack_id: 1, card_index: 0, next_review: D3 }, { pack_id: 1, card_index: 1, next_review: D3 },
    ...elsewhere,
  ];
  assert.deepEqual(nextReviewAcross(packs, table, TODAY), said);
});

test("without the rest of the schedule the finish says exactly what it said before", () => {
  for (const landed of [landedOn(8, D3), landedOn(1, "2026-10-01"), [], [{ card_index: 0, next_review: "not a date" }]]) {
    assert.deepEqual(finishNextReview(landed, queueOf(1, 8), undefined, TODAY), nextReview(landed, TODAY));
  }
});

test("a session where no rating was kept names no day, whatever else is scheduled", () => {
  const elsewhere = [{ pack_id: 2, card_index: 0, next_review: D2 }];
  assert.equal(finishNextReview([], queueOf(1, 3), elsewhere, TODAY), null);
});

test("a stand-in row for a rating still on its way is not a day and not a card", () => {
  const elsewhere = [
    { pack_id: 2, card_index: 0, next_review: "9999-12-31" },
    { pack_id: 2, card_index: 1, next_review: null },
    { pack_id: 2, card_index: 2, next_review: "garbage" },
  ];
  assert.deepEqual(finishNextReview(landedOn(2, D3), queueOf(1, 2), elsewhere, TODAY), { day: D3, count: 2 });
});

test("the page hands over only rows the review would deal, and none of the cards it did deal", () => {
  const packs = [
    { id: 1, title: "a", flashcards: [{ question: "q", answer: "a" }, { question: "q", answer: "a" }, { question: "", answer: "" }] },
  ];
  const rows = [
    { pack_id: 1, card_index: 0, next_review: "2026-10-06" }, // dealt
    { pack_id: 1, card_index: 1, next_review: D2 }, // waiting
    { pack_id: 1, card_index: 2, next_review: "2026-10-01" }, // a card edited to nothing
    { pack_id: 1, card_index: 9, next_review: "2026-10-01" }, // past the end of the deck
    { pack_id: 7, card_index: 0, next_review: "2026-10-01" }, // a pack that is gone
    { pack_id: 1, card_index: 1, next_review: "9999-12-31" }, // a stand-in
  ];
  assert.deepEqual(
    scheduledElsewhereOf(packs, rows, [{ packId: 1, cardIndex: 0 }]),
    [{ pack_id: 1, card_index: 1, next_review: D2 }],
  );
});

test("a stored day is read once, as a day, however the column came back", () => {
  // Postgres hands a day written into a timestamp column back as midnight UTC.
  const packs = [{ id: 1, title: "a", flashcards: [{ question: "q", answer: "a" }, { question: "q", answer: "a" }] }];
  const rows = [
    { pack_id: 1, card_index: 0, next_review: `${D2}T00:00:00+00:00` },
    { pack_id: 1, card_index: 1, next_review: "9999-12-31T00:00:00+00:00" }, // still a stand-in
  ];
  assert.deepEqual(scheduledElsewhereOf(packs, rows, []), [{ pack_id: 1, card_index: 0, next_review: D2 }]);
  // The fold does not trust its caller to have done so.
  assert.deepEqual(
    finishNextReview(landedOn(3, D3), queueOf(2, 3), [{ pack_id: 1, card_index: 0, next_review: `${D2}T00:00:00+00:00` }], TODAY),
    { day: D2, count: 1 },
  );
  const fold = src("lib/finish-next-review.ts");
  assert.match(fold, /card_index: row\.card_index, day: dayKey\(row\.next_review\) \}\)\)/);
  assert.match(fold, /others\.push\(\{ card_index: key, next_review: dayKey\(row\.next_review\) \}\);/);
});

test("/review passes the rows the queue was built from, and none after a read that did not all arrive", () => {
  const page = src("app/review/page.tsx");
  assert.match(page, /setElsewhere\(scheduledElsewhereOf\(packsRes\.rows, known, dealt\)\)/);
  assert.match(page, /scheduledElsewhere=\{loadFailed \? undefined : elsewhere\}/);
  const session = src("components/ReviewSession.tsx");
  assert.match(session, /const upcoming = finishNextReview\(landed, cards, scheduledElsewhere, localDateKey\(\), waiting\);/);
  // /weak-spots passes none: its finish is the session's own fold.
  assert.doesNotMatch(src("app/weak-spots/page.tsx"), /scheduledElsewhere/);
});

// ── 2. The faces ────────────────────────────────────────────────────────────

test("both faces of a review card are drawn through proseLinesOf, never as the stored string", () => {
  const session = src("components/ReviewSession.tsx");
  assert.match(session, /import \{ proseLinesOf \} from "@\/lib\/model-prose";/);
  assert.match(session, /<FaceProse text=\{card\.question\} \/><\/p>/);
  assert.match(session, /<FaceProse text=\{card\.answer\} \/><\/p>/);
  assert.doesNotMatch(session, />\{card\.(question|answer)\}</);
  const face = /function FaceProse\([^)]*\) \{([\s\S]*?)\n\}/.exec(session)?.[1] ?? "";
  assert.match(face, /proseLinesOf\(text\)/);
  assert.match(face, /className="block"/);
  // The one-line face is most cards. It is the first prose line and nothing
  // else, so the argument is read once, by proseLinesOf, and never drawn.
  assert.match(face, /if \(lines\.length <= 1\) return <>\{lines\[0\] \?\? ""\}<\/>;/);
  assert.equal(face.match(/\btext\b/g)?.length, 1, "the stored string is read once, by proseLinesOf");
});

// ── 3. The milestone ────────────────────────────────────────────────────────

test("a streak milestone is one of the days the dashboard already marks, and nothing else", () => {
  for (const day of [3, 7, 14, 30]) assert.equal(isStreakMilestone(day), true, `day ${day}`);
  for (const day of STREAK_MILESTONES) assert.equal(isStreakMilestone(day), true, `day ${day}`);
  for (const day of [0, 1, 2, 4, 8, 31, -3, 3.5]) assert.equal(isStreakMilestone(day), false, `day ${day}`);
  assert.equal(isStreakMilestone(null), false);
  assert.equal(isStreakMilestone(undefined), false);
  assert.equal(isStreakMilestone(Number.NaN), false);
});

test("the milestone sentence is drawn in the streak row's own cell, with a sizer that is there every day", () => {
  const session = src("components/ReviewSession.tsx");
  const row = /<p data-streak-line[\s\S]*?<\/p>/.exec(session)?.[0] ?? "";
  assert.ok(row, "the streak row");
  // The room: invisible, in the same cell, outside the condition.
  const sizer = /<span aria-hidden data-milestone-room className="invisible col-start-1 row-start-1[^"]*">\{t\("review\.streakMilestone", \{ count: STREAK_ROOM \}\)\}<\/span>/.exec(row);
  assert.ok(sizer, "a sizer span for the milestone sentence");
  assert.ok(row.indexOf(sizer[0]) < row.indexOf("{milestoneDay !== null"), "the sizer is outside the condition");
  // The sentence: same cell, only on a milestone, the plain count otherwise.
  assert.match(row, /\{milestoneDay !== null \? \(\s*<span key="milestone" data-milestone className="[^"]*col-start-1 row-start-1[^"]*">\{t\("review\.streakMilestone", \{ count: milestoneDay \}\)\}<\/span>\s*\) : \(/);
  assert.match(row, /<span key="days" className="col-start-1 row-start-1">\{t\("review\.streakDays", \{ count: streakDays \}\)\}<\/span>/);
  // Which day that is: the count the plain sentence would have said, and only
  // when it is a milestone. Never a day that was not recorded.
  assert.match(session, /const milestoneDay = dayKnown && streakDays !== null && isStreakMilestone\(streakDays\) \? streakDays : null;/);
  // The same weight on both, or the sentence wraps where its room did not.
  const said = /key="milestone" data-milestone className="([^"]*)"/.exec(row)?.[1] ?? "";
  assert.equal(/font-semibold/.test(said), /font-semibold/.test(sizer[0]));
  // The finish does not claim the milestone: the dashboard's modal still follows.
  assert.doesNotMatch(session, /claimMilestoneOnce/);
});

test("every locale says the milestone with the count and without a dash or a symbol", () => {
  const all = { en, si, es, fr, pt, de, hi, zh, ja, ko };
  assert.deepEqual(Object.keys(all).sort(), [...LOCALES].sort());
  for (const [locale, dict] of Object.entries(all)) {
    const forms = Object.values(dict.review.streakMilestone as Record<string, string>);
    assert.ok(forms.length > 0, locale);
    for (const form of forms) {
      assert.match(form, /\{count\}/, locale);
      assert.doesNotMatch(form, /[\u2013\u2014]/, locale);
      assert.doesNotMatch(form, /\p{Extended_Pictographic}/u, locale);
      assert.ok(!Object.values(dict.review.streakDays as Record<string, string>).includes(form), locale);
    }
  }
  assert.doesNotMatch(ko.review.streakMilestone.other, /\{count\}\S*\(/);
});
