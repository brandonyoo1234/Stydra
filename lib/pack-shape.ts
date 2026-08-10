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
import {
  arrayItems as list,
  displayText as text,
  objectFields as fields,
} from "@/lib/model-json";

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
 *
 * `Number(o.step)` was the wrong reader for that last part, and only looked
 * right because `undefined` — the one shape anybody tests — comes out NaN and
 * falls back. Every other way of not being a number comes out **zero**:
 * `Number(null)`, `Number("")`, `Number([])` and `Number(false)` are all 0,
 * `Number.isFinite(0)` is true, and the guide the student paid for opens on
 * "Step 0". `true` is 1, so a second step can be numbered the same as the
 * first. Fractions and negatives pass too, which is "Step 2.5" and "Step -1".
 *
 * Through `text` first, which is the reader every other field on this shape
 * already goes through and which happens to draw exactly the right line: a
 * number or a numeric string comes back as digits — models emit `"step": "2"`
 * about as often as `2`, and the position is right either way — and null,
 * `""`, `[]`, `false`, `true` and a non-finite number all come back null,
 * where `Number(null)` is 0 and would not. What is left to require is that it
 * read back as a whole step, at least one. Anything else is the model having
 * forgotten, which is what `index` is for.
 */
export function coerceStep(value: unknown, index: number): StudyStep | null {
  const o = fields(value);
  if (!o) return null;
  const content = text(o.content);
  if (!content) return null;
  const stated = Number(text(o.step));
  return {
    step: Number.isInteger(stated) && stated >= 1 ? stated : index + 1,
    heading: text(o.heading) ?? "",
    content,
  };
}

/**
 * A pack's name, from a model's output or from a request body.
 *
 * Both callers are the same problem: a string somebody else wrote, on its way
 * somewhere with a size. The database column is one of those places; a model
 * prompt is the other, and it is the one that was missed. `/api/quiz`,
 * `/api/deepdive`, `/api/podcast` and `/api/study-plan` each interpolated the
 * request's title straight into the prompt they pay for, beside a `checkText`
 * capping the material at 40,000 characters — so the material was capped and
 * the sentence around it was not, which is what makes the cap decorative. The
 * title field could carry as many tokens as it liked, on four routes that are
 * reachable with nothing but a valid JWT and curl.
 *
 * Truncated rather than refused, on both sides. A title is what a pack is
 * called, not what it teaches: a study plan built from the right cards under a
 * name one word short is worth more to the student than a 400.
 */
export function coerceTitle(value: unknown, fallback: string): string {
  return text(value)?.slice(0, MAX_TITLE_CHARS) ?? fallback;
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

/**
 * A pack row as it came back from the database, with its cards normalised.
 *
 * The study screen has done this since malformed model output was found taking
 * it down. Eleven other screens read the same jsonb column and didn't: they
 * took `pack.flashcards` straight off the row and called `.length` on it for a
 * card count, or `.slice(0, 8).map(...)` to build a prompt. A row where that
 * column isn't a list of well-formed cards — a pack made before the generator
 * validated its own output — takes the whole screen with it.
 *
 * Several call sites had grown a private `?.length ?? 0` instead, which is how
 * the dashboard's card total survived a row that crashed the card count two
 * lines below it. One row, one answer: coerce where it leaves the database.
 */
export function coerceStoredPack<T extends { flashcards?: unknown }>(
  row: T,
): StoredPack<T> {
  return {
    ...row,
    flashcards: coerceStoredCards(row.flashcards),
  } as StoredPack<T>;
}

/**
 * The row with its cards replaced. `Omit` rather than an intersection: a
 * database row typed with `flashcards: null` intersected with `Flashcard[]`
 * collapses the whole row to `never`, and every other column with it.
 */
type StoredPack<T> = Omit<T, "flashcards"> & { flashcards: Flashcard[] };

/** Every pack of a list read, cards normalised. A failed read is no packs. */
export function coerceStoredPacks<T extends { flashcards?: unknown }>(
  rows: readonly T[] | null | undefined,
): StoredPack<T>[] {
  return (rows ?? []).map(coerceStoredPack);
}

/**
 * Newest first, for a pack list the database didn't get to order.
 *
 * Every other pack list in the app asks PostgREST for `.order("created_at",
 * { ascending: false })` and renders what arrives. The dashboard's shared packs
 * can't: that read names its ids in chunks so the request line stays under the
 * proxy's limit, and each chunk is ordered by `id` because that is the key that
 * makes a page boundary safe. So the rows arrive sorted within a chunk and
 * unsorted across the seams, and the order the student sees has to be applied
 * here — the one list in the app whose ordering is a line of code rather than a
 * query, which is reason enough for it to be a named function with a test.
 *
 * `created_at` is a PostgREST timestamp, so lexicographic order is chronological
 * order: fixed-width fields, largest first, and a shared UTC offset. Compared as
 * strings rather than parsed, because `new Date(...)` on an unparseable value
 * yields NaN, every comparison with NaN is false, and a comparator that answers
 * false both ways is inconsistent — which is unspecified behaviour in `sort`,
 * not merely a row in the wrong place.
 */
export function newestFirst(a: { created_at: string }, b: { created_at: string }): number {
  if (a.created_at === b.created_at) return 0;
  return a.created_at < b.created_at ? 1 : -1;
}

/**
 * How many cards a stored pack has, without building them.
 *
 * For the screens that only count — a home screen's total, a leaderboard's XP —
 * where coercing every card of every pack of every friend is work nobody sees.
 * A row that isn't a list of cards has no cards, which is the honest answer;
 * `.length` on the raw column would have reported a stray string's characters.
 */
export function storedCardCount(value: unknown): number {
  return list(value).length;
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

/**
 * A pack of cards as something a student can paste somewhere else.
 *
 * For the one case where the product cannot hold on to a pack for them: /try
 * generated it, the browser refused to stash it, and the only place it can be
 * put now is their own clipboard. So the shape is for a notes app, not for us —
 * a title, then a blank line between cards, the question and its answer on
 * consecutive lines. No numbering, no "Q:"/"A:" labels: paste it back into
 * /upload later and every one of those is noise the generator has to read past.
 *
 * Questions and answers reach here already trimmed and non-empty, because
 * `coerceCard` is the only way a card gets into a pack. Nothing is escaped
 * either — this is text going to a clipboard, not to a parser.
 */
export function flashcardsAsText(title: string, cards: Flashcard[]): string {
  const body = cards.map((c) => `${c.question}\n${c.answer}`).join("\n\n");
  return title ? `${title}\n\n${body}` : body;
}
