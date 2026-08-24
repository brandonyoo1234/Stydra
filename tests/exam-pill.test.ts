/**
 * One exam date, two screens, and for a long time two different opinions.
 *
 * The dashboard card and the top of the pack both draw a pill off the same
 * `exam_date` column. They were written out separately and drifted, in three
 * ways at once:
 *
 *   • The pack had a state for the day of the exam and the dashboard didn't, so
 *     on the one morning the feature exists for, the pack said "Exam is today!"
 *     and the card for that same pack said "Exam in 0 days".
 *   • A date that had gone by was a primary 📅 on one and a red ✓ on the other.
 *   • Their strings lived in two sections and said two things. `examPassed` is
 *     what the key was called, and in English "exam passed" is what you say
 *     about a grade — so of the nine translations five said the exam was over,
 *     two said it went well, and Portuguese said one on each screen.
 *
 * All three are the same bug: a fact with two implementations. So this file
 * does not check that the two agree — it checks there is only one of them, and
 * that both screens go through it. The dictionary keys moved under `exam` for
 * the same reason.
 *
 * Counting the days and drawing them are two different jobs, and only the
 * second one is the pill's. A `.ts` module cannot render — JSX is a `.tsx`
 * grammar, so the split below is the compiler's rather than a list of names —
 * and asking one for `<ExamPill>` would be asking it for something it has no
 * way to produce. What it can still do is decide for itself what "soon" means,
 * so the half of the rule that is about arithmetic applies to everything that
 * counts, and the half that is about pixels applies to what can draw.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { LOCALES } from "../lib/i18n/config";
import { examUrgency, getDaysUntilExam } from "../lib/spaced-repetition";
import { ICON_NAMES } from "../components/Icon";

const PILL = "components/ExamPill.tsx";

/** Every file that works out how many days are left on an exam date. */
function countingDown(): string[] {
  const found: string[] = [];
  for (const [file, source] of sources()) {
    if (file === "lib/spaced-repetition.ts") continue;
    if (withoutComments(source).includes("getDaysUntilExam(")) found.push(file);
  }
  return found.sort();
}

/** Of those, the ones that can put the number in front of a reader. */
function screensCountingDown(): string[] {
  return countingDown().filter((file) => file.endsWith(".tsx"));
}

test("the screens that count down to an exam all draw the same pill", () => {
  const screens = screensCountingDown();
  assert.deepEqual(screens, ["app/dashboard/page.tsx", "app/pack/[id]/page.tsx"]);
  for (const file of screens) {
    assert.match(withoutComments(src(file)), /<ExamPill daysLeft=\{daysLeft\} \/>/, `${file} draws its own`);
  }
});

test("and none of them writes the pill out a second time", () => {
  // What a second copy looks like: the pill's own vocabulary — its glyphs, or
  // one of its three strings — anywhere but the pill.
  const offenders: string[] = [];
  for (const [file, source] of sources()) {
    if (file === PILL || file.startsWith("lib/i18n/dictionaries/")) continue;
    const code = withoutComments(source);
    for (const key of ["exam.today", "exam.over", "exam.daysLeft"]) {
      if (code.includes(`"${key}"`)) offenders.push(`${file}: says ${key} itself`);
    }
  }
  assert.deepEqual(offenders, []);
});

test("the urgency rule has one home, and nothing repeats it", () => {
  // `daysLeft <= 3` typed out instead of asked for is how the card border and
  // the pill could have disagreed next — and the pill is as able to inline it
  // as the two screens are, so it is held to the same rule.
  for (const file of [...screensCountingDown(), PILL]) {
    assert.match(withoutComments(src(file)), /examUrgency\(daysLeft\)/, `${file}: asks for the rule`);
  }
  // Wider than the drawing half: a module that never renders can still decide
  // three days is close, and a second opinion about that is the drift whether
  // it ends up in a border colour or in a branch nobody can see.
  let checked = 0;
  for (const file of [...countingDown(), PILL]) {
    const code = withoutComments(src(file));
    assert.doesNotMatch(code, /daysLeft\s*[<>]=?\s*\d/, `${file}: and does not re-derive it`);
    checked++;
  }
  // Counted, because the loop above cannot fail over a file it never opened.
  // Narrow the set it runs on to the two that draw and every assertion in it
  // still passes — which is what a rule that quietly stopped covering the
  // modules looks like from the outside.
  assert.equal(checked, countingDown().length + 1, "the rule skipped a file that counts down");
  // Both screens tint the card around the pill on the same answer the pill
  // draws itself with, which is the whole reason the rule left the component.
  for (const file of screensCountingDown()) {
    assert.match(withoutComments(src(file)), /examUrgency\(daysLeft\) === "soon"/, file);
  }
});

test("every number of days lands in exactly one state", () => {
  assert.equal(examUrgency(null), null, "no date set draws nothing");
  for (const d of [-365, -30, -2, -1]) assert.equal(examUrgency(d), "over", `${d}`);
  for (const d of [0, 1, 2, 3]) assert.equal(examUrgency(d), "soon", `${d}`);
  for (const d of [4, 5, 30, 365]) assert.equal(examUrgency(d), "scheduled", `${d}`);
});

test("the day of the exam is its own sentence, not a countdown to zero", () => {
  // The bug this file is named after. `getDaysUntilExam` returns 0 all day on
  // the date itself — both boundaries, since it compares local midnights — and
  // 0 through `exam.daysLeft` renders "Exam in 0 days".
  const examDay = "2026-07-29";
  for (const at of ["2026-07-29T00:00:01", "2026-07-29T12:00:00", "2026-07-29T23:59:59"]) {
    assert.equal(getDaysUntilExam(examDay, new Date(at)), 0, at);
  }
  assert.match(withoutComments(src(PILL)), /daysLeft === 0\s*\?\s*t\("exam\.today"\)/);
});

test("each of the three states reaches its own string", () => {
  // Unhook the first branch and a date three weeks gone renders "Exam in -21
  // days" — the countdown is the fall-through, so it is what every state that
  // stops being spoken for lands on.
  assert.match(
    withoutComments(src(PILL)),
    /\{urgency === "over"\s*\?\s*t\("exam\.over"\)\s*:\s*daysLeft === 0\s*\?\s*t\("exam\.today"\)\s*:\s*t\("exam\.daysLeft", \{ count: daysLeft \}\)\}/,
  );
});

test("a date that has gone by is not congratulated", () => {
  // It was a ✓ in a red pill, which is two opposite signals at once. The pill's
  // whole glyph vocabulary is a calendar and a warning; a tick is neither.
  const pill = withoutComments(src(PILL));
  // Not `\p{Extended_Pictographic}` on its own: ✓ U+2713 sits one code point
  // below ✔ U+2714 and outside that property, so the tick this test exists to
  // keep out is exactly the character it cannot see. The block range catches
  // the dingbats and the misc symbols together. `️?` because ⚠️ is a warning
  // sign plus a variation selector and the property is only its first half.
  const glyphs = [...pill.matchAll(/\p{Extended_Pictographic}️?|[\u2190-\u2BFF]/gu)].map((m) => m[0]);
  // The vocabulary is drawn now — <Icon name="…"> instead of the emoji — so the
  // marks to account for are every name an Icon on the pill can take, literal
  // or picked by a ternary, plus any glyph that sneaks back in as text.
  const names = [...pill.matchAll(/<Icon\b[^\n>]*name=("[a-zA-Z]+"|\{[^\n}]*\})/g)]
    .flatMap((m) => [...m[1].matchAll(/"([a-zA-Z]+)"/g)].map((x) => x[1]))
    // A ternary's comparison operands are strings too; only the ones the set
    // answers to are marks the pill can draw.
    .filter((n) => (ICON_NAMES as string[]).includes(n));
  assert.deepEqual([...new Set([...glyphs, ...names])].sort(), ["calendar", "warn"]);
});

test("the three states say three different things, in all nine languages", async () => {
  for (const locale of LOCALES) {
    const dict = (await import(`../lib/i18n/dictionaries/${locale}`)).default;
    const exam = dict.exam as Record<string, unknown>;
    assert.equal(typeof exam.today, "string", `${locale}: exam.today`);
    assert.equal(typeof exam.over, "string", `${locale}: exam.over`);
    assert.equal(typeof exam.daysLeft, "object", `${locale}: exam.daysLeft counts, so it is a plural node`);
    assert.notEqual(exam.today, exam.over, `${locale}: today and over read the same`);
  }
});

test("nothing is left calling it 'passed'", () => {
  // The key name is what a translator reads, and `examPassed` is what talked
  // two of them into writing the grade instead of the date.
  const offenders: string[] = [];
  for (const [file, source] of sources()) {
    if (/exam(Passed|Today)|daysUntilExam|dashboard\.examIn/.test(withoutComments(source))) {
      offenders.push(file);
    }
  }
  assert.deepEqual(offenders, []);
});
