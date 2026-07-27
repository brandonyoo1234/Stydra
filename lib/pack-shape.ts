/**
 * What a study pack is, and how to get one out of untrusted input.
 *
 * A pack reaches the screen through a language model. The prompt asks for a
 * precise JSON shape and the model almost always obliges — but "almost always"
 * is the whole problem. Nothing between the model and React validated a single
 * field: `{"t":"card","question":{"a":1}}` became a card whose question was an
 * object, and React throws "Objects are not valid as a React child" on render.
 * That crash lands on the upload screen, after the student has waited thirty
 * seconds and spent one of three monthly packs, and it takes the whole pack
 * with it — including the twenty cards that were perfectly fine.
 *
 * So every field is coerced at the boundary, on this principle: salvage what
 * can be salvaged, drop what can't, never throw. A number where a string was
 * expected is stringified — a card reading "1859" is fine. An object where a
 * string was expected can't be shown to anyone, so that item is dropped and
 * the rest of the pack survives. A pack where nothing survives is a failure
 * the caller should report and refund, which is what `isEmptyPack` is for.
 *
 * The types lived in nine files as nine identical inline declarations. They
 * live here now, next to the only code that decides what they actually mean.
 */

export type StudyStep = { step: number; heading: string; content: string };
export type KeyConcept = { term: string; definition: string };
export type Flashcard = { question: string; answer: string };

export type StudyPack = {
  title: string;
  study_guide: StudyStep[];
  key_concepts: KeyConcept[];
  flashcards: Flashcard[];
};

/** A title has to fit a nav bar and a DB column. Truncated, never dropped. */
const MAX_TITLE_CHARS = 200;

/**
 * A non-empty display string, or null when there's nothing showable.
 *
 * Numbers are kept because a model answering "1859" is answering correctly.
 * Objects, arrays, booleans and null are not: there is no rendering of them
 * that helps a student, and `String({})` would put "[object Object]" on a
 * flashcard, which is worse than the card not existing.
 */
function text(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function fields(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/** A card needs both halves — half a card can't be studied. */
export function coerceCard(value: unknown): Flashcard | null {
  const o = fields(value);
  if (!o) return null;
  const question = text(o.question);
  const answer = text(o.answer);
  if (!question || !answer) return null;
  return { question, answer };
}

export function coerceConcept(value: unknown): KeyConcept | null {
  const o = fields(value);
  if (!o) return null;
  const term = text(o.term);
  const definition = text(o.definition);
  if (!term || !definition) return null;
  return { term, definition };
}

/**
 * A study step. The content is the step; a missing heading costs a line of
 * chrome, so it falls back to empty rather than throwing the teaching away.
 *
 * @param index position in the guide, used when the model forgets to number
 *   the step or numbers it with something that isn't a number.
 */
export function coerceStep(value: unknown, index: number): StudyStep | null {
  const o = fields(value);
  if (!o) return null;
  const content = text(o.content);
  if (!content) return null;
  const step = Number(o.step);
  return {
    step: Number.isFinite(step) ? step : index + 1,
    heading: text(o.heading) ?? "",
    content,
  };
}

export function coerceTitle(value: unknown, fallback: string): string {
  return text(value)?.slice(0, MAX_TITLE_CHARS) ?? fallback;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function coerceCards(value: unknown): Flashcard[] {
  return list(value)
    .map(coerceCard)
    .filter((c): c is Flashcard => c !== null);
}

/**
 * Cards read back out of the database, with every position preserved.
 *
 * `coerceCards` drops what it can't salvage, which is right at generation time
 * and wrong here: `card_progress` rows address a card by its index, so
 * dropping card 7 would silently re-point every review after it at the wrong
 * card — a student's whole spaced-repetition history, quietly shifted by one.
 *
 * So a card that can't be rendered keeps its slot and comes back blank. A
 * blank card is a bad card; a misaligned deck is a bad deck, and only one of
 * those is recoverable by regenerating.
 */
export function coerceStoredCards(value: unknown): Flashcard[] {
  return list(value).map((card) => {
    const o = fields(card);
    return {
      question: (o && text(o.question)) || "",
      answer: (o && text(o.answer)) || "",
    };
  });
}

export function coerceConcepts(value: unknown): KeyConcept[] {
  return list(value)
    .map(coerceConcept)
    .filter((c): c is KeyConcept => c !== null);
}

export function coerceSteps(value: unknown): StudyStep[] {
  return list(value)
    .map((v, i) => coerceStep(v, i))
    .filter((s): s is StudyStep => s !== null);
}

/**
 * A whole pack from whatever the model (or an old database row) actually sent.
 *
 * @param fallbackTitle shown when the model didn't name the pack. The caller
 *   passes a translated string; this file has no locale.
 */
export function coercePack(value: unknown, fallbackTitle: string): StudyPack {
  const o = fields(value) ?? {};
  return {
    title: coerceTitle(o.title, fallbackTitle),
    study_guide: coerceSteps(o.study_guide),
    key_concepts: coerceConcepts(o.key_concepts),
    flashcards: coerceCards(o.flashcards),
  };
}

/**
 * Nothing to study. Key concepts alone don't count — a list of terms with no
 * cards and no guide is what a badly truncated response looks like, and
 * showing it as a finished pack is how a student loses one of three for a
 * generation that didn't work.
 */
export function isEmptyPack(pack: StudyPack): boolean {
  return pack.flashcards.length === 0 && pack.study_guide.length === 0;
}
