/**
 * A grade is spent, so it has to be earned.
 *
 * /api/grade is the one AI call whose answer changes the database on its way
 * past. The recall screen takes the word it sends back, counts it into the
 * session tally, and hands it to `onRate`, which writes the card's next review
 * date. Nothing else in the app turns one model reply into a schedule.
 *
 * Which is why every failure used to be `"partial"`. It reads like the humble
 * choice — don't claim they were right, don't claim they were wrong — and it is
 * a claim, made by nobody, about a student who may have written a perfect
 * answer. The API 500s, the request times out, the model writes a fourth word:
 * amber "Almost there ≈", one more in the partial column, and the card
 * rescheduled as `medium` to prove it later.
 *
 * So the fixtures below are mostly the ways of not having a grade, and the line
 * they all have to stay behind is the last test in the reading section: no
 * verdict comes out of here that the model did not write down.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { readGrade, VERDICTS } from "../lib/grade-answer";
import { block, closeParen, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const FEEDBACK = "You named the mechanism — light, not soil. That's the whole idea.";
/** What the screen is handed: `readGrade` takes the model's dash off (`plainProse`). */
const SHOWN = "You named the mechanism, light, not soil. That's the whole idea.";

/** A Messages response carrying `text`. */
function answer(text: string): unknown {
  return {
    id: "msg_01",
    type: "message",
    role: "assistant",
    content: [{ type: "text", text }],
    stop_reason: "end_turn",
    usage: { input_tokens: 210, output_tokens: 64 },
  };
}

const graded = (verdict: string, feedback: string = FEEDBACK) =>
  JSON.stringify({ verdict, feedback });

// ── What a grade looks like ────────────────────────────────────────────────

for (const verdict of VERDICTS) {
  test(`"${verdict}" is a grade`, () => {
    assert.deepEqual(readGrade(answer(graded(verdict))), { verdict, feedback: SHOWN });
  });
}

test("a grade in a code fence is still a grade", () => {
  // Asked for "ONLY JSON, nothing else", answered with ```json around it.
  assert.deepEqual(readGrade(answer("```json\n" + graded("correct") + "\n```")), {
    verdict: "correct",
    feedback: SHOWN,
  });
});

test("a sentence before the object doesn't hide the object", () => {
  const text = `Here's my assessment of the student's answer:\n\n${graded("partial")}`;
  assert.deepEqual(readGrade(answer(text)), { verdict: "partial", feedback: SHOWN });
});

test("a grade with no words is a grade with no words", () => {
  // The verdict is the part that gets spent; the sentence is a courtesy, and
  // the screen has its own in ten languages for when there isn't one.
  assert.deepEqual(readGrade(answer(JSON.stringify({ verdict: "incorrect" }))), {
    verdict: "incorrect",
    feedback: "",
  });
});

test("feedback that came back as an object is dropped, not rendered", () => {
  // React refuses to render an object child, and this one arrives on screen
  // inside the card the student is mid-way through.
  const text = JSON.stringify({ verdict: "correct", feedback: { text: FEEDBACK } });
  assert.deepEqual(readGrade(answer(text)), { verdict: "correct", feedback: "" });
});

test("the text is read from every text block, not from the first one", () => {
  // `content[0]` is only reliably the prose while nothing else is switched on.
  const data = {
    content: [
      { type: "thinking", thinking: "Their answer captures the mechanism…" },
      { type: "text", text: graded("correct") },
    ],
    stop_reason: "end_turn",
  };
  assert.deepEqual(readGrade(data), { verdict: "correct", feedback: SHOWN });
});

// ── The fourth word, and the fifth ─────────────────────────────────────────

for (const word of ["almost", "Correct", "CORRECT", "partially correct", "good", "", "true"]) {
  test(`"${word}" is not a verdict`, () => {
    // The machine key is asked for in English and lowercase, and the screen
    // switches on it exactly. Anything else is a word we made up a meaning for.
    assert.equal(readGrade(answer(graded(word))), null);
  });
}

test("a verdict that isn't a string is not a verdict", () => {
  for (const verdict of [{ value: "correct" }, ["correct"], 1, null, true]) {
    assert.equal(readGrade(answer(JSON.stringify({ verdict, feedback: FEEDBACK }))), null);
  }
});

test("an object with no verdict in it is not a grade", () => {
  assert.equal(readGrade(answer(JSON.stringify({ feedback: FEEDBACK }))), null);
  assert.equal(readGrade(answer("{}")), null);
});

// ── Nothing readable at all ────────────────────────────────────────────────

test("prose where JSON was asked for is not a grade", () => {
  // A real reply, and a tempting one to salvage — the words are right there.
  // Salvaging it means deciding what "close" means, which is the model's job.
  assert.equal(readGrade(answer("The student got the core idea, though they missed the cycle.")), null);
});

test("a reply cut off mid-object is not a grade", () => {
  assert.equal(readGrade(answer('{"verdict":"correct","feedback":"You named the mech')), null);
  assert.equal(readGrade(answer('{"verdict":"corr')), null);
  assert.equal(readGrade(answer("{")), null);
});

test("a closing brace before the opening one bounds nothing", () => {
  // `lastIndexOf("}")` can land before `indexOf("{")`, and the slice between
  // them is empty or backwards. It has never reached anything downstream
  // because the parse throws on it — which is not the same as being checked.
  assert.equal(readGrade(answer('done} next: {"verdict":"correct"')), null);
});

for (const [what, data] of Object.entries({
  "no text": answer(""),
  "whitespace": answer("  \n "),
  "no blocks": { content: [], stop_reason: "end_turn" },
  "no content field": { stop_reason: "end_turn" },
  "a body that isn't an object": "the API said something else entirely",
  "a block with no text in it": { content: [{ type: "text" }], stop_reason: "end_turn" },
})) {
  test(`${what} is not a grade`, () => {
    assert.equal(readGrade(data), null);
  });
}

// ── The line none of the above may cross ───────────────────────────────────

test("no verdict comes back that the model didn't write down", () => {
  // The bug in one assertion, over every fixture at once. Whatever this returns
  // is counted and scheduled, so a verdict it invents is a verdict a student
  // gets held to. Any default put back here — "partial", or the first of the
  // three, or the last one seen — fails on the fixtures that contain no verdict
  // at all.
  const everything = [
    ...VERDICTS.map((v) => graded(v)),
    "```json\n" + graded("correct") + "\n```",
    ...["almost", "Correct", "partially correct", "", "good"].map((w) => graded(w)),
    JSON.stringify({ feedback: FEEDBACK }),
    JSON.stringify({ verdict: { value: "correct" } }),
    "The student got the core idea, though they missed the cycle.",
    '{"verdict":"correct","feedback":"You named the mech',
    'done} next: {"verdict":"correct"',
    "{}",
    "{",
    "",
  ];
  for (const text of everything) {
    const grade = readGrade(answer(text));
    if (grade === null) continue;
    assert.ok(
      text.includes(`"verdict":"${grade.verdict}"`),
      `graded "${grade.verdict}" from a reply that never said it: ${text.slice(0, 60)}`,
    );
  }
});

// ── The route and the screen still hold the line ───────────────────────────

test("the grading route reads its answer through readGrade", () => {
  // What this replaced — a `JSON.parse` in the route with `?? "partial"` after
  // it — is four lines and reads like a simplification.
  const route = withoutComments(src("app/api/grade/route.ts"));
  assert.match(route, /readGrade\(/, "the route no longer reads its answer through readGrade");
  assert.equal(
    /JSON\.parse\(/.test(route),
    false,
    "the route parses the model's text itself again — that parse is where the invented verdict lived",
  );
  assert.equal(
    /verdict: "/.test(route),
    false,
    "the route is writing a verdict of its own again; only the model's three are grades",
  );
});

test("a reply with no grade in it gives the month's count back", () => {
  // Two ways to have nothing — the API failed, or what it sent isn't a grade —
  // and both cost the student one of their monthly gradings if this drifts.
  //
  // PREMISE CHANGED, deliberately (w34): this used to count three
  // `refundRateLimit` calls. The count still comes back on all three endings;
  // what changed is how. A reply that isn't a grade is one the provider wrote
  // and billed, so it is voided — off the student's count, still on the burst
  // and fair-use meters — and the bad status and the throw fork on whether the
  // provider may have billed us. A refund past that point took the attempt off
  // every meter, and an answer that never parses is an answer that can be
  // asked for again, forever. See lib/ai-billed.ts and tests/ai-void.test.ts.
  const route = withoutComments(src("app/api/grade/route.ts"));
  const handbacks = [...route.matchAll(/(?:refund|void)RateLimit\(user\.id, "grade"\)/g)];
  assert.equal(handbacks.length, 5, "one handback per way of getting nothing: bad status (forked), no grade, throw (forked)");
  const guard = route.indexOf("if (!grade)");
  assert.notEqual(guard, -1, "the route no longer has one place where an ungradeable reply is handled");
  assert.ok(
    route.indexOf('voidRateLimit(user.id, "grade")', guard) < route.indexOf("return", guard),
    "the handback is behind a return — a reply with no grade in it still bills",
  );
  assert.ok(
    route.indexOf('refundRateLimit(user.id, "grade")', guard) === -1 ||
      route.indexOf('refundRateLimit(user.id, "grade")', guard) > route.indexOf("return", guard),
    "a reply the provider wrote is refunded — that takes it off the burst and fair-use meters",
  );
});

/** The body of a top-level `function Name(…) {…}` in a file. */
test("feedback reaches the recall screen without the model's markdown", () => {
  // The screen draws it as text, so "**oxidative phosphorylation**" was shown
  // with its asterisks, and a dash where a comma belongs.
  const marked = "You left out **oxidative phosphorylation** — that is the `ATP` step.";
  assert.deepEqual(readGrade(answer(graded("partial", marked))), {
    verdict: "partial",
    feedback: "You left out oxidative phosphorylation, that is the ATP step.",
  });
  const ko = "**전자전달계**를 빠뜨렸어요.";
  assert.equal(readGrade(answer(graded("incorrect", ko)))?.feedback, "전자전달계를 빠뜨렸어요.");
  // And the route asks for plain text in the first place.
  assert.match(src("app/api/grade/route.ts"), /Plain text only: no markdown, no asterisks or bold, and no dashes used as punctuation\./);
});

test("feedback keeps the minus in a formula and the dash in a range", () => {
  // The dash rule took these for asides: the student was told ΔG = ΔH, TΔS,
  // and that the war ran 1914, 1918. The aside after the range ("you wrote
  // 1915") is a word after a number, so that one dash is a comma.
  const science =
    "Close **but** the relation is ΔG = ΔH – TΔS. The war ran 1914 – 1918 — you wrote 1915, and it fell to — 40 °C.";
  assert.deepEqual(readGrade(answer(graded("partial", science))), {
    verdict: "partial",
    feedback:
      "Close but the relation is ΔG = ΔH – TΔS. The war ran 1914 – 1918, you wrote 1915, and it fell to — 40 °C.",
  });
  // The aside in the same reply still loses its dash.
  const mixed = "ΔG = ΔH – TΔS. The entropy term — scaled by T — decides it.";
  assert.equal(
    readGrade(answer(graded("correct", mixed)))?.feedback,
    "ΔG = ΔH – TΔS. The entropy term, scaled by T, decides it.",
  );
});

function fn(source: string, name: string): string {
  const at = source.indexOf(`function ${name}(`);
  assert.notEqual(at, -1, `${name} is gone`);
  const params = closeParen(source, source.indexOf("(", at));
  return block(source, source.indexOf("{", params));
}

test("the recall screen keeps 'not graded' out of the value it spends", () => {
  // This is the guard that matters, and it is a type rather than a check: the
  // state can hold `null`, `record` cannot take it, so the compiler is what
  // stops an ungraded answer reaching the tally and the scheduler. Widen
  // `record` and nothing here fails — the assertion below is what notices.
  const page = withoutComments(src("app/pack/[id]/page.tsx"));
  assert.match(
    page,
    /useState<\{ verdict: Verdict \| null; feedback: string; outage\?: boolean \} \| null>/,
    "a grade the screen never got has nowhere to be — something is standing in for it again",
  );
  assert.match(
    page,
    /function record\(v: Verdict\)/,
    "`record` takes something wider than a verdict, so an ungraded answer can be spent as one",
  );
});

test("a verdict is spent in one place and only in one place", () => {
  // Both halves together or neither. A tally that disagrees with the schedule
  // is two different records of one answer, and only one of them is visible.
  const page = withoutComments(src("app/pack/[id]/page.tsx"));
  const record = fn(page, "record");
  assert.match(record, /setTally\(/, "`record` no longer counts the verdict");
  assert.match(record, /onRate\(current,/, "`record` no longer schedules the card");

  const recall = fn(page, "RecallMode");
  const outside = recall.split(record);
  assert.equal(outside.length, 2, "`record` is not inside RecallMode any more");
  assert.equal(
    /onRate\(/.test(outside.join("")),
    false,
    "recall mode schedules a card somewhere other than `record` — that path skips the tally, and the check that there is a verdict at all",
  );

  // The compiler's half of it can be talked out of. `record(verdict!)` has the
  // same signature, passes every assertion above, and puts `undefined` back in
  // the tally and "hard" back in the schedule.
  assert.match(
    recall,
    /if \(verdict\) record\(verdict\)/,
    "the grade is spent without first checking there is one",
  );
  assert.equal(
    /verdict!(?!=)/.test(recall),
    false,
    "a non-null assertion is standing in for the check that an answer was graded",
  );
});

test("an ungraded answer gets no badge, because a badge is a verdict", () => {
  // The visual half of the same bug, and the half that survives a fix to the
  // other half: the tally and the schedule can both be right while the panel
  // still says amber "Almost there ≈" over a sentence explaining that nobody
  // read the answer. It is one const so this can be pinned rather than read
  // out of the fourth branch of a nested ternary.
  const page = withoutComments(src("app/pack/[id]/page.tsx"));
  const at = page.indexOf("const UNGRADED = {");
  assert.notEqual(at, -1, "the ungraded panel's style is back inline, where nothing watches it");
  const ungraded = page.slice(at, page.indexOf("}", at) + 1);
  assert.match(ungraded, /label: null/, "the ungraded panel has a badge label — that label is a verdict");
  assert.match(ungraded, /icon: null/, "the ungraded panel has a badge icon — ✓ ≈ ✗ are the three verdicts");
  assert.equal(
    /t\(/.test(ungraded),
    false,
    "the ungraded panel is naming itself in words; the feedback beneath it already says nobody graded this",
  );

  const recall = fn(page, "RecallMode");
  assert.match(
    recall,
    /: UNGRADED;/,
    "the no-verdict branch of verdictStyle is styling itself again instead of using UNGRADED",
  );
});

test("an answer nobody graded asks the student instead", () => {
  // The neutral panel is only half of it. Without the buttons the card leaves
  // the session uncounted and unscheduled, and an ungraded answer is not the
  // same as an unanswered one — it would come back as if never seen.
  const page = withoutComments(src("app/pack/[id]/page.tsx"));
  const recall = fn(page, "RecallMode");
  assert.match(recall, /result\.verdict === null &&/, "the self-rating buttons are gone");
  assert.match(recall, /t\("pack\.howDidYouDo"\)/, "the buttons have lost the question above them");
  assert.match(
    recall,
    /record\(v\)/,
    "the buttons no longer count or schedule anything — pressing one just recolours the panel",
  );
  assert.match(
    recall,
    /VERDICTS\.map\(/,
    "the three buttons are written out by hand again — they are the three verdicts, and adding a fourth must reach them",
  );
});
