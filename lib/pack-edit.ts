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
 * The cards without the empty ones Add left at the end.
 *
 * "Add a card" appends an empty card to type into. One that was added and
 * never typed in is not a card: it must not be saved, and it must not make
 * Cancel ask whether to throw the student's changes away. Only cards past
 * `before.length` are ever dropped, and only from the end. A card that was in
 * the pack when Edit opened stays where it is whatever it holds, because
 * card_progress addresses cards by index; and an added card with one side
 * typed is kept, since that side is work.
 *
 * `before` is null only when the editor was never opened through Edit, and
 * then nothing is known to have been added.
 */
export function dropBlankAdded<Card extends { question: string; answer: string }>(
  before: readonly Card[] | null,
  after: Card[],
): Card[] {
  if (!before) return after;
  let end = after.length;
  while (end > before.length && blank(after[end - 1])) end--;
  return end === after.length ? after : after.slice(0, end);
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
