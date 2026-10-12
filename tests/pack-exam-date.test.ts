/**
 * An exam date set from the row under a pack's header lands on its plan.
 *
 * The row reads "Set exam date to get your study plan". Saving a date there
 * removed the row and changed nothing else on screen: the section the date
 * unlocks — the countdown, Generate plan — mounts at the foot of the page,
 * measured 3,255 px below at 390x844 on an eight-card pack, with scrollY still
 * 0 and focus on <body>. A promise of a plan, then nothing.
 *
 * Three rules, read off the wiring because there is no DOM in this suite:
 *
 *  1. That row's Save, when the write succeeded, brings the plan's heading
 *     into view and puts focus on it. Asking `scrollBehavior()` how to move,
 *     like every other scroll (tests/motion-safe-scroll.test.ts).
 *  2. Only that row's Save. The plan section has its own (Change date), and
 *     the session summaries save a date mid-session; neither moves the page.
 *  3. On the sample, the date is also kept as the onboarding answer
 *     (lib/exam-intent.ts) so the first pack of their own gets it, and the row
 *     does not ask a student whose onboarding answer is already waiting.
 *  4. Once there is a date, the countdown and a button to the plan are drawn
 *     under the title. Before that, a pack with an exam two days off, or one
 *     already sat, opened on the same first screen as a pack with none.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { block, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/pack/[id]/page.tsx"));

/** The body of a function declared in the page, by the text that opens it. */
function body(opening: string): string {
  const at = PAGE.indexOf(opening);
  assert.notEqual(at, -1, `the pack page no longer declares \`${opening}\``);
  return block(PAGE, PAGE.indexOf("{", at + opening.length - 1));
}

const SAVE = body("async function saveExamDateHere(date: string = examInputHere): Promise<boolean> {");
const FROM_ROW = body("async function saveExamDateFromTopRow() {");
/** What "go to the plan" does, shared by the row's Save and the row's button. */
const GO = body("function goToPlanHeading(heading: HTMLElement | null) {");

/**
 * The row under the title once a date is set: the countdown and a way to the
 * plan, on the first screen instead of under every card.
 */
function examRow(): { at: number; jsx: string } {
  const at = PAGE.indexOf("{!editMode && userId && examDate && (");
  assert.notEqual(at, -1, "with a date set, nothing under the pack's header says so");
  return { at, jsx: block(PAGE, at) };
}

/** The row under the header: from its prompt to the Save beside its field. */
function topRow(): string {
  const from = PAGE.indexOf('t("pack.setExamPrompt")');
  assert.notEqual(from, -1, "the row that asks for an exam date is gone");
  const to = PAGE.indexOf('t("common.save")', from);
  return PAGE.slice(from, to);
}

/** The plan section: from its heading to the Save of its own date field. */
function planSection(): string {
  const from = PAGE.indexOf('id="pack-study-plan-title"');
  assert.notEqual(from, -1, "the plan section's heading has lost its id");
  const to = PAGE.indexOf('t("common.save")', from);
  return PAGE.slice(from, to);
}

/** The effect that follows a saved date to the plan. */
function followEffect(): string {
  const flag = PAGE.indexOf("followDateToPlan.current) return;");
  assert.notEqual(flag, -1, "no effect reads the flag the row raises");
  const open = PAGE.lastIndexOf("useEffect(() => {", flag);
  return block(PAGE, PAGE.indexOf("{", open));
}

test("the row's Save is the one that goes to the plan", () => {
  assert.match(topRow(), /onClick=\{\(\) => void saveExamDateFromTopRow\(\)\}/);
  assert.doesNotMatch(topRow(), /saveExamDateHere\(/, "the row saves without asking to be followed");
});

test("the flag is up before the write and down again when it was refused", () => {
  const raise = FROM_ROW.indexOf("followDateToPlan.current = true");
  const write = FROM_ROW.indexOf("await saveExamDateHere()");
  assert.ok(raise !== -1 && write !== -1, "the row's Save no longer raises the flag around the shared write");
  // The section mounts on the render `setExamDate` causes inside the await; a
  // flag raised after it is raised after the effect has already run.
  assert.ok(raise < write, "the flag is raised after the write, when the plan section has already mounted");
  assert.match(
    FROM_ROW,
    /if \(!\(await saveExamDateHere\(\)\)\) followDateToPlan\.current = false/,
    "a refused write leaves the flag up, so the next Save from anywhere moves the page",
  );
});

test("a followed save scrolls the plan's heading into view and focuses it", () => {
  const fx = followEffect();
  assert.match(fx, /if \(!examDate \|\| !followDateToPlan\.current\) return;/);
  assert.match(fx, /followDateToPlan\.current = false/, "the flag is never lowered, so every later date moves the page");
  assert.match(fx, /goToPlanHeading\(planHeadingRef\.current\)/, "the effect no longer goes to the plan's heading");
  assert.match(
    GO,
    /heading\.scrollIntoView\(\{ behavior: scrollBehavior\(\)/,
    "the plan is not brought into view, or is without asking how this reader wants a scroll to move",
  );
  assert.match(GO, /heading\.focus\(\{ preventScroll: true \}\)/, "focus stays on <body> after the row unmounts");
  // And it runs when the date arrives, which is when the section mounts.
  const at = PAGE.indexOf(fx) + fx.length;
  assert.match(PAGE.slice(at, at + 20), /^, \[examDate\]\);/);
});

test("a set exam date is counted down under the pack's title", () => {
  const { at, jsx } = examRow();
  // Under the title's line of counts and above the Study buttons. Not in the
  // ask row's place under those buttons: on a 320x568 phone they run to the
  // foot of the first screen, and a row there was measured 667 px down.
  const counts = PAGE.indexOf('t("pack.hardStat"');
  const study = PAGE.indexOf('t("pack.studyToday"', counts);
  assert.ok(counts !== -1 && study !== -1, "the title's counts or the Study button under them is gone");
  assert.ok(counts < at && at + jsx.length < study, "the countdown is not between the title and the Study buttons");
  assert.ok(at < PAGE.indexOf('t("pack.setExamPrompt")'), "the countdown has moved under the buttons, off a small phone's first screen");
  assert.match(jsx, /<ExamPill daysLeft=\{daysLeft\} \/>/, "the row draws something other than the shared pill");
  // The first screen and the plan section: two, and the plan's was the only one.
  assert.equal([...PAGE.matchAll(/<ExamPill\b/g)].length, 2, "the pack page draws the pill once, or a third time");
  assert.ok(PAGE.indexOf('id="pack-study-plan-title"') > at + jsx.length, "the plan section is above the row that leads to it");
});

test("the button beside the countdown goes to the plan the way the row's Save did", () => {
  const { jsx } = examRow();
  const at = jsx.indexOf("<button");
  assert.notEqual(at, -1, "the countdown has no way to the plan beside it");
  const button = tag(jsx, at);
  assert.match(button, /onClick=\{\(\) => goToPlanHeading\(planHeadingRef\.current\)\}/);
  assert.match(button, /\bmin-h-11\b/, "the button is shorter than a 44 px tap area");
  assert.match(jsx.slice(at), /\{t\("pack\.studyPlan"\)\}/, "the button is not named for the section it goes to");
  // And where it goes is the heading itself: scrolled to, then focused without
  // a second jump.
  assert.match(GO, /if \(!heading\) return;/);
  assert.ok(
    GO.indexOf("heading.scrollIntoView(") < GO.indexOf("heading.focus({ preventScroll: true })"),
    "focus lands before the scroll, so the page jumps and the scroll has nothing to do",
  );
});

test("the heading can take that focus", () => {
  const at = PAGE.lastIndexOf("<h2", PAGE.indexOf('id="pack-study-plan-title"'));
  const h2 = tag(PAGE, at);
  assert.match(h2, /id="pack-study-plan-title"/);
  assert.match(h2, /ref=\{planHeadingRef\}/);
  assert.match(h2, /tabIndex=\{-1\}/, "a heading without tabIndex cannot be focused from script");
});

test("the plan section's own Save does not move the page", () => {
  const section = planSection();
  assert.match(section, /onClick=\{\(\) => void saveExamDateHere\(\)\}/);
  assert.doesNotMatch(section, /saveExamDateFromTopRow/);
  // Nor does the shared write raise the flag for everybody.
  assert.doesNotMatch(SAVE, /followDateToPlan/);
});

test("a date saved on the sample is kept for the first pack of their own", () => {
  const stored = SAVE.indexOf("setExamDate(date);");
  // Only while the sample is their one pack: tests/exam-intent.test.ts.
  const kept = SAVE.indexOf("if (isSample && ownsOtherPack === false) saveExamIntent(userId, date);");
  assert.notEqual(kept, -1, "the sample's date never reaches the place /upload reads");
  // After the refusal's early return: a date the server did not take is not
  // one to carry forward.
  assert.ok(SAVE.indexOf("return false;", SAVE.indexOf("if (error)")) < kept && stored < kept);
  assert.match(src("app/upload/page.tsx"), /readExamIntent\(/, "/upload no longer reads the intent this keeps");
});

test("the sample does not ask again while the onboarding answer is waiting", () => {
  const prompt = PAGE.indexOf('t("pack.setExamPrompt")');
  const guard = PAGE.lastIndexOf("{!editMode && userId && !examDate", prompt);
  assert.notEqual(guard, -1);
  assert.match(
    PAGE.slice(guard, guard + 120),
    /^\{!editMode && userId && !examDate && !\(isSample && examIntentHeld\) && \(/,
    "the row is offered on the sample whatever this browser is holding",
  );
  // Read in an effect into state, never during render: the browser's store has no
  // value on the server and the first client render has to match it.
  const reads = [...PAGE.matchAll(/readExamIntent\(/g)];
  assert.equal(reads.length, 1, "the intent is read in more than one place on the pack page");
  const open = PAGE.lastIndexOf("useEffect(() => {", reads[0].index);
  const fx = block(PAGE, PAGE.indexOf("{", open));
  assert.ok(fx.includes("setExamIntentHeld(readExamIntent(userId) !== null);"), "the read is not inside an effect");
  // Spelled as one negation of both, not `!isSample`: tests/share-prompt.test.ts
  // counts the places the sample marker refuses something, and this is not one.
  assert.match(fx, /if \(!\(isSample && userId\)\) return;/, "a pack that is not the sample reads the intent too");
});
