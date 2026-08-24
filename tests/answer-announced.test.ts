/**
 * The other half of the reply nobody hears.
 *
 * tests/transcript-announced.test.ts gave the three chat tutors a live region.
 * The one-shot answers had the same hole and a second one on top of it: a photo
 * solved, a deep dive written, a recall answer graded, a quiz explanation, a
 * study plan. Every one of those screens already says out loud when the request
 * *failed* — `role="alert"`, from #93 and #159 — and says nothing at all when it
 * worked, which is the case the student is waiting for.
 *
 * Four of the five are worse than silent. The block holding the button the
 * student pressed is the block that gets replaced by the answer, so the button
 * is unmounted and focus falls to `<body>`: a keyboard user's next Tab starts
 * from the top of the document, and a screen reader is parked at the top of a
 * page whose middle just changed. /solve does it twice — once for the hint,
 * once for the solution.
 *
 * And once for the way back, on /deepdive: "Back to subjects" is a button inside
 * the article it removes, so the student who pressed it was dropped on `<body>`
 * too — the same defect, in the direction nobody thinks to check.
 *
 * Two mechanisms, and which one is right depends on the length of the answer,
 * so ANNOUNCERS records the choice per surface:
 *
 *   • a sentence — a grade, a verdict, an explanation — goes in a live region
 *     that is mounted before it exists and empty until it does. A region that
 *     appears already full announces nothing, which is why the wrapper is
 *     unconditional and only its contents are conditional.
 *
 *   • an article — a solution, a deep dive, a study plan — gets focus instead.
 *     A live region would recite the whole thing; moving focus to its heading
 *     reads the heading, which is the right amount to say, and it happens to be
 *     the fix for the destroyed focus as well.
 *
 * The list is derived from the routes each screen calls, not typed out, so a
 * sixth AI surface fails this file the day somebody writes it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, sources, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { LOCALES } from "../lib/i18n/config";

/**
 * The routes that answer a student in prose, and so have something to announce.
 *
 * Not every AI route is here. `/api/generate` and `/api/quiz` build a pack and a
 * question list — structured content that takes over the screen — `/api/try`
 * streams the demo, `/api/podcast` returns audio that plays on its own, and the
 * `/api/extract-*` routes fill in a textarea the student is already standing in.
 * What is left is the five requests whose entire product is text to read.
 */
const PROSE_ROUTES = ["/api/solve", "/api/deepdive", "/api/grade", "/api/quiz-explain", "/api/study-plan"];

type Announcer =
  | { how: "live-region"; region: RegExp; why: string }
  | { how: "focus"; arrival: RegExp; target: RegExp; why: string };

const ANNOUNCERS: Record<string, Announcer[]> = {
  "app/solve/page.tsx": [
    {
      how: "focus",
      arrival: /useFocusOnArrival<HTMLElement>\(hint !== null && arrivedThisVisit\)/,
      target: /<section ref=\{hintRef\} tabIndex=\{-1\} aria-labelledby="solve-hint-title"/,
      why:
        "the hint replaces the upload panel the Analyze button lived in — but only when " +
        "the student asked for it, not when lib/solve-store.ts put back the last one.",
    },
    {
      how: "focus",
      arrival: /useFocusOnArrival<HTMLElement>\(showSolution && arrivedThisVisit\)/,
      target: /<section ref=\{solutionRef\} tabIndex=\{-1\} aria-labelledby="solve-solution-title"/,
      why: "and the solution replaces the button that revealed it.",
    },
  ],
  "app/deepdive/page.tsx": [
    {
      how: "focus",
      arrival: /useFocusOnArrival<HTMLElement>\(article !== null && !loading\)/,
      target: /<section ref=\{articleRef\} tabIndex=\{-1\} aria-labelledby="deepdive-article-title"/,
      why: "the article replaces the subject grid, and it is far too long to read out.",
    },
    {
      how: "focus",
      arrival: /useFocusOnArrival<HTMLDivElement>\(article === null && !loading\)/,
      target: /<div ref=\{subjectsRef\} tabIndex=\{-1\} aria-labelledby="deepdive-title"/,
      why:
        "and the way back is the same failure in reverse — \"Back to subjects\" is inside " +
        "the article it unmounts, so pressing it left the student on <body>.",
    },
  ],
  "app/pack/[id]/page.tsx": [
    {
      how: "live-region",
      region: /<div role="status" aria-live="polite">\s*\{result && \(\(\) => \{/,
      why: "a graded recall answer is a verdict and two sentences, which is a thing to say.",
    },
    {
      how: "focus",
      arrival: /useFocusOnArrival<HTMLElement>\(studyPlan !== null && showPlan && !generatingPlan\)/,
      target: /<section ref=\{planRef\} tabIndex=\{-1\} aria-labelledby="pack-study-plan-title"/,
      why: "the plan is a day-by-day schedule, and Generate plan unmounts itself writing it.",
    },
  ],
  "app/quiz/[id]/page.tsx": [
    {
      how: "live-region",
      region: /<div role="status" aria-live="polite">\s*\{selected !== null && \(/,
      why:
        "right and wrong were told only in colour and a ✓, so the verdict is said here " +
        "as well as the explanation that only a wrong answer gets.",
    },
  ],
};

/** Every screen that asks one of the prose routes for an answer. */
function screensWithAnAnswer(): string[] {
  const found = new Set<string>();
  for (const [file, source] of sources()) {
    if (file.startsWith("app/api/")) continue;
    const code = withoutComments(source);
    if (PROSE_ROUTES.some((route) => code.includes(`"${route}"`))) found.add(file);
  }
  return [...found].sort();
}

test("every screen that answers in prose is on this list", () => {
  assert.deepEqual(screensWithAnAnswer(), Object.keys(ANNOUNCERS).sort());
});

test("and every answer on it is announced", () => {
  for (const [file, announcers] of Object.entries(ANNOUNCERS)) {
    const code = withoutComments(src(file));
    for (const a of announcers) {
      if (a.how === "live-region") {
        assert.match(code, a.region, `${file}: ${a.why}`);
      } else {
        assert.match(code, a.arrival, `${file}: ${a.why}`);
        assert.match(code, a.target, `${file}: the region focus is moved to`);
      }
    }
  }
});

test("the region is mounted before the answer, not with it", () => {
  // The whole mechanism. `{answer && <div role="status">…}` renders a region
  // that already has the answer inside it, and a live region announces changes
  // to itself — so that one is silent, and it reads in source exactly like the
  // one that works.
  for (const [file, announcers] of Object.entries(ANNOUNCERS)) {
    if (!announcers.some((a) => a.how === "live-region")) continue;
    const code = withoutComments(src(file));
    for (const m of [...code.matchAll(/role="status"/g)]) {
      const open = tag(code, code.lastIndexOf("<", m.index));
      assert.doesNotMatch(open, /\/>$/, `${file}: an empty region has nothing to announce`);
      // Nothing between `{` and the region's own `>` may be a condition: the
      // wrapper is unconditional, and only what goes inside it is not.
      const before = code.slice(code.lastIndexOf("\n", m.index), m.index);
      assert.doesNotMatch(before, /&&/, `${file}: the region itself must not be conditional`);
    }
  }
});

test("what focus lands on can be focused, and says what it is", () => {
  for (const [file, announcers] of Object.entries(ANNOUNCERS)) {
    const code = withoutComments(src(file));
    for (const a of announcers) {
      if (a.how !== "focus") continue;
      const at = code.search(a.target);
      const open = tag(code, at);
      // tabIndex={-1}, or .focus() on it does nothing at all and the student
      // stays on <body> with the page silently rearranged around them.
      assert.match(open, /tabIndex=\{-1\}/, `${file}: ${a.why}`);
      // And a name, or focusing it announces an unlabelled region.
      const labelled = open.match(/aria-labelledby="([\w-]+)"/);
      assert.ok(labelled, `${file}: a region focus lands on needs a name`);
      assert.match(code, new RegExp(`id="${labelled[1]}"`), `${file}: ${labelled[1]} names nothing`);
    }
  }
});

test("the hook only re-fires when the answer goes away and comes back", () => {
  // Passing the article itself would re-focus on every render that happened to
  // build a new object, which yanks a student out of whatever they moved on to.
  // A boolean fires on false → true, which is first arrival and Regenerate.
  const hook = withoutComments(src("lib/focus-on-arrival.ts"));
  assert.match(hook, /export function useFocusOnArrival<T extends HTMLElement>\(arrived: boolean\)/);
  assert.match(hook, /\}, \[arrived\]\);/);

  // On the *transition*, not the value. `if (arrived) focus()` also fires when
  // the condition was already true at mount, and the subject grid is what
  // /deepdive opens on — that version steals focus off the page heading and
  // past the skip link on load, which is the WCAG 3.2.1 failure this hook is
  // supposed to prevent. The seed has to be the value at mount, so the first
  // effect run can never look like an arrival.
  assert.match(hook, /const was = useRef\(arrived\);/, "seeded with the mount value, not false");
  assert.match(hook, /const justArrived = arrived && !was\.current;/);
  assert.match(hook, /was\.current = arrived;/, "and updated whichever way it went");
  assert.match(hook, /if \(justArrived\) ref\.current\?\.focus\(\);/);
});

test("the quiz says right or wrong in all nine languages", async () => {
  for (const locale of LOCALES) {
    const dict = (await import(`../lib/i18n/dictionaries/${locale}`)).default;
    const quiz = dict.quiz as Record<string, string>;
    for (const key of ["answerCorrect", "answerWrong"]) {
      assert.equal(typeof quiz[key], "string", `${locale} has no quiz.${key}`);
      assert.ok(quiz[key].trim().length > 0, `${locale}: quiz.${key} is blank`);
    }
    assert.notEqual(quiz.answerCorrect, quiz.answerWrong, `${locale}: both verdicts read the same`);
  }
});

test("no tick or cross on the quiz is left carrying the verdict", () => {
  // A ✓ is read out as "check mark", which is not a word anyone said. Every
  // one of them on this screen is either decoration, or a verdict — and a
  // verdict has to be in words, because the tinted border next to it isn't.
  // The mark has two spellings now: the literal glyph, and <Icon name="check">
  // — which is aria-hidden unless somebody passes `label`, at which point a
  // screen reader hears whatever the label says instead of the words below.
  const quiz = withoutComments(src("app/quiz/[id]/page.tsx"));
  const glyphs = [...quiz.matchAll(/[✓✗]/g)];
  const icons = [
    ...quiz.matchAll(/<Icon\b[^>]*name=(?:"(?:check|x)"|\{[^}]*"(?:check|x)"[^}]*\})[^>]*\/?>/g),
  ];
  assert.ok(glyphs.length + icons.length >= 4, "the quiz should still be drawing these");
  for (const m of glyphs) {
    const open = tag(quiz, quiz.lastIndexOf("<span", m.index));
    assert.match(open, /aria-hidden/, `a bare ${m[0]} at index ${m.index}`);
  }
  for (const m of icons) {
    assert.equal(
      /\blabel=/.test(m[0]),
      false,
      `a labelled verdict icon at index ${m.index} — the icon must stay decorative so the words carry the verdict`,
    );
  }
  // The results list is the one place the mark was the only marking, so the
  // verdict has to be spelled out beside it.
  assert.match(
    quiz,
    /<Icon name=\{isCorrect \? "check" : "x"\}[^>]*\/>\s*<span className="sr-only">\{isCorrect \? t\("quiz\.answerCorrect"\) : t\("quiz\.answerWrong"\)\}<\/span>/
  );
});
