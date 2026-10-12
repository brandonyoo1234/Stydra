/**
 * The dashboard hiding the day's study from a student whose packs are all shared.
 *
 * `studyPacks` is the library a student actually studies — owned packs plus the
 * ones they joined — and the hero panel is built entirely out of it: the ring
 * and the goal line count `totalDue`, which is `buildReviewQueue(studyPacks, …)`,
 * and the "Practice N weak spots" button counts `hardByPack`, which is
 * `ratedCardsByPack(studyPacks, …)`. Every number in that panel already crossed
 * the owned/shared line on purpose, with a comment beside it saying why.
 *
 * The gate over the panel did not. It asked `packs.length > 0` — did this
 * student *make* anything — so a student whose whole library was shared with
 * them (a class group, a friend's deck) got no ring, no goal, no streak and no
 * button to start the review that had forty cards waiting in it. Not once: on
 * every visit, forever, because joining more shared packs never moves
 * `packs.length`.
 *
 * The empty state is gated on the exact complement, which is why the two are
 * tested together. Fixing one alone either draws both panels at once — a hero
 * about today's study above "Let's build your first pack" — or neither.
 *
 * The strip inside the hero is the third piece. It printed the owned counts, so
 * the newly-visible panel would have opened with "Packs 0 · Mastered 0 · Total
 * cards 0" over a list of three packs and a review button offering forty cards.
 *
 * What deliberately does *not* move: the achievement inputs. A badge is for
 * building a library, `sharedJoined` is the separate axis that credits joining
 * one, and an unlocked badge cannot be taken back — so nothing here touches XP,
 * the level, or which badges are lit.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { buildReviewQueue, ratedCardsByPack, flattenCards } from "../lib/review-queue";

const DASH = withoutComments(src("app/dashboard/page.tsx"));

const shared = [
  { id: 7, title: "Ms. Perera's biology deck", flashcards: [
    { question: "Mitochondria?", answer: "Powerhouse" },
    { question: "Ribosome?", answer: "Protein synthesis" },
  ] },
];

test("a library that is entirely shared still has a day's study in it", () => {
  // The premise the gate was contradicting. Nothing about these functions cares
  // who owns the pack, so a shared-only student has a queue like anybody else —
  // which is exactly what the hero exists to show and what its button opens.
  const queue = buildReviewQueue(shared, [], "2026-08-13");
  assert.equal(queue.length, 2, "a shared-only library came back with nothing to study");

  const hard = flattenCards(ratedCardsByPack(shared, [{ pack_id: 7, card_index: 0, ease: "hard" }], "hard"));
  assert.equal(hard.length, 1, "a card rated Hard in a shared pack fell out of the weak spots");
});

test("the hero is drawn for the library a student studies", () => {
  assert.match(
    DASH,
    /\{!loading && studyPacks\.length > 0 && \(/,
    "the welcome-back hero is gated on the owned library again",
  );
  // The panel's own numbers, still counted study-wide. If either of these went
  // back to `packs`, the gate above would be letting a student in to read zeroes.
  assert.match(DASH, /const totalDue = buildReviewQueue\(studyPacks, cardProgress, today,/);
  assert.match(DASH, /const hardByPack = ratedCardsByPack\(studyPacks, cardProgress, "hard"\);/);
});

test("the hero and the empty state are exact complements", () => {
  // One question, asked twice with opposite signs. Any other pairing draws both
  // panels or neither, and "Let's build your first pack" over three packs
  // somebody shared is the screen telling a student their library is empty
  // while listing it further down.
  const hero = [...DASH.matchAll(/\{!loading && (\w+)\.length > 0 && \(\n\s*<div className="mb-6 panel/g)];
  assert.equal(hero.length, 1, `${hero.length} panels look like the hero`);
  const empty = [...DASH.matchAll(/\{!loading && (\w+)\.length === 0 && \(/g)];
  assert.equal(empty.length, 1, `${empty.length} panels are gated on an empty library`);
  assert.equal(
    hero[0][1],
    empty[0][1],
    `the hero asks about ${hero[0][1]} and the empty state about ${empty[0][1]}, so a student can see both or neither`,
  );
  assert.equal(hero[0][1], "studyPacks");
});

test("the strip under the ring counts the same library the ring does", () => {
  const start = DASH.indexOf('t("dashboard.statPacks")');
  assert.notEqual(start, -1, "the quick-stats strip moved or vanished");
  const strip = DASH.slice(start, DASH.indexOf("]", start));
  // Which list each figure is counted over is this file's question; whether it
  // may be printed at all is tests/dashboard-hero-knows-its-read.test.ts, which
  // is why the guard in front of each one is matched loosely here.
  assert.match(strip, /value: \w+ \? formatNumber\(locale, studyPacks\.length\)/,
    "the Packs stat counts the owned library inside a panel about the studied one");
  assert.match(strip, /value: \w+ \? formatNumber\(locale, libraryMastered\)/);
  assert.match(strip, /value: \w+ \? formatNumber\(locale, libraryCards\)/);
  assert.doesNotMatch(strip, /\bpacks\.length\b|\btotalCards\b|\bmasteredCount\b/,
    "an owned-only count is back in the hero's strip");
});

test("the two library-wide counts are derived from the studied packs", () => {
  assert.match(
    DASH,
    // The cards left, not the slots: a removed card keeps its slot and is not
    // a card to study (tests/removed-card-counts.test.ts).
    /const libraryCards = studyPacks\.reduce\(\(sum, p\) => sum \+ cardsLeft\(p\.flashcards\), 0\);/,
    "the total-cards stat no longer counts the packs the strip sits above",
  );
  // Through `ratedCardsByPack` like every other rating count on this screen:
  // it is the one place that decides what a progress row is worth, and counting
  // rows instead lets a duplicate row inflate the number.
  assert.match(
    DASH,
    /const libraryMastered = flattenCards\(ratedCardsByPack\(studyPacks, cardProgress, "easy"\)\)\.length;/,
  );
});

test("the badges still count what the student built", () => {
  // Not an oversight this unit missed — the deliberate other half of it. A
  // badge rewards building a library; `sharedJoined` is the axis for joining
  // one. Widening these would hand out "10 packs created" for accepting ten
  // invitations, and a badge already unlocked cannot be taken back.
  const start = DASH.indexOf("const achStats: AchievementStats = {");
  assert.notEqual(start, -1, "the achievement inputs moved or vanished");
  const stats = DASH.slice(start, DASH.indexOf("};", start));
  assert.match(stats, /packs: packs\.length,/, "the pack badges have started counting shared packs");
  assert.match(stats, /mastered: masteredCount,/);
  assert.match(stats, /totalCards,/);
  assert.match(stats, /sharedJoined: sharedPacks\.length,/);
});
