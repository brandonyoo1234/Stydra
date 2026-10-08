/**
 * The rule: the home's Momentum rail does not contradict the screen it sits
 * on. Two lines of it did, on the first home most signups see.
 *
 * 1. "packs built" leaves the ready-made sample out (lib/own-pack-count.ts)
 *    and "cards created", printed directly under it, summed every owned row.
 *    The student who had only taken the sample read "packs built 0 / cards
 *    created 16" beside a button asking them to create their first pack. Both
 *    rows are now counted over the same predicate. The XP bar keeps the whole
 *    library, because studying the sample is how those cards were earned.
 *
 * 2. The line under the streak asked localStorage alone, so a browser that
 *    had counted nothing today said "Nothing reviewed yet today" under a hero
 *    saying "Today already counts", which came from `study_sessions` on the
 *    same visit. lib/momentum-line.ts picks the line from both.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { isOwnPack, ownPackCount } from "../lib/own-pack-count";
import { momentumLineKey } from "../lib/momentum-line";
import { SAMPLE_PACK_TITLES } from "../lib/demo-packs/titles";
import { LOCALES } from "../lib/i18n/config";
import en from "../lib/i18n/dictionaries/en";

const HOME = withoutComments(src("app/signed-in-home.tsx"));
const NONE = new Set<number>();

// ── cards created ──────────────────────────────────────────────────────────

test("the sample, a shared pack and a pack the student made: only the last is theirs", () => {
  const sample = { id: 1, title: SAMPLE_PACK_TITLES.en };
  const own = { id: 2, title: "Cell Biology" };
  const shared = { id: 3, title: "A friend's deck" };
  const sharedIds = new Set([3]);
  assert.equal(isOwnPack(sample, sharedIds), false, "the sample read as a pack the student made");
  assert.equal(isOwnPack(own, sharedIds), true);
  assert.equal(isOwnPack(shared, sharedIds), false, "a shared pack read as one the student made");
  assert.equal(isOwnPack({ id: 4, title: null }, sharedIds), true, "an untitled pack stopped being theirs");
  for (const locale of LOCALES) {
    assert.equal(isOwnPack({ id: 9, title: SAMPLE_PACK_TITLES[locale] }, NONE), false, `the ${locale} sample read as made`);
  }
});

test("the count and the predicate agree on every row", () => {
  const rows = [
    { id: 1, title: SAMPLE_PACK_TITLES.ko },
    { id: 2, title: "Macro" },
    { id: 3, title: "Shared" },
    { id: 4, title: null },
  ];
  const sharedIds = new Set([3]);
  assert.equal(ownPackCount(rows, sharedIds), rows.filter((r) => isOwnPack(r, sharedIds)).length);
  assert.equal(ownPackCount(rows, sharedIds), 2);
});

test("home counts cards created over the packs the student made, and XP over the whole library", () => {
  // The first call of each is demo mode's fixed number; the read's is the last.
  const created = [...HOME.matchAll(/setCardsCreated\(([^;]*)\);/g)].at(-1);
  assert.ok(created, "home no longer holds a separate cards-created number");
  assert.match(created[1], /^libraryWhole \?/, "cards created is counted over a library that was not read whole");
  assert.match(created[1], /\.filter\(\(p\) => isOwnPack\(p, packsRes\.sharedIds\)\)\s*\.reduce\(/, "cards created is not counted over the own-pack predicate");
  assert.match(created[1], /: null$/, "an unread library became a count of cards");

  const total = [...HOME.matchAll(/setTotalCards\(([^;]*)\);/g)].at(-1);
  assert.ok(total);
  assert.doesNotMatch(total[1], /isOwnPack|isSamplePackTitle/, "XP lost the cards of the sample the student studied");
  assert.match(total[1], /\bpacks\.reduce\(/);
});

test("the rail's row prints the created number; the level and the XP print the library's", () => {
  assert.match(HOME, /\[cardsCreated === null \? "—" : formatNumber\(locale, cardsCreated\), t\("home\.cardsCreated"\)\]/);
  assert.doesNotMatch(HOME, /formatNumber\(locale, totalCards\), t\("home\.cardsCreated"\)/);
  assert.match(HOME, /levelStanding\(xpFromCards\(totalCards\)\)/);
  assert.match(HOME, /formatNumber\(locale, xpFromCards\(totalCards\)\)\} XP/);
  assert.doesNotMatch(HOME, /xpFromCards\(cardsCreated\)/);
});

// ── the line under the streak ──────────────────────────────────────────────

test("nothing counted here and no study day on the server: nothing reviewed yet", () => {
  assert.equal(momentumLineKey(0, false), "home.nothingReviewed");
});

test("nothing counted here but the server holds today: the day is said, without a number", () => {
  assert.equal(momentumLineKey(0, true), "home.studiedToday");
  assert.doesNotMatch(en.home.studiedToday, /\{|\d/, "the line claims a count this browser never saw");
});

test("cards counted in this browser win, whatever the server says", () => {
  assert.equal(momentumLineKey(3, true), "home.cardsReviewedToday");
  assert.equal(momentumLineKey(3, false), "home.cardsReviewedToday");
  assert.equal(momentumLineKey(3, null), "home.cardsReviewedToday");
});

test("a study day that could not be read is not a day studied", () => {
  assert.equal(momentumLineKey(0, null), "home.nothingReviewed");
});

test("home takes the rail line from the function, and passes a failed read as unknown", () => {
  assert.match(HOME, /const momentumLine = momentumLineKey\(reviewedToday, studiedDates === null \? null : studiedToday\);/);
  assert.match(HOME, /\{momentumLine === "home\.cardsReviewedToday" \? t\(momentumLine, \{ count: reviewedToday \}\) : t\(momentumLine\)\}/);
  assert.doesNotMatch(HOME, /t\("home\.nothingReviewed"\)/, "home still chooses the line itself");
});

test("the ring, the goal fraction and the hero still read what they read", () => {
  assert.match(HOME, /const dayDoneElsewhere = studiedToday && reviewedToday === 0 && scheduledCount === 0;/);
  assert.match(HOME, /dailyGoal\(reviewedToday, scheduledCount\)/);
});
