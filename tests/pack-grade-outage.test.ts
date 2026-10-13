import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { apiErrorMessage, apiTextOr } from "../lib/api-response";
import { isAiOutageCode } from "../lib/use-ai-health";
import en from "../lib/i18n/dictionaries/en";
import { withoutComments } from "./strip-comments";

// Write mode and the study plan while the AI is not answering us.
//
// A failed grade drew the outage sentence, "Try again in a moment", above
// three buttons that grade the answer without any AI, on a screen whose Check
// button is gone once there is a result: there was no again, and nothing said
// whose side the failure was on. The plan pane dropped the code and said only
// that the AI could not be reached. Both now keep the code, ask the health
// route once, and draw the line every other AI screen draws.
//
// The two branches are read out of the page and run here with the real
// `apiErrorMessage` and `isAiOutageCode`, so the test is of what a reply does.

const SOURCE = withoutComments(readFileSync(join(process.cwd(), "app/pack/[id]/page.tsx"), "utf8"));
const RECALL = SOURCE.slice(SOURCE.indexOf("function RecallMode("), SOURCE.indexOf("function StudyPlanText("));
const SCREEN = SOURCE.slice(SOURCE.indexOf("function PackScreen("));

const t = (key: string) => key;
const VERDICTS = ["correct", "partial", "incorrect"] as const;
type Reply = { ok: true; data: { verdict?: string | null; feedback?: string; plan?: string; truncated?: boolean } }
  | { ok: false; status: number; code?: string; error?: string; vars?: Record<string, string | number> };

const GRADE = /const r = await readApi<\{ verdict\?: string \| null; feedback\?: string \}>\(res\);([\s\S]*?)\} catch \(err\) \{/;

/** What one reply from /api/grade puts on the screen. */
function graded(r: Reply): { verdict: string | null; feedback: string; outage: boolean } {
  const found = RECALL.match(GRADE);
  assert.ok(found, "RecallMode reads /api/grade through readApi and branches on the reply");
  const body = `let verdict = null; let feedback = ""; let outage = false;${found[1]} return { verdict, feedback, outage };`;
  return new Function("r", "t", "VERDICTS", "apiTextOr", "apiErrorMessage", "isAiOutageCode", body)(r, t, VERDICTS, apiTextOr, apiErrorMessage, isAiOutageCode);
}

test("the grader is down: the screen says grade it yourself, not try again, and remembers it was an outage", () => {
  for (const code of ["ai_unavailable", "ai_busy"]) {
    assert.deepEqual(graded({ ok: false, status: 502, code, error: "The AI did not answer." }), { verdict: null, feedback: "pack.gradeFailed", outage: true }, code);
  }
});

test("the sentence it uses has no again in it, and the one it replaces did", () => {
  assert.doesNotMatch(en.pack.gradeFailed, /again/i);
  assert.match(en.pack.gradeFailed, /model answer/);
  assert.match(en.errors.aiUnavailable, /again/i);
});

test("a refusal that is the student's own keeps its own sentence and is not an outage", () => {
  assert.deepEqual(graded({ ok: false, status: 429, code: "rate_month", error: "Monthly limit." }), { verdict: null, feedback: "errors.rateMonth", outage: false });
  // A code this build does not know, and a failure with no code at all.
  assert.deepEqual(graded({ ok: false, status: 400, code: "not_a_code", error: "Too long." }), { verdict: null, feedback: "Too long.", outage: false });
  assert.deepEqual(graded({ ok: false, status: 418 }), { verdict: null, feedback: "pack.gradeFailed", outage: false });
});

test("a graded answer is untouched: its verdict, its words, no outage", () => {
  assert.deepEqual(graded({ ok: true, data: { verdict: "partial", feedback: "Nearly." } }), { verdict: "partial", feedback: "Nearly.", outage: false });
  assert.deepEqual(graded({ ok: true, data: { verdict: null } }), { verdict: null, feedback: "pack.gradeFailed", outage: false });
});

test("the outage is kept on the result, and health is asked only for a result that has one", () => {
  assert.match(RECALL, /useState<\{ verdict: Verdict \| null; feedback: string; outage\?: boolean \} \| null>\(null\)/);
  assert.match(RECALL, /const aiDown = useAiDown\(result\?\.outage === true\);/);
  assert.match(RECALL, /setResult\(\{ verdict, feedback, outage \}\);/);
  assert.equal(RECALL.split("useAiDown(").length - 1, 1);
});

test("grading it yourself keeps the note where it was: the result is spread, not rebuilt", () => {
  assert.match(RECALL, /<button key=\{v\} onClick=\{\(\) => \{ record\(v\); setResult\(\{ \.\.\.result, verdict: v \}\); \}\}/);
  assert.match(RECALL, /\{result\.verdict === null && \([\s\S]{0,400}?t\("pack\.howDidYouDo"\)/);
});

test("one note, under the result panel and outside its live region", () => {
  const NOTE = '{aiDown && <AiDownNote className="mt-3" text={t("errors.aiDownShort")} />}';
  assert.equal(RECALL.split("<AiDownNote").length - 1, 1);
  const at = RECALL.indexOf(NOTE);
  assert.ok(at > 0, "RecallMode draws the note");
  const region = RECALL.lastIndexOf('role="status"', at);
  assert.ok(region > 0 && region < at, "the note comes after the result's status region");
  // The region closes before the note: nothing between them but its closing tags.
  assert.match(RECALL.slice(RECALL.lastIndexOf("})()}", at), at), /^\}\)\(\)\}\s*<\/div>\s*(?:\{\s*\}\s*)?$/);
  // And the buttons that move on come after it.
  assert.ok(RECALL.indexOf("<button onClick={check}", at) > at);
});

const PLAN = /const r = await readApi<\{ plan\?: string; truncated\?: boolean \}>\(res\);([\s\S]*?)const truncated = /;

/** What one reply from /api/study-plan puts in the plan pane. */
function planned(r: Reply): { shown: unknown; outage: unknown } {
  const found = SCREEN.match(PLAN);
  assert.ok(found, "the pack screen reads /api/study-plan through readApi");
  const out: { shown: unknown; outage: unknown } = { shown: undefined, outage: undefined };
  new Function("r", "t", "apiTextOr", "apiErrorMessage", "isAiOutageCode", "setStudyPlan", "setPlanOutage", found[1])(
    r, t, apiTextOr, apiErrorMessage, isAiOutageCode, (v: unknown) => { out.shown = v; }, (v: unknown) => { out.outage = v; },
  );
  return out;
}

test("a plan that failed because the AI is down keeps the code beside the sentence", () => {
  assert.deepEqual(planned({ ok: false, status: 502, code: "ai_unavailable", error: "x" }), { shown: "errors.aiUnavailable", outage: true });
  assert.deepEqual(planned({ ok: false, status: 503, code: "ai_busy", error: "x" }), { shown: "errors.aiBusy", outage: true });
});

test("a quota refusal, an empty plan and a real plan are not outages", () => {
  assert.deepEqual(planned({ ok: false, status: 429, code: "rate_month", error: "x" }), { shown: "errors.rateMonth", outage: false });
  assert.deepEqual(planned({ ok: true, data: {} }), { shown: "pack.planFailed", outage: false });
  assert.deepEqual(planned({ ok: true, data: { plan: "Day 1" } }), { shown: "Day 1", outage: false });
});

test("the plan pane asks health only while it is showing that failure, and a new attempt clears it", () => {
  assert.match(SCREEN, /const \[planOutage, setPlanOutage\] = useState\(false\);\s*const planAiDown = useAiDown\(planOutage && studyPlan !== null\);/);
  assert.match(SCREEN, /setPlanTruncated\(false\);\s*setPlanDay\(null\);\s*setPlanOutage\(false\);/);
  assert.match(SCREEN, /<StudyPlanText plan=\{studyPlan\} \/>\s*\{planAiDown && <AiDownNote className="mt-3" text=\{t\("errors\.aiDownShort"\)\} \/>\}/);
  assert.equal(SCREEN.split("<AiDownNote").length - 1, 1);
});

test("a failure is never what is written down as the saved plan", () => {
  assert.equal(SCREEN.split("saveStudyPlan(").length - 1, 1);
  assert.match(SCREEN, /if \(plan\) \{\s*setPlanDay\([^\n]*\);\s*saveStudyPlan\(userId, packId, \{ plan, truncated, examDate, daysLeft \}\);\s*\}/);
  assert.match(SCREEN, /const plan = r\.ok \? apiTextOr\(r\.data\.plan, ""\) : "";/);
});

test("the page takes the outage helpers from where every other AI screen does", () => {
  assert.match(SOURCE, /import \{ isAiOutageCode, useAiDown, useOfferVerdict \} from "@\/lib\/use-ai-health";/);
  assert.match(SOURCE, /import \{ AiDownNote \} from "@\/components\/AiDownNote";/);
});
