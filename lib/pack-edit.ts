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
