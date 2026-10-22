/**
 * The tutor answers the question it was asked, and then checks.
 *
 * The last line of the tutor's rules used to be "Never just give the answer —
 * always make them work for it a little". Every turn of the text tutor and of
 * /voice-tutor is written under that one system prompt, and on a free account
 * every turn is one of PLAN_CHAT_QUOTA.free a month — the replies that exist so
 * a student reaches the upgrade offer having seen the tutor work. A student who
 * asked "what's the answer to 4b" the night before an exam got a question back,
 * spent a metered reply on it, and learnt that the chatbot one tab over is the
 * one that answers.
 *
 * The teaching was never in that line. It is in the Feynman loop above it —
 * explain, then always end on a question that makes them explain it back — and
 * two modules lean on that loop by name (lib/tutor-history.ts replays the
 * exchange so the model knows what it asked; lib/card-context.ts matches the
 * student's "why?" against it). So the rule that replaced it is not "answer and
 * stop": it is "answer, then the loop's own question". One question, not a
 * second one stacked on the first, which is also what keeps Lecture Mode's
 * exemption from it meaningful.
 *
 * Read from the route's source, because the prompt is a literal there and there
 * is no model in this suite to ask. Comments come out first: the comment above
 * the prompt quotes the old rule, and a scan that read it would fail on the
 * explanation of its own fix.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { skipString, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ROUTE = withoutComments(src("app/api/chat/route.ts"));

/** Every template literal in the route — the system prompt and the blocks appended to it. */
function literals(code: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c !== '"' && c !== "'" && c !== "`") continue;
    const end = skipString(code, i);
    if (c === "`") out.push(code.slice(i + 1, end));
    i = end;
  }
  return out;
}

/** The tutor's rules, the literal sent as the first (cached) system block. */
const SYSTEM = (() => {
  const at = ROUTE.search(/\bTUTOR_PROMPT\s*=\s*`/);
  assert.ok(at >= 0, "the tutor's system prompt is no longer the literal TUTOR_PROMPT");
  const open = ROUTE.indexOf("`", at);
  return ROUTE.slice(open + 1, skipString(ROUTE, open));
})();

/** Everything the model can be told on a turn: the system prompt, SPOKEN, LECTURE, the source note. */
const PROMPTS = literals(ROUTE).filter((text) => text.length > 80);

/**
 * A sentence telling the tutor to hold the answer back, in any of the ways that
 * would be written. Bounded to one sentence either side so "give the answer
 * itself … never a hint" — an instruction to answer, followed by a prohibition
 * on something else — does not read as one.
 */
const WITHHOLDS =
  /\b(?:never|don['’]t|do not|avoid|refuse|without|instead of)\b[^.\n]{0,40}?\b(?:give|giving|tell|telling|reveal|revealing|state|stating|share|sharing|hand|handing)\b[^.\n]{0,20}?\b(?:the |an? |away the )?answers?\b/i;

/** The rule about a direct question — the line that replaced the stonewall. */
const DIRECT = SYSTEM.split("\n").find((line) => /\bdirectly\b/i.test(line)) ?? "";

test("the scan found the prompt it is about", () => {
  assert.match(SYSTEM, /FEYNMAN TECHNIQUE/, "that is not the tutor's system prompt");
  assert.match(SYSTEM, /\nRULES:\n/, "the rules block moved; this file reads the rule out of it");
  assert.ok(PROMPTS.length >= 3, `only ${PROMPTS.length} prompt blocks — the literal walk is not walking`);
  assert.ok(PROMPTS.includes(SYSTEM), "the system prompt is not among the literals scanned");
});

test("the withholding pattern is a sieve, not a wall", () => {
  // What it has to catch — the old line, and the rewordings it would come back as.
  for (const said of [
    "- Never just give the answer — always make them work for it a little",
    "Don't give them the answer; guide them to it.",
    "Do not tell the student the answer.",
    "Avoid stating the answer outright.",
    "Guide them without giving away the answer.",
    "Ask a question instead of giving the answer.",
  ]) {
    assert.match(said, WITHHOLDS, `missed: ${said}`);
  }
  // And what it must not — the rule that replaced it, and the loop around it.
  for (const said of [
    "answer it directly: give the answer itself, clearly and up front, never a hint or a question in its place.",
    "3. When they respond, evaluate their answer honestly:",
    "- Wait for their answer before the next question",
    "Do not ask them to explain the concept back to you",
  ]) {
    assert.doesNotMatch(said, WITHHOLDS, `flagged: ${said}`);
  }
});

test("nothing the tutor is told keeps the answer from a student who asked for it", () => {
  for (const prompt of PROMPTS) {
    assert.doesNotMatch(prompt, /make them work for it/i, "the stonewall is back");
    const hit = WITHHOLDS.exec(prompt);
    assert.equal(hit, null, `the tutor is told to withhold the answer: "${hit?.[0]}"`);
  }
});

test("a direct question is answered, clearly and first", () => {
  assert.ok(DIRECT, "no rule in the tutor's prompt says what to do with a direct question");
  assert.ok(SYSTEM.indexOf(DIRECT) > SYSTEM.indexOf("\nRULES:\n"), "the direct-question rule is not one of the RULES");
  assert.match(DIRECT, /\b(?:give|state|tell)\b[^.]*?\bthe answer\b/i, "the rule doesn't say to give the answer");
  assert.match(DIRECT, /\b(?:up front|first)\b/i, "the rule doesn't put the answer first");
});

test("and then checked with one short question, which is the loop's own", () => {
  const answer = DIRECT.search(/\b(?:give|state|tell)\b[^.]*?\bthe answer\b/i);
  const check = DIRECT.search(/\bcheck question\b/i);
  assert.ok(check >= 0, "the direct-question rule no longer ends on a check question");
  assert.ok(answer >= 0 && answer < check, "the check comes before the answer, which is the stonewall in two steps");
  assert.match(DIRECT, /\bone short check question\b/i, "one short question — not a quiz in place of the answer");
  // The loop the rest of the app leans on. The check question is step 2's, so a
  // direct answer ends on exactly one question, as every other answer does.
  assert.match(SYSTEM, /^2\. ALWAYS end with a question\b/m, "the Feynman loop no longer ends on a question");
  assert.match(DIRECT, /\bstep 2\b/, "the check question is not tied to step 2, so an answer can end on two");
});
