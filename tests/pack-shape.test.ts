/**
 * The boundary between model output and React.
 *
 * Everything here is a shape a language model can plausibly emit under load or
 * mid-truncation. The rule being pinned is "salvage what can be salvaged, drop
 * what can't, never throw" — and, separately, that stored cards keep their
 * index no matter how bad they are.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  coerceCard,
  coerceCards,
  coerceConcept,
  coerceConcepts,
  coercePack,
  coerceStep,
  coerceSteps,
  coerceStoredCards,
  coerceTitle,
  isEmptyPack,
} from "../lib/pack-shape";

test("a well-formed card comes through untouched", () => {
  assert.deepEqual(coerceCard({ question: "Why?", answer: "Because." }), {
    question: "Why?",
    answer: "Because.",
  });
});

test("a card whose field is an object is dropped, not rendered", () => {
  // This is the crash. `{}` reaching React is "Objects are not valid as a
  // React child", which takes down the whole study screen.
  assert.equal(coerceCard({ question: { a: 1 }, answer: "x" }), null);
  assert.equal(coerceCard({ question: "x", answer: ["a", "b"] }), null);
  assert.equal(coerceCard({ question: "x", answer: true }), null);
});

test("half a card is no card", () => {
  assert.equal(coerceCard({ question: "Why?" }), null);
  assert.equal(coerceCard({ question: "Why?", answer: "" }), null);
  assert.equal(coerceCard({ question: "   ", answer: "Because." }), null);
});

test("a number answer is kept — 1859 is a correct answer", () => {
  assert.deepEqual(coerceCard({ question: "What year?", answer: 1859 }), {
    question: "What year?",
    answer: "1859",
  });
});

test("nothing that isn't an object survives", () => {
  for (const junk of [null, undefined, "card", 7, [], true]) {
    assert.equal(coerceCard(junk), null, `${JSON.stringify(junk) ?? "undefined"}`);
  }
});

test("one bad card doesn't cost the student the other cards", () => {
  const cards = coerceCards([
    { question: "a", answer: "1" },
    { question: { nope: true }, answer: "2" },
    { question: "c", answer: "3" },
  ]);
  assert.deepEqual(cards, [
    { question: "a", answer: "1" },
    { question: "c", answer: "3" },
  ]);
});

test("a non-array where cards belong is an empty deck, not a throw", () => {
  assert.deepEqual(coerceCards(undefined), []);
  assert.deepEqual(coerceCards("flashcards"), []);
  assert.deepEqual(coerceConcepts(null), []);
  assert.deepEqual(coerceSteps({ study_guide: [] }), []);
});

test("a step keeps its teaching even without a heading", () => {
  assert.deepEqual(coerceStep({ step: 2, content: "It works like this." }, 0), {
    step: 2,
    heading: "",
    content: "It works like this.",
  });
});

test("an unnumbered step is numbered by position", () => {
  assert.deepEqual(coerceStep({ heading: "H", content: "C" }, 4), {
    step: 5,
    heading: "H",
    content: "C",
  });
  // "3" is a number the model wrote as a string; that's not a reason to renumber.
  assert.equal(coerceStep({ step: "3", heading: "H", content: "C" }, 0)?.step, 3);
  assert.equal(coerceStep({ step: "third", heading: "H", content: "C" }, 0)?.step, 1);
});

test("a step with no content is nothing", () => {
  assert.equal(coerceStep({ step: 1, heading: "Intro" }, 0), null);
});

test("a concept needs both halves", () => {
  assert.deepEqual(coerceConcept({ term: "Stroma", definition: "The fluid." }), {
    term: "Stroma",
    definition: "The fluid.",
  });
  assert.equal(coerceConcept({ term: "Stroma" }), null);
});

test("a missing title falls back to what the caller supplies", () => {
  assert.equal(coerceTitle(undefined, "Study Pack"), "Study Pack");
  assert.equal(coerceTitle({ text: "x" }, "Study Pack"), "Study Pack");
  assert.equal(coerceTitle("  Photosynthesis  ", "Study Pack"), "Photosynthesis");
});

test("a runaway title is truncated, never dropped", () => {
  const title = coerceTitle("x".repeat(5000), "Study Pack");
  assert.equal(title.length, 200);
});

test("a whole pack survives partial damage", () => {
  const pack = coercePack(
    {
      title: "Cell Biology",
      study_guide: [{ step: 1, heading: "H", content: "C" }, "not a step"],
      key_concepts: [{ term: "T", definition: "D" }, { term: "T2" }],
      flashcards: [{ question: "q", answer: "a" }, null],
    },
    "Study Pack"
  );
  assert.equal(pack.title, "Cell Biology");
  assert.equal(pack.study_guide.length, 1);
  assert.equal(pack.key_concepts.length, 1);
  assert.equal(pack.flashcards.length, 1);
});

test("a response that isn't a pack at all is an empty pack, not a crash", () => {
  const pack = coercePack("I'm sorry, I can't help with that.", "Study Pack");
  assert.deepEqual(pack, {
    title: "Study Pack",
    study_guide: [],
    key_concepts: [],
    flashcards: [],
  });
  assert.equal(isEmptyPack(pack), true);
});

test("concepts alone don't make a pack worth charging for", () => {
  // A truncated response often stops after the term list. Handing that back as
  // a finished pack spends one of three monthly packs on nothing to study.
  const pack = coercePack({ key_concepts: [{ term: "T", definition: "D" }] }, "Study Pack");
  assert.equal(isEmptyPack(pack), true);
});

test("a pack with only a study guide is still a pack", () => {
  const pack = coercePack({ study_guide: [{ step: 1, heading: "H", content: "C" }] }, "x");
  assert.equal(isEmptyPack(pack), false);
});

test("stored cards keep their index even when one is unrenderable", () => {
  // card_progress addresses cards by position. Dropping index 1 would re-point
  // every review after it at the wrong card.
  const cards = coerceStoredCards([
    { question: "a", answer: "1" },
    { question: { nope: true }, answer: "2" },
    { question: "c", answer: "3" },
  ]);
  assert.equal(cards.length, 3);
  assert.deepEqual(cards[0], { question: "a", answer: "1" });
  assert.deepEqual(cards[1], { question: "", answer: "2" });
  assert.deepEqual(cards[2], { question: "c", answer: "3" });
});

test("stored cards survive a row that isn't a card at all", () => {
  const cards = coerceStoredCards([null, "card", 5]);
  assert.deepEqual(cards, [
    { question: "", answer: "" },
    { question: "", answer: "" },
    { question: "", answer: "" },
  ]);
});
