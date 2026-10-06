/**
 * The second number on the mistake journal's finish card.
 *
 * Two weak cards rated "Got it" finished on "Weak spots crushed / You drilled
 * 2 tough cards and retired 2 from your weak spots" and, directly under it,
 * "2 reviewed | 0 mastered". The headline and the sentence were handed the
 * session and count what left the list (`retired`: every rating but Forgot);
 * the tile was drawn by the shared session and always printed `session.easy`,
 * which only the third button moves. The biggest number on the card was a zero
 * on the screen for the cards a student finds hardest, after answering
 * honestly with the middle button.
 *
 * There is no DOM in this suite, so this reads the wiring: the page hands the
 * session a tile built from the same count as its sentence, the session draws
 * it in the box it always drew, and a screen that hands nothing over (/review)
 * still reads "mastered" over `session.easy`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { START, rateCard, retired, type SessionState } from "../lib/review-session";
import { type Ease } from "../lib/spaced-repetition";
import { LOCALES, type Locale } from "../lib/i18n/config";
import { src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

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

const session = withoutComments(src("components/ReviewSession.tsx"));
const journal = withoutComments(src("app/weak-spots/page.tsx"));
const review = withoutComments(src("app/review/page.tsx"));

/** The `<ReviewSession ...>` opening tag a page draws, props and all. */
function sessionTag(page: string): string {
  const at = page.indexOf("<ReviewSession");
  assert.ok(at >= 0, "the page no longer draws a ReviewSession");
  return tag(page, at);
}

/** A whole first pass, one rating per card, the way the screen plays it. */
function play(eases: Ease[]): SessionState {
  let s: SessionState = START;
  for (const ease of eases) {
    const next = rateCard({ ...s, flipped: true }, ease, eases.length);
    assert.ok(next, "a flipped card inside the queue takes a rating");
    s = next;
  }
  return s;
}

test("the mistake journal hands the session a tile counting what left the list", () => {
  const props = sessionTag(journal);
  const tile = /secondTile=\{\(s\) => \(\{([^}]*)\}\)\}/.exec(props);
  assert.ok(tile, "/weak-spots passes no second tile, so its finish card reads '0 mastered' under 'retired 2'");
  assert.match(tile[1], /value: retired\(s\)/, "the tile must carry the count the sentence above it carries");
  assert.match(tile[1], /label: t\("weakSpots\.clearedTile"\)/);
  assert.doesNotMatch(tile[1], /\.easy\b/, "Easy presses are not what clears a weak spot");

  // And the sentence it sits under still counts the same thing.
  assert.match(props, /completionSubtitle=\{\(s\) => t\("weakSpots\.crushedSub", \{ rated: s\.rated, retired: retired\(s\) \}\)\}/);
});

test("that count is 2 for two cards rated Got it, where the old tile said 0", () => {
  const both = play(["medium", "medium"]);
  assert.equal(retired(both), 2);
  assert.equal(both.easy, 0, "which is the zero the tile used to print");

  const one = play(["hard", "medium"]);
  assert.equal(retired(one), 1, "a card rated Forgot stays on the list");
  assert.equal(retired(play(["hard", "hard"])), 0);
});

test("the session draws the page's tile in the box it always drew", () => {
  assert.match(session, /secondTile\?: \(session: SessionState\) => \{ value: number; label: string \};/);
  assert.match(session, /const tile = secondTile\?\.\(session\);/);

  const label = session.indexOf('{tile ? tile.label : t("review.mastered")}');
  assert.ok(label >= 0, "the second tile's label is no longer the page's, or no longer 'mastered' by default");
  const cell = session.slice(session.lastIndexOf('<div className="py-3"', label), label);
  // One cell: the left border that divides it from "reviewed", the same two
  // lines with the same classes, and the value beside the label.
  assert.match(cell, /^<div className="py-3" style=\{\{ borderLeft: LINE \}\}>/);
  assert.match(cell, /<p className="font-display tnum text-2xl font-bold" style=\{\{ color: S\.text \}\}>\{tile \? tile\.value : session\.easy\}<\/p>/);
  assert.match(cell, /<p className="label mt-0\.5">$/);
  assert.equal(cell.split("<p ").length - 1, 2, "the tile grew or lost a line, so the card changes height between screens");
});

test("/review passes no tile, so its finish card still reads mastered over session.easy", () => {
  assert.doesNotMatch(sessionTag(review), /secondTile/);
  // The only other screen that draws the session is the journal above.
  assert.match(session, /\{tile \? tile\.value : session\.easy\}/);
  assert.match(session, /\{tile \? tile\.label : t\("review\.mastered"\)\}/);
});

test("the label is one short word in every language, and is not 'mastered' again", () => {
  for (const locale of LOCALES) {
    const label = DICTS[locale].weakSpots.clearedTile;
    assert.ok(label.trim().length > 0, `${locale}: empty`);
    // It sits in a 146 px cell of a 292 px grid on every phone. Measured at
    // 320x568: the longest of the ten fits on one line.
    assert.ok([...label].length <= 12, `${locale}: "${label}" is too long for the tile`);
    assert.ok(label.split(/\s+/).length <= 2, `${locale}: "${label}" is a phrase, not a label`);
    assert.doesNotMatch(label, /[—{}]/, `${locale}: no em dash and no placeholder in a tile label`);
    assert.notEqual(label, DICTS[locale].review.mastered, `${locale}: the tile would still say mastered`);
    assert.notEqual(label, DICTS[locale].review.reviewed, `${locale}: both tiles would carry one label`);
  }
});
