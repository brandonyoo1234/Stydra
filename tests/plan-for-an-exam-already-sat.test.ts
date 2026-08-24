/**
 * A study plan is a schedule of the days between now and the exam. Once the
 * exam has been sat there are none.
 *
 * The pack screen went on offering one anyway. `<ExamPill>` drew a red "Exam
 * over" and, in the same flex row, a primary-coloured "Generate plan →" — and
 * pressing it sent the request with a negative `daysLeft`, which
 * `studyPlanDays` clamps to one. A model call and a slice of the month the
 * student is allowed bought a one-day cram plan for a paper already written.
 * `readStudyPlan` then threw that plan away the next morning for having run out
 * of days and the button came back, so the same worthless plan could be bought
 * again every time the pack was opened. The app already held it worthless while
 * still selling it.
 *
 * The rule is checked from both ends. On the source: every control whose press
 * spends a model call on a plan — found by walking out from the request, not by
 * being listed here — has to sit under the same reading of the clock the pill
 * beside it is drawn from, and the function behind them has to refuse before it
 * spends anything. On the arithmetic: a seeded corpus of exam dates and clock
 * readings, stepped over month and year and daylight-saving boundaries, where
 * the answer is known independently — the exam is over exactly when its
 * calendar day is behind today's.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { blockEnd, closeParen, guardsAt, src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { examUrgency, getDaysUntilExam, studyPlanDays } from "../lib/spaced-repetition";

const PAGE = withoutComments(src("app/pack/[id]/page.tsx"));

/** Where the study plan is bought. */
const REQUEST = '"/api/study-plan"';

/* --------------------------------------------------------------- the rule */

/**
 * The identifier this screen binds "the exam has been sat" to.
 *
 * Read out of the file rather than assumed, and required to be a reading of
 * `examUrgency(daysLeft)` — the same call, on the same binding, that
 * `<ExamPill>` is handed and that tints the card around it. Two ways of asking
 * whether the exam has happened is one way too many: the day they disagree is
 * the day a red pill sits next to a button offering to plan for it.
 */
function overBinding(source: string): string | null {
  return /const (\w+) = examUrgency\(daysLeft\) === "over"/.exec(source)?.[1] ?? null;
}

/** The innermost named function whose body contains `at`. */
function enclosing(source: string, at: number): { name: string; body: string } | null {
  let best: { name: string; body: string; open: number } | null = null;
  for (const m of source.matchAll(/\bfunction (\w+)\s*\(/g)) {
    if (m.index > at) break;
    const open = source.indexOf("{", closeParen(source, source.indexOf("(", m.index)));
    if (open < 0 || open > at) continue;
    const end = blockEnd(source, open);
    if (end <= at) continue;
    if (!best || open > best.open) best = { name: m[1], body: source.slice(open, end), open };
  }
  return best && { name: best.name, body: best.body };
}

/**
 * Every identifier on this screen whose press spends a model call on a plan.
 *
 * Walked out from the request rather than listed, through however many
 * single-flight wrappers stand between the fetch and the `onClick`. A second
 * button wired to a second function that posts to the same route is in this set
 * on the day it is written, which is the only way a rule about "every control
 * that spends" can stay true of a file that keeps growing.
 */
function spenders(source: string): Set<string> {
  const out = new Set<string>();
  for (let at = source.indexOf(REQUEST); at >= 0; at = source.indexOf(REQUEST, at + 1)) {
    const fn = enclosing(source, at);
    if (fn) out.add(fn.name);
  }
  let grew = true;
  while (grew) {
    grew = false;
    for (const m of source.matchAll(/\bconst (\w+) = (?:useSingleFlight\()?(\w+)\)?;/g)) {
      if (out.has(m[2]) && !out.has(m[1])) { out.add(m[1]); grew = true; }
    }
  }
  return out;
}

/**
 * Does this function turn back before it reaches the request?
 *
 * Position matters more than wording: a check that reads the same but sits
 * below the `fetch` has already spent the call it was meant to save.
 */
function refusesBeforeSpending(body: string): boolean {
  const spend = body.indexOf(REQUEST);
  const guard = /examUrgency\(.*\) === "over"\)\s*\{[^{}]*\breturn\b/.exec(body);
  return spend >= 0 && guard !== null && guard.index < spend;
}

/**
 * What is wrong with the plan controls on this screen, or null.
 *
 * A pure predicate with its own counterexamples below, because a rule that only
 * ever meets the source it was written against is a rule that can be weakened
 * without anything noticing.
 */
function planFault(source: string): string | null {
  const over = overBinding(source);
  if (!over) return "nothing on this screen reads whether the exam has been sat";
  const spend = spenders(source);
  if (spend.size === 0) return "nothing on this screen asks for a study plan";

  let controls = 0;
  for (const m of source.matchAll(/onClick=\{(\w+)\}/g)) {
    if (!spend.has(m[1])) continue;
    controls++;
    const guards = guardsAt(source, m.index);
    if (!guards.some((head) => new RegExp(`!${over}\\b`).test(head))) {
      return `a button calling \`${m[1]}\` is offered for an exam that has been sat`;
    }
  }
  if (controls === 0) return "no button on this screen is wired to the study plan";

  for (const name of spend) {
    const at = source.search(new RegExp(`\\bfunction ${name}\\s*\\(`));
    if (at < 0) continue;
    const fn = enclosing(source, source.indexOf(REQUEST, at));
    if (fn?.name !== name) continue;
    if (!refusesBeforeSpending(fn.body)) {
      return `\`${name}\` spends the call without checking the exam is still to come`;
    }
  }
  return null;
}

/* ------------------------------------------------- the counterexamples */

/** A synthetic plan panel, one knob per way of getting this wrong. */
function screen({
  binding = 'const examOver = examUrgency(daysLeft) === "over";',
  guard = 'if (examUrgency(getDaysUntilExam(examDate)) === "over") { setSettingExamHere(true); return; }',
  gate = "!studyPlan && !generatingPlan && !examOver &&",
  regenerate = "{!examOver && (<button onClick={generateStudyPlan}>Regenerate</button>)}",
  spend = `const res = await fetchWithDeadline(${REQUEST}, { method: "POST" });`,
} = {}): string {
  return `
function Screen() {
  const daysLeft = examDate ? getDaysUntilExam(examDate) : null;
  const isUrgent = examUrgency(daysLeft) === "soon";
  ${binding}
  const generateStudyPlan = useSingleFlight(runGenerateStudyPlan);
  async function runGenerateStudyPlan() {
    if (!examDate) return;
    ${guard}
    ${spend}
  }
  return (<div>
    <ExamPill daysLeft={daysLeft} />
    {${gate} (
      <button onClick={generateStudyPlan}>Generate plan</button>
    )}
    ${regenerate}
  </div>);
}
`;
}

test("the rule can tell a panel that stops selling from one that keeps selling", () => {
  assert.equal(planFault(screen()), null);

  assert.match(
    planFault(screen({ gate: "!studyPlan && !generatingPlan &&" })) ?? "",
    /offered for an exam that has been sat/,
    "the Generate button beside a red “Exam over” pill is what this whole test is about"
  );
  assert.match(
    planFault(screen({ regenerate: "<button onClick={generateStudyPlan}>Regenerate</button>" })) ?? "",
    /offered for an exam that has been sat/,
    "Regenerate spends exactly what Generate spends, so gating one of the two gates nothing"
  );
  assert.match(
    planFault(screen({ guard: "" })) ?? "",
    /without checking the exam is still to come/,
    "a panel drawn before midnight is still on screen after it, and its buttons still work"
  );
  assert.match(
    planFault(screen({
      guard: "",
      spend: `const res = await fetchWithDeadline(${REQUEST}, { method: "POST" });\n    if (examUrgency(getDaysUntilExam(examDate)) === "over") { return; }`,
    })) ?? "",
    /without checking the exam is still to come/,
    "a check below the fetch has already paid for the answer it was meant to refuse"
  );
  assert.match(
    planFault(screen({ binding: "" })) ?? "",
    /reads whether the exam has been sat/,
    "a gate on a name nothing binds is a gate on undefined"
  );
  assert.match(
    planFault(screen({ binding: "const examOver = daysLeft !== null && daysLeft < 0;" })) ?? "",
    /reads whether the exam has been sat/,
    "re-deriving the rule beside the pill is how the pill and the button come to disagree"
  );
  assert.equal(
    planFault(screen({
      binding: 'const finished = examUrgency(daysLeft) === "over";',
      gate: "!studyPlan && !generatingPlan && !finished &&",
      regenerate: "{!finished && (<button onClick={generateStudyPlan}>Regenerate</button>)}",
    })),
    null,
    "the rule is about which reading of the clock gates the button, not what it is called"
  );
  assert.match(
    planFault(screen({ spend: 'const res = await fetch("/api/summary");' })) ?? "",
    /nothing on this screen asks for a study plan/,
    "a file this rule cannot find the request in is a file it is not checking"
  );
});

test("the pack screen offers no study plan for an exam that has been sat", () => {
  assert.match(PAGE, /<ExamPill daysLeft=\{daysLeft\} \/>/, "the pack screen no longer draws the exam pill");
  const spend = spenders(PAGE);
  assert.ok(spend.size >= 2, `expected the plan request and its single-flight wrapper, found ${[...spend].join(", ") || "none"}`);
  const wired = [...PAGE.matchAll(/onClick=\{(\w+)\}/g)].filter((m) => spend.has(m[1]));
  assert.ok(wired.length >= 2, `expected Generate and Regenerate to both be found, found ${wired.length}`);
  assert.equal(planFault(PAGE), null);
});

/* ------------------------------------------------------------- the corpus */

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * An exam date and a clock reading, and the number of days between them.
 *
 * The offset is the oracle: the date is built by stepping the calendar that
 * many days from the day `now` falls on, so the Date constructor does the
 * carrying over month ends, leap days, year boundaries and the two nights a
 * year that are not twenty-four hours long. Nothing here re-implements
 * `getDaysUntilExam` — it says what the answer has to be and lets the
 * calendar work out what date produces it.
 */
function cases(): { examDate: string; now: Date; offset: number }[] {
  const r = rng(20260820);
  const out: { examDate: string; now: Date; offset: number }[] = [];
  for (let i = 0; i < 400; i++) {
    const now = new Date(
      2024 + Math.floor(r() * 4),
      Math.floor(r() * 12),
      1 + Math.floor(r() * 31),
      Math.floor(r() * 24),
      Math.floor(r() * 60),
    );
    // Weighted towards the boundary: -1, 0 and 1 are where a rule about
    // "already sat" is got wrong, and a uniform draw over a year would land
    // on them a handful of times in four hundred.
    const offset = r() < 0.35 ? Math.floor(r() * 9) - 4 : Math.floor(r() * 801) - 400;
    const e = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    out.push({ examDate: `${e.getFullYear()}-${pad(e.getMonth() + 1)}-${pad(e.getDate())}`, now, offset });
  }
  return out;
}

test("the corpus is stepped over the boundaries a date rule is got wrong on", () => {
  const all = cases();
  const count = (p: (c: { offset: number }) => boolean) => all.filter(p).length;
  assert.ok(count((c) => c.offset < 0) >= 80, "no exams in the past is no test at all");
  assert.ok(count((c) => c.offset === 0) >= 10, "the exam being today is the boundary this rule turns on");
  assert.ok(count((c) => c.offset === -1) >= 10, "yesterday is the first day the answer changes");
  assert.ok(count((c) => c.offset > 0 && c.offset <= 3) >= 10, "the urgent days have to be told apart from the gone ones");
  assert.ok(count((c) => c.offset > 3) >= 80, "a plan for an exam weeks out is the case that must keep working");
  assert.ok(
    all.some((c) => c.examDate.slice(0, 4) !== String(c.now.getFullYear())),
    "nothing in this corpus crosses a year boundary"
  );
  assert.ok(
    all.some((c) => Number(c.examDate.slice(5, 7)) !== c.now.getMonth() + 1 && c.examDate.slice(0, 4) === String(c.now.getFullYear())),
    "nothing in this corpus crosses a month boundary"
  );
});

test("the exam is over exactly when its day is behind today, whatever the clock says", () => {
  for (const { examDate, now, offset } of cases()) {
    const days = getDaysUntilExam(examDate, now);
    assert.equal(days, offset, `${examDate} is ${offset} days from ${now.toString()}`);
    assert.equal(
      examUrgency(days) === "over",
      offset < 0,
      `${examDate} at ${now.toString()}: the panel and the pill disagree about whether the exam has been`
    );
  }
});

test("a plan fits in the days left exactly when the exam has not been sat", () => {
  let over = 0;
  for (const { examDate, now } of cases()) {
    const days = getDaysUntilExam(examDate, now);
    // Day 1 of a plan is today and the last day it can name is the exam day
    // itself, so a plan of `studyPlanDays(days)` days fits when it is no longer
    // than `days + 1`. That is the whole reason the button is gated: for an
    // exam already sat there is no length that fits, and the clamp in
    // `studyPlanDays` hands back a one-day plan rather than admitting it.
    assert.equal(
      studyPlanDays(days) <= days + 1,
      examUrgency(days) !== "over",
      `${examDate} at ${now.toString()}: ${studyPlanDays(days)} days planned against ${days} left`
    );
    if (examUrgency(days) !== "over") continue;
    over++;
    assert.equal(
      studyPlanDays(days),
      1,
      `${examDate}: ${days} days clamps to one, which is a cram plan for a paper already written`
    );
  }
  assert.ok(over >= 80, "the corpus stopped containing exams that have been sat");
});
