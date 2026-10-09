/**
 * The sentence under "N cards ready for review" on the signed-in home.
 *
 * It said "Clear them to keep your {streak}-day streak alive" to everyone with
 * a streak and cards due, and two of those students were being told something
 * untrue. One had already studied today: the quiz results had just said the
 * day was locked in, the rail on the same screen counted it, and the hero
 * still put the streak at risk. The other had missed yesterday and been
 * carried by the grace day, and read the words written for a student who
 * never missed, so the one thing the grace exists to do went unsaid.
 *
 * The screen has no runtime harness in the suite. The choice was pinned
 * against its source until w49 lifted it into lib/home-hero-sub.ts; it is
 * asked there now, and the words are held in all ten languages.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { homeHeroSub, type HomeHeroSubInput } from "../lib/home-hero-sub";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const HOME = withoutComments(src("app/signed-in-home.tsx"));

// Since w49 the choice is lib/home-hero-sub.ts and the screen draws its
// answer, so these four ask the function what the regexes used to read off
// the ternary. tests/home-hero-sub.test.ts holds the whole table, and that
// the screen hands the function the values named here.
const DUE: HomeHeroSubInput = {
  dueCount: 14,
  streak: 5,
  studiedToday: false,
  heldYesterday: false,
  atRiskStreak: null,
  packsCount: 2,
  hasLapsedPack: false,
  studiedDays: 5,
};

test("a day already on record is told the streak is safe before anything asks them to keep it", () => {
  assert.match(HOME, /\{t\(heroSub\.key, heroSub\.vars\)\}/, "the hero's sub-line is not the function's answer");
  assert.match(HOME, /const heroSub = homeHeroSub\(\{[^}]*\bstudiedToday,[^}]*\bheldYesterday,/, "the day is not handed to the choice");
  // 14 cards at six a minute is three minutes: the same sum the line always quoted.
  assert.deepEqual(homeHeroSub({ ...DUE, studiedToday: true }), { key: "home.dueStreakSafeSub", vars: { streak: 5, mins: 3 } });
  assert.deepEqual(homeHeroSub(DUE), { key: "home.dueStreakSub", vars: { streak: 5, mins: 3 } });
  // The safe sentence hangs on a real streak, inside the due-cards branch.
  for (const streak of [null, 0]) {
    assert.notEqual(homeHeroSub({ ...DUE, streak, studiedToday: true }).key, "home.dueStreakSafeSub");
  }
  assert.notEqual(homeHeroSub({ ...DUE, dueCount: 0, studiedToday: true }).key, "home.dueStreakSafeSub");
});

test("a missed day the grace carried is named, and only when today has no session", () => {
  // Safe, then held, then the ordinary sentence: the order is the meaning.
  assert.deepEqual(homeHeroSub({ ...DUE, heldYesterday: true }), { key: "home.dueStreakHeldSub", vars: { streak: 5 } });
  assert.equal(homeHeroSub({ ...DUE, heldYesterday: true, studiedToday: true }).key, "home.dueStreakSafeSub");
  assert.equal(homeHeroSub(DUE).key, "home.dueStreakSub");
  // A read that failed is not a missed day, and a studied today is not held.
  assert.match(
    HOME,
    /const heldYesterday =\s*!studiedToday && studiedDates !== null && graceHeldYesterday\(\[\.\.\.studiedDates\]\);/,
    "heldYesterday no longer stands down for a studied day or an unread calendar",
  );
});

test("with nothing due, the at-risk screen says the streak was held too", () => {
  const atRisk = { ...DUE, dueCount: 0, atRiskStreak: 5 };
  assert.deepEqual(homeHeroSub({ ...atRisk, heldYesterday: true }), { key: "home.keepStreakHeldSub" });
  assert.deepEqual(homeHeroSub(atRisk), { key: "home.keepStreakSub" });
});

test("no streak and an unread streak keep the sentences they had", () => {
  // No study day on record: the account the no-streak sentence was written for.
  for (const streak of [null, 0]) {
    for (const [studiedToday, heldYesterday] of [[false, false], [true, false], [false, true], [true, true]]) {
      assert.deepEqual(
        homeHeroSub({ ...DUE, streak, studiedToday, heldYesterday, studiedDays: 0 }),
        { key: "home.dueNoStreakSub" },
        "the day is consulted outside the streak branch",
      );
    }
  }
  // And an unread streak is never a streak that ended, whatever the days say.
  assert.deepEqual(homeHeroSub({ ...DUE, streak: null }), { key: "home.dueNoStreakSub" });
});

test("the three sentences exist in every language, carry the number, and are not the old one", async () => {
  await Promise.all(LOCALES.map((l) => loadDictionary(l)));
  const vars = { streak: 5, mins: 3 };
  for (const locale of LOCALES) {
    const old = translate(locale, "home.dueStreakSub", vars);
    const safe = translate(locale, "home.dueStreakSafeSub", vars);
    const held = translate(locale, "home.dueStreakHeldSub", { streak: 5 });
    const keepHeld = translate(locale, "home.keepStreakHeldSub");
    const en = {
      safe: translate("en", "home.dueStreakSafeSub", vars),
      held: translate("en", "home.dueStreakHeldSub", { streak: 5 }),
      keepHeld: translate("en", "home.keepStreakHeldSub"),
    };
    for (const [name, text] of [["safe", safe], ["held", held], ["keepHeld", keepHeld]] as const) {
      assert.ok(!text.startsWith("home."), `${locale}: ${name} did not resolve`);
      assert.doesNotMatch(text, /[{}]/, `${locale}: ${name} leaves a placeholder unfilled`);
      assert.doesNotMatch(text, /—/, `${locale}: ${name} has an em dash`);
      if (locale !== "en") assert.notEqual(text, en[name], `${locale}: ${name} is still English`);
    }
    assert.match(safe, /5/, `${locale}: the safe line lost the streak`);
    assert.match(safe, /3/, `${locale}: the safe line lost the minutes`);
    assert.match(held, /5/, `${locale}: the held line lost the streak`);
    assert.notEqual(safe, old);
    assert.notEqual(held, old);
    assert.notEqual(held, safe);
  }
});

test("in English the safe line threatens nothing and the held line says what happened", () => {
  const safe = translate("en", "home.dueStreakSafeSub", { streak: 2, mins: 3 });
  assert.equal(safe, "Today already counts, so your 2-day streak is safe. These take about 3 minutes.");
  assert.doesNotMatch(safe, /keep|alive|lose/i);
  const held = translate("en", "home.dueStreakHeldSub", { streak: 5 });
  assert.equal(held, "You missed yesterday and we held your 5-day streak. Clear these today to keep it.");
});
