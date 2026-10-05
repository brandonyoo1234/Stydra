/**
 * A quiz that fits a phone whatever the words are.
 *
 * Measured in headless Chrome at 320 and 390 px before this file existed: one
 * 60-character word in a question's options made the page 477 px wide, and a
 * line of Korean with no spaces (`:lang(ko)` is `word-break: keep-all`, so it
 * is one word) made it 808. The whole screen scrolled sideways, and the Next
 * button sat under the fold and under the bottom nav while the explanation
 * loaded (y 921 on a 568 px screen).
 *
 * None of that shows in a type check, and a browser is not part of `npm test`,
 * so this pins the classes the measurement depended on. Each assertion names
 * what the screen did without it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { withoutComments } from "./strip-comments";

const src = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
const page = withoutComments(src("app/quiz/[id]/page.tsx"));
const panel = withoutComments(src("components/study-fx/ExplainPanel.tsx"));

/** The class list of the first element whose opening tag matches. */
function classes(source: string, tag: RegExp, why: string): string[] {
  const m = tag.exec(source);
  assert.ok(m, `${why}: the element is not where this test looks for it`);
  return m[1].split(/\s+/);
}

test("an option's words break inside the button and its row may shrink to it", () => {
  const row = classes(page, /<div className="([^"]*)">\s*<div className="mono h-6 w-6 /, "the option row");
  assert.ok(row.includes("flex") && row.includes("min-w-0"), "a flex row sized to its longest word pushes the button past the screen");
  const text = classes(page, /<span className="([^"]*)">\{option\}<\/span>/, "the option text");
  assert.ok(text.includes("min-w-0"), "a flex child will not shrink below its longest word without min-w-0");
  assert.ok(text.includes("wrap-anywhere"), "one long word, or Korean with no spaces, does not break");
  // The letter chip and the verdict glyph give up no room to a long option.
  assert.match(page, /<div className="mono h-6 w-6 [^"]*\bshrink-0\b/);
  assert.match(page, /className="study-fx-check ml-auto shrink-0"/);
  assert.match(page, /<Icon name="x" size=\{19\} weight=\{2\.25\} className="ml-auto shrink-0" \/>/);
});

test("the question breaks a word wider than its panel", () => {
  const h2 = classes(page, /<h2 className="([^"]*)"[^>]*>\s*\{questions\[current\]\.question\}/, "the question");
  assert.ok(h2.includes("wrap-anywhere"));
});

test("the right answer and the explanation stay inside the panel", () => {
  const answer = classes(panel, /<p className="([^"]*)"[^>]*>\s*<span className="label[^"]*"[^>]*>\{t\("quiz\.theAnswer"\)\}/, "the answer line");
  assert.ok(answer.includes("min-w-0") && answer.includes("wrap-anywhere"));
  const why = classes(panel, /<p className="([^"]*)"[^>]*>\s*\{explanation\}/, "the explanation");
  assert.ok(why.includes("wrap-anywhere"));
});

test("the results list breaks long questions and answers too", () => {
  const list = page.slice(page.indexOf("{questions.map((q, i) => {"));
  assert.match(list, /className="mt-0\.5 shrink-0"/, "the glyph is squeezed by a long question");
  assert.match(list, /<div className="min-w-0 flex-1">/);
  for (const [tag, why] of [
    [/<p className="([^"]*)"[^>]*>\{q\.question\}<\/p>/, "the question"],
    [/<p className="([^"]*)"[^>]*>\s*\{t\("quiz\.yourAnswer"/, "your answer"],
    [/<p className="([^"]*)"[^>]*>\s*\{t\("quiz\.correctLabel", \{ answer: q\.options\[q\.correct\] \}\)\}/, "the correct answer"],
  ] as const) {
    assert.ok(classes(list, tag, why).includes("wrap-anywhere"), `${why} in the results list does not break`);
  }
});

test("Next is pinned above the bottom nav on a phone, from the press on", () => {
  const bar = /\{selected !== null && \(\s*<div className="([^"]*)"\s*style=\{\{ background: S\.bg \}\}>\s*<button ref=\{nextRef\} onClick=\{handleNext\}/.exec(page);
  assert.ok(bar, "the Next button has no bar of its own: it is back under the fold while the explanation loads");
  const cls = bar[1].split(/\s+/);
  // The same offset the review's rating row uses: the nav is 4rem and a 1px
  // border over the safe-area inset.
  for (const c of ["max-md:sticky", "max-md:bottom-[calc(4rem+1px+var(--safe-bottom))]", "max-md:z-10", "max-md:-mx-4", "max-md:px-4"]) {
    assert.ok(cls.includes(c), `the bar lost ${c}`);
  }
  assert.ok(src("components/ReviewSession.tsx").includes("max-md:sticky max-md:bottom-[calc(4rem+1px+var(--safe-bottom))]"), "the review's bar moved; this one copies it");
  // 44px: py-2.5 around a text-sm line, on .btn-glow, as before.
  assert.match(page, /<button ref=\{nextRef\} onClick=\{handleNext\} disabled=\{loadingExplanation\}\s+className="btn-glow px-5 py-2\.5 w-full text-sm disabled:opacity-50">/);
});

test("a wrong pick brings the answer panel into view once, since Next no longer does", () => {
  assert.match(page, /const missedHere = answeredHere && asking && selected !== null && selected !== questions\[current\]\?\.correct;/);
  assert.match(page, /useEffect\(\(\) => \{\s*if \(missedHere\) explainBox\.current\?\.scrollIntoView\(\{ block: "nearest" \}\);\s*\}, \[missedHere, current\]\);/);
  // No `behavior`: an explicit "smooth" walks past the reduced-motion rule.
  assert.doesNotMatch(page, /scrollIntoView\(\{[^}]*behavior/);
  // Clear of the pinned bar and the nav under it.
  assert.match(page, /<div ref=\{explainBox\} className="mb-4 scroll-mb-36 rounded-xl p-4"/);
});
