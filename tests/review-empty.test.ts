/**
 * What /review says on a day with nothing due.
 *
 * The caught-up screen printed "Come back tomorrow to keep your streak going"
 * whatever the schedule held. Twelve cards rated into Sunday read "tomorrow"
 * on Thursday, one tap from a home that said "Next review: Sun, Oct 11 · 12
 * cards" off the same rows, and the only things to press were the whole deck
 * again, the dashboard and the upload form.
 *
 * The day and the weak-spot answer are a pure fold (lib/review-empty.ts) and
 * are tested as one. The screen has no runtime harness in this suite, so what
 * it draws is pinned from its source and from the ten dictionaries.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { reviewEmptyOf } from "../lib/review-empty";
import { nextReviewAcross, reviewDayLabel } from "../lib/next-review";
import { withRatedHere, type QueueProgress } from "../lib/review-queue";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const TODAY = "2026-10-08";
const TOMORROW = "2026-10-09";
const D3 = "2026-10-11";
const D5 = "2026-10-13";

const cards = (n: number) => Array.from({ length: n }, (_, i) => ({ question: `q${i}`, answer: `a${i}` }));
const pack = (id: number, n: number) => ({ id, title: `pack ${id}`, flashcards: cards(n) });
const rows = (packId: number, n: number, day: string, from = 0): QueueProgress[] =>
  Array.from({ length: n }, (_, i) => ({ pack_id: packId, card_index: from + i, review_count: 2, next_review: day, ease: "medium" }));

// ── 1. The day ───────────────────────────────────────────────────────────

test("twelve cards three days out are named for that day, not for tomorrow", () => {
  const got = reviewEmptyOf([pack(1, 12)], rows(1, 12, D3), TODAY);
  assert.deepEqual(got.next, { day: D3, count: 12 });
  assert.notEqual(got.next?.day, TOMORROW);
});

test("the earliest future day wins, with the count of that day alone", () => {
  const packs = [pack(1, 12), pack(2, 6)];
  const progress = [...rows(1, 8, D5), ...rows(1, 4, D3, 8), ...rows(2, 3, D3), ...rows(2, 3, D5, 3)];
  assert.deepEqual(reviewEmptyOf(packs, progress, TODAY).next, { day: D3, count: 7 });
});

test("it is the home's own answer over the same packs and rows", () => {
  const packs = [pack(1, 12), pack(2, 6)];
  for (const progress of [
    rows(1, 12, D3),
    rows(1, 12, TOMORROW),
    [...rows(1, 5, D5), ...rows(2, 6, D3)],
    // A row past the end of a deck edited shorter, and one of a pack that is
    // gone: the home drops both, and so must this.
    [...rows(1, 12, D5), { pack_id: 1, card_index: 40, next_review: TOMORROW }, { pack_id: 9, card_index: 0, next_review: TOMORROW }],
  ]) {
    assert.deepEqual(reviewEmptyOf(packs, progress, TODAY).next, nextReviewAcross(packs, progress, TODAY));
  }
});

test("cards due tomorrow are named for tomorrow", () => {
  assert.deepEqual(reviewEmptyOf([pack(1, 3)], rows(1, 3, TOMORROW), TODAY).next, { day: TOMORROW, count: 3 });
});

test("nothing scheduled names no day", () => {
  assert.equal(reviewEmptyOf([], [], TODAY).next, null);
  assert.equal(reviewEmptyOf([pack(1, 4)], [], TODAY).next, null);
  // A row with nothing readable in the column is not a schedule.
  assert.equal(reviewEmptyOf([pack(1, 4)], [{ pack_id: 1, card_index: 0, next_review: null }], TODAY).next, null);
});

test("a card waiting today is not announced as the day the next cards come back", () => {
  // The screen has just said nothing is due. The home's fold would put an
  // overdue row on today, and that sentence under "all caught up" is the
  // screen contradicting itself.
  const progress = [...rows(1, 1, "2026-10-01"), ...rows(1, 3, D3, 1)];
  assert.deepEqual(nextReviewAcross([pack(1, 4)], progress, TODAY), { day: TODAY, count: 1 });
  assert.equal(reviewEmptyOf([pack(1, 4)], progress, TODAY).next, null);
});

test("a card rated a moment ago, whose row has not been read back, is never the day", () => {
  // `withRatedHere` stands a row in for it, dated the year 9999.
  const standIns = withRatedHere([], [{ packId: 1, cardIndex: 0 }, { packId: 1, cardIndex: 1 }]);
  assert.equal(reviewEmptyOf([pack(1, 4)], standIns, TODAY).next, null);
  const beside = withRatedHere(rows(1, 2, D3, 2), [{ packId: 1, cardIndex: 0 }]);
  assert.deepEqual(reviewEmptyOf([pack(1, 4)], beside, TODAY).next, { day: D3, count: 2 });
});

// ── 2. The weak-spots link ───────────────────────────────────────────────

test("a card marked Forgot opens the weak-spots link, and nothing else does", () => {
  const packs = [pack(1, 4)];
  assert.equal(reviewEmptyOf(packs, rows(1, 4, D3), TODAY).weakSpots, false);
  const forgot = rows(1, 4, D3).map((r, i) => (i === 2 ? { ...r, ease: "hard" as const } : r));
  assert.equal(reviewEmptyOf(packs, forgot, TODAY).weakSpots, true);
  assert.equal(reviewEmptyOf(packs, rows(1, 4, D3).map((r) => ({ ...r, ease: "easy" as const })), TODAY).weakSpots, false);
  assert.equal(reviewEmptyOf([], [], TODAY).weakSpots, false);
});

test("a Forgot row no session could deal does not open it", () => {
  // /weak-spots lists through `ratedCardsByPack`, which drops a row of a pack
  // that is gone and one past the end of the deck; a link drawn for either
  // would open a page that says there are none.
  const stale: QueueProgress[] = [
    { pack_id: 9, card_index: 0, next_review: D3, ease: "hard" },
    { pack_id: 1, card_index: 40, next_review: D3, ease: "hard" },
  ];
  assert.equal(reviewEmptyOf([pack(1, 4)], stale, TODAY).weakSpots, false);
});

// ── 2b. No pack at all ───────────────────────────────────────────────────
//
// w51 review-first-pack. The second tab of the phone bar leads to /review from
// every signed-in screen, and an account that had never made a pack was told
// "You're all caught up" with the one bright button going to the dashboard.

test("an account with no pack is not caught up: it is told so apart", () => {
  const got = reviewEmptyOf([], [], TODAY);
  assert.equal(got.noPacks, true);
  assert.equal(got.next, null);
  assert.equal(got.weakSpots, false);
  // Rows left behind by a pack that is gone do not make a pack.
  assert.equal(reviewEmptyOf([], rows(9, 3, D3), TODAY).noPacks, true);
});

test("one pack is enough to be caught up, whatever is in it or scheduled", () => {
  assert.equal(reviewEmptyOf([pack(1, 12)], rows(1, 12, D3), TODAY).noPacks, false);
  assert.equal(reviewEmptyOf([pack(1, 12)], [], TODAY).noPacks, false);
  // A pack with no cards has still been through /upload.
  assert.equal(reviewEmptyOf([pack(1, 0)], [], TODAY).noPacks, false);
  // A joined pack arrives in the same list (lib/study-packs.ts), carrying
  // whose it is; the fold does not ask.
  const joined = { ...pack(7, 3), user_id: "somebody-else" };
  assert.equal(reviewEmptyOf([joined], [], TODAY).noPacks, false);
});

// ── 3. The screen ────────────────────────────────────────────────────────

const REVIEW = withoutComments(src("app/review/page.tsx"));
const emptyCard = () => {
  const from = REVIEW.indexOf("const caughtUpState = (");
  assert.ok(from > 0, "the empty state moved; this guard is reading the wrong screen");
  const to = REVIEW.indexOf("const firstPackState = (", from);
  assert.ok(to > from, "the end of the empty state moved");
  return REVIEW.slice(from, to);
};

test("the empty state no longer draws the fixed tomorrow sentence", () => {
  const card = emptyCard();
  assert.doesNotMatch(REVIEW, /review\.allCaughtUpSub/, "the fixed sentence is still drawn");
  assert.match(card, /t\("review\.emptyNextOn", \{ count: caughtUp\.next\.count, day: comeBackDay \}\)/);
  assert.match(card, /t\("review\.emptyNoneScheduled"\)/);
  assert.match(REVIEW, /comeBackDay = caughtUp\.next \? reviewDayLabel\(locale, caughtUp\.next\.day\) : ""/,
    "the day is not drawn with the label the finish and the home use");
});

test("the day is worked out in the pass that deals the queue, from rows already read", () => {
  assert.match(REVIEW, /setCaughtUp\(reviewEmptyOf\(packsRes\.rows, known, localDateKey\(\)\)\)/);
  assert.equal(REVIEW.split('.from("card_progress")').length - 1, 1, "the screen reads card_progress more than once");
  // Set before the spinner comes down, so the empty state's first paint has it.
  const set = REVIEW.indexOf("setCaughtUp(reviewEmptyOf(");
  assert.ok(set < REVIEW.indexOf("setLoading(false);", set), "the spinner is not cleared after the answer is set");
  assert.ok(REVIEW.indexOf("setQueue(dealt)") < set, "the answer is set before the queue it describes");
});

test("the quiz link needs a pack and the weak-spots link needs a Forgot card", () => {
  const card = emptyCard();
  assert.match(card, /\{studyPack && \(\s*<Link href=\{`\/quiz\/\$\{studyPack\.id\}`\}/, "the quiz link is drawn without a pack");
  assert.match(card, /\{caughtUp\.weakSpots && \(\s*<Link href="\/weak-spots"/, "the weak-spots link is drawn without a Forgot card");
  // Each is a 44 px target by its own class, not only by the coarse-pointer floor.
  for (const href of ["`/quiz/${studyPack.id}`}", '"/weak-spots"']) {
    const at = card.indexOf(`<Link href=${href.startsWith("`") ? "{" : ""}${href}`);
    assert.ok(at > 0, `no link to ${href}`);
    assert.match(card.slice(at, at + 200), /className="btn-ghost [^"]*\bmin-h-11\b/);
  }
  // The three that were there keep their place and their shape.
  for (const key of ["review.studyAnyway", "review.backToDashboard", "review.newPack"]) assert.ok(card.includes(key), key);
  assert.ok(card.indexOf("review.studyAnyway") < card.indexOf("review.emptyQuiz"), "Study anyway is no longer first");
});

const firstPackCard = () => {
  const from = REVIEW.indexOf("const firstPackState = (");
  assert.ok(from > 0, "the first-pack panel is gone from /review");
  const to = REVIEW.indexOf("const emptyState = ", from);
  assert.ok(to > from, "the end of the first-pack panel moved");
  return REVIEW.slice(from, to);
};
/** Every `<Link …>` opening tag in a stretch of the page, as [href, className]. */
const linksOf = (card: string) =>
  [...card.matchAll(/<Link href=("[^"]*"|\{`[^`]*`\})\s+className=("[^"]*"|\{`[^`]*`\})/g)].map((m) => [m[1], m[2]] as const);

test("with no pack the one bright button is the upload form, and the dashboard is the quiet one", () => {
  const card = firstPackCard();
  const links = linksOf(card);
  assert.deepEqual(links.map(([href]) => href), ['"/upload"', '"/dashboard"'], "the panel's links, in order");
  const [upload, dashboard] = links;
  assert.match(upload[1], /^"btn-glow /, "the upload link is not the bright one");
  assert.match(dashboard[1], /^"btn-ghost /, "the dashboard link is not the quiet one");
  assert.equal(card.split("btn-glow").length - 1, 1, "more than one bright button with no pack");
  for (const [href, cls] of links) assert.match(cls, /\bmin-h-11\b/, `${href} is not a 44 px target by its own class`);
  // Its own words, and none of the caught-up panel's.
  assert.match(card, /<h1[^>]*>\{t\("review\.firstPackTitle"\)\}<\/h1>/);
  assert.match(card, /t\("review\.firstPackSub"\)/);
  assert.match(card, /t\("review\.newPack"\)/);
  assert.doesNotMatch(card, /review\.allCaughtUp|review\.emptyNoneScheduled|review\.emptyNextOn|studyPack/);
});

test("the first-pack panel is drawn on no pack and nothing else, behind the could-not-load screen", () => {
  assert.match(REVIEW, /const emptyState = caughtUp\.noPacks \? firstPackState : caughtUpState;/,
    "the caught-up panel is drawn over an account with no pack");
  assert.equal(REVIEW.split("firstPackState").length - 1, 2, "the first-pack panel is drawn from somewhere else too");
  // A failed or short read is never "no packs": the could-not-load screen is
  // chosen first, and the panel will not draw over a failed load by itself.
  assert.match(REVIEW, /empty=\{loadFailed \? <LoadFailed onRetry=\{retry\} \/> : emptyState\}/);
  assert.match(firstPackCard(), /^const firstPackState = \(\s*<>\s*\{!loadFailed && \(\s*<div className="panel /,
    "the first-pack panel no longer asks whether the library was read");
  // Until a read lands the answer is "not known", which must not be "none".
  assert.match(REVIEW, /useState<ReviewEmpty>\(\{ next: null, weakSpots: false, noPacks: false \}\)/);
  // The caught-up panel keeps its heading for everybody with a pack.
  assert.match(emptyCard(), /<h1[^>]*>\{t\("review\.allCaughtUp"\)\}<\/h1>/);
});

test("`ease` is read with the same rows and narrowed before anything compares it", () => {
  assert.match(REVIEW, /\.select\("pack_id, card_index, review_count, next_review, ease"\)/);
  assert.match(REVIEW, /progressRes\.rows\.map\(\(row\) => \(\{ \.\.\.row, ease: toEase\(row\.ease\) \}\)\)/);
});

// ── 4. The words ─────────────────────────────────────────────────────────

/** The word each language's old sentence used for "tomorrow". */
const TOMORROW_WORD: Record<string, RegExp> = {
  en: /tomorrow/i, si: /හෙට/, es: /mañana/i, fr: /demain/i, pt: /amanhã/i,
  de: /morgen/i, hi: /कल/, zh: /明天/, ja: /明日/, ko: /내일/,
};

test("no language's caught-up sentence promises tomorrow, and each carries the home's own line", async () => {
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    assert.ok(TOMORROW_WORD[locale], `no word for tomorrow listed for ${locale}`);
    const day = reviewDayLabel(locale, D3);
    assert.ok(day.length > 0);
    for (const count of [1, 12]) {
      const line = translate(locale, "review.emptyNextOn", { count, day });
      assert.doesNotMatch(line, TOMORROW_WORD[locale], `${locale}: ${line}`);
      assert.doesNotMatch(line, /[{}]/, `${locale}: a placeholder was left in: ${line}`);
      // The same words as the home's line, so the two screens read as one fact.
      const home = translate(locale, "home.nextReviewOn", { count, day });
      assert.ok(line.includes(home), `${locale}: "${line}" does not carry "${home}"`);
    }
    const none = translate(locale, "review.emptyNoneScheduled");
    assert.doesNotMatch(none, TOMORROW_WORD[locale], `${locale}: ${none}`);
    assert.ok(!none.includes(day) && !/\d/.test(none), `${locale}: the sentence for no schedule names a day or a count`);
    assert.doesNotMatch(none + translate(locale, "review.emptyNextOn", { count: 2, day }), /—/, `${locale}: a long dash`);
    assert.equal(translate(locale, "review.emptyQuiz"), translate(locale, "upload.takeQuiz"));
    assert.equal(translate(locale, "review.emptyWeakSpots"), translate(locale, "home.qaWeakSpots"));
  }
});

test("every language has the first-pack words, and none of them says the student is caught up", async () => {
  const seen = new Set<string>();
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    const title = translate(locale, "review.firstPackTitle");
    const sub = translate(locale, "review.firstPackSub");
    for (const [key, line] of [["firstPackTitle", title], ["firstPackSub", sub]] as const) {
      assert.ok(line.length > 0 && !line.startsWith("review."), `${locale}: review.${key} does not resolve`);
      assert.doesNotMatch(line, /[{}]/, `${locale}: review.${key} carries a placeholder nothing fills`);
      assert.doesNotMatch(line, /—|–/, `${locale}: review.${key} has a long dash`);
      assert.doesNotMatch(line, /trial/i, `${locale}: review.${key}`);
      assert.doesNotMatch(line, TOMORROW_WORD[locale], `${locale}: review.${key} promises tomorrow`);
    }
    assert.notEqual(title, translate(locale, "review.allCaughtUp"), `${locale}: the title is the caught-up one`);
    // Translated, not the English left in place.
    if (locale !== "en") {
      assert.notEqual(title, translate("en", "review.firstPackTitle"), `${locale}: the title is English`);
      assert.notEqual(sub, translate("en", "review.firstPackSub"), `${locale}: the sentence is English`);
    }
    assert.ok(!seen.has(title + sub), `${locale}: the same words as another language`);
    seen.add(title + sub);
  }
});

test("the old sentence is gone from every dictionary", async () => {
  for (const locale of LOCALES) {
    assert.doesNotMatch(src(`lib/i18n/dictionaries/${locale}.ts`), /allCaughtUpSub/, locale);
  }
});
