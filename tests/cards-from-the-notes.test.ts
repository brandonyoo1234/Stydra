/**
 * A pack tests the student on their own notes, and on nothing else.
 *
 * The rule against inventing facts used to sit inside a condition: "If the
 * source material is thin, low-quality, or off-topic, … never invent facts."
 * Read literally, that makes it a rule for thin notes only, and the model read
 * it literally. A full page of lecture notes on the causes of the First World
 * War came back with cards on what "most historians now argue", on a Serbian
 * government link the notes never mention, and on Italy's reasoning in 1914,
 * all of it asked and marked as though the notes had said it. A student cannot
 * tell those cards from the rest. They either learn something their course
 * never taught, or get a card "wrong" that their notes could not have answered.
 *
 * The same audit found fill-in-the-blank cards with two blanks, where one
 * short answer cannot fill both, and cards asking for the same answer twice.
 * A capped plan asks for an exact number of cards, and on a short page that
 * number is the pressure that produces both the repeats and the padding from
 * outside the notes, so the count line now says what to do instead.
 *
 * Measured 2026-09-24 on three sets of notes (biology, WW1, maths), one pack
 * each: 9 cards the notes did not support before, 6 after, and 4 cloze cards
 * with more than one blank before, 0 after. What remains is elaboration the
 * model still adds on its own, which is why this file checks the words the
 * model is given rather than any pack it produced.
 *
 * /try gets the same rules. It is the first pack a stranger sees, and a demo
 * that teaches something the notes never said is the worst version of this.
 *
 * The prompts are read out of the route source with comments stripped, so a
 * rule that exists only in a comment does not count.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const generate = withoutComments(src("app/api/generate/route.ts"));
const demoRoute = withoutComments(src("app/api/try/route.ts"));

function literal(source: string, name: string): string {
  const m = new RegExp(`const ${name} = \`([\\s\\S]*?)\`;`).exec(source);
  assert.ok(m, `${name} should be a template literal in its route`);
  return m[1];
}

const GUIDANCE = literal(generate, "TEACHING_GUIDANCE");
const DEMO = literal(demoRoute, "DEMO_SYSTEM");

const sentences = (text: string) => text.split(/(?<=[.!?])\s+/).map((s) => s.trim());
const lineWith = (text: string, needle: string) => text.split("\n").find((l) => l.includes(needle));

test("the generate prompt grounds every card in the material, not just thin material", () => {
  const all = sentences(GUIDANCE);
  assert.ok(
    all.includes("Build every card from the source material."),
    "the grounding rule should be a sentence of its own, with no condition in front of it",
  );

  const answer = all.find((s) => s.includes("follow directly from it"));
  assert.ok(answer, "an answer should have to be stated in the material or follow directly from it");
  assert.match(answer, /so must any reason or background you add to it/);

  const outside = all.find((s) => s.includes("Add no outside facts"));
  assert.ok(outside, "the prompt should forbid outside facts outright");
  assert.match(outside, /even true ones/);
  assert.match(outside, /no "what would have happened if" card/);

  for (const s of [answer, outside]) {
    assert.doesNotMatch(s, /^If\b/, `"${s}" should apply to every pack, not only under a condition`);
  }
  const thin = all.find((s) => /\bthin\b/.test(s));
  assert.ok(thin, "the prompt should still say what to do with thin material");
  assert.doesNotMatch(
    thin,
    /outside facts|invent|follow directly/,
    "the grounding rule should not live inside the thin-material sentence again",
  );
});

test("a fill-in-the-blank card has one blank and no card repeats another's answer", () => {
  const cloze = lineWith(GUIDANCE, "fill-in-the-blank");
  assert.ok(cloze, "the prompt should still describe fill-in-the-blank cards");
  assert.match(cloze, /exactly ONE ___ \(never two/);
  assert.match(cloze, /a term no other card already asks for/);

  const dup = lineWith(GUIDANCE, "No two cards may ask for the same answer");
  assert.ok(dup, "the flashcard rules should forbid two cards with the same answer");
  assert.match(dup, /^- /, "the no-duplicate rule should be one of the flashcard bullets");
});

test("a capped pack on short notes covers new angles instead of repeating or padding", () => {
  const fn = /function cardCountInstruction\([\s\S]*?\n\}/.exec(generate)?.[0];
  assert.ok(fn, "cardCountInstruction should still exist");
  const start = fn.indexOf("? `");
  const end = fn.indexOf("\n    :", start);
  assert.ok(start >= 0 && end > start, "cardCountInstruction should still have a capped branch");
  const capped = fn.slice(start, end);
  assert.match(capped, /too short for that many distinct cards/);
  assert.match(capped, /rather than repeating a card or adding facts the material doesn't contain/);
});

test("the /try demo carries the same three rules", () => {
  const outside = lineWith(DEMO, "Add no outside facts");
  assert.ok(outside, "the demo prompt should forbid outside facts");
  assert.match(outside, /follows directly from it/);
  assert.match(outside, /even true ones/);
  assert.match(outside, /^- Every answer/, "the demo's grounding rule should be unconditional");

  const oneBlank = lineWith(DEMO, "fill-in-the-blank");
  assert.ok(oneBlank, "the demo prompt should say how many blanks a card gets");
  assert.match(oneBlank, /exactly one ___/);
  assert.match(oneBlank, /No two cards ask for the same answer/);
});
