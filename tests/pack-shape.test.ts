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
  coerceStoredPack,
  coerceStoredPacks,
  coerceTitle,
  newestFirst,
  storedCardCount,
  isEmptyPack,
} from "../lib/pack-shape";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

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

/**
 * Every way of not being a step number, because only one of them used to fall
 * back.
 *
 * The reader was `Number(o.step)` behind `Number.isFinite`, and `undefined` —
 * the shape the test above uses and the only one anybody pictures — is the
 * single value that comes out NaN. `null`, `""`, `[]` and `false` are all 0,
 * which is finite, so the study guide a student paid for opened on "Step 0".
 * `true` is 1, which numbers a step in the middle of a guide the same as its
 * first. Fractions and negatives were finite too.
 *
 * `index + 1` for all of them: the model didn't say, and where the step sits
 * is something we know for certain.
 */
for (const [name, step] of [
  ["absent", undefined], ["null", null], ["an empty string", ""],
  ["spaces", "  "], ["an empty array", []], ["an array", [2]],
  ["false", false], ["true", true], ["an object", {}],
  ["a word", "third"], ["zero", 0], ["a negative", -1],
  ["a fraction", 2.5], ["a fraction as text", "2.5"], ["Infinity", Infinity], ["NaN", NaN],
] as [string, unknown][]) {
  test(`a step numbered ${name} is numbered by position instead`, () => {
    assert.equal(coerceStep({ step, content: "C" }, 6)?.step, 7);
  });
}

test("a step number the model did state is the number it stated", () => {
  assert.equal(coerceStep({ step: 1, content: "C" }, 99)?.step, 1);
  assert.equal(coerceStep({ step: 12, content: "C" }, 0)?.step, 12);
  // Written as text, which models do about as often. Padding and surrounding
  // space are how a string gets written, not a different number.
  assert.equal(coerceStep({ step: "12", content: "C" }, 0)?.step, 12);
  assert.equal(coerceStep({ step: " 3 ", content: "C" }, 0)?.step, 3);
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

test("a stored pack keeps its other columns and gains real cards", () => {
  const row = { id: 7, title: "Photosynthesis", created_at: "2026-01-01", flashcards: null };
  const pack = coerceStoredPack(row);
  assert.equal(pack.id, 7);
  assert.equal(pack.title, "Photosynthesis");
  assert.equal(pack.created_at, "2026-01-01");
  // The bug this closes: `null.length` on a card count is a thrown TypeError,
  // and it takes the screen listing the pack down with it.
  assert.deepEqual(pack.flashcards, []);
  assert.equal(pack.flashcards.length, 0);
});

test("a list read that failed is no packs, not a crash", () => {
  assert.deepEqual(coerceStoredPacks(null), []);
  assert.deepEqual(coerceStoredPacks(undefined), []);
});

test("a list read coerces every row, not just the broken one", () => {
  const packs = coerceStoredPacks([
    { id: 1, flashcards: [{ question: "a", answer: "1" }] },
    { id: 2, flashcards: "[]" },
    { id: 3, flashcards: [{ question: "c", answer: "3" }, null] },
  ]);
  assert.deepEqual(packs[0].flashcards, [{ question: "a", answer: "1" }]);
  assert.deepEqual(packs[1].flashcards, []);
  assert.equal(packs[2].flashcards.length, 2);
  assert.deepEqual(packs[2].flashcards[1], { question: "", answer: "" });
});

test("the newest pack is first, and equal timestamps keep their places", () => {
  const rows = [
    { id: 1, created_at: "2026-01-02T10:00:00.000Z" },
    { id: 2, created_at: "2026-03-09T08:30:00.000Z" },
    { id: 3, created_at: "2026-01-02T10:00:00.000Z" },
    { id: 4, created_at: "2025-12-31T23:59:59.000Z" },
  ];
  // 2 is newest; 1 and 3 share a timestamp and stay in the order they arrived
  // (`sort` is stable), which is the only reason a tie can be returned as 0.
  assert.deepEqual([...rows].sort(newestFirst).map((r) => r.id), [2, 1, 3, 4]);
  // Descending is the direction, not just "sorted": every other pack list in the
  // app asks the database for `ascending: false`, and this one is the same list
  // with the ordering moved into JS. A flipped comparator shows the student the
  // packs they were shared longest ago at the top of the screen.
  assert.equal(newestFirst(rows[1], rows[0]) < 0, true);
  assert.equal(newestFirst(rows[0], rows[1]) > 0, true);
  assert.equal(newestFirst(rows[0], rows[2]), 0);
});

test("the shared-pack list is the one that sorts in JS, and it says why", () => {
  // The pack list can't be asked of PostgREST in this order: the joined half is
  // chunked by id so the request line stays under the proxy's limit, and rows
  // arrive chunk by chunk. An `.order()` in that callback sorts within a chunk
  // and leaves the seams — which looks sorted for anyone in under a hundred
  // shared packs.
  //
  // Two reads rather than one chunked read now, and the same argument covers
  // both seams: owned packs and joined packs are separate requests, so nothing
  // the database could be asked for would order one against the other. It is
  // also not cosmetic on /review, which reads this list — newest first is what
  // decides which never-seen cards today's session introduces.
  const code = withoutComments(src("lib/study-packs.ts"));
  assert.match(code, /\[\.\.\.ownedRes\.rows, \.\.\.sharedRes\.rows\]\.sort\(newestFirst\)/);
  assert.doesNotMatch(
    code, /\.in\("id", chunk\)[\s\S]{0,80}\.order\(/,
    "ordering inside the chunk callback sorts each chunk, not the list",
  );
});

test("counting cards doesn't measure something that isn't a list", () => {
  assert.equal(storedCardCount([{ question: "a", answer: "1" }, {}]), 2);
  assert.equal(storedCardCount([]), 0);
  assert.equal(storedCardCount(null), 0);
  assert.equal(storedCardCount(undefined), 0);
  // The one a bare `.length` gets wrong rather than throwing: a JSON string
  // would have reported its characters as a card count.
  assert.equal(storedCardCount('[{"question":"a","answer":"1"}]'), 0);
});
