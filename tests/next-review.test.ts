/**
 * The signed-in home, on the day there is nothing to do.
 *
 * Its all-clear sentence said "Come back tomorrow" whatever the schedule said.
 * A student who rated every card good last night has nothing until next week;
 * told tomorrow, they come back to an empty queue — and a student never told a
 * day has no reason to come back on one. RETURN is the wall: 25 of the first 37
 * accounts built one pack and never came back, and this is the screen a
 * returning student lands on.
 *
 * Two halves, tested the way the rest of this repo's UI is: the fold that
 * names the day across a whole library (`nextReviewAcross`, pure), and the
 * home's wiring and copy, read as source.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextReview, nextReviewAcross } from "../lib/next-review";
import { dueCardsByPack, flattenCards, type QueuePack } from "../lib/review-queue";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import en from "../lib/i18n/dictionaries/en";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import pt from "../lib/i18n/dictionaries/pt";
import de from "../lib/i18n/dictionaries/de";
import hi from "../lib/i18n/dictionaries/hi";
import zh from "../lib/i18n/dictionaries/zh";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import si from "../lib/i18n/dictionaries/si";

const TODAY = "2026-10-01";
const card = (n: number) => ({ question: `Q${n}?`, answer: `A${n}.` });
const pack = (id: number, cards: number): QueuePack => ({
  id,
  title: `Pack ${id}`,
  flashcards: Array.from({ length: cards }, (_, i) => card(i)),
});

// ---------------------------------------------------------------------------
// nextReviewAcross — the day, across every pack

test("names the earliest future day across packs, and counts the cards on it", () => {
  const packs = [pack(1, 3), pack(2, 3)];
  const rows = [
    { pack_id: 1, card_index: 0, next_review: "2026-10-07" },
    { pack_id: 1, card_index: 1, next_review: "2026-10-04" },
    { pack_id: 2, card_index: 2, next_review: "2026-10-04" },
    { pack_id: 2, card_index: 0, next_review: "2026-10-09" },
  ];
  assert.deepEqual(nextReviewAcross(packs, rows, TODAY), { day: "2026-10-04", count: 2 });
});

test("card 0 of one pack and card 0 of another are two cards, not one", () => {
  // Keyed by index alone — which is what `nextReview` does, for a screen that
  // holds one pack — these fold into a single card and the count reads 1.
  const packs = [pack(1, 1), pack(2, 1), pack(3, 1)];
  const rows = [1, 2, 3].map((pack_id) => ({ pack_id, card_index: 0, next_review: "2026-10-07" }));
  assert.deepEqual(nextReviewAcross(packs, rows, TODAY), { day: "2026-10-07", count: 3 });
  assert.equal(nextReview(rows, TODAY)?.count, 1, "the single-pack fold is unchanged, and is the wrong tool here");
});

test("a past-due card folds into today, as the single-pack fold does", () => {
  const rows = [
    { pack_id: 1, card_index: 0, next_review: "2026-09-20" },
    { pack_id: 1, card_index: 1, next_review: TODAY },
    { pack_id: 1, card_index: 2, next_review: "2026-10-05" },
  ];
  assert.deepEqual(nextReviewAcross([pack(1, 3)], rows, TODAY), { day: TODAY, count: 2 });
});

test("nothing scheduled is null — no rows, no packs, no readable dates", () => {
  assert.equal(nextReviewAcross([], [], TODAY), null);
  assert.equal(nextReviewAcross([pack(1, 2)], [], TODAY), null);
  assert.equal(
    nextReviewAcross([pack(1, 2)], [{ pack_id: 1, card_index: 0, next_review: null }, { pack_id: 1, card_index: 1, next_review: "junk" }], TODAY),
    null,
  );
});

test("rows the review screen would never deal are not a review", () => {
  // A deleted pack's leftovers, a row past the end of a deck edited shorter,
  // and a card edited to nothing. All three overdue: kept, they would fold
  // into *today* and the home would say "next review: today" under a heading
  // that has just said nothing is due.
  const blank = { id: 2, title: "Blank", flashcards: [{ question: "", answer: "gone" }, card(1)] };
  const packs = [pack(1, 2), blank];
  const rows = [
    { pack_id: 99, card_index: 0, next_review: "2026-09-01" },
    { pack_id: 1, card_index: 5, next_review: "2026-09-01" },
    { pack_id: 2, card_index: 0, next_review: "2026-09-01" },
    { pack_id: 1, card_index: 0, next_review: "2026-10-06" },
    { pack_id: 2, card_index: 1, next_review: "2026-10-06" },
  ];
  assert.deepEqual(nextReviewAcross(packs, rows, TODAY), { day: "2026-10-06", count: 2 });
  // And the review count agrees that none of the three is due today.
  assert.equal(flattenCards(dueCardsByPack(packs, rows, TODAY)).length, 0);
});

test("a duplicated row is one card, and its earlier reading wins", () => {
  const rows = [
    { pack_id: 1, card_index: 0, next_review: "2026-10-08" },
    { pack_id: 1, card_index: 0, next_review: "2026-10-03" },
    { pack_id: 1, card_index: 1, next_review: "2026-10-03" },
  ];
  assert.deepEqual(nextReviewAcross([pack(1, 2)], rows, TODAY), { day: "2026-10-03", count: 2 });
});

// ---------------------------------------------------------------------------
// The home: the all-clear branch names the day, and says nothing untrue

const HOME = withoutComments(src("app/signed-in-home.tsx"));

test("the home folds the rows it already reads — no new request", () => {
  assert.equal(HOME.match(/from\("card_progress"\)/g)?.length, 1, "one card_progress read on the home");
  assert.match(HOME, /from\("card_progress"\)\.select\("pack_id, card_index, next_review"\)/);
  assert.match(
    HOME,
    /nextReviewAcross\(packsRes\.rows as QueuePack\[\], progressRes\.rows, localDateKey\(\)\)/,
    "the day is folded over the same packs and rows the review count is built from",
  );
  assert.match(HOME, /!packsRes\.error && packsRes\.complete && progressRes\.complete\s*\?\s*nextReviewAcross/,
    "and only when both reads reached their end — a prefix names a later day than the schedule holds");
});

test("the all-clear branch draws the next-review line and its calendar link", () => {
  const gate = HOME.match(/const comeBack: ScheduledReview \| null =([\s\S]*?);\n/);
  assert.ok(gate, "comeBack is declared");
  const cond = gate[1];
  for (const part of [
    "!loadFailed",
    "dueCount === 0",
    "atRiskStreak === null",
    "!(packsCount === 0 && !lapsedPack)",
    "nextUp.day > localDateKey()",
  ]) {
    assert.ok(cond.includes(part), `comeBack requires ${part}`);
  }
  const at = HOME.indexOf("{comeBack && (");
  assert.ok(at > 0, "the line is drawn when comeBack is set");
  const line = HOME.slice(at, HOME.indexOf("</div>", at));
  assert.match(line, /t\("home\.nextReviewOn", \{ count: comeBack\.count, day: reviewDayLabel\(locale, comeBack\.day\) \}\)/);
  assert.match(line, /comeBackCalendar && !comeBackFile && !inApp && \(\s*<NewTabLink href=\{comeBackCalendar\}/,
    "the calendar link is not drawn in an in-app browser, where Google signs nobody in");
  // It sits in the hero's sentence block, after the all-clear sentence and
  // before the buttons row — not in the load-failed branch.
  // The sentence is chosen in lib/home-hero-sub.ts since w49; an anchor that
  // is not found answers -1 and would pass this for any position.
  const sentence = HOME.indexOf("{t(heroSub.key, heroSub.vars)}");
  assert.ok(sentence > 0, "the hero's sentence is no longer drawn from heroSub");
  assert.ok(at > sentence);
  assert.ok(at < HOME.indexOf('<div className="mt-6 flex flex-wrap gap-3">'));
  assert.match(HOME, /const \[inApp\] = useState\(\(\) => typeof navigator !== "undefined" && isInAppBrowser\(navigator\.userAgent\)\)/);
});

test("the calendar event lands on the day the line names", () => {
  assert.match(
    HOME,
    /googleCalendarUrl\(\{\s*title: t\("home\.calendarReviewTitle", \{ count: comeBack\.count \}\),\s*day: comeBack\.day,\s*details: `\$\{SITE_ORIGIN\}\/review`,/,
  );
});

// ---------------------------------------------------------------------------
// Copy: no "tomorrow" that the schedule did not promise

const DICTS = { en, es, fr, pt, de, hi, zh, ja, ko, si };
// The word each locale's old sentence used for "tomorrow".
const TOMORROW: Record<keyof typeof DICTS, RegExp> = {
  en: /tomorrow/i, es: /mañana/i, fr: /demain/i, pt: /amanhã/i, de: /morgen/i,
  hi: /कल/, zh: /明天/, ja: /明日/, ko: /내일/, si: /හෙට/,
};

test("no locale's all-clear sentence tells the student to come back tomorrow", () => {
  for (const [loc, dict] of Object.entries(DICTS) as [keyof typeof DICTS, typeof en][]) {
    assert.doesNotMatch(dict.home.aheadStreakSub, TOMORROW[loc], `${loc} home.aheadStreakSub`);
    assert.doesNotMatch(dict.home.aheadNoStreakSub, TOMORROW[loc], `${loc} home.aheadNoStreakSub`);
  }
});

test("every locale names the day and the count on the next-review line", () => {
  for (const [loc, dict] of Object.entries(DICTS)) {
    for (const [form, text] of Object.entries(dict.home.nextReviewOn)) {
      assert.ok(text.includes("{day}") && text.includes("{count}"), `${loc} home.nextReviewOn.${form}`);
    }
    for (const [form, text] of Object.entries(dict.home.calendarReviewTitle)) {
      assert.ok(text.includes("{count}"), `${loc} home.calendarReviewTitle.${form}`);
    }
  }
});
