/**
 * An owner can add the card the generator missed, and every other card keeps
 * its ratings.
 *
 * On main the editor is two textareas per card and nothing that appends. An
 * owner who finds a fact missing from the deck can generate the pack again,
 * which spends one of the month's packs and starts every rating over, or leave
 * the deck incomplete. And a pack that came back with no cards hides the whole
 * Flashcards section, in the editor too.
 *
 * What is held here:
 *
 *  - "Add a card" is in the editor, under the last card, and appends. Nothing
 *    in the editor inserts, cuts out or reorders: card_progress addresses a
 *    card by its index, so only the end is a safe place for a new one. (Remove
 *    empties a slot where it stands; tests/pack-remove-card.test.ts.)
 *  - An added card nobody typed in is not saved, and is not a change: Save
 *    sends nothing for it and Cancel does not ask (`dropBlankAdded`). A card
 *    that was in the pack when Edit opened is never dropped, whatever it holds.
 *  - Edit answers its press while it reads the row, and does not open the
 *    editor under a study overlay opened in that wait.
 *  - A card added by hand does not change what the pack was built at. The Pro
 *    offer under the cards reads the deck's size as evidence of a plan ("this
 *    pack stopped at 10 cards", "this pack was built at Pro size"); with Add,
 *    a free pack of ten became eleven and was told it was built at Pro size,
 *    and one of nine became a ten nothing had stopped. So an added card is
 *    saved marked, and the offer counts the cards in front of the first mark.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { blockEnd, src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { ADDED_CARD_GAP, builtCardCount, changedColumns, dropBlankAdded, EDIT_CARD_CAP, markAdded, scrollForAddedCard } from "../lib/pack-edit";
import { coerceStoredCards } from "../lib/pack-shape";
import { PLAN_CARDS } from "../lib/plan";
import { LOCALES } from "../lib/i18n/config";

const PAGE = withoutComments(src("app/pack/[id]/page.tsx"));

type Card = { question: string; answer: string };
const card = (question: string, answer: string): Card => ({ question, answer });
const EMPTY = () => card("", "");
const deck = () => [card("Q1", "A1"), card("Q2", "A2"), card("Q3", "A3")];
const draft = (flashcards: Card[]) => ({
  title: "Glycolysis",
  studyGuide: [{ step: 1, title: "Start", content: "Glucose in." }],
  keyConcepts: [{ term: "ATP", definition: "Energy currency." }],
  flashcards,
});

/** The body of the page's function `name`. */
function body(name: string): string {
  const at = PAGE.search(new RegExp(`\\bfunction ${name}\\s*\\(`));
  assert.ok(at >= 0, `${name} is gone from the pack screen`);
  const open = PAGE.indexOf("{", PAGE.indexOf(")", at));
  return PAGE.slice(open, blockEnd(PAGE, open));
}

test("an added card left empty is dropped, wherever it stands among the added ones", () => {
  const before = deck();
  assert.deepEqual(dropBlankAdded(before, [...deck(), EMPTY()]), deck());
  assert.deepEqual(dropBlankAdded(before, [...deck(), EMPTY(), EMPTY(), EMPTY()]), deck());
  // Spaces and a newline are what a thumb leaves behind, not a card.
  assert.deepEqual(dropBlankAdded(before, [...deck(), card("  ", "\n")]), deck());
  // Typed in the second added card and not the first: the first is not a card
  // and is not saved. Neither has a card_progress row yet, so the second can
  // take the index the first would have had.
  const gap = [...deck(), EMPTY(), card("Q5", "A5"), EMPTY()];
  assert.deepEqual(dropBlankAdded(before, gap), [...deck(), card("Q5", "A5")]);
});

test("an added card with either side typed is work, and is kept as typed", () => {
  const before = deck();
  for (const added of [card("What does PFK do?", ""), card("", "Commits glucose to glycolysis."), card("Q4", "A4"), card(" Q4 ", "")]) {
    const after = [...deck(), added];
    const out = dropBlankAdded(before, after);
    assert.deepEqual(out, after);
    // Nothing to drop is the same array: no copy, nothing re-rendered.
    assert.equal(out, after);
  }
});

test("a card that was in the pack when Edit opened is never dropped, whatever it holds", () => {
  // The last card of the stored pack is blank (a half-generated card, or one
  // the owner emptied last week). Its index has a card_progress row.
  const before = [card("Q1", "A1"), EMPTY(), EMPTY()];
  assert.deepEqual(dropBlankAdded(before, [card("Q1", "A1"), EMPTY(), EMPTY()]), before);
  assert.deepEqual(dropBlankAdded(before, [card("Q1", "A1"), EMPTY(), EMPTY(), EMPTY()]), before);
  // Emptied in this editing session: still its own index, still sent.
  const emptied = [card("Q1", "A1"), card("Q2", "A2"), EMPTY()];
  assert.deepEqual(dropBlankAdded(deck(), emptied), emptied);
  // A pack with no cards at all.
  assert.deepEqual(dropBlankAdded([], [EMPTY()]), []);
  assert.deepEqual(dropBlankAdded([], [card("Q1", "A1")]), [card("Q1", "A1")]);
  // Never opened through Edit: nothing is known to have been added.
  const unknown = [card("Q1", "A1"), EMPTY()];
  assert.equal(dropBlankAdded(null, unknown), unknown);
});

test("a card added and typed in is one column sent, with every earlier card as it was", () => {
  const before = draft(deck());
  const typed = [...deck(), card("What does PFK do?", "Commits glucose to glycolysis.")];
  const after = draft(dropBlankAdded(before.flashcards, typed));
  const changes = changedColumns(before, after);
  assert.deepEqual(Object.keys(changes), ["flashcards"]);
  assert.equal(changes.flashcards!.length, before.flashcards.length + 1);
  assert.deepEqual(changes.flashcards!.slice(0, before.flashcards.length), before.flashcards);
  assert.equal(JSON.stringify(changes.flashcards!.slice(0, 3)), JSON.stringify(deck()));
});

test("Add and then Save or Cancel with nothing typed is no request and no question", () => {
  const before = draft(deck());
  const stray = [...deck(), EMPTY()];
  // Save: nothing differs, so nothing is sent.
  assert.deepEqual(changedColumns(before, draft(dropBlankAdded(before.flashcards, stray))), {});
  // Cancel compares the same way before it asks.
  assert.equal(JSON.stringify(before), JSON.stringify(draft(dropBlankAdded(before.flashcards, stray))));
  // Without the trim it would have been a PATCH carrying an empty card.
  assert.deepEqual(Object.keys(changedColumns(before, draft(stray))), ["flashcards"]);
});

test("the editor has Add a card under the cards, and it appends", () => {
  const add = body("addCard");
  assert.match(add, /setFlashcards\(\[\.\.\.flashcards, \{ question: "", answer: "" \}\]\)/, "Add does not append an empty card");
  assert.match(add, /if \(flashcards\.length >= EDIT_CARD_CAP\) return;/);
  assert.equal(EDIT_CARD_CAP, 300);

  const button = /\{editMode && flashcards\.length < EDIT_CARD_CAP && \(\s*<button type="button" data-add-card="" onClick=\{addCard\}([^>]*)>\s*\{t\("pack\.addCard"\)\}\s*<\/button>\s*\)\}/.exec(PAGE);
  assert.ok(button, "no Add a card button in the editor, or it is offered outside it or past the cap");
  assert.match(button[1], /btn-ghost[^"]*\bw-full\b/, "the button is not the full-width ghost");
  assert.match(button[1], /minHeight: 44/, "the button is under a thumb's 44 px");

  // After the last card and inside the Flashcards section.
  const grid = PAGE.indexOf("{flashcards.map((card, i) =>");
  const section = PAGE.indexOf("</section>", grid);
  assert.ok(grid >= 0 && button.index > grid && button.index < section, "Add a card is not under the card grid");
});

test("a pack with no cards still shows its Flashcards section in the editor", () => {
  const gate = /\{\(flashcards\.length > 0 \|\| editMode\) && \(\s*<section>\s*<div[^>]*>\s*<h2[^>]*>\{t\("pack\.flashcards"\)\}<\/h2>/.exec(PAGE);
  assert.ok(gate, "the Flashcards section is hidden from an editor with no cards, and Add with it");
  assert.doesNotMatch(PAGE, /\{flashcards\.length > 0 && \(\s*<section>/, "the old gate is still there");
});

test("nothing in the editor inserts, removes or reorders a card", () => {
  assert.doesNotMatch(PAGE, /\bflashcards\.(splice|unshift|shift|pop|reverse|sort|toSpliced|toReversed|toSorted)\(/);
  assert.doesNotMatch(PAGE, /setFlashcards\(\s*flashcards\.(filter|slice)\(/);
  // Every array literal handed to setFlashcards starts with the cards there are.
  for (const literal of PAGE.matchAll(/setFlashcards\(\[([^\]]{0,40})/g)) {
    assert.match(literal[1], /^\.\.\.flashcards, \{/, `setFlashcards([${literal[1]}… puts a card somewhere other than the end`);
  }
});

test("the cursor goes to the new card's question, and only after Add", () => {
  assert.match(body("addCard"), /focusAdded\.current = true;\s*setFlashcards\(/);
  const effect = /useEffect\(\(\) => \{\s*if \(!focusAdded\.current\) return;\s*focusAdded\.current = false;([\s\S]*?)\}, \[flashcards\.length\]\);/.exec(PAGE);
  assert.ok(effect, "no effect puts the cursor in the added card");
  assert.match(effect[1], /lastQuestion\.current/);
  assert.match(effect[1], /\.focus\(\{ preventScroll: true \}\)/);
  assert.match(PAGE, /<textarea value=\{card\.question\}[^>]*ref=\{i === flashcards\.length - 1 \? lastQuestion : undefined\}/);
  // Then the page moves by what the bar at the foot of the screen covers,
  // measured from the button (the card, at the cap) and the bar themselves.
  assert.match(effect[1], /document\.querySelector\("\[data-edit-bar\]"\)/);
  assert.match(effect[1], /const foot = addButton\.current \?\? field\.parentElement \?\? field;/);
  assert.match(effect[1], /scrollForAddedCard\(\{\s*fieldTop: field\.getBoundingClientRect\(\)\.top,\s*footBottom: foot\.getBoundingClientRect\(\)\.bottom,\s*barTop: bar \? bar\.getBoundingClientRect\(\)\.top : window\.innerHeight,\s*\}\)/);
  assert.match(effect[1], /if \(by !== 0\) window\.scrollBy\(\{ top: by \}\);/);
  assert.match(PAGE, /data-add-card="" onClick=\{addCard\} ref=\{addButton\}/);
});

test("the page moves just far enough that the new card and Add are above the bar", () => {
  // A 320x568 phone as measured: the question at 252, Add's foot at 484, the
  // bar's top edge at 434. Add was 6 px behind the bar and could not be pressed.
  const by = scrollForAddedCard({ fieldTop: 252, footBottom: 484, barTop: 434 });
  assert.equal(by, 484 - (434 - ADDED_CARD_GAP));
  assert.ok(484 - by <= 434 - ADDED_CARD_GAP, "Add is still behind the bar");
  assert.ok(252 - by >= ADDED_CARD_GAP, "the question went off the top");
  // Everything already above the bar: a laptop, or the right-hand column.
  assert.equal(scrollForAddedCard({ fieldTop: 390, footBottom: 622, barTop: 654 }), 0);
  assert.equal(scrollForAddedCard({ fieldTop: 390, footBottom: 642, barTop: 654 }), 0);
  assert.equal(scrollForAddedCard({ fieldTop: 390, footBottom: 643, barTop: 654 }), 1);
  // A screen too short for both: the question being typed in wins.
  assert.equal(scrollForAddedCard({ fieldTop: 60, footBottom: 400, barTop: 250 }), 60 - ADDED_CARD_GAP);
  // The question above the top of the screen is brought back down.
  assert.equal(scrollForAddedCard({ fieldTop: -40, footBottom: 190, barTop: 434 }), -40 - ADDED_CARD_GAP);
});

test("Save and Cancel both leave an untouched added card out", () => {
  const save = body("saveEdits");
  const trimmed = /const (\w+) = dropBlankAdded\(beforeEdits\?\.flashcards \?\? null, flashcards\);/.exec(save);
  assert.ok(trimmed, "Save sends the empty card Add left");
  const cards = trimmed[1];
  assert.ok(save.indexOf(trimmed[0]) < save.indexOf("changedColumns("), "the trim runs after Save decided what changed");
  assert.match(save, new RegExp(`changedColumns\\(beforeEdits, \\{ title, studyGuide, keyConcepts, flashcards: ${cards} \\}\\)`));
  // Both ways out of a Save that closes the editor take the empty card off the
  // screen too: once with nothing to send, once after the row was written.
  const closes = [...save.matchAll(new RegExp(`setFlashcards\\(${cards}\\);[^}]*?setEditMode\\(false\\);`, "g"))];
  assert.equal(closes.length, 2, "an empty added card stays on screen after Save closed the editor");

  const cancel = body("cancelEdits");
  const kept = /const (\w+) = dropBlankAdded\(kept\?\.flashcards \?\? null, flashcards\);/.exec(cancel);
  assert.ok(kept, "Cancel asks about an empty card nobody typed in");
  assert.match(cancel, new RegExp(`JSON\\.stringify\\(\\{ title, studyGuide, keyConcepts, flashcards: ${kept[1]} \\}\\)`));
  assert.match(cancel, /setFlashcards\(kept\.flashcards\);/);
});

test("Edit says it is loading, and cannot be pressed twice in the wait", () => {
  const button = /<button onClick=\{startEdits\}([^>]*)>([^<]*)<\/button>/.exec(PAGE);
  assert.ok(button, "the Edit button is gone");
  assert.match(button[1], /disabled=\{editOpening\}/);
  assert.match(button[1], /aria-busy=\{editOpening\}/);
  assert.equal(button[2].trim(), '{editOpening ? t("common.loading") : t("pack.edit")}');
});

test("Edit does not open the editor under a study overlay opened while it was reading", () => {
  const open = body("startEdits");
  const read = open.indexOf("await within(");
  const stop = open.indexOf("if (overlayNow.current) return;");
  assert.ok(read >= 0 && stop > read, "nothing after the read asks whether the student is studying now");
  for (const next of ["setTitle(", "setFlashcards(", "setBeforeEdits(", "setEditMode(true)"]) {
    assert.ok(open.indexOf(next) > stop, `${next}…) runs before the overlay is looked for`);
  }
  // Still inside the try, so the button comes back.
  assert.ok(stop < open.indexOf("finally {"));
  // What the ref holds is the four overlays this screen can raise, as of the
  // last render; the closure startEdits runs in is older than that.
  assert.match(PAGE, /const overlayUp = studyDeal !== null \|\| recallMode \|\| weakSpotsMode \|\| dueMode;/);
  assert.match(PAGE, /useEffect\(\(\) => \{ overlayNow\.current = overlayUp; \}, \[overlayUp\]\);/);
});

test("the button has a name in all ten languages, beside Edit", () => {
  const seen = new Set<string>();
  for (const locale of LOCALES) {
    const file = src(`lib/i18n/dictionaries/${locale}.ts`);
    const at = /^ {4}edit: ".*",\n(?: {4}\/\/.*\n)* {4}addCard: "(.+)",$/m.exec(file);
    assert.ok(at, `${locale} has no pack.addCard after pack.edit`);
    seen.add(at[1]);
  }
  assert.equal(seen.size, LOCALES.length, "two languages share one wording for Add a card");
});

// ── what the pack was built at ──────────────────────────────────────────────

/** A stored pack of `n` generated cards, as the row holds it. */
const stored = (n: number): Card[] => Array.from({ length: n }, (_, i) => card(`Q${i + 1}`, `A${i + 1}`));

test("an added card does not change the size the pack was built at", () => {
  // The free pack the reviewer walked: ten cards, Edit, Add a card, type, Save.
  const free = stored(PLAN_CARDS.free);
  assert.equal(builtCardCount(free), PLAN_CARDS.free);
  const written = markAdded([...free, card("What does PFK do?", "Commits glucose.")], builtCardCount(free));
  assert.equal(written.length, PLAN_CARDS.free + 1);
  // Read back after a reload, off the row: still a pack the free plan stopped,
  // not one "built at Pro size".
  const reread = JSON.parse(JSON.stringify(written)) as unknown;
  assert.equal(builtCardCount(reread), PLAN_CARDS.free);
  // And nine with one added is not a pack that "stopped at 10 cards".
  const thin = stored(PLAN_CARDS.free - 1);
  const grown = JSON.parse(JSON.stringify(markAdded([...thin, card("Q", "A")], builtCardCount(thin)))) as unknown;
  assert.equal(builtCardCount(grown), PLAN_CARDS.free - 1);
  assert.notEqual(builtCardCount(grown), PLAN_CARDS.free);
});

test("only the added cards are marked, and the cards before them go as they were", () => {
  const before = stored(3);
  const after = [...before, card("Q4", "A4"), card("Q5", "")];
  const written = markAdded(after, 3);
  assert.deepEqual(written, [
    ...before,
    { question: "Q4", answer: "A4", added: true },
    { question: "Q5", answer: "", added: true },
  ]);
  // The same objects, not copies: cards 0..n-1 are byte-identical on the wire.
  for (let i = 0; i < 3; i++) assert.equal(written[i], after[i]);
  // What is on screen is not rewritten by sending it.
  assert.deepEqual(after[3], card("Q4", "A4"));
  // Nothing added is nothing marked, and the same array.
  assert.equal(markAdded(before, 3), before);
  assert.equal(markAdded(before, 10), before);
});

test("a card added last week keeps its mark when the deck is corrected this week", () => {
  // The screen holds a question and an answer and nothing else, so the mark is
  // put back by position each time the column is written.
  const row = JSON.parse(JSON.stringify(markAdded([...stored(10), card("Q11", "A11")], 10))) as unknown;
  const onScreen = coerceStoredCards(row);
  assert.deepEqual(onScreen[10], card("Q11", "A11"));
  onScreen[2] = card("Q3", "A3, corrected");
  const again = markAdded([...onScreen, card("Q12", "A12")], builtCardCount(row));
  assert.equal(builtCardCount(JSON.parse(JSON.stringify(again))), 10);
  assert.deepEqual(again[2], card("Q3", "A3, corrected"));
  assert.deepEqual(again.slice(10).map((c) => (c as { added?: boolean }).added), [true, true]);
});

test("a column that is not a list of marked cards counts as it always did", () => {
  assert.equal(builtCardCount(stored(25)), 25);
  assert.equal(builtCardCount([]), 0);
  for (const odd of [null, undefined, "[]", 7, { length: 4 }]) assert.equal(builtCardCount(odd), 0);
  // A card that is not an object, or whose mark is not `true`, was not added.
  assert.equal(builtCardCount([null, "card", { question: "Q", answer: "A", added: "true" }, { added: 1 }]), 4);
});

test("the Pro offer is told the size the pack was built at, not the size it was grown to", () => {
  const mounts = [...PAGE.matchAll(/<ProOffer\b[^>]*>/g)].map((m) => m[0]);
  assert.equal(mounts.length, 2, "a new mount of the offer has to say which size it is about");
  for (const mount of mounts) {
    assert.match(mount, /\bcards=\{builtCards\}/, `an offer counts hand-added cards as built: ${mount}`);
  }
  assert.match(PAGE, /const asksFirstPack = offersUpgrade && builtCards < PLAN_CARDS\.free;/);
  // Counted off the row as loaded, before the cards are normalised: the
  // screen's copy has no mark left on it, and would count every card as built.
  assert.match(PAGE, /const builtCards = builtCardCount\(pack\?\.flashcards\);/);
  assert.doesNotMatch(PAGE, /builtCardCount\((?!pack\?\.flashcards\))/, "the built size is counted off something other than the row");
  // And the row is kept as it arrived, so the marks are still on it.
  assert.match(PAGE, /if \(data\) \{\s*setPack\(data\);/);
  // Never by the editor: it is not state, so nothing can set it.
  assert.doesNotMatch(PAGE, /\bsetBuiltCards\b|\bbuiltCards = (?!builtCardCount)/);
});

test("Save marks the added cards on what it sends, and only when the cards go", () => {
  const save = body("saveEdits");
  const mark = "if (changes.flashcards) changes.flashcards = markAdded(changes.flashcards, builtCards);";
  const at = save.indexOf(mark);
  assert.ok(at >= 0, "Save sends an added card with nothing saying it was added");
  assert.ok(at > save.indexOf("changedColumns("), "the mark is put on before Save decided what changed");
  assert.ok(at > save.indexOf("Object.keys(changes).length === 0"), "the mark runs for a Save that sends nothing");
  assert.ok(at < save.indexOf(".update(changes)"), "the row is written before the added cards are marked");
  // What goes back on screen is the cards without it.
  assert.doesNotMatch(save, /setFlashcards\(changes/);
});
