/**
 * The pack /upload has just inserted is never PATCHed smaller.
 *
 * Seen in a browser before this: a student pressed "+ New pack" while their
 * pack was still streaming in, the abandoned run went on painting concepts and
 * cards into the cleared screen, inserted the whole pack (5 steps, 8 concepts,
 * 25 cards), and handed its id to the screen — whose autosave then PATCHed the
 * row to what it was showing, 0 steps. The study guide was gone from the row a
 * second after it was saved.
 *
 * Three things close it and all three are held here: the rule itself, in
 * lib/upload-autosave.ts, tested as a function; the page asking that rule at
 * every place it writes an edit; and the page not offering "+ New pack" while a
 * run is still streaming, nor letting an abandoned run hand its id over.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { stamp } from "../lib/autosave";
import { editWrite, shrinksASection, PACK_SECTIONS, type EditDraft } from "../lib/upload-autosave";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

type Pack = {
  title: string;
  study_guide: { step: number; heading: string; content: string }[];
  key_concepts: { term: string; definition: string }[];
  flashcards: { question: string; answer: string }[];
};

const OWNER = "11111111-1111-4111-8111-111111111111";

function pack(steps = 5, concepts = 8, cards = 25): Pack {
  return {
    title: "Respiration",
    study_guide: Array.from({ length: steps }, (_, i) => ({ step: i + 1, heading: `Step ${i + 1}`, content: "…" })),
    key_concepts: Array.from({ length: concepts }, (_, i) => ({ term: `Term ${i}`, definition: "…" })),
    flashcards: Array.from({ length: cards }, (_, i) => ({ question: `Q${i}`, answer: `A${i}` })),
  };
}

const onScreen = (payload: Pack, streaming = false): EditDraft<Pack> =>
  ({ target: 42, owner: OWNER, payload, streaming });

// ── The rule ───────────────────────────────────────────────────────────────

test("insert, then the screen that lost its study guide: no PATCH", () => {
  // The exact shape that reached the row: the insert's stamp, then a screen
  // with every concept and card and none of the steps.
  const inserted = stamp(pack());
  assert.equal(editWrite(onScreen(pack(0, 8, 25)), inserted), null, "the steps were PATCHed away");
});

test("no section can be written shorter than the row it overwrites, by one or by all", () => {
  const inserted = stamp(pack());
  for (const [what, smaller] of [
    ["study guide", pack(4, 8, 25)],
    ["concepts", pack(5, 7, 25)],
    ["cards", pack(5, 8, 24)],
    ["everything", pack(0, 0, 0)],
  ] as const) {
    assert.equal(editWrite(onScreen(smaller), inserted), null, `a write with fewer ${what} went out`);
    assert.equal(shrinksASection(smaller, inserted), true, `fewer ${what} wasn't read as a shrink`);
  }
});

test("an edit in place is still a write", () => {
  // The guard is on counts, not content: every edit /upload offers rewrites a
  // step, a concept or a card where it stands, and all of those must still go.
  const inserted = stamp(pack());
  const edited = pack();
  edited.flashcards[3] = { question: "What does the ETC pump?", answer: "Protons" };
  edited.title = "Cellular respiration";
  const w = editWrite(onScreen(edited), inserted);
  assert.ok(w, "a same-length edit was withheld");
  assert.deepEqual(w.payload, edited);
  assert.equal(w.stamp, stamp(edited));
});

test("nothing is written while a pack is still streaming in", () => {
  // Even a write that would be allowed the moment the stream ends.
  const edited = pack();
  edited.title = "Renamed mid-stream";
  assert.equal(editWrite(onScreen(edited, true), stamp(pack())), null);
  assert.ok(editWrite(onScreen(edited, false), stamp(pack())), "the same write after the stream is refused too");
});

test("what pendingWrite already refuses stays refused", () => {
  assert.equal(editWrite({ ...onScreen(pack()), target: null }, null), null, "no row");
  assert.equal(editWrite({ ...onScreen(pack()), owner: null }, null), null, "no owner");
  assert.equal(editWrite(onScreen(pack()), stamp(pack())), null, "no change");
});

test("a stamp it can't read doesn't invent a shrink", () => {
  for (const junk of [null, "", "{", "null", "[]", '"x"']) {
    assert.equal(shrinksASection(pack(0, 0, 0), junk), false, `${junk} read as a row`);
  }
});

test("the three sections are the three columns the page writes", () => {
  const PAGE = withoutComments(src("app/upload/page.tsx"));
  const type = /type PackUpdate = \{([\s\S]*?)\};/.exec(PAGE);
  assert.ok(type, "PackUpdate moved");
  const lists = [...type[1].matchAll(/(\w+): \w+\[\];/g)].map((m) => m[1]);
  assert.deepEqual([...PACK_SECTIONS].sort(), lists.sort());
});

// ── The page ───────────────────────────────────────────────────────────────

const PAGE = withoutComments(src("app/upload/page.tsx"));

test("every edit /upload writes asks the no-shrink rule", () => {
  // Save, the debounce and the flush on the way out. One of them still asking
  // plain `pendingWrite` is the whole bug with one door left open.
  assert.doesNotMatch(PAGE, /\bpendingWrite\(/, "a write path skips the no-shrink rule");
  const asks = PAGE.match(/editWrite\(draft\.current, written\.current\)/g) ?? [];
  assert.equal(asks.length, 3, `${asks.length} of Save, the debounce and the flush ask editWrite`);
  // And the draft they read says whether a stream is running.
  assert.match(PAGE, /payload: packUpdate\(title, studyGuide, keyConcepts, flashcards\),\s*streaming,\s*\};/);
  assert.match(PAGE, /\}, \[streaming, packId, userId, title, studyGuide, keyConcepts, flashcards\]\);/);
});

test('"+ New pack" is not on screen while a pack is streaming', () => {
  const label = PAGE.indexOf('t("dashboard.newPack")');
  assert.ok(label !== -1, "the New pack button moved");
  const button = PAGE.lastIndexOf("<button", label);
  const gate = PAGE.lastIndexOf("{!streaming && (", button);
  assert.ok(gate !== -1, "the button renders mid-stream");
  assert.match(PAGE.slice(gate, button), /^\{!streaming && \(\s*$/, "something sits between the gate and the button");
});

test("a run the screen walked away from paints nothing and adopts nothing", () => {
  assert.match(PAGE, /const run = \+\+runSeq\.current;\s*const abandoned = \(\) => run !== runSeq\.current;/);
  assert.match(PAGE, /const handleItem = \(parsed: unknown\) => \{\s*if \(abandoned\(\)\) return;/);
  // The abandoned run's save still counts and keeps its lecture, and stops
  // before the part that hands the id to the screen.
  const adopt = PAGE.indexOf("setPackId(savedData.id);");
  const gate = PAGE.lastIndexOf("if (!abandoned()) {", adopt);
  assert.ok(gate !== -1 && adopt !== -1, "an abandoned run can still hand its pack id to the screen");
  assert.match(PAGE.slice(gate, adopt), /^if \(!abandoned\(\)\) \{\s*$/, "something sits between the gate and the id");
  const saved = PAGE.lastIndexOf("} else if (savedData) {", gate);
  const shared = PAGE.slice(saved, gate);
  assert.match(shared, /trackFirstPack\(uid\);/, "a pack saved by an abandoned run isn't counted");
  assert.match(shared, /saveSourceText\(supabase, savedData\.id, uid, notes\)/, "a pack saved by an abandoned run loses its lecture");
  // And "+ New pack" is what walks away.
  const newPack = PAGE.indexOf('t("dashboard.newPack")');
  const handler = PAGE.slice(PAGE.lastIndexOf("onClick={() => {", newPack), newPack);
  assert.match(handler, /runSeq\.current\+\+;/, "New pack doesn't abandon the run on screen");
});
