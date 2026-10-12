/**
 * An owner can take a wrong card out of a pack, and every other card keeps
 * its ratings.
 *
 * On main the editor has two textareas per card and "Add a card". A card the
 * generator got wrong could be corrected or left; it could not be removed, and
 * the only way to a deck without it was to generate the pack again, which
 * spends one of the month's packs and starts every rating over.
 *
 * What is held here:
 *
 *  - Remove does not cut a card out of the list. card_progress addresses a
 *    card by its index, so cutting card 3 out of 12 would hand cards 4 to 12
 *    the ratings of the card before each. The slot is emptied where it stands
 *    (`removeCard`), nothing deals an empty slot (`isStudyable`), and the pack
 *    page does not draw one.
 *  - A card added since Edit opened has no row anywhere, so it is taken out.
 *  - Add pressed twice and the second card typed in saves one card, not an
 *    empty one and then a typed one.
 *  - While Save is in flight nothing in the editor can be typed in, added or
 *    removed: what is on screen when the row comes back is what was sent.
 *  - The "nothing here yet, create a new pack" block is not drawn in the
 *    editor, where its link stood under Add a card and left with the edit.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { blockEnd, src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { changedColumns, dropBlankAdded, isRemoved, removeCard, removedSlots } from "../lib/pack-edit";
import { isStudyable } from "../lib/review-queue";

const PAGE = withoutComments(src("app/pack/[id]/page.tsx"));

type Card = { question: string; answer: string };
const card = (question: string, answer: string): Card => ({ question, answer });
const BLANK = () => card("", "");
const twelve = () => Array.from({ length: 12 }, (_, i) => card(`Question ${i + 1}?`, `Answer ${i + 1}.`));

/** The body of the page's function `name`. */
function body(name: string): string {
  const at = PAGE.search(new RegExp(`\\bfunction ${name}\\s*\\(`));
  assert.ok(at >= 0, `${name} is gone from the pack screen`);
  const open = PAGE.indexOf("{", PAGE.indexOf(")", at));
  return PAGE.slice(open, blockEnd(PAGE, open));
}

test("removing card 3 of 12 leaves twelve slots, the other eleven byte for byte, and slot 3 empty", () => {
  const before = twelve();
  const after = removeCard(before, twelve(), 3);
  assert.equal(after.length, 12, "the list got shorter: every later card now answers to the wrong card_progress row");
  assert.equal(JSON.stringify(after.slice(0, 3)), JSON.stringify(before.slice(0, 3)));
  assert.equal(JSON.stringify(after.slice(4)), JSON.stringify(before.slice(4)));
  assert.deepEqual(after[3], BLANK());
  assert.ok(isRemoved(after[3]));
  assert.ok(!isStudyable(after[3]), "an emptied slot would still be dealt in review");
  assert.deepEqual(removedSlots(after), [3]);
  // What Save sends: one column, twelve entries.
  const draft = (flashcards: Card[]) => ({ title: "T", studyGuide: [], keyConcepts: [], flashcards });
  const sent = changedColumns(draft(before), draft(dropBlankAdded(before, after)));
  assert.deepEqual(Object.keys(sent), ["flashcards"]);
  assert.equal(sent.flashcards!.length, 12);
});

test("the last card of the pack is emptied too, never cut off the end", () => {
  // Cut off, the next card added would land on index 11 and inherit its row.
  const before = twelve();
  const after = removeCard(before, twelve(), 11);
  assert.equal(after.length, 12);
  assert.deepEqual(after[11], BLANK());
  assert.equal(dropBlankAdded(before, after).length, 12, "Save cut the emptied last slot off");
  // And with every card removed the pack still has its twelve slots.
  let all = twelve();
  for (let i = 0; i < 12; i++) all = removeCard(before, all, i);
  assert.equal(dropBlankAdded(before, all).length, 12);
});

test("a card added since Edit opened is taken out, and the list shortens", () => {
  const before = twelve();
  const grown = [...twelve(), card("Added one?", "One."), card("Added two?", "Two.")];
  const after = removeCard(before, grown, 12);
  assert.equal(after.length, 13);
  assert.equal(JSON.stringify(after.slice(0, 12)), JSON.stringify(before));
  assert.deepEqual(after[12], card("Added two?", "Two."));
  // An editor never opened through Edit knows of no added card.
  assert.equal(removeCard(null, grown, 12).length, 14);
  // An index that is not a card changes nothing.
  for (const i of [-1, 14, 1.5, Number.NaN]) assert.equal(removeCard(before, grown, i), grown);
});

test("Add, Add, type in the second: one card is saved, not an empty one before it", () => {
  const q1 = card("Q1", "A1");
  const typed = card("Typed question?", "Typed answer.");
  assert.deepEqual(dropBlankAdded([q1], [q1, BLANK(), typed]), [q1, typed]);
  assert.deepEqual(dropBlankAdded([q1], [q1, BLANK(), typed, card(" ", "\n"), typed, BLANK()]), [q1, typed, typed]);
  // A slot that was in the pack stays, blank or not.
  assert.deepEqual(dropBlankAdded([q1, BLANK()], [q1, BLANK(), BLANK(), typed]), [q1, BLANK(), typed]);
});

test("the editor has a Remove on every card, a thumb high, named with the card's number", () => {
  const button = /<button type="button" data-remove-card="" onClick=\{\(\) => removeCardAt\(i\)\}([^>]*)>\s*\{t\("pack\.remove"\)\}\s*<\/button>/.exec(PAGE);
  assert.ok(button, "no Remove button on the editor's cards");
  assert.match(button[1], /minHeight: 44/, "Remove is under a thumb's 44 px");
  assert.match(button[1], /aria-label=\{`\$\{t\("pack\.remove"\)\} \$\{\w+\}`\}/, "eleven buttons all called Remove");
  assert.match(button[1], /disabled=\{saving\}/, "a card can be removed while the row is being written");

  const remove = body("removeCardAt");
  assert.match(remove, /setFlashcards\(removeCard\(beforeEdits\?\.flashcards \?\? null, flashcards, i\)\)/);
  // Nothing on this page cuts a card out by any other road.
  assert.doesNotMatch(PAGE, /\bflashcards\.(splice|toSpliced)\(/);
  assert.doesNotMatch(PAGE, /setFlashcards\(\s*flashcards\.(filter|slice)\(/);
});

test("an emptied slot is not drawn, in the editor or out of it, and the cards keep their indexes", () => {
  const skip = /\{flashcards\.map\(\(card, i\) => \{\s*if \(editMode \? goneSlots\.includes\(i\) : isRemoved\(card\)\) return null;/.exec(PAGE);
  assert.ok(skip, "an empty slot is drawn as a card");
  // Read mode still hands each card its own index: that is the card_progress key.
  const grid = PAGE.slice(skip.index, PAGE.indexOf("</section>", skip.index));
  assert.match(grid, /<FlashcardItem[^>]*\bindex=\{i\}/);
  // Edit opens knowing which slots are already empty.
  assert.match(body("startEdits"), /setGoneSlots\(removedSlots\(\w+\.flashcards\)\)/);
});

test("nothing in the editor can be typed in, added or removed while Save is in flight", () => {
  for (const field of [
    /<input value=\{title\}[^\n]*readOnly=\{saving\}/,
    /<input value=\{step\.heading\}[^\n]*readOnly=\{saving\}/,
    /<textarea value=\{step\.content\}[^\n]*readOnly=\{saving\}/,
    /<input value=\{concept\.term\}[^\n]*readOnly=\{saving\}/,
    /<textarea value=\{concept\.definition\}[^\n]*readOnly=\{saving\}/,
    /<textarea value=\{card\.question\}[^\n]*readOnly=\{saving\}/,
    /<textarea value=\{card\.answer\}[^\n]*readOnly=\{saving\}/,
  ]) assert.match(PAGE, field, `${field.source} can be typed in during a save`);
  assert.match(PAGE, /data-add-card="" onClick=\{addCard\} ref=\{addButton\} disabled=\{saving\}/);
  assert.match(body("addCard"), /if \(saving\) return;/);
  assert.match(body("removeCardAt"), /if \(saving\) return;/);
});

test("the empty-pack block and its way out are not drawn in the editor", () => {
  const gate = /\{([^{}]*)&& \(\s*<div[^>]*>\s*<p[^>]*>\{t\("pack\.noStudyGuide"\)\}<\/p>/.exec(PAGE);
  assert.ok(gate, "the empty-pack block is gone");
  assert.match(gate[1], /^!editMode && /, "Create new pack is drawn under Add a card, and a press leaves with the edit unsaved");
});

test("a signed-in reader with no such pack is told why and given two ways on", () => {
  const block = /\{!loading && !pack && !loadFailed && \(\s*<div[^>]*data-pack-not-found=""[^>]*>([\s\S]*?)\n\s*\)\}/.exec(PAGE);
  assert.ok(block, "Pack not found is still one grey line");
  assert.match(block[1], /<h1[^>]*>\{t\("pack\.packNotFound"\)\}<\/h1>/);
  assert.match(block[1], /\{t\("pack\.notYoursBody"\)\}/);
  const links = [...block[1].matchAll(/<Link href="([^"]+)"([^>]*)>\s*\{t\("([^"]+)"\)\}/g)].map((m) => [m[1], m[3], /minHeight: 44/.test(m[2])]);
  assert.deepEqual(links, [["/dashboard", "pack.myPacks", true], ["/upload", "pack.createNewPack", true]]);
  // A load that failed is a different sentence, with a retry.
  assert.match(PAGE, /\{!loading && !pack && loadFailed && \(\s*<div[^>]*>\s*<p[^>]*>\{t\("pack\.loadFailed"\)\}<\/p>\s*<button onClick=\{retry\}/);
});
