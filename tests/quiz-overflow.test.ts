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
import { withoutComments, withoutCssComments } from "./strip-comments";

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
  const text = classes(page, /<span className="([^"]*)"><ModelProse text=\{option\} \/><\/span>/, "the option text");
  assert.ok(text.includes("min-w-0"), "a flex child will not shrink below its longest word without min-w-0");
  assert.ok(text.includes("wrap-anywhere"), "one long word, or Korean with no spaces, does not break");
  // The letter chip and the verdict glyph give up no room to a long option.
  assert.match(page, /<div className="mono h-6 w-6 [^"]*\bshrink-0\b/);
  assert.match(page, /className="study-fx-check ml-auto shrink-0"/);
  assert.match(page, /<Icon name="x" size=\{19\} weight=\{2\.25\} className="ml-auto shrink-0" \/>/);
});

test("the question breaks a word wider than its panel", () => {
  const h2 = classes(page, /<h2 [^>]*?className="([^"]*)"[^>]*>\s*<ModelProse text=\{questions\[current\]\.question\} \/>/, "the question");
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
    [/<p className="([^"]*)"[^>]*><ModelProse text=\{q\.question\} \/><\/p>/, "the question"],
    [/<p className="([^"]*)"[^>]*>\s*\{t\("quiz\.yourAnswer"/, "your answer"],
    [/<p className="([^"]*)"[^>]*>\s*\{t\("quiz\.correctLabel", \{ answer: plainAnswer\(q\.options\[q\.correct\]\) \}\)\}/, "the correct answer"],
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
  assert.match(page, /<button ref=\{nextRef\} onClick=\{handleNext\}\s+className="btn-glow relative px-5 py-2\.5 w-full text-sm [^"]*" onKeyDown=\{holdNext\}>/);
});

/** Tailwind's spacing scale: `py-3` is 12 px, `px-4` is 16. */
const px = (step: string) => Number(step) * 4;

test("no part of the phone's Next row is a gap a tap can fall through to the tab bar", () => {
  // Measured before this pin, in headless Chrome with touch on: at 375x667,
  // 390x664 and 390x844 three of the twelve taps in the strip under Next
  // opened /upload, and at 320x568 nine of the twelve did nothing. The strip
  // is the row's own padding, which nothing in it could be pressed through.
  const m = /\{selected !== null && \(\s*<div className="([^"]*)"\s*style=\{\{ background: S\.bg \}\}>\s*<button ref=\{nextRef\} onClick=\{handleNext\}\s+className="([^"]*)"/.exec(page);
  assert.ok(m, "the Next row is not where this test looks for it");
  const row = m[1].split(/\s+/), button = m[2].split(/\s+/);

  // How much of the row is padding, on a phone.
  const pad = { x: 0, top: 0, bottom: 0 };
  for (const c of row) {
    const p = /^max-md:p([xytb]?)-(\d+(?:\.\d+)?)$/.exec(c);
    if (!p) continue;
    const n = px(p[2]);
    if (p[1] === "" || p[1] === "x") pad.x = n;
    if (p[1] === "" || p[1] === "y" || p[1] === "t") pad.top = n;
    if (p[1] === "" || p[1] === "y" || p[1] === "b") pad.bottom = n;
  }
  assert.ok(row.includes("max-md:sticky"), "the row is no longer pinned; this test is about the pinned one");

  // The button reaches over all of it. `after` is placed from the button's
  // padding box, so it has the button's 1 px border to cross as well.
  const css = withoutCssComments(src("app/globals.css"));
  assert.match(css, /\.btn-glow \{\s*border: 1px solid transparent;/, ".btn-glow's border changed; the overlay is measured from inside it");
  const BORDER = 1;
  assert.ok(button.includes("relative"), "the overlay is positioned against something other than the button");
  assert.ok(button.includes("max-md:after:absolute"), "the button has no overlay on a phone");
  assert.ok(button.includes("max-md:after:content-['']"), "an `after` with no content is not drawn, and cannot be pressed");
  const reach = { x: 0, y: 0 };
  for (const c of button) {
    const r = /^max-md:after:-inset(?:-([xy]))?-\[(\d+)px\]$/.exec(c);
    if (!r) continue;
    if (r[1] !== "y") reach.x = Number(r[2]);
    if (r[1] !== "x") reach.y = Number(r[2]);
  }
  assert.ok(pad.bottom === 0 || reach.y >= pad.bottom + BORDER,
    `${pad.bottom} px under Next, directly above the tab bar, belong to no button (the overlay reaches ${reach.y})`);
  assert.ok(pad.top === 0 || reach.y >= pad.top + BORDER, `${pad.top} px above Next belong to no button`);
  assert.ok(pad.x === 0 || reach.x >= pad.x + BORDER, `${pad.x} px beside Next belong to no button`);
  // And no further: one pixel past the row at the bottom would be the tab bar's.
  assert.ok(reach.y <= pad.bottom + BORDER, "the overlay hangs over the tab bar");
  assert.ok(reach.x <= pad.x + BORDER, "the overlay is wider than the screen");
  // Nothing clips it, and nothing on a desktop grows.
  assert.ok(!button.some((c) => /overflow-(hidden|clip)/.test(c)), "the button clips its own overlay");
  assert.ok(!button.some((c) => /^after:/.test(c)), "the overlay is on at every width; a desktop Next has no row to cover");
});

test("the results screen holds the streak pill's room while a signed-in student's streak is read", () => {
  // Measured before this pin: the pill landed a second or two after the
  // results did and the Review list and the action row under it dropped 62 px
  // (one layout shift of 0.03 to 0.04 at 390x844 and 320x568, en, ko and si).
  const results = page.slice(page.indexOf("{finished && ("));
  const box = results.indexOf("<div data-streak-box ");
  const pill = results.indexOf("{streak !== null && streak > 0 && (");
  const room = results.indexOf("{streakBox && (");
  const review = results.indexOf('t("quiz.review")');
  assert.ok(box >= 0, "the streak pill has no box of its own");
  assert.ok(box < pill && pill < room && room < review, "the pill and its room are not inside the box, above the Review list");

  // The box takes its margin and its grid only when there is something in it,
  // so a signed-out results screen is spaced as it always was.
  assert.match(results.slice(box), /^<div data-streak-box className=\{streakBox \? "mt-6 grid justify-items-center" : undefined\}>/);
  // Room while the read is out, for a signed-in student only, and for as long
  // as the pill is drawn.
  assert.match(page, /const streakBox = \(userId !== null && streakDue\) \|\| \(streak !== null && streak > 0\);/);
  // The read is out from the press that ends the quiz until it settles, and
  // only that press starts it: a finished run picked back up never asks.
  assert.match(page, /const \[streakDue, setStreakDue\] = useState\(false\);/);
  assert.match(page, /setFinished\(true\);\s*if \(userId\) \{\s*setStreakDue\(true\);\s*void showStreak\(userId\)\.finally\(\(\) => setStreakDue\(false\)\);\s*\}/);
  assert.equal(page.split("setStreakDue(true)").length - 1, 1);

  // The room is the pill, unseen and unspoken, in the pill's own cell.
  const sizer = /^\{streakBox && \(\s*<div aria-hidden data-streak-room\s+className="([^"]*)">\s*<span>\{t\("quiz\.streakSafe", \{ count: STREAK_ROOM \}\)\}<\/span>\s*<\/div>\s*\)\}\s*<\/div>/.exec(results.slice(room));
  assert.ok(sizer, "the room is not a hidden copy of the pill's own sentence");
  const real = /^\{streak !== null && streak > 0 && \(\s*<div className="([^"]*)"/.exec(results.slice(pill));
  assert.ok(real, "the pill is not where this test looks for it");
  const roomCls = sizer[1].split(/\s+/), pillCls = real[1].split(/\s+/);
  assert.ok(roomCls.includes("invisible"), "the room can be seen");
  for (const cls of [roomCls, pillCls]) {
    assert.ok(cls.includes("col-start-1") && cls.includes("row-start-1"), "the pill and its room are in different cells, so the box is as tall as both");
    assert.ok(!cls.some((c) => /^m[tby]?-/.test(c)), "a margin inside the box; the box carries it");
  }
  // Same box model: the pill's padding and text size, and a border to match
  // the 1 px one the pill draws inline.
  for (const c of pillCls.filter((c) => /^(p[xy]?-|text-|gap-|inline-flex$|items-)/.test(c))) {
    assert.ok(roomCls.includes(c), `the room lost ${c}, and is not the pill's size`);
  }
  assert.ok(roomCls.includes("border") && roomCls.includes("border-transparent"));
  assert.match(page, /\nconst STREAK_ROOM = (\d{3});\n/, "the room is sized for a streak shorter than three figures");
});

test("a wrong pick brings the answer panel into view once, since Next no longer does", () => {
  assert.match(page, /const missedHere = answeredHere && asking && selected !== null && selected !== questions\[current\]\?\.correct;/);
  assert.match(page, /useEffect\(\(\) => \{\s*if \(missedHere\) explainBox\.current\?\.scrollIntoView\(\{ block: "nearest" \}\);\s*\}, \[missedHere, current\]\);/);
  // No `behavior`: an explicit "smooth" walks past the reduced-motion rule.
  assert.doesNotMatch(page, /scrollIntoView\(\{[^}]*behavior/);
  // Clear of the pinned bar and the nav under it.
  assert.match(page, /<div ref=\{explainBox\} className="mb-4 scroll-mb-36 rounded-xl p-4"/);
});
