/**
 * A page left open does not write its old cards over a newer correction.
 *
 * Measured on main at 390x844, two windows on one pack of twelve cards. The
 * second corrected card 3 and saved. The first, opened before that and not
 * reloaded, pressed Edit, changed the title and nothing else, and saved: the
 * PATCH carried `title`, `study_guide`, `key_concepts` and `flashcards`, the
 * row's card 3 went back to the answer the correction had replaced, and
 * nothing on either screen said so. Edit and then Save with nothing typed sent
 * the same four columns.
 *
 * Two rules, both in lib/pack-edit.ts and both held here:
 *
 *  - Save sends the columns that differ from what Edit opened on, and no
 *    request at all when none do.
 *  - Edit reads the row again before the editor opens, so what is rewritten is
 *    the pack as the database has it. A read that fails or is slow opens the
 *    editor on the screen's copy, as before: the button is never held shut.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { blockEnd, src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { changedColumns, EDIT_READ_MS, within } from "../lib/pack-edit";

const PAGE = withoutComments(src("app/pack/[id]/page.tsx"));

type Card = { question: string; answer: string };
const pack = () => ({
  title: "Glycolysis",
  studyGuide: [{ step: 1, title: "Start", content: "Glucose in." }],
  keyConcepts: [{ term: "ATP", definition: "Energy currency." }],
  flashcards: [
    { question: "Q1", answer: "A1" },
    { question: "Q2", answer: "A2" },
    { question: "Q3", answer: "A3" },
  ] as Card[],
});

test("a rename sends the title and nothing else", () => {
  const before = pack();
  const after = { ...pack(), title: "Glycolysis, week 3" };
  assert.deepEqual(changedColumns(before, after), { title: "Glycolysis, week 3" });
  // The three it leaves out are the ones another device may have rewritten.
  for (const column of ["study_guide", "key_concepts", "flashcards"]) {
    assert.equal(column in changedColumns(before, after), false, `${column} went with a rename`);
  }
});

test("each column goes only when it was the one edited, under the name the table gives it", () => {
  const before = pack();

  const cards = pack();
  cards.flashcards[2] = { question: "Q3", answer: "A3, corrected" };
  assert.deepEqual(changedColumns(before, cards), { flashcards: cards.flashcards });

  const guide = pack();
  guide.studyGuide[0].content = "Glucose in, two ATP spent.";
  assert.deepEqual(changedColumns(before, guide), { study_guide: guide.studyGuide });

  const concepts = pack();
  concepts.keyConcepts.push({ term: "NADH", definition: "Carries electrons." });
  assert.deepEqual(changedColumns(before, concepts), { key_concepts: concepts.keyConcepts });

  const two = pack();
  two.title = "Renamed";
  two.flashcards[0].question = "Q1?";
  assert.deepEqual(Object.keys(changedColumns(before, two)).sort(), ["flashcards", "title"]);
});

test("nothing typed, or typed and put back, is nothing to send", () => {
  assert.deepEqual(changedColumns(pack(), pack()), {});
  // By value, the way Cancel decides whether to ask: a copy is not a change.
  const before = pack();
  const after = { ...before, flashcards: before.flashcards.map((c) => ({ ...c })) };
  assert.deepEqual(changedColumns(before, after), {});
  // A card moved is a change even with the same cards: card_progress is by index.
  const swapped = pack();
  swapped.flashcards.reverse();
  assert.deepEqual(Object.keys(changedColumns(pack(), swapped)), ["flashcards"]);
});

test("with no copy of what Edit opened on, everything is sent, as it always was", () => {
  const after = pack();
  assert.deepEqual(changedColumns(null, after), {
    title: after.title, study_guide: after.studyGuide, key_concepts: after.keyConcepts, flashcards: after.flashcards,
  });
});

test("the read before Edit is waited for, but not for long, and a failure is not a refusal", async () => {
  assert.equal(await within(Promise.resolve("row"), 50), "row");
  assert.equal(await within(Promise.reject(new Error("offline")), 50), null, "a read that threw kept the editor shut");
  const began = Date.now();
  assert.equal(await within(new Promise(() => {}), 40), null, "a read that never answers kept the editor shut");
  assert.ok(Date.now() - began < 1000);
  // A PostgREST builder is a thenable, not a Promise.
  const thenable = { then: (ok: (v: number) => void) => { ok(7); } } as PromiseLike<number>;
  assert.equal(await within(thenable, 50), 7);
  assert.ok(EDIT_READ_MS >= 1000 && EDIT_READ_MS <= 5000, "Edit waits about three seconds, not a spinner's worth");
});

/** The body of the page's function `name`. */
function body(name: string): string {
  const at = PAGE.search(new RegExp(`\\bfunction ${name}\\s*\\(`));
  assert.ok(at >= 0, `${name} is gone from the pack screen`);
  const open = PAGE.indexOf("{", PAGE.indexOf(")", at));
  return PAGE.slice(open, blockEnd(PAGE, open));
}

test("Save builds its update from what changed, and sends nothing when nothing did", () => {
  const save = body("saveEdits");
  // The cards are the screen's without an added card nobody typed in
  // (tests/pack-add-card.test.ts holds that rule); the other three as they are.
  const built = /const (\w+) = changedColumns\((\w+),\s*\{\s*title,\s*studyGuide,\s*keyConcepts,\s*flashcards: (\w+)\s*\}\)/.exec(save);
  assert.ok(built, "saveEdits does not ask changedColumns what to send");
  const [, changes, before, cards] = built;
  assert.ok(save.includes(`const ${cards} = dropBlankAdded(${before}?.flashcards ?? null, flashcards);`),
    "the cards Save compares are not the ones on screen");
  // Against the copy Edit kept, which Cancel restores from too.
  assert.match(body("startEdits"), new RegExp(`set${before[0].toUpperCase()}${before.slice(1)}\\(`), `${before} is not what Edit opened on`);

  assert.match(save, new RegExp(`\\.update\\(${changes}\\)\\s*\\.eq\\("id", pack\\.id\\)\\s*\\.eq\\("user_id", userId\\)\\s*\\.select\\("id"\\)`),
    "the update is not the changed columns, by id and by owner, with the rows read back");
  assert.doesNotMatch(save, /\.update\(\{/, "a literal update sends columns nobody edited");
  assert.match(save, /wroteNothing\(/, "a save that changed no row is a save that failed");

  // Nothing changed: the editor closes and no request is made.
  const empty = save.indexOf(`Object.keys(${changes}).length === 0`);
  const request = save.indexOf("supabase");
  assert.ok(empty >= 0 && empty < request, "an untouched editor still reaches the database");
  const quiet = save.slice(empty, request);
  assert.match(quiet, /setEditMode\(false\);[^}]*return;/, "an untouched Save does not close the editor");
});

test("Edit reads the row, by id and by owner, before the editor opens", () => {
  const open = body("startEdits");
  const read = open.search(/\.select\("title, study_guide, key_concepts, flashcards"\)\s*\.eq\("id", pack\.id\)\s*\.eq\("user_id", userId\)\s*\.maybeSingle\(\)/);
  const opened = open.indexOf("setEditMode(true)");
  assert.ok(read >= 0, "Edit opens on what the page loaded, however long ago that was");
  assert.ok(opened > read, "the editor opens before the row has been read");
  assert.equal(open.indexOf("setEditMode(true)", opened + 1), -1, "the editor opens from two places in startEdits");
  assert.match(open, /await within\(/, "the read can hold the editor shut for as long as it likes");
  assert.match(open, /EDIT_READ_MS/);

  // What came back goes on screen through the coercers the load uses, so the
  // cards are the same cards at the same indexes; and the copy kept for Cancel
  // and for Save's comparison is that fresh one.
  for (const call of ["coerceSteps(row.study_guide)", "coerceConcepts(row.key_concepts)", "coerceStoredCards(row.flashcards)"]) {
    assert.ok(open.includes(call), `Edit does not read the row through ${call}`);
  }
  for (const setter of ["setTitle(", "setStudyGuide(", "setKeyConcepts(", "setFlashcards("]) {
    const at = open.indexOf(setter);
    assert.ok(at > read && at < opened, `${setter}…) does not run between the read and the editor opening`);
  }
  const kept = open.indexOf("setBeforeEdits(");
  assert.ok(kept > read && kept < opened, "the copy Cancel restores is taken before the row was read");
  // And that copy is the row that was read. Without `shown = fresh` the editor
  // showed the fresh cards while Save compared against the stale ones: a
  // rename then sent every column the other device had changed, as this
  // page's own edit, and Cancel put the old cards back on screen.
  const made = open.indexOf("const fresh = {");
  const taken = open.indexOf("shown = fresh;");
  assert.ok(made > read, "the row read is not gathered into one fresh copy");
  assert.ok(taken > made && taken < kept, "what Cancel restores and Save compares against is not the row Edit just read");
  assert.equal(open.slice(kept, open.indexOf(")", kept) + 1), "setBeforeEdits(shown)");
  assert.match(open, /let shown = \{ title, studyGuide, keyConcepts, flashcards \};/);
  // One read a press.
  assert.match(open, /if \(openingEdits\.current\) return;/);
  assert.match(open, /finally \{\s*openingEdits\.current = false;/, "a read that threw leaves Edit dead for the rest of the visit");
});
