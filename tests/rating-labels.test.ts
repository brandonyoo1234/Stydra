/**
 * The three rating buttons say what happened, not how the card felt.
 *
 * They read Hard / Medium / Easy, and the first one is not a difficulty: it is
 * the lapse. `gradeCard` answers it by dropping the card to the bottom rung and
 * bringing it back tomorrow. A student reads "Hard" as "that was a hard one, but
 * I got it" — so a card they got after a struggle was pressed Hard and reset,
 * and a card they had simply forgotten was pressed Medium and sent away for
 * three or seven days, which is the one mistake spaced repetition cannot
 * recover from: the card comes back after it is already gone.
 *
 * So the buttons are outcomes — Forgot / Got it / Easy — in every language,
 * and the same word on every screen that shows them (the pack's grid, the study
 * overlay, the daily review, and the Mistake Journal that names the first one
 * as the reason a card is there).
 *
 * The widths were measured at 320 px on the three rating rows (the pack grid,
 * the study overlay and the daily review) in all ten languages: no label wraps
 * or pushes its row past the screen. The length cap at the bottom holds the
 * words to what was measured, so a later rewording that would not fit has to be
 * measured again rather than slipping in.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { gradeCard } from "../lib/spaced-repetition";
import { localDateKey } from "../lib/dates";
import { LOCALES, type Locale } from "../lib/i18n/config";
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

// ── The premise: the first button is the lapse ─────────────────────────────

test("the first rating button resets the card, so its label has to mean 'I didn't know it'", () => {
  const now = new Date(2026, 9, 1, 12);
  const tomorrow = localDateKey(new Date(2026, 9, 2, 12));
  // A card five rungs up, pressed on the first button, starts again tomorrow.
  assert.deepEqual(gradeCard("hard", 5, now), { reviewCount: 0, nextReview: tomorrow });
  // The middle button keeps climbing — it is a success, not a half-failure.
  assert.equal(gradeCard("medium", 5, now).reviewCount, 6);
  assert.equal(gradeCard("easy", 5, now).reviewCount, 6);
});

// ── The words ──────────────────────────────────────────────────────────────

/**
 * What each language called the three buttons before: difficulty words. None
 * of them may come back, on any of the screens that show a rating.
 */
const DIFFICULTY_WORDS: Record<Locale, { hard: string[]; medium: string[] }> = {
  en: { hard: ["Hard"], medium: ["Medium"] },
  es: { hard: ["Difícil"], medium: ["Media"] },
  fr: { hard: ["Difficile"], medium: ["Moyenne"] },
  pt: { hard: ["Difícil"], medium: ["Médio"] },
  de: { hard: ["Schwer"], medium: ["Mittel"] },
  hi: { hard: ["कठिन"], medium: ["मध्यम"] },
  zh: { hard: ["困难"], medium: ["中等"] },
  ja: { hard: ["難しい"], medium: ["普通"] },
  ko: { hard: ["어려움"], medium: ["보통"] },
  si: { hard: ["අමාරුයි", "අමාරු"], medium: ["මධ්‍යම"] },
};

test("English says Forgot / Got it / Easy", () => {
  assert.deepEqual([en.pack.hard, en.pack.medium, en.pack.easy], ["Forgot", "Got it", "Easy"]);
});

test("no language labels the reset button, or the one after it, as a difficulty", () => {
  for (const locale of LOCALES) {
    const d = DICTS[locale];
    const old = DIFFICULTY_WORDS[locale];
    for (const [where, word] of [["pack.hard", d.pack.hard], ["review.hard", d.review.hard], ["weakSpots.hard", d.weakSpots.hard]]) {
      assert.ok(!old.hard.includes(word), `${locale} ${where} still says "${word}" — a difficulty, not "I forgot"`);
    }
    for (const [where, word] of [["pack.medium", d.pack.medium], ["review.medium", d.review.medium]]) {
      assert.ok(!old.medium.includes(word), `${locale} ${where} still says "${word}" — a difficulty, not "I got it"`);
    }
  }
});

test("a button says the same word on every screen that shows it", () => {
  for (const locale of LOCALES) {
    const d = DICTS[locale];
    assert.equal(d.review.hard, d.pack.hard, `${locale}: the daily review's first button differs from the pack's`);
    assert.equal(d.review.medium, d.pack.medium, `${locale}: the daily review's middle button differs from the pack's`);
    assert.equal(d.review.easy, d.pack.easy, `${locale}: the daily review's last button differs from the pack's`);
    // The journal names the button that put a card there, in red, in its
    // empty state and its subtitle — it has to be the button's own word.
    assert.equal(d.weakSpots.hard, d.pack.hard, `${locale}: the Mistake Journal names a button that isn't on the card`);
    for (const [plural, sentence] of Object.entries(d.weakSpots.journalSub)) {
      assert.ok(sentence.includes(d.pack.hard), `${locale} journalSub.${plural} never names ${d.pack.hard}`);
    }
    // And the three are three different words.
    assert.equal(new Set([d.pack.hard, d.pack.medium, d.pack.easy]).size, 3, `${locale}: two buttons share a label`);
  }
});

test("the pack's stats line counts in the buttons' words, not the old difficulty ones", () => {
  // English is where the tally's words can be checked against the buttons by
  // spelling; the other nine were rewritten alongside it (see the dictionaries).
  // The words, not the placeholders: `{medium}` is the count's name.
  const words = (s: string) => s.replace(/\{[a-z]+\}/gi, "").toLowerCase();
  assert.doesNotMatch(words(en.pack.statsLine), /medium/);
  assert.doesNotMatch(words(en.pack.hardStat), /hard/);
  assert.match(words(en.pack.hardStat), /forgot/);
  for (const locale of LOCALES) {
    const d = DICTS[locale];
    const stale = [...DIFFICULTY_WORDS[locale].hard, ...DIFFICULTY_WORDS[locale].medium].map((w) => w.toLowerCase());
    for (const w of stale) {
      assert.ok(!words(d.pack.hardStat).includes(w), `${locale} pack.hardStat "${d.pack.hardStat}" still says ${w}`);
      assert.ok(!words(d.pack.statsLine).includes(w), `${locale} pack.statsLine "${d.pack.statsLine}" still says ${w}`);
    }
  }
});

// ── The fit ────────────────────────────────────────────────────────────────

const graphemes = (s: string) => [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(s)].length;
// Chinese, Japanese and Korean break a line between any two characters, so a
// label in them wraps as soon as it is one character wider than its button.
const BREAKS_ANYWHERE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

test("each row's labels are no longer than the words that were measured to fit a 320px screen", () => {
  // Measured (w34) at 320 px on the pack grid, the study overlay and the daily
  // review — the study overlay is the tightest of the three:
  //   - de "Vergessen / Gewusst / Leicht" (22 graphemes) pushed the study row
  //     9 px past the right edge; "Vergessen / Gut / Leicht" (18) fits, and
  //     pt "Esqueci / Acertei / Fácil" (19) is the longest row measured to fit.
  //     Graphemes stand in for pixels here, and letters differ in width (the
  //     old fr row was 22 narrow ones and fit), so the cap is what was measured,
  //     not the most that could fit.
  //   - ja "覚えてた" (4 characters) broke onto two lines in the study overlay
  //     and the daily review; three characters (忘れた, 覚えた, 까먹음) fit.
  //   - A space is a place to wrap: the longest two-word label measured on one
  //     line is en "Got it" (6).
  for (const locale of LOCALES) {
    const d = DICTS[locale];
    const labels = [d.pack.hard, d.pack.medium, d.pack.easy];
    for (const label of labels) {
      const cap = BREAKS_ANYWHERE.test(label) ? 3 : /\s/.test(label) ? 6 : 9;
      assert.ok(graphemes(label) <= cap, `${locale} "${label}" is ${graphemes(label)} graphemes (cap ${cap}); measure it at 320px before raising the cap`);
    }
    const row = labels.reduce((n, l) => n + graphemes(l), 0);
    assert.ok(row <= 19, `${locale} "${labels.join(" / ")}" is ${row} graphemes in one row (cap 19); measure it at 320px before raising the cap`);
  }
});
