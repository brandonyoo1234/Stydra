/**
 * The warning that only existed while there was a streak to hang it on.
 *
 * The quiz results screen learned to tell a student when today's study day
 * failed to save — but it only ever said so inside the streak pill, and the
 * pill is drawn under `{streak !== null && streak > 0 && …}`. So the sentence
 * "today didn't save" could only be reached by a student who already had a
 * streak *and* whose streak had just been read back successfully. For the two
 * other readings the screen produces, it said nothing at all:
 *
 *  - `streak === null` — `getStreak` gave up, having failed to read
 *    `study_sessions`;
 *  - `streak === 0` — a student on their first day, who has no run to name yet.
 *
 * Both silences are worse than they look. The write that records today and the
 * read that counts the streak hit the same table over the same connection
 * inside the same second, so `dayRecorded === false` and `streak === null` are
 * the same outage seen twice: the reading that loses the day is the reading
 * most likely to lose the number too. The warning went missing in precisely the
 * case it was written for. And a nought-streak student is the one with the most
 * to lose from an unrecorded first day — the run that never starts.
 *
 * `components/ReviewSession.tsx` has never had this problem, because its
 * version of the sentence is drawn off `dayKnown` alone and no streak number
 * appears in it. The quiz was the outlier, and the fix borrows the review's
 * own `review.dayNotSaved` — a sentence that ships in all ten languages and
 * names no number, which is exactly what lets it be said when there is no
 * number to name.
 *
 * The rule this file encodes, and the reason it is not three examples:
 *
 *   Over every reading the results screen can hold — a day recorded or not, a
 *   streak unread, absent, or of any length — the screen says the day was lost
 *   exactly when it knows the day was lost, says it once, and never prints a
 *   count it does not have.
 *
 * "Says" is not paraphrased here. The two conditional elements are lifted out
 * of the page as text — their guards and the expression that picks their
 * sentence — compiled, and run against a seeded corpus. What the corpus
 * exercises is the page's own source; a branch edited on the screen is a branch
 * edited in this test.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, skipString, blockEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { LOCALES } from "../lib/i18n/config";

const QUIZ = withoutComments(src("app/quiz/[id]/page.tsx"));

/** Everything drawn once the quiz is over, braces balanced. */
const RESULTS = (() => {
  const open = QUIZ.indexOf("{finished && (");
  if (open < 0) throw new Error("couldn't find the results screen in app/quiz/[id]/page.tsx");
  return QUIZ.slice(open + 1, blockEnd(QUIZ, open) - 1);
})();

/**
 * The `{…}` expressions rendered as an element's text, at any depth.
 *
 * A JSX text child is a braced expression sitting between a `>` and a `<`,
 * which is what separates the sentence from `style={…}`, `className={…}` and
 * every other attribute in the same element. Attributes are stepped over
 * whole rather than descended into, so a `{ count: streak }` inside one can
 * never be mistaken for something the student reads.
 */
function textChildren(body: string): string[] {
  const found: string[] = [];
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(body, i); continue; }
    if (c !== "{") continue;
    const end = blockEnd(body, i);
    const before = body.slice(0, i).trimEnd();
    const after = body.slice(end).trimStart();
    if (before.endsWith(">") && after.startsWith("<") && body.slice(i, end).includes("t(")) {
      found.push(body.slice(i + 1, end - 1));
    }
    i = end - 1;
  }
  return found;
}

type Claim = {
  guard: string;
  sentence: string;
  /** Whether the screen draws this element, given what it knows. */
  on: (streak: number | null, dayRecorded: boolean) => boolean;
  /** Which sentence it draws, and with what number in it. */
  say: (
    streak: number | null,
    dayRecorded: boolean,
    t: (key: string, vars?: { count?: number }) => unknown,
  ) => { key: string; count?: number };
};

/**
 * Every `{guard && (<element>)}` in the results screen that is about today —
 * lifted, compiled, and callable.
 *
 * An element that doesn't match is descended into rather than skipped, because
 * these two sit inside the results block; one that matches is stepped over
 * whole, so a conditional nested inside a claim can't be counted as a third.
 */
function claimsOn(region: string): Claim[] {
  const out: Claim[] = [];
  for (let i = 0; i < region.length; i++) {
    const c = region[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(region, i); continue; }
    if (c !== "{") continue;
    const end = blockEnd(region, i);
    const el = region.slice(i, end);
    const m = /^\{\s*([^]*?)\s*&&\s*\(\s*</.exec(el);
    if (!m) continue;
    if (!/\bdayRecorded\b|\bstreak\b/.test(m[1])) { i = end - 1; continue; }
    const texts = textChildren(el.slice(1, -1));
    assert.equal(texts.length, 1, `the claim under \`${m[1]}\` draws ${texts.length} sentences`);
    out.push({
      guard: m[1],
      sentence: texts[0],
      on: new Function("streak", "dayRecorded", `return !!(${m[1]});`) as Claim["on"],
      say: new Function("streak", "dayRecorded", "t", `return (${texts[0]});`) as Claim["say"],
    });
    i = end - 1;
  }
  return out;
}

const CLAIMS = claimsOn(RESULTS);

/** The dictionary keys that tell a student their day did not go on record. */
const MISSED = new Set(["quiz.streakDayNotSaved", "review.dayNotSaved"]);

/** What the results screen actually puts on the page for one reading. */
function drawn(streak: number | null, dayRecorded: boolean): { key: string; count?: number }[] {
  const t = (key: string, vars?: { count?: number }) => ({ key, count: vars?.count });
  return CLAIMS.filter((c) => c.on(streak, dayRecorded)).map((c) => c.say(streak, dayRecorded, t));
}

// ──────────────────────────────── the corpus ────────────────────────────────

/** Deterministic, so a failure names the same reading tomorrow. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

type Reading = { streak: number | null; dayRecorded: boolean };

const CORPUS: Reading[] = (() => {
  const next = rng(20260818);
  const out: Reading[] = [];
  for (let i = 0; i < 240; i++) {
    const r = next();
    // null is the read that failed; 0 is a first day; the rest is a real run.
    const streak = r < 0.22 ? null : r < 0.44 ? 0 : 1 + Math.floor(next() * 400);
    out.push({ streak, dayRecorded: next() < 0.5 });
  }
  return out;
})();

const shapeOf = (r: Reading) =>
  `${r.dayRecorded ? "kept" : "lost"}/${r.streak === null ? "unread" : r.streak === 0 ? "none" : "run"}`;

const show = (r: Reading) => `streak=${r.streak === null ? "null" : r.streak}, dayRecorded=${r.dayRecorded}`;

// ───────────────────────────────── the lift ─────────────────────────────────

test("both of the screen's ways of talking about today were lifted from it", () => {
  assert.equal(CLAIMS.length, 2, `lifted ${CLAIMS.length} claims about today from the results screen`);
  const keys = new Set(CLAIMS.flatMap((c) => [...c.sentence.matchAll(/t\("([^"]+)"/g)].map((m) => m[1])));
  // The pill's two arms, and the standalone line that can be said with no
  // number. A screen that lost the third has lost the fix.
  assert.deepEqual(
    [...keys].sort(),
    ["quiz.streakDayNotSaved", "quiz.streakSafe", "review.dayNotSaved"],
    "the results screen no longer says all three of the things it has to say about today",
  );
});

// ────────────────────────────────── the rule ─────────────────────────────────

test("a day the screen knows it lost is said out loud, whatever the streak read returned", () => {
  for (const r of CORPUS) {
    const said = drawn(r.streak, r.dayRecorded).some((d) => MISSED.has(d.key));
    assert.equal(
      said,
      !r.dayRecorded,
      r.dayRecorded
        ? `the screen warns about a day that saved (${show(r)})`
        : `the screen says nothing about a day it knows was lost (${show(r)})`,
    );
  }
});

test("one claim about today, never two", () => {
  // The pill and the standalone line are the same news in two registers. Both
  // at once is a screen arguing with itself, which is the defect in the other
  // direction.
  for (const r of CORPUS) {
    const said = drawn(r.streak, r.dayRecorded);
    assert.ok(said.length <= 1, `the screen makes ${said.length} claims about today at once (${show(r)})`);
  }
});

test("no sentence names a number the screen doesn't have", () => {
  for (const r of CORPUS) {
    for (const d of drawn(r.streak, r.dayRecorded)) {
      if (d.count === undefined) continue;
      assert.ok(
        r.streak !== null && r.streak > 0,
        `the screen prints a streak length off a read that returned ${r.streak === null ? "null" : r.streak} (${show(r)})`,
      );
      assert.equal(d.count, r.streak, `the number printed isn't the number read (${show(r)})`);
    }
  }
});

test("the streak is only called safe when it is", () => {
  for (const r of CORPUS) {
    const safe = drawn(r.streak, r.dayRecorded).some((d) => d.key === "quiz.streakSafe");
    assert.equal(
      safe,
      r.dayRecorded && r.streak !== null && r.streak > 0,
      `"today is locked in" drawn for ${show(r)}`,
    );
  }
});

// ──────────────────────── and the corpus means something ────────────────────

test("the corpus reaches every reading the screen can be in", () => {
  const seen = new Map<string, number>();
  for (const r of CORPUS) seen.set(shapeOf(r), (seen.get(shapeOf(r)) ?? 0) + 1);
  for (const shape of ["kept/unread", "kept/none", "kept/run", "lost/unread", "lost/none", "lost/run"]) {
    assert.ok((seen.get(shape) ?? 0) >= 10, `only ${seen.get(shape) ?? 0} of the corpus is ${shape}`);
  }
  // And the runs are real lengths rather than one number repeated, so "prints
  // the number it read" is a claim about the number and not about a constant.
  const lengths = new Set(CORPUS.map((r) => r.streak).filter((s): s is number => s !== null && s > 0));
  assert.ok(lengths.size >= 60, `only ${lengths.size} distinct streak lengths in the corpus`);
});

test("the two silent readings are exactly the ones the pill can't be drawn for", () => {
  // The discrimination that matters: if the pill covered these, the standalone
  // line would be unreachable and this whole file would pass on the old code.
  const pill = CLAIMS.find((c) => c.sentence.includes("quiz.streakSafe"));
  assert.ok(pill, "the streak pill is gone from the results screen");
  for (const streak of [null, 0]) {
    assert.equal(pill.on(streak, false), false, `the pill claims to be drawn for streak=${streak}`);
    assert.deepEqual(
      drawn(streak, false).map((d) => d.key),
      ["review.dayNotSaved"],
      `a lost day at streak=${streak} is not said in the one sentence that can say it`,
    );
  }
  // And where the pill is drawn, it carries the news itself.
  assert.deepEqual(drawn(7, false).map((d) => d.key), ["quiz.streakDayNotSaved"]);
  assert.deepEqual(drawn(7, true).map((d) => d.key), ["quiz.streakSafe"]);
});

test("the standalone sentence names no number, in every language", () => {
  // This is the property that lets it be said at all when `getStreak` returned
  // null. A locale that translated a `{count}` into it would render the
  // placeholder raw at exactly the moment there is nothing to substitute.
  for (const loc of LOCALES) {
    const m = /\n {4}dayNotSaved: "([^"]+)",/.exec(src(`lib/i18n/dictionaries/${loc}.ts`));
    assert.ok(m, `${loc} has no review.dayNotSaved for the quiz to borrow`);
    assert.doesNotMatch(m[1], /\{count\}/, `${loc}'s dayNotSaved wants a streak length nobody can give it`);
  }
});
