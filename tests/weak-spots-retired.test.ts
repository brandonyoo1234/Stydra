/**
 * The number the mistake journal congratulates you with.
 *
 * `/weak-spots` is every card whose *latest* rating is Hard — the read is
 * `.eq("ease", "hard")`, narrowed by `ratedCardsByPack(packs, progress, "hard")`,
 * and `saveCardRating` overwrites `ease` with whatever was pressed. So a card
 * leaves the list on any rating but Hard. Medium included.
 *
 * The summary at the end reported `session.easy` — the "mastered" counter,
 * which only Easy increments. A student who worked through eight weak cards and
 * honestly rated them Medium read "You drilled 8 tough cards and retired 0 from
 * your weak spots", and came back the next day to an empty journal, having been
 * told they had fixed nothing. The line above the session said the same thing
 * from the other side ("Rate one Easy to retire it from here"), in all ten
 * languages, which is why the number looked right: both halves of the screen
 * were wrong in the same direction, so neither contradicted the other.
 *
 * The counter is therefore derived from the pool it describes rather than from
 * a list of ratings written out here. If the query that builds the journal
 * changes what keeps a card in it, these fail.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { EASES, type Ease } from "../lib/spaced-repetition";
import { START, rateCard, retired, type SessionState } from "../lib/review-session";
import { ratedCardsByPack, type QueuePack, type QueueProgress } from "../lib/review-queue";
import { LOCALES, type Locale } from "../lib/i18n/config";
import { src } from "./source-scan";
import { weakSpotsTitle } from "../lib/weak-spots-title";

import en, { type Dictionary } from "../lib/i18n/dictionaries/en";
import de from "../lib/i18n/dictionaries/de";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import hi from "../lib/i18n/dictionaries/hi";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import pt from "../lib/i18n/dictionaries/pt";
import si from "../lib/i18n/dictionaries/si";
import zh from "../lib/i18n/dictionaries/zh";

const DICTS: Record<Locale, Dictionary> = { en, de, es, fr, hi, ja, ko, pt, si, zh };

const PACK: QueuePack = {
  id: 1,
  title: "Cell biology",
  flashcards: [{ question: "What is a ribosome?", answer: "Where proteins are made" }],
};

/** The `card_progress` row a rating leaves behind — `ease` is what was pressed. */
const rated = (ease: Ease): QueueProgress => ({
  pack_id: PACK.id,
  card_index: 0,
  review_count: 1,
  ease,
});

/** Is that card still in the mistake journal? Asked the way the screen asks. */
function inJournal(ease: Ease): boolean {
  return (ratedCardsByPack([PACK], [rated(ease)], "hard").get(PACK.id) ?? []).length > 0;
}

/** An answer showing, mid-session. */
const showing = (rest: Partial<SessionState> = {}): SessionState => ({
  ...START,
  flipped: true,
  ...rest,
});

// ── What actually takes a card off the list ────────────────────────────────

test("only one of the three ratings keeps a card in the mistake journal", () => {
  const kept = EASES.filter(inJournal);
  assert.equal(
    kept.length,
    1,
    `${kept.join(", ") || "nothing"} keeps a card here — the summary counts on there being one`,
  );
});

test("the number the summary calls retired is the number that left the journal", () => {
  // The assertion is the whole fix: for every rating a student can press, what
  // the session counts as retired has to match whether the card is still there.
  for (const ease of EASES) {
    const session = rateCard(showing(), ease, 1);
    assert.ok(session, `${ease} was refused`);
    assert.equal(
      retired(session),
      inJournal(ease) ? 0 : 1,
      `rating ${ease} ${inJournal(ease) ? "keeps" : "removes"} the card, and the summary says otherwise`,
    );
  }
});

test("Medium retires a weak spot and used to be reported as retiring nothing", () => {
  // The case in the wild: the honest middle rating, on a card you now half know.
  const session = rateCard(showing(), "medium", 1)!;
  assert.equal(inJournal("medium"), false, "Medium leaves the card in the journal");
  assert.equal(retired(session), 1);
  assert.equal(session.easy, 0, "and it is not 'mastered', which is why the old number read 0");
});

test("a session of nothing but Medium retires every card in it", () => {
  let session = START;
  for (let i = 0; i < 8; i++) {
    const next = rateCard({ ...session, flipped: true }, "medium", 8);
    assert.ok(next, `card ${i} was refused`);
    session = next;
  }
  assert.equal(session.rated, 8);
  assert.equal(retired(session), 8, "eight cards left the journal and the screen said so");
  assert.equal(session.easy, 0, "the mastered count is a different question and still answers it");
});

test("rating a card Hard again leaves it where it was", () => {
  const session = rateCard(showing(), "hard", 1)!;
  assert.equal(inJournal("hard"), true);
  assert.equal(retired(session), 0);
  assert.equal(session.rated, 1, "it was still reviewed — that is the other number");
});

// ── The screen reads the right counter ─────────────────────────────────────

test("the weak-spots summary is handed what left its list, not what was mastered", () => {
  const page = src("app/weak-spots/page.tsx");
  assert.match(
    page,
    /completionSubtitle=\{\(s\) => t\("weakSpots\.crushedSub", \{ rated: s\.rated, retired: retired\(s\) \}\)\}/,
    "the mistake journal is reporting some other number as retired",
  );
  // The daily review has no journal to retire from, but its sentence — "locked
  // in" — is about the same thing: every rating but Forgot. It used to pass
  // `easy: s.easy` here, and eight "Got it" read "locked in 0"; now it leaves
  // the sentence to the component. See tests/summary-truth.test.ts.
  assert.doesNotMatch(src("app/review/page.tsx"), /easy: s\.easy/);
  // And the component hands over the whole session rather than picking numbers
  // out of it. Picking is what the signature used to do — `(rated, easy)` could
  // only offer this screen the one counter that wasn't the answer.
  assert.match(src("components/ReviewSession.tsx"), /\? completionSubtitle\(session\)/);
});

// ── The sentence above the session, in every language ──────────────────────

test("no language tells a student that Easy is the way out of the journal", () => {
  // It is not: Medium is too. Naming one of the two ratings that retire a card
  // is what sent a student back to press Easy on cards they did not find easy,
  // which is a corrupted rating on the one screen built to fix weak ones.
  for (const locale of LOCALES) {
    const dict = DICTS[locale];
    const easy = dict.review.easy;
    for (const [plural, sentence] of Object.entries(dict.weakSpots.journalSub)) {
      assert.ok(
        !sentence.includes(easy),
        `${locale} ${plural}: "${sentence}" names ${easy} as the way a card leaves this list`,
      );
      // And it still says what the list *is*, which is the rating that keeps
      // a card on it — otherwise the sentence explains nothing at all.
      assert.ok(
        sentence.includes(dict.weakSpots.hard),
        `${locale} ${plural}: "${sentence}" never says what put the card here`,
      );
    }
  }
});

// ── The headline agrees with the number under it ───────────────────────────

/** `t` over the English dictionary, for the two keys the headline can ask for. */
const enT = (key: "weakSpots.crushed" | "weakSpots.drilled") => en.weakSpots[key === "weakSpots.crushed" ? "crushed" : "drilled"];

test("a session that retired nothing is not headed 'Weak spots crushed'", () => {
  // Every card Forgot: "…and retired 0 from your weak spots" under "crushed"
  // was the screen contradicting itself for the students struggling most.
  let session: SessionState = START;
  for (let i = 0; i < 3; i++) session = rateCard({ ...session, flipped: true }, "hard", 3)!;
  assert.equal(retired(session), 0);
  assert.equal(weakSpotsTitle(session, enT), en.weakSpots.drilled);
  assert.notEqual(weakSpotsTitle(session, enT), en.weakSpots.crushed);
});

test("one card retired is enough for 'crushed'", () => {
  let session = rateCard({ ...START, flipped: true }, "medium", 2)!;
  session = rateCard({ ...session, flipped: true }, "hard", 2)!;
  assert.equal(retired(session), 1);
  assert.equal(weakSpotsTitle(session, enT), en.weakSpots.crushed);
});

test("the page asks the session for its headline instead of passing a fixed one", () => {
  const page = src("app/weak-spots/page.tsx");
  assert.match(page, /completionTitle=\{\(s\) => weakSpotsTitle\(s, t\)\}/);
  assert.doesNotMatch(page, /completionTitle=\{t\("weakSpots\.crushed"\)\}/);
  // And the component calls it with the session it ended on.
  assert.match(
    src("components/ReviewSession.tsx"),
    /typeof completionTitleFor === "function" \? completionTitleFor\(session\) : completionTitleFor/,
  );
  // The two headlines are different words in every language, or the choice is
  // invisible there.
  for (const locale of LOCALES) {
    const { crushed, drilled } = DICTS[locale].weakSpots;
    assert.ok(drilled && drilled !== crushed, `${locale}: drilled reads the same as crushed`);
  }
});

test("the summary's number is the retired one in every language", () => {
  // Placeholder parity across locales is tests/i18n.test.ts's job; this is the
  // English source of truth naming the right count in the first place.
  assert.ok(en.weakSpots.crushedSub.includes("{retired}"));
  assert.ok(
    !en.weakSpots.crushedSub.includes("{easy}"),
    "the summary is counting masteries again",
  );
});
