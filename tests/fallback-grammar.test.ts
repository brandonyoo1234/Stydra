/**
 * A sentence is conjugated by the grammar of the language it is written in.
 *
 * `translate` answers two different questions with one argument, and only one
 * of them is about the reader. Which words to print is the reader's question,
 * and so is how to write the number inside them — a German reader gets 10.000.
 * Which grammatical form of those words to print is not: that is a fact about
 * the sentence, and the sentence is in whatever language the dictionary that
 * produced it was written in.
 *
 * Only English is bundled eagerly (lib/i18n/index.ts), so on the first paint of
 * every page, in all nine other locales, the words are English — and stay
 * English for good when a deploy leaves a stale chunk URL 404ing. Choosing the
 * form for those English words with the reader's plural rules is a category
 * error with a visible result, because six of the ten locales disagree with
 * English about which form a number takes:
 *
 *   - zh, ja and ko have one form, `other`, and select it at 1. English's
 *     `other` is the plural, so a count of one rendered "1 cards ready for
 *     review".
 *   - fr, pt, hi and si select `one` at 0. English's `one` is the singular, so
 *     a count of zero rendered "0 card".
 *
 * Those are the two exact sentences lib/i18n/format.ts says the plural
 * machinery was built to end.
 *
 * The rule this file encodes, in both directions:
 *
 *   1. When the words come from English, the form is English's.
 *   2. When the words come from the reader's own dictionary, the form is the
 *      reader's.
 *   3. Either way the numbers inside the sentence are written the reader's way.
 *
 * Checked over a seeded corpus of counts against every one of the 40 counted
 * keys in en.ts and all ten locales, with guards asserting the corpus actually
 * contains the counts at which the rules disagree — a corpus of 2s and 7s
 * cannot tell the two rules apart and would pass either way.
 */
import assert from "node:assert/strict";
import test from "node:test";

import en from "../lib/i18n/dictionaries/en";
import {
  DEFAULT_LOCALE,
  LOCALES,
  formatNumber,
  getDictionary,
  isDictionaryLoaded,
  loadDictionary,
  pluralCategory,
  translate,
  type Locale,
} from "../lib/i18n";

// ---------------------------------------------------------------- the corpus

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

type Forms = Record<string, string>;

/** Every `{ one, other }` node in en.ts, by dot path. */
function countedKeys(node: unknown, path = ""): [string, Forms][] {
  if (!node || typeof node !== "object") return [];
  const obj = node as Record<string, unknown>;
  if (typeof obj.other === "string") return [[path, obj as Forms]];
  return Object.entries(obj).flatMap(([k, v]) => countedKeys(v, path ? `${path}.${k}` : k));
}

const KEYS = countedKeys(en);

/**
 * Counts weighted towards the small end. 0, 1 and 2 are where every
 * disagreement between the ten locales' rules lives; the long tail is there so
 * the rule is checked somewhere other than the three numbers it turns on.
 */
const COUNTS: readonly number[] = (() => {
  const r = rng(20260818);
  const out: number[] = [];
  for (let i = 0; i < 200; i++) {
    const roll = r();
    if (roll < 0.5) out.push(Math.floor(r() * 3));
    else if (roll < 0.85) out.push(Math.floor(r() * 60));
    else out.push(Math.floor(r() * 2_000_000));
  }
  return out;
})();

// ------------------------------------------------------------- the matcher

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Does `rendered` look like `template` with its holes filled?
 *
 * The holes are matched rather than filled, so this test does not carry its own
 * copy of `interpolate` — a copy would agree with a broken original.
 */
function fromTemplate(template: string, rendered: string): boolean {
  const pattern = template.split(/\{\w+\}/u).map(escapeRe).join("[\\s\\S]*");
  return new RegExp(`^${pattern}$`, "u").test(rendered);
}

/** Which of a key's forms the rendered sentence could have come from. */
function formsMatching(forms: Forms, rendered: string): string[] {
  return Object.keys(forms).filter((name) => fromTemplate(forms[name], rendered));
}

/** The form `locale`'s rules pick out of `forms`, mirroring `pickForm`. */
function expectedForm(forms: Forms, locale: Locale, count: number): string {
  const category = pluralCategory(locale, count);
  return category in forms ? category : "other";
}

/**
 * Assert a rendering came from exactly the form named — and, where the other
 * forms are written differently, that it could not have come from those.
 */
function assertForm(forms: Forms, expected: string, rendered: string, where: string): void {
  const matched = formsMatching(forms, rendered);
  const indistinguishable = Object.keys(forms).filter((n) => forms[n] === forms[expected]);
  assert.deepEqual(
    matched.sort(),
    indistinguishable.sort(),
    `${where}: rendered ${JSON.stringify(rendered)}; expected the ${expected} form ` +
      `${JSON.stringify(forms[expected])}, matched [${matched.join(", ")}]`,
  );
}

// ------------------------------------- part one: the words are still English

test("the corpus reaches every counted key in every locale", () => {
  // 42 until 2026-08-24, when the trial purge removed the proTrial and
  // maxTrial badges (see tests/trial-length.test.ts). 40 until 2026-09-04,
  // when the funnel round added four more counted sentences to the paid path:
  // auth.claimSubtitle, upload.proWouldMake, growth.try.saveHeading and
  // growth.try.footnote. 44 until share.gateMeta went with the sign-in wall
  // shared packs no longer show. 43 until two sentences landed in the same
  // round: the reverse trial gave the upload banner a second one for the pack
  // built at Pro's size, upload.firstPackWasPro, whose count is
  // PLAN_CARDS.free; and the session summary got pack.nextReviewCards, the
  // number of cards the deck brings back on the day it is next due. 45 until
  // the return round gave a half-finished pack a way back into itself:
  // pack.notStudiedYet is the resume button's label, and its count is the
  // cards this account has never rated — which is never 0 while the button is
  // on screen, but reads at 1 and at 2 like any other. Then 2026-09-18, when
  // the invite screen stopped promising four perks and started showing the
  // first cards of the pack instead: invite.previewCount heads the sample and
  // invite.previewMore counts what is under it. Both are drawn only above
  // zero, so their zero forms are unreachable by construction and the corpus
  // checks them anyway. And one came back off: upload.firstPackWasPro was
  // deleted rather than moved. It named a lifetime event — the one pack a new
  // free account gets at Pro's size — but the only counter its screen holds is
  // the calendar-month meter, so the sentence could not be shown on the pack
  // after it without claiming "that was your first pack" to anyone making
  // their second pack of any later month. A sentence that cannot be aimed is a
  // sentence that ships wrong. Then 2026-09-23: share.linkOpens, the only
  // sentence a shared link has ever said back to the person who sent it —
  // how many times it was opened by somebody who is not them. Drawn from one
  // upwards, so like the two invite sentences its zero form is unreachable on
  // screen and is checked here anyway; it reads "0 times" in English and, in
  // French, "0 fois" off the one form, which is the right French for it.
  // Then six at once, the same day: the reminder subject lines. They are the
  // only counted sentences that leave the site — lib/push-send.ts reuses the
  // subject as the notification title, so one of them lands on a lock screen
  // above a body that has always said "1 card due today" — and every one of
  // them was hard-plural until now. Their zero forms are unreachable by the
  // send gate, which is "something is due"; the corpus reads them at zero
  // anyway. The exam pair beside them stays uncounted on purpose: two numbers
  // in one sentence have no single form to agree with. Then 2026-09-25:
  // pack.tutorFreeReplies, the allowance pill that replaced the padlock on
  // /pack's tutor button. Its count is PLAN_CHAT_QUOTA.free and it is drawn
  // only while that is above zero, so its zero form is unreachable on screen
  // and read here anyway. Then 2026-09-26: upload.keepCards, the button that
  // keeps what arrived when /upload's stream stops partway. It is drawn only
  // once a card has arrived (with none, the button is upload.keepPartial,
  // which has no count), so its zero form is unreachable too. English's `one`
  // is "Keep this card", so a stop after the first card doesn't offer to keep
  // "these 1 cards"; zh, ja and ko read "1" off their one form, which is right
  // for them. Then 2026-10-01: upload.useFirstChars, the button under an
  // over-long box that trims it to what a pack takes. Its count is
  // MAX_NOTES_CHARS, so only its `other` form is ever drawn; the zero and one
  // forms are read here anyway, and zh, ja and ko have only `other`.
  // The same day: home.nextReviewOn and home.calendarReviewTitle,
  // the all-clear home's "Next review: {day} · {count} cards" and the title of
  // the calendar event beside it. Their count is the cards scheduled on the
  // soonest future day, so at least one while drawn; zero is read here anyway.
  // Then 2026-10-02: review.keepGoing, the button on the daily review's summary
  // that deals the new cards a session of twenty held back. It is drawn only
  // while that count is above zero, so its zero form is unreachable on screen
  // and read here anyway; zh, ja and ko have only `other`.
  // The same day: pack.studyToday and pack.todayLabel, the pack's bright
  // "Study today's {count} cards" and the heading over that deck. Both are
  // drawn only over a today deck with a card in it, so zero is unreachable on
  // screen and read here anyway; zh, ja and ko have only `other`.
  // Then 2026-10-03: quiz.studyMissed and pack.missedLabel, the quiz results'
  // "Study the {count} cards you missed" and the heading over the cards it
  // deals on the pack page. Both are drawn only with a miss to study, so zero
  // is unreachable on screen and read here anyway; zh, ja and ko have only
  // `other`. English's `one` says "card", not "the 1 you missed".
  // Then 2026-10-06: review.streakDays, the review finish's "🔥 {count} day
  // streak. Today is locked in." It is drawn only for a streak of one or more
  // (`finishStreak` in lib/study-fx.ts keeps the uncounted sentence for zero),
  // so zero is unreachable on screen and read here anyway; zh, ja and ko have
  // only `other`.
  // Then 2026-10-07: pack.missedFixedSub, the line under the finished pass
  // over a quiz's misses: "You went back over the {count} cards the quiz
  // caught." It is drawn only after a deal of one card or more, so zero is
  // unreachable on screen and read here anyway; zh, ja and ko have only
  // `other`.
  // Then 2026-10-08: review.streakMilestone, the review finish's "{count}
  // days in a row. That is a real streak." It is drawn only on a day in
  // `STREAK_MILESTONES` (lib/daily.ts), the smallest of which is 3, so zero
  // and one are unreachable on screen and read here anyway; zh, ja and ko
  // have only `other`.
  // Then 2026-10-09: review.emptyNextOn, the caught-up Daily Review's "Next
  // review: {day} · {count} cards". It is drawn only over a day that holds
  // at least one card (lib/review-empty.ts), so zero is unreachable on
  // screen and read here anyway; zh, ja and ko have only `other`.
  // Then 2026-10-10: home.backDueSub, the home's line for a student back
  // after a streak ended: "Good to see you back. {count} cards are waiting."
  // It is drawn only with at least one card due (lib/home-hero-sub.ts), so
  // zero is unreachable on screen and read here anyway; zh, ja and ko have
  // only `other`.
  // Then 2026-10-10 (w52): email.freshLine and email.pushDueBody, the line
  // under the reminder mail's count and under the due push's title: "Review
  // it now while it’s still fresh" and "A minute now and it’s locked in" at
  // one card. Both go out only with at least one card due (the cron's due
  // branch), so zero is unreachable in a mail or a push and read here
  // anyway; zh, ja and ko have only `other`, and neither sentence prints the
  // count.
  // Then 2026-10-21 (w67): whiteboard.moreSteps, the locked board's "{count}
  // more steps on the whiteboard" under its first step. It is drawn only
  // with at least one step held back (components/TutorBoard.tsx), so zero is
  // unreachable on screen and read here anyway; zh, ja and ko have only
  // `other`.
  // The corpus finds them on its own — `countedKeys` walks en.ts — so this
  // number is not what covers them; it is the tripwire
  // that says a plural node appeared, so that someone reads the two rules
  // above and checks the new sentence reads correctly at 0, 1 and 2.
  assert.equal(KEYS.length, 72,`en.ts has ${KEYS.length} counted keys`);
  assert.equal(LOCALES.length, 10);
  assert.ok(COUNTS.length >= 200);
  const zero = COUNTS.filter((n) => n === 0).length;
  const one = COUNTS.filter((n) => n === 1).length;
  assert.ok(zero >= 20, `only ${zero} zero counts — nothing would exercise fr/pt/hi/si`);
  assert.ok(one >= 20, `only ${one} counts of one — nothing would exercise zh/ja/ko`);
});

test("the corpus contains counts where the reader's rule and English's disagree", () => {
  // The disagreement that matters is not "a different LDML category" but "a
  // different English sentence": Spanish selects `many` at a million, English
  // has no `many` form, and `pickForm` falls to `other` either way. So this
  // counts the pairs where the two rules would print different English.
  const disagreements = (locale: Locale) => {
    let n = 0;
    for (const [, f] of KEYS) {
      for (const count of COUNTS) {
        if (f[expectedForm(f, locale, count)] !== f[expectedForm(f, DEFAULT_LOCALE, count)]) n++;
      }
    }
    return n;
  };
  for (const locale of ["fr", "pt", "hi", "si", "zh", "ja", "ko"] as Locale[]) {
    assert.ok(disagreements(locale) >= 800, `${locale}: only ${disagreements(locale)} disagreements`);
  }
  // es and de agree with English at every count, which is why reading the old
  // code in either of them showed nothing wrong.
  for (const locale of ["es", "de"] as Locale[]) {
    assert.equal(disagreements(locale), 0, `${locale} was expected to agree with English everywhere`);
  }
});

test("an English sentence is conjugated by English, whoever is reading it", () => {
  for (const locale of LOCALES) {
    if (locale === DEFAULT_LOCALE) continue;
    assert.ok(!isDictionaryLoaded(locale), `${locale} loaded before the fallback was tested`);
  }
  for (const locale of LOCALES) {
    for (const [key, forms] of KEYS) {
      for (const count of COUNTS) {
        const rendered = translate(locale, key, { count });
        assertForm(forms, expectedForm(forms, DEFAULT_LOCALE, count), rendered, `${locale} ${key} ${count}`);
      }
    }
  }
});

test("the two sentences the plural machinery was built to end stay ended", () => {
  assert.ok(!isDictionaryLoaded("ja"));
  for (const locale of ["zh", "ja", "ko"] as Locale[]) {
    assert.equal(translate(locale, "home.dueHeading", { count: 1 }), "1 card ready for review");
    assert.equal(translate(locale, "dashboard.dayUnit", { count: 1 }), "day");
  }
  for (const locale of ["fr", "pt", "hi", "si"] as Locale[]) {
    assert.equal(translate(locale, "dashboard.dayUnit", { count: 0 }), "days");
    assert.equal(translate(locale, "home.cardsLabel", { count: 0 }), "0 cards");
  }
});

test("the number in a fallen-back sentence is still written the reader's way", () => {
  assert.ok(!isDictionaryLoaded("de"));
  // The grammar came from English; the digits did not.
  for (const locale of LOCALES) {
    for (const count of [1234, 10000, 1_000_000]) {
      const rendered = translate(locale, "upload.charCount", { count });
      assert.ok(
        rendered.includes(formatNumber(locale, count)),
        `${locale} ${count}: ${JSON.stringify(rendered)} does not contain ${JSON.stringify(formatNumber(locale, count))}`,
      );
      assertForm(en.upload.charCount as Forms, expectedForm(en.upload.charCount as Forms, DEFAULT_LOCALE, count), rendered, `${locale} charCount ${count}`);
    }
  }
  // Four locales write these numbers differently from English, so the check
  // above is not the same check ten times.
  const distinct = new Set(LOCALES.map((l) => formatNumber(l, 1_000_000)));
  assert.ok(distinct.size >= 3, `only ${distinct.size} distinct renderings of a million`);
});

// ------------------------------ part two: the words are the reader's dictionary

test("a reader's own sentence is conjugated by the reader's rules", async () => {
  for (const locale of LOCALES) await loadDictionary(locale);
  for (const locale of LOCALES) {
    assert.ok(isDictionaryLoaded(locale), `${locale} did not load`);
  }
  for (const locale of LOCALES) {
    const dict = getDictionary(locale) as unknown;
    for (const [key] of KEYS) {
      const forms = key.split(".").reduce<unknown>(
        (acc, k) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[k] : undefined),
        dict,
      ) as Forms;
      assert.ok(forms && typeof forms.other === "string", `${locale} is missing ${key}`);
      for (const count of COUNTS) {
        const rendered = translate(locale, key, { count });
        assertForm(forms, expectedForm(forms, locale, count), rendered, `${locale} ${key} ${count} (loaded)`);
      }
    }
  }
});

test("loading a dictionary actually changed what was on screen", () => {
  // Guard on the guard: if the nine dictionaries were secretly English, the
  // test above would pass while proving nothing about which rule was used.
  let changed = 0;
  for (const locale of LOCALES) {
    if (locale === DEFAULT_LOCALE) continue;
    for (const [key, enForms] of KEYS) {
      for (const count of [0, 1, 2]) {
        const rendered = translate(locale, key, { count });
        if (!fromTemplate(enForms[expectedForm(enForms, DEFAULT_LOCALE, count)], rendered)) changed++;
      }
    }
  }
  assert.ok(changed >= 800, `only ${changed} renderings differ from the English fallback`);
});

test("a loaded reader keeps their own rule at the counts English disagrees about", () => {
  assert.ok(isDictionaryLoaded("ja") && isDictionaryLoaded("fr"));
  const formsFor = (locale: Locale, key: string) =>
    key.split(".").reduce<unknown>(
      (acc, k) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[k] : undefined),
      getDictionary(locale) as unknown,
    ) as Forms;
  // zh/ja/ko have one form and take it at 1; fr/pt/hi/si take `one` at 0. Now
  // that the words are theirs, those rules are the right ones.
  for (const locale of ["zh", "ja", "ko"] as Locale[]) {
    const forms = formsFor(locale, "home.dueHeading");
    assertForm(forms, "other", translate(locale, "home.dueHeading", { count: 1 }), `${locale} loaded dueHeading 1`);
  }
  for (const locale of ["fr", "pt", "hi", "si"] as Locale[]) {
    const forms = formsFor(locale, "home.dueHeading");
    assertForm(forms, "one", translate(locale, "home.dueHeading", { count: 0 }), `${locale} loaded dueHeading 0`);
  }
});
