/**
 * "Your streak is locked in for today", from a counter that has never seen the
 * database.
 *
 * The dashboard's goal line is drawn from `dailyGoal(reviewedToday, …)`,
 * and `reviewedToday` is localStorage — lib/daily.ts says so in its first line
 * and gives the reason: nothing in the schema counts cards rated today, and
 * adding a column means a migration the owner runs by hand. That is fine for a
 * ring. It is not fine for the sentence underneath it, which is a claim about a
 * `study_sessions` row, made by something that cannot see one.
 *
 * `logStudySession` can fail — a dropped read, a refused insert — and it fails
 * exactly where it hurts: on the evening a student cleared their whole queue.
 * The ring fills, the tick appears, the app says the streak is locked in, and
 * tomorrow the walk breaks at yesterday and the run is gone. The screen was as
 * confident on that run as on any other, because the two facts had never met.
 *
 * They are both already on this screen. `studiedDates` is the `study_sessions`
 * read the calendar and the streak are drawn from, keyed by `localDateKey` at
 * both ends — so today either is in it, isn't, or nobody could read it, and
 * those are three different sentences rather than one.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { LOCALES } from "../lib/i18n/config";
import { dailyGoal } from "../lib/daily";

const DASH = withoutComments(src("app/dashboard/page.tsx"));

test("the claim is answered from the rows, not from the ring", () => {
  // Not `studiedDates?.has(...) ?? false`, which is the whole defect in a
  // shorter spelling: a read nobody could make would come back as "no".
  assert.match(
    DASH,
    /const todayOnRecord = studiedDates === null \? null : studiedDates\.has\(localDateKey\(\)\);/,
    "the dashboard has stopped asking whether today is actually on record",
  );
});

test("the full claim is printed only where it's known to be true", () => {
  const uses = [...DASH.matchAll(/t\("dashboard\.goalMet"\)/g)];
  assert.equal(uses.length, 1, `the locked-in claim is printed from ${uses.length} places`);
  const line = DASH.slice(DASH.indexOf("{goalMet\n"), DASH.indexOf('t("dashboard.dueLine"'));
  assert.ok(line.length > 60, "the goal line moved or changed shape");
  assert.match(
    line,
    /todayOnRecord === true\s*\n\s*\? t\("dashboard\.goalMet"\)\s*\n\s*: todayOnRecord === false\s*\n\s*\? t\("dashboard\.goalMetNotRecorded"\)\s*\n\s*: t\("dashboard\.goalMetOnly"\)/,
    "the three answers stopped being three sentences",
  );
});

test("the tick belongs to the claim and goes with it", () => {
  // ✓ is the sentence in punctuation. Over "today isn't on record yet" it is
  // the screen contradicting itself in the same line. Two spellings of the
  // same mark: the hidden glyph, or the drawn <Icon name="check"> — which is
  // aria-hidden unless it is handed a `label`, so it must not be handed one.
  const m =
    /\{goalMet && todayOnRecord !== false && (?:<span aria-hidden>✓ <\/span>|<Icon name="check"([^\n>]*)\/>)\}/.exec(DASH);
  assert.ok(m, "the tick no longer sits under the same guard as the claim");
  if (m[1] !== undefined) {
    assert.doesNotMatch(m[1], /\blabel=/, "a labelled tick speaks the claim twice");
  }
});

test("a warning looks like one", () => {
  const style = DASH.slice(DASH.indexOf("color: goalMet"), DASH.indexOf("{goalMet &&"));
  assert.match(style, /todayOnRecord === false \? "#F59E0B" : S\.primary/,
    "the unrecorded day is painted in the colour that means success");
});

test("nothing else in the app reads the counter as proof of a day", () => {
  // `getReviewedToday` is browser-local by design and every screen that shows
  // it says "today", not "recorded". The moment one of them says "streak", it
  // is making this same claim from this same nothing.
  for (const [path, body] of sources()) {
    if (path.endsWith("lib/daily.ts")) continue;
    const text = withoutComments(body);
    if (!/getReviewedToday|reviewedToday/.test(text)) continue;
    assert.ok(
      path.endsWith("app/dashboard/page.tsx") || !/dashboard\.goalMet"/.test(text),
      `${path} prints the locked-in claim off the local counter`,
    );
  }
});

test("the ring itself is unchanged — it was never the thing that lied", () => {
  // The goal is met when the queue is clear and something was done, which is
  // true of the browser's own afternoon whatever the server heard about it.
  assert.equal(dailyGoal(12, 0).met, true);
  assert.equal(dailyGoal(0, 0).met, false, "an untouched day is not a met goal");
  assert.equal(dailyGoal(12, 3).met, false, "cards still due is not a cleared queue");
});

test("every language celebrates first and claims second, in that order", () => {
  // The structural rule that keeps the three sentences one sentence apart: the
  // short one is the celebration, and both longer ones open with it. A locale
  // that translated `goalMetOnly` freshly would drift into a different
  // celebration, and the screen would appear to change its mind about what the
  // student had just done rather than about what we know of it.
  for (const loc of LOCALES) {
    const dict = src(`lib/i18n/dictionaries/${loc}.ts`);
    const read = (key: string) => {
      const m = new RegExp(`\\n {4}${key}: "([^"]+)",`).exec(dict);
      assert.ok(m, `${loc} has no dashboard.${key}`);
      return m[1];
    };
    const met = read("goalMet");
    const only = read("goalMetOnly");
    const not = read("goalMetNotRecorded");
    // Trailing punctuation is the one thing that legitimately differs: the
    // celebration ends a sentence when it stands alone and runs on when the
    // warning follows it. Hindi's full stop is the danda, so it is in the set
    // alongside the Latin and CJK ones.
    const clause = only.replace(/[.。।！!？?\s]+$/u, "");
    assert.ok(clause.length > 2, `${loc}: dashboard.goalMetOnly is not a sentence`);
    assert.ok(met.startsWith(clause), `${loc}: goalMet no longer opens with goalMetOnly`);
    assert.ok(not.startsWith(clause), `${loc}: goalMetNotRecorded no longer opens with goalMetOnly`);
    assert.ok(met.length > only.length, `${loc}: goalMet lost the claim that makes it the long one`);
    assert.ok(not.length > only.length, `${loc}: goalMetNotRecorded says nothing goalMetOnly doesn't`);
  }
});
