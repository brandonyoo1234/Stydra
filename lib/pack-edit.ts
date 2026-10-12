/**
 * What the pack editor writes, and what it opens on.
 *
 * The editor used to send all four columns on every Save, from a copy of the
 * pack taken when the page was opened. A page left open on a laptop therefore
 * wrote its old cards over a correction made on a phone an hour later, the
 * moment its owner renamed the pack: one press on Save, four columns, three of
 * them never touched. Two rules end that. Save sends only the columns this
 * editor changed, and Edit reads the row again before it opens, so what is
 * rewritten is what the database holds now.
 */

/** The editor's four fields, as the screen holds them. */
export type PackDraft<Step = unknown, Concept = unknown, Card = unknown> = {
  title: string;
  studyGuide: Step[];
  keyConcepts: Concept[];
  flashcards: Card[];
};

/** The same four as `packs` names them. Only the ones a save has to send. */
export type PackColumns<Step = unknown, Concept = unknown, Card = unknown> = {
  title?: string;
  study_guide?: Step[];
  key_concepts?: Concept[];
  flashcards?: Card[];
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The columns that differ from what Edit opened on, and no others.
 *
 * Compared by value, the way Cancel decides whether to ask: typing a letter
 * and deleting it again is not a change. `before` is null only when the editor
 * was never opened through Edit, and then nothing is known to be untouched, so
 * everything is sent, as it always was.
 */
export function changedColumns<Step, Concept, Card>(
  before: PackDraft<Step, Concept, Card> | null,
  after: PackDraft<Step, Concept, Card>,
): PackColumns<Step, Concept, Card> {
  const out: PackColumns<Step, Concept, Card> = {};
  if (!before || !same(before.title, after.title)) out.title = after.title;
  if (!before || !same(before.studyGuide, after.studyGuide)) out.study_guide = after.studyGuide;
  if (!before || !same(before.keyConcepts, after.keyConcepts)) out.key_concepts = after.keyConcepts;
  if (!before || !same(before.flashcards, after.flashcards)) out.flashcards = after.flashcards;
  return out;
}

/** How long Edit waits for the row before opening on what is on screen. */
export const EDIT_READ_MS = 3000;

/**
 * The answer, or null once `ms` has passed or the read threw.
 *
 * Edit is a button the student pressed to start typing. A read that hangs on a
 * train must not hold the editor shut, and one that fails is no reason to
 * refuse it: the editor opens on the screen's copy, as it did before.
 */
export function within<T>(read: PromiseLike<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    Promise.resolve(read).then(
      (value) => { clearTimeout(timer); resolve(value); },
      () => { clearTimeout(timer); resolve(null); },
    );
  });
}

/** The most cards a pack is grown to by hand. At it, Add is not offered. */
export const EDIT_CARD_CAP = 300;

const blank = (card: { question: string; answer: string }) =>
  card.question.trim() === "" && card.answer.trim() === "";

/**
 * The cards without the empty ones Add left behind.
 *
 * "Add a card" appends an empty card to type into. One that was added and
 * never typed in is not a card: it must not be saved, and it must not make
 * Cancel ask whether to throw the student's changes away. Every such card is
 * dropped, wherever it stands among the added ones: Add pressed twice and the
 * second card typed in used to save the first, empty, for good, because only
 * the end of the list was looked at. Only cards past `before.length` are ever
 * dropped. A card that was in the pack when Edit opened stays where it is
 * whatever it holds, because card_progress addresses cards by index; and an
 * added card with one side typed is kept, since that side is work.
 *
 * `before` is null only when the editor was never opened through Edit, and
 * then nothing is known to have been added.
 */
export function dropBlankAdded<Card extends { question: string; answer: string }>(
  before: readonly Card[] | null,
  after: Card[],
): Card[] {
  if (!before) return after;
  const kept = after.filter((card, i) => i < before.length || !blank(card));
  return kept.length === after.length ? after : kept;
}

/**
 * Whether a slot holds a card that was removed: nothing on either side.
 *
 * A removed card is not cut out of the list. card_progress addresses a card
 * by its index, so cutting card 3 out of 12 would hand cards 4 to 12 the
 * ratings of the card before each. Its slot is emptied instead and stays
 * where it is. Nothing deals an empty slot (`isStudyable`,
 * lib/review-queue.ts: review, due, weak spots, the quiz and the tutor's card
 * context all pass over it) and the pack page does not draw it.
 */
export function isRemoved(card: { question: string; answer: string }): boolean {
  return blank(card);
}

/**
 * How many cards the pack holds: its slots less the removed ones.
 *
 * What the pack page prints as the size of the deck and takes Unseen from. A
 * card with one side typed is still a card here, as it is still drawn.
 */
export function cardsLeft(cards: readonly { question: string; answer: string }[]): number {
  return cards.reduce((n, card) => (blank(card) ? n : n + 1), 0);
}

/**
 * The cards with card `i` removed.
 *
 * A card added since Edit opened (`i >= before.length`) has no ratings and no
 * row anywhere, so it is taken out and the added cards after it close up. A
 * card that was in the pack when Edit opened becomes an empty slot at the same
 * index, and every other card keeps its place: see `isRemoved`. Slots at the
 * end are emptied like any other and never cut off, because the next card
 * added would land on that index and inherit the removed card's ratings.
 *
 * `before` null is an editor never opened through Edit: every card is taken
 * to have been there. An index outside the list changes nothing.
 */
export function removeCard<Card extends { question: string; answer: string }>(
  before: readonly Card[] | null,
  cards: Card[],
  i: number,
): Card[] {
  if (!Number.isInteger(i) || i < 0 || i >= cards.length) return cards;
  if (before && i >= before.length) return cards.filter((_, at) => at !== i);
  return cards.map((card, at) => (at === i ? { ...card, question: "", answer: "" } : card));
}

/**
 * The slots the editor does not draw: the ones already empty when it opened.
 *
 * Not "every empty slot": a student who selects a card's question and answer
 * and deletes them is still typing in that card, and it must not leave the
 * screen under the cursor. Remove adds its own slot to this list.
 */
export function removedSlots(cards: readonly { question: string; answer: string }[]): number[] {
  const out: number[] = [];
  cards.forEach((card, i) => { if (blank(card)) out.push(i); });
  return out;
}

/** The air kept between the added card and the edges it must clear. */
export const ADDED_CARD_GAP = 12;

/**
 * How far down the page moves once a card has been added, in px.
 *
 * The new card takes the place the button had and pushes the button down,
 * behind the Cancel and Save bar that rides the foot of the screen. So the
 * page moves by what the foot of the pair (`footBottom`: the button, or the
 * card when the pack is at its cap) is over the bar's top edge by, and never
 * so far that the question being typed in leaves the top of the screen. All
 * three are distances from the top of the viewport. Zero when everything
 * already fits, which is a laptop and the right-hand column of the grid.
 */
export function scrollForAddedCard(at: { fieldTop: number; footBottom: number; barTop: number }): number {
  const over = at.footBottom - (at.barTop - ADDED_CARD_GAP);
  const room = at.fieldTop - ADDED_CARD_GAP;
  // The question itself is off the top: bring it back, whatever the foot does.
  if (room < 0) return room;
  return Math.max(0, Math.min(over, room));
}

/**
 * How many of a stored pack's cards the generator made: the ones in front of
 * the first card added by hand.
 *
 * The pack screen reads the size of a deck as evidence of the plan it was
 * built on: ten cards is a pack the free plan stopped, more is one built at
 * Pro size. That held while nothing but a generator could set the size. Add a
 * card ended it: ten cards and one typed in is eleven, and the screen told a
 * free owner their pack "was built at Pro size"; nine and one is ten, a pack
 * that "stopped at 10 cards" which nothing stopped. The row has no column for
 * the size it was built at, so the cards carry it: an added card is saved with
 * `added: true` (`markAdded`), and this counts up to the first of them.
 *
 * Read from the column as stored, before the cards are normalised, because
 * the normaliser keeps a question and an answer and nothing else. A column
 * that is not a list holds no cards.
 */
export function builtCardCount(stored: unknown): number {
  if (!Array.isArray(stored)) return 0;
  const first = stored.findIndex(
    (card) => typeof card === "object" && card !== null && (card as { added?: unknown }).added === true,
  );
  return first === -1 ? stored.length : first;
}

/**
 * The cards as Save writes them: every one past the `built` the generator made
 * says it was added by hand.
 *
 * By position, not by remembering which were typed today, so a card added last
 * week keeps its mark when the owner corrects it this week and the whole
 * column is written again. Cards the generator made are sent as they are.
 */
export function markAdded<Card extends object>(cards: Card[], built: number): Card[] {
  if (cards.length <= built) return cards;
  return cards.map((card, i) => (i >= built ? { ...card, added: true as const } : card));
}
