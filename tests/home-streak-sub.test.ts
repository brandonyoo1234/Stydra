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
 * The screen has no runtime harness in the suite, so the choice is pinned
 * against its source, the way tests/nothing-due-is-not-a-dead-end.test.ts pins
 * the sentence beside it, and the words are held in all ten languages.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const HOME = withoutComments(src("app/signed-in-home.tsx"));

/** The hero's sub-line, from its opening tag to its close. */
function subLine(): string {
  const open = HOME.indexOf('<p className="mt-3 max-w-[var(--measure)] text-sm sm:text-base leading-relaxed"');
  assert.ok(open > 0, "the hero's sub-line moved or changed its classes; this guard is reading nothing");
  const close = HOME.indexOf("</p>", open);
  return HOME.slice(open, close);
}

const MINS = String.raw`\{ streak, mins: Math\.max\(2, Math\.ceil\(dueCount \/ 6\)\) \}`;

test("a day already on record is told the streak is safe before anything asks them to keep it", () => {
  const sub = subLine();
  const safe = sub.indexOf('"home.dueStreakSafeSub"');
  const keep = sub.indexOf('"home.dueStreakSub"');
  assert.ok(safe > 0, "the home never says the streak is safe");
  assert.ok(keep > safe, "the at-risk sentence is chosen before the day is consulted");
  assert.match(
    sub,
    new RegExp(
      String.raw`dueCount > 0\s*\?\s*streak !== null && streak > 0\s*\?\s*studiedToday\s*\?\s*t\("home\.dueStreakSafeSub", ${MINS}\)`,
    ),
    "the safe sentence does not hang on studiedToday, inside the due-cards branch, under a real streak",
  );
});

test("a missed day the grace carried is named, and only when today has no session", () => {
  const sub = subLine();
  assert.match(
    sub,
    new RegExp(
      String.raw`studiedToday\s*\?\s*t\("home\.dueStreakSafeSub"[^)]*\)\)? \}\)\s*:\s*heldYesterday\s*\?\s*t\("home\.dueStreakHeldSub", \{ streak \}\)\s*:\s*t\("home\.dueStreakSub", ${MINS}\)`,
    ),
    "safe, then held, then the ordinary sentence: the order is the meaning",
  );
  // A read that failed is not a missed day, and a studied today is not held.
  assert.match(
    HOME,
    /const heldYesterday =\s*!studiedToday && studiedDates !== null && graceHeldYesterday\(\[\.\.\.studiedDates\]\);/,
    "heldYesterday no longer stands down for a studied day or an unread calendar",
  );
});

test("with nothing due, the at-risk screen says the streak was held too", () => {
  assert.match(
    subLine(),
    /atRiskStreak !== null\s*\?\s*heldYesterday\s*\?\s*t\("home\.keepStreakHeldSub"\)\s*:\s*t\("home\.keepStreakSub"\)/,
  );
});

test("no streak and an unread streak keep the sentences they had", () => {
  const sub = subLine();
  assert.match(sub, /:\s*t\("home\.dueNoStreakSub"\)\s*:\s*atRiskStreak !== null/);
  assert.equal(sub.split("studiedToday").length - 1, 1, "the day is consulted once, in the streak branch");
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
