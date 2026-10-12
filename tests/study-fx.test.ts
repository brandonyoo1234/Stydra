/**
 * The feedback a quiz answer and a review rating get on screen.
 *
 * Two kinds of check. The arithmetic (lib/study-fx.ts) is tested as
 * arithmetic: a run that says "3 in a row" after a miss is a lie on the
 * student's screen. The rest is the promises the stylesheet and the mounts
 * make that no type check sees: nothing longer than 450ms, no movement for a
 * reader who asked for none, nothing that only exists to move left visible
 * when it cannot, and every new class actually defined.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  celebratesQuiz, correctRun, finishStreak, isRunMilestone, optionFx, ratingFlourish, ratingRun, showsRun, sparkStart, upFrom, verdictFx, verdictRun,
  RUN_MILESTONES, SPARKS, SPARK_GAP, SPARK_SIZE,
} from "../lib/study-fx";
import { START, flipCard, rateCard } from "../lib/review-session";
import { withoutCssComments } from "./strip-comments";

const src = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
const Q = (correct: number[]) => correct.map((c) => ({ correct: c }));

test("a run is counted back from the newest answer and one miss ends it", () => {
  const q = Q([0, 1, 2, 3, 0]);
  assert.equal(correctRun([], q), 0);
  assert.equal(correctRun([0], q), 1);
  assert.equal(correctRun([0, 1, 2], q), 3);
  assert.equal(correctRun([3, 1, 2], q), 2, "a miss at the start does not count against the run since");
  assert.equal(correctRun([0, 1, 0], q), 0, "the newest answer is wrong");
  assert.equal(correctRun([0, 1, 0, 3, 0], q), 2);
});

test("a Write-mode run is Correct answers only: Almost, Not quite and an answer nobody graded each end it", () => {
  assert.equal(verdictRun([]), 0);
  assert.equal(verdictRun(["correct"]), 1);
  assert.equal(verdictRun(["correct", "correct", "correct"]), 3);
  assert.equal(verdictRun(["correct", "correct", "partial", "correct"]), 1, "Almost is not a hit: the run restarts after it");
  assert.equal(verdictRun(["correct", "correct", "partial"]), 0, "the badge does not say 3 in a row over a panel that says Almost");
  assert.equal(verdictRun(["correct", "correct", "incorrect", "correct", "correct"]), 2);
  assert.equal(verdictRun(["correct", "correct", null]), 0, "an ungraded answer walked past ends the run");
  assert.equal(verdictRun(["correct", null, "correct", "correct"]), 2, "and is not stepped over to join the two sides");
});

test("the verdict panel pops for Correct, shakes for Not quite, and does neither for Almost or ungraded", () => {
  assert.equal(verdictFx("correct"), "study-fx-correct");
  assert.equal(verdictFx("incorrect"), "study-fx-wrong");
  assert.equal(verdictFx("partial"), "");
  assert.equal(verdictFx(null), "");
});

test("the question on screen, not yet answered, neither ends nor extends a run", () => {
  const q = Q([0, 1, 2, 3]);
  assert.equal(correctRun([0, 1, null, null], q), 2);
  assert.equal(correctRun([0, 3, null, null], q), 0);
  // Answers longer than the question list are not read past it.
  assert.equal(correctRun([0, 1, 2, 3, 0], q), 4);
});

test("a run is named from two, and bursts at 3, 5, 10 and on through a long session", () => {
  assert.deepEqual([0, 1, 2, 3].map(showsRun), [false, false, true, true]);
  assert.deepEqual([...RUN_MILESTONES], [3, 5, 10, 15, 20, 30, 50]);
  assert.deepEqual(
    Array.from({ length: 61 }, (_, n) => n).filter(isRunMilestone),
    [3, 5, 10, 15, 20, 30, 50],
  );
  // A thirty-card review with nothing forgotten: bursts after the tenth card too.
  const session = Array.from({ length: 30 }, () => "medium" as const);
  const bursts = session.map((_, i) => ratingRun(session.slice(0, i + 1))).filter(isRunMilestone);
  assert.deepEqual(bursts, [3, 5, 10, 15, 20, 30]);
});

test("a review run is the Got its and Easys since the last Forgot", () => {
  assert.equal(ratingRun([]), 0, "nothing rated is no run");
  assert.equal(ratingRun(["medium"]), 1);
  assert.equal(ratingRun(["medium", "medium", "easy"]), 3, "Got it and Easy both count");
  assert.equal(ratingRun(["easy", "easy", "easy", "easy", "easy"]), 5);
  // Forgot is the one rating that says the card was not known.
  assert.equal(ratingRun(["medium", "medium", "easy", "hard"]), 0, "a Forgot ends the run it follows");
  assert.equal(ratingRun(["hard"]), 0);
  assert.equal(ratingRun(["medium", "hard", "medium", "easy"]), 2, "and the run starts again after it");
  assert.equal(ratingRun(["hard", "hard", "medium"]), 1);
  // The same badge rules as the quiz: named from two, a burst at three.
  assert.equal(showsRun(ratingRun(["medium"])), false);
  assert.equal(showsRun(ratingRun(["medium", "easy"])), true);
  assert.equal(isRunMilestone(ratingRun(["medium", "medium", "easy"])), true);
});

test("only an answer picked on this visit moves, and each kind moves its own way", () => {
  // Resumed mid-question: answered, coloured, still.
  assert.equal(optionFx(false, true, true), "study-fx-option");
  assert.equal(optionFx(false, true, false), "study-fx-option");
  assert.equal(optionFx(false, false, true), "study-fx-option");
  // Live.
  assert.equal(optionFx(true, true, true), "study-fx-option study-fx-correct");
  assert.equal(optionFx(true, true, false), "study-fx-option study-fx-wrong");
  assert.equal(optionFx(true, false, true), "study-fx-option study-fx-hint", "the right one is pointed at after a miss");
  assert.equal(optionFx(true, false, false), "study-fx-option");
});

test("Got it and Easy each earn their own flourish, Forgot earns none", () => {
  const flipped = flipCard(START);
  const counts = (s: typeof START) => ({ rated: s.rated, easy: s.easy, hard: s.hard });
  for (const [ease, want] of [["medium", "good"], ["easy", "easy"], ["hard", null]] as const) {
    const next = rateCard(flipped, ease, 5);
    assert.ok(next, `${ease} is a rating the session takes`);
    assert.equal(ratingFlourish(counts(flipped), counts(next)), want, ease);
  }
});

test("a count that did not go up by one is not a rating", () => {
  const at = { rated: 3, easy: 1, hard: 1 };
  assert.equal(ratingFlourish(at, at), null);
  assert.equal(ratingFlourish(at, { rated: 0, easy: 0, hard: 0 }), null, "a session put back to its start");
  assert.equal(ratingFlourish({ rated: 0, easy: 0, hard: 0 }, { rated: 6, easy: 3, hard: 0 }), null, "a session restored");
});

test("the big burst is for a perfect quiz finished on this visit", () => {
  const live = { finished: false, live: true };
  assert.equal(celebratesQuiz(live, { finished: true, score: 10, total: 10 }), true);
  assert.equal(celebratesQuiz(live, { finished: true, score: 9, total: 10 }), false);
  assert.equal(celebratesQuiz(live, { finished: false, score: 10, total: 10 }), false);
  assert.equal(celebratesQuiz(live, { finished: true, score: 0, total: 0 }), false, "no questions is not a perfect score");
  // Results a reload put back: finished arrives without an answer on this visit.
  assert.equal(celebratesQuiz({ finished: false, live: false }, { finished: true, score: 10, total: 10 }), false);
  assert.equal(celebratesQuiz({ finished: true, live: false }, { finished: true, score: 10, total: 10 }), false);
});

test("the big burst is also for a retake two or more up on the last score", () => {
  const live = { finished: false, live: true };
  const done = (score: number, prev: number | null) => ({ finished: true, score, total: 10, prev });
  assert.equal(celebratesQuiz(live, done(9, 6)), true, "6 to 9");
  assert.equal(celebratesQuiz(live, done(5, 3)), true, "3 to 5: two up is two up at any score");
  assert.equal(celebratesQuiz(live, done(9, 8)), false, "one better gets the line, not the burst");
  assert.equal(celebratesQuiz(live, done(9, 9)), false);
  assert.equal(celebratesQuiz(live, done(7, 9)), false, "9 to 7");
  assert.equal(celebratesQuiz(live, done(9, null)), false, "a first quiz has nothing to beat");
  assert.equal(celebratesQuiz(live, done(10, null)), true, "and a perfect one needs nothing to beat");
  assert.equal(celebratesQuiz(live, done(10, 10)), true, "10 of 10 again is still 10 of 10");
  // A reopened run's results are never celebrated, whatever they beat.
  assert.equal(celebratesQuiz({ finished: false, live: false }, done(9, 6)), false);
  assert.equal(celebratesQuiz({ finished: true, live: false }, done(9, 6)), false);
  assert.equal(celebratesQuiz(live, { finished: false, score: 9, total: 10, prev: 6 }), false, "not before it ends");
});

test("the line under the percent is said only when the score went up", () => {
  assert.equal(upFrom(9, 6), 6);
  assert.equal(upFrom(5, 3), 3);
  assert.equal(upFrom(1, 0), 0, "up from nothing right is still up");
  assert.equal(upFrom(9, 9), null);
  assert.equal(upFrom(7, 9), null);
  assert.equal(upFrom(9, null), null);
  assert.equal(upFrom(9, undefined), null);
});

test("the celebration is handed the score the quiz had to beat", () => {
  const fx = src("components/study-fx/QuizCelebration.tsx");
  assert.match(fx, /celebratesQuiz\(was, \{ finished, score, total, prev \}\)/);
  const page = src("app/quiz/[id]/page.tsx");
  assert.match(page, /<QuizCelebration [^>]*prev=\{lastScore\}/);
});

// ── The stylesheet ──────────────────────────────────────────────────────────

const SHEET_FILE = "app/globals.css";
const CSS = withoutCssComments(src(SHEET_FILE));
const START_AT = CSS.indexOf(".study-fx-streak {");
const FX = CSS.slice(START_AT);
const MOTION = /@media \(prefers-reduced-motion: no-preference\) \{([\s\S]*?)\n\}\n/.exec(FX)?.[1] ?? "";
const OUTSIDE = FX.replace(MOTION, "");

test("the study feedback section exists and is the last thing in the stylesheet", () => {
  assert.ok(START_AT > 0, "app/globals.css has no study feedback section");
  assert.ok(MOTION.length > 0, "the section has no no-preference block");
});

test("no flourish is longer than 450ms", () => {
  const times = [...MOTION.matchAll(/(?:animation|transition)[^;]*?(\d+)ms(?:\s+(\d+)ms)?/g)];
  assert.ok(times.length >= 10, `expected the durations to be findable, found ${times.length}`);
  for (const m of times) {
    const total = Number(m[1]) + Number(m[2] ?? 0);
    assert.ok(total <= 460, `${m[0]} runs ${total}ms with its delay`);
  }
  assert.doesNotMatch(MOTION, /infinite|\d\s*s\b/, "nothing loops and nothing is timed in whole seconds");
});

test("every movement is inside the reduced-motion query", () => {
  // Outside it: no animation, no transition, and no transform on a rule (the
  // keyframes are definitions, and are only ever run from inside the query).
  const rules = OUTSIDE.replace(/@keyframes [\w-]+ \{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
  assert.doesNotMatch(rules, /\banimation(?:-name)?\s*:/);
  assert.doesNotMatch(rules, /\btransition\s*:/);
  assert.doesNotMatch(rules, /\btransform\s*:/);
});

test("what exists only to move rests invisible, so reduced motion shows nothing stuck", () => {
  for (const cls of ["study-fx-spark", "study-fx-flourish"]) {
    const rule = new RegExp(`\\.${cls} \\{([^}]*)\\}`).exec(OUTSIDE)?.[1] ?? "";
    assert.match(rule, /opacity: 0;/, `.${cls} is visible when it cannot move`);
    assert.match(rule, /pointer-events: none;/, `.${cls} can take a press`);
    // And its animation does not hold a visible last frame.
    const run = new RegExp(`\\.${cls} \\{ animation: ([^;]*);`).exec(MOTION)?.[1] ?? "";
    assert.ok(run, `.${cls} never moves`);
    assert.doesNotMatch(run, /forwards|both/);
  }
  assert.match(OUTSIDE, /\.study-fx-streak \{[^}]*pointer-events: none;/);
});

test("what animates in rests at its final state", () => {
  // `backwards` holds the first frame during a delay and then lets go; `forwards`
  // or `both` would leave the element wherever the last keyframe put it.
  assert.doesNotMatch(MOTION, /forwards|both/);
  for (const frames of ["study-fx-rise", "study-fx-card", "study-fx-land"]) {
    const to = new RegExp(`@keyframes ${frames} \\{[\\s\\S]*?to \\{([^}]*)\\}`).exec(FX)?.[1] ?? "";
    assert.match(to, /opacity: 1; transform: none;/, frames);
  }
});

// A button that shrinks or sinks while it is held leaves the pointer that
// pressed its outer pixels standing on the page behind it. The mouse then comes
// up outside the button, the click goes to the page, and the card is not rated:
// on main, 18 of 24 presses one pixel inside the edge of Forgot / Got it / Easy
// were lost on /review, and 21 of 24 on the pack's study screen.
const PRESSED = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map((m) => ({ selector: m[1].trim(), body: m[2] }))
  .filter((r) => /:active/.test(r.selector) && /\.study-fx-(?:ratings|option)\b/.test(r.selector));
const pressedOn = (cls: string) => PRESSED.filter((r) => r.selector.includes(`.${cls}`));

test("a pressed rating button or quiz option keeps its box where the pointer found it", () => {
  assert.equal(pressedOn("study-fx-ratings").length, 1, "the rating row has one pressed rule");
  assert.equal(pressedOn("study-fx-option").length, 1, "the quiz option has one pressed rule");
  for (const { selector, body } of PRESSED) {
    for (const m of body.matchAll(/(?:^|[;\s])transform\s*:\s*([^;]*)/g)) {
      assert.equal(m[1].trim(), "none", `${selector} moves or resizes the button: transform: ${m[1].trim()}`);
    }
    // The longhands move the box just as well, and so does anything that
    // changes its size: the next button over would slide under the pointer.
    assert.doesNotMatch(
      body,
      /(?:^|[;\s])(?:scale|translate|rotate|zoom|width|height|inset|top|right|bottom|left|(?:min|max)-(?:width|height)|margin[\w-]*|padding[\w-]*|border(?:-[\w-]*)?width|flex[\w-]*|font-size)\s*:/,
      `${selector} changes the button's box while it is held`,
    );
  }
});

test("the press still shows, as a wash inside the box and not as movement", () => {
  for (const { selector, body } of PRESSED) {
    assert.match(body, /box-shadow:\s*inset 0 0 0 999px rgb\(255 255 255 \/ 0\.\d+\)/, selector);
  }
  // /review's three are .btn-ghost and .btn-glow, which sink a pixel when
  // pressed. Sinking loses the top row of pixels the way shrinking lost the
  // sides, so the rating row takes it back, and has to out-rank them to do it.
  const [ratings] = pressedOn("study-fx-ratings");
  assert.equal(ratings.selector, ".study-fx-ratings > button:active");
  assert.match(ratings.body, /transform:\s*none;/);
  assert.match(CSS, /\.btn-glow:active \{\s*transform: translateY\(1px\);/, "the sink this takes back is still .btn-glow's");
  assert.match(CSS, /\.btn-ghost:active \{\s*transform: translateY\(1px\);/, "and .btn-ghost's");
  assert.ok(CSS.indexOf(".btn-ghost:active") < START_AT, "the study section comes after the buttons it overrides");
  // The quiz option's own selector: a disabled option is one already answered.
  assert.equal(pressedOn("study-fx-option")[0].selector, ".study-fx-option:not(:disabled):active");
  // Both live with the other movement, so a reader who asked for none sees
  // exactly what they saw before.
  for (const { selector } of PRESSED) assert.ok(MOTION.includes(selector), `${selector} is outside the no-preference block`);
});

test("no comment sits inside a declaration block, where Lightning CSS drops what follows", () => {
  // The one read of the sheet with its comments left in, because a comment is
  // what is being looked for; no declaration is read out of it.
  const raw = src(SHEET_FILE);
  const section = raw.slice(raw.indexOf(".study-fx-streak {"));
  assert.doesNotMatch(section, /\/\*/);
});

test("every study-fx class a component wears is one the stylesheet defines", () => {
  const files = [
    "app/quiz/[id]/page.tsx",
    "components/ReviewSession.tsx",
    "app/pack/[id]/page.tsx",
    "lib/study-fx.ts",
    ...readdirSync(join(process.cwd(), "components/study-fx")).map((f) => `components/study-fx/${f}`),
  ];
  const worn = new Set<string>();
  for (const f of files) for (const m of src(f).matchAll(/\bstudy-fx-[a-z-]+\b/g)) worn.add(m[0]);
  const defined = new Set([...FX.matchAll(/\.(study-fx-[a-z-]+)\b/g)].map((m) => m[1]));
  assert.ok(worn.size >= 12, `expected the classes to be findable, found ${worn.size}`);
  assert.deepEqual([...worn].filter((c) => !defined.has(c)).sort(), []);
  // And the other way: a class nobody wears is a flourish nobody sees.
  assert.deepEqual([...defined].filter((c) => !worn.has(c)).sort(), []);
});

// ── The mounts ──────────────────────────────────────────────────────────────

test("the quiz wears the feedback: option, check, streak, bar, burst", () => {
  const page = src("app/quiz/[id]/page.tsx");
  assert.match(page, /text-left \$\{optionFx\(answeredHere, isSelected, isCorrect\)\}`\}/);
  assert.match(page, /\{showResult && isCorrect && <Icon name="check" size=\{19\} weight=\{2\.25\} className="study-fx-check ml-auto shrink-0" \/>\}/);
  assert.match(page, /<div className="panel relative mb-6 p-6 sm:p-7">[\s\S]{0,200}<StreakBadge run=\{correctRun\(answers, questions\)\} live=\{answeredHere\} \/>/);
  assert.match(page, /<div className="study-fx-fill h-1\.5 rounded-full"\s+style=\{\{ width: `\$\{progress\.percent\}%`/);
  assert.match(page, /<QuizCelebration finished=\{finished\} live=\{answeredHere\} score=\{result\.score\} total=\{result\.total\} prev=\{lastScore\} \/>/);
  // Outside the results block: it has to be mounted to see the quiz end.
  assert.ok(page.indexOf("<QuizCelebration") < page.indexOf("{finished && (\n          <div className=\"text-center mt-8\">"));
});

test("the review wears the feedback: card, bar, flourish, rating press, summary", () => {
  const review = src("components/ReviewSession.tsx");
  assert.match(review, /className="study-fx-card-in relative w-full min-w-0 \[perspective:1200px\] text-left"/);
  assert.match(review, /<div className="relative h-1\.5 w-full rounded-full"[^>]*>\s*<div className="study-fx-fill h-1\.5 rounded-full"[\s\S]{0,90}\/>\s*<RatingFlourish rated=\{session\.rated\} easy=\{session\.easy\} hard=\{session\.hard\} at=\{percent\} \/>/);
  assert.match(review, /<div className="study-fx-ratings flex gap-3">/);
  assert.match(review, /className="study-fx-land mx-auto mb-4"/);
});

test("the streak badge takes no room and replays only for a press made now", () => {
  const badge = src("components/study-fx/StreakBadge.tsx");
  assert.match(badge, /if \(!showsRun\(run\)\) return null;/);
  assert.match(badge, /<span key=\{run\} className=\{`study-fx-streak tnum\$\{live \? " study-fx-bump" : ""\}`\}>/);
  assert.match(badge, /\{live && isRunMilestone\(run\) && SPARKS\.map/);
  assert.match(OUTSIDE, /\.study-fx-streak \{\s*position: absolute;/);
});

test("the badge says the quiz's words unless it is told the review's", () => {
  const badge = src("components/study-fx/StreakBadge.tsx");
  assert.match(badge, /export type RunLabelKey = "quiz\.inARow" \| "review\.inARow";/);
  assert.match(badge, /export function StreakBadge\(\{ run, live, labelKey = "quiz\.inARow" \}: \{/);
  assert.match(badge, /\n  labelKey\?: RunLabelKey;\n/);
  assert.match(badge, /\{t\(labelKey, \{ count: run \}\)\}/);
  assert.doesNotMatch(badge, /t\("quiz\.inARow"/, "the words are still fixed to the quiz's");
});

test("the review counts its run in the card's corner, and replays it only for a rating made now", () => {
  const review = src("components/ReviewSession.tsx");
  // The card's button is what `position: absolute` on the badge measures
  // from: not the page, where Exit is. The badge is the button's last child,
  // after the face that turns, so it stays the right way round.
  assert.match(
    review,
    /<button key=\{step\} ref=\{firstCard\}[^\n]*className="study-fx-card-in relative [^"]*">\s*<div className=\{`[^`]*\[transform-style:preserve-3d\][\s\S]*?\n {8}<\/div>\s*<StreakBadge run=\{ratingRun\(run\.ratings\)\} live=\{run\.live\} labelKey="review\.inARow" \/>\s*<\/button>/,
  );
  // No box of its own around the card: one would be on the page while the
  // header settles, and be counted as a layout shift the card never was.
  assert.doesNotMatch(review, /<div[^>]*>\s*<button key=\{step\} ref=\{firstCard\}/);
  assert.equal(review.split("<StreakBadge").length, 2, "one badge");
  // A rating made now adds to the run and is live; a second look writes
  // nothing and neither counts nor replays the burst.
  assert.match(review, /setRun\(\(r\) => \(secondLook \? \{ ratings: r\.ratings, live: false \} : \{ ratings: \[\.\.\.r\.ratings, ease\], live: true \}\)\);/);
  // Coming back from the pause panel remounts the badge; it must not burst again.
  assert.match(review, /data-resume onClick=\{\(\) => \{ setPaused\(false\); setRun\(\(r\) => \(\{ ratings: r\.ratings, live: false \}\)\); \}\}/);
  // Starts empty and still: a session restored mid-way has no run to claim.
  assert.match(review, /useState<\{ ratings: readonly Ease\[\]; live: boolean \}>\(\{ ratings: \[\], live: false \}\)/);
});

test("a spark starts outside the badge and only moves further from it", () => {
  // They started at the badge's centre, so the first half of every burst was
  // eight squares crossing "3 in a row".
  assert.equal(SPARKS.length, 8);
  // A square turning on its corner reaches (√2 − 1) / 2 of its side further out.
  assert.ok(SPARK_GAP > (SPARK_SIZE * (Math.SQRT2 - 1)) / 2 + 1, "a turning spark would touch the badge");
  const out = `-${SPARK_SIZE + SPARK_GAP}px`;
  for (const spark of SPARKS) {
    const at = sparkStart(spark);
    assert.ok(spark.at >= 0 && spark.at <= 100);
    if (spark.side === "top") {
      assert.equal(at.top, out);
      assert.ok(spark.dy < 0, "a spark leaving the top comes back down over the words");
    } else if (spark.side === "bottom") {
      assert.equal(at.top, `calc(100% + ${SPARK_GAP}px)`);
      assert.ok(spark.dy > 0, "a spark leaving the bottom comes back up over the words");
    } else {
      assert.equal(spark.side, "left", "no spark starts on the right: the badge is a rem from the edge of a phone");
      assert.equal(at.left, out);
      assert.ok(spark.dx < 0 && spark.dy === 0);
    }
    // The badge is 2rem from a phone's right edge; a spark stays well inside that.
    assert.ok(spark.dx <= 12, `a spark travels ${spark.dx}px right, towards the edge of the screen`);
  }
  // The stylesheet leaves the placing to sparkStart: the old centre is gone.
  const rule = /\.study-fx-spark \{([^}]*)\}/.exec(OUTSIDE)?.[1] ?? "";
  assert.doesNotMatch(rule, /\b(top|left|margin)\s*:/, "the stylesheet puts the sparks back in the middle of the badge");
  assert.match(MOTION, /\.study-fx-spark \{ animation: study-fx-spark 450ms ease-out; \}/);
  assert.match(FX, /@keyframes study-fx-spark \{\s*0% \{ opacity: 1; transform: translate\(0, 0\)/, "a spark no longer starts where sparkStart put it");
  const badge = src("components/study-fx/StreakBadge.tsx");
  assert.match(badge, /style=\{\{ \.\.\.sparkStart\(spark\), background: spark\.color/);
});

test("the pack page's own study screen wears the review's feedback, and the same components", () => {
  const page = src("app/pack/[id]/page.tsx");
  const study = page.slice(page.indexOf("function StudyMode"), page.indexOf("function RecallMode"));
  assert.ok(study.length > 1000, "StudyMode is not where this test looks for it");
  assert.match(page, /import \{ RatingFlourish \} from "@\/components\/study-fx\/RatingFlourish";/);
  assert.match(
    study,
    /<div className="study-fx-under relative h-1 w-full"[^>]*>\s*<div className="study-fx-fill h-full"[\s\S]{0,90}\/>\s*<RatingFlourish rated=\{deck\.done\} easy=\{tally\.easy\} hard=\{tally\.hard\} at=\{deck\.percent\} \/>/,
  );
  assert.match(study, /className="study-fx-card-in w-full max-w-xl \[perspective:1200px\] text-left"/);
  assert.match(study, /<div key="ratings" className="study-fx-ratings flex gap-2 sm:gap-3 w-full max-w-xl">/);
  assert.match(study, /className="study-fx-land mx-auto mb-3"/);
  // Under the bar, not over the header's Exit button, and low enough that
  // the 14px and 18px rises end below the bar.
  const under = /\.study-fx-under > \.study-fx-flourish \{([^}]*)\}/.exec(OUTSIDE)?.[1] ?? "";
  assert.match(under, /top: 100%;\s*bottom: auto;\s*margin-top: 1\.25rem;/);
  // The rating buttons are direct children, which is what the press rule selects.
  assert.match(study, /<div key="ratings" className="study-fx-ratings [^"]*">\s*<button onClick=\{\(\) => handleRate\("hard"\)\}/);
});

test("the finish has a line of its own for day one of a student who has been here before", () => {
  const saved = { known: true, recorded: true };
  assert.deepEqual(finishStreak(saved, 1, true), { line: "back" });
  // Never both: the welcome carries no count for the counted line to be drawn from.
  assert.ok(!("count" in finishStreak(saved, 1, true)));
  // A brand-new account, and every caller that does not say, is what it was.
  assert.deepEqual(finishStreak(saved, 1, false), { line: "days", count: 1 });
  assert.deepEqual(finishStreak(saved, 1), { line: "days", count: 1 });
  // A streak going on is not a return, whatever the flag says.
  for (const streak of [2, 3, 30]) assert.deepEqual(finishStreak(saved, streak, true), { line: "days", count: streak });
  // And it does not get past a day that was not saved or a read nobody finished.
  assert.deepEqual(finishStreak({ known: true, recorded: false }, 1, true), { line: "notSaved" });
  assert.deepEqual(finishStreak({ known: false, recorded: false }, 1, true), { line: "none" });
  assert.deepEqual(finishStreak(saved, null, true), { line: "safe" });
});
