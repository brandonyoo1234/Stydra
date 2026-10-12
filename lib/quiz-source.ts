/**
 * The material a quiz is written from, and therefore the only honest answer to
 * "is there a quiz to offer here".
 *
 * app/api/quiz/route.ts builds every question in the app out of one string —
 * the pack's cards joined into a block of `Q: … / A: …` — and it counts the
 * attempt against the student's month before it spends anything. So the button
 * that starts a quiz is a claim about that string, and the quiz screen used to
 * draw it from something else entirely: whether `pack` had loaded at all.
 *
 * Two packs make that wrong, and the second one costs real money.
 *
 * A pack with no cards sends `""`. `checkText` rejects an empty string, so the
 * route answers 400 before the limiter runs and nothing is charged — but the
 * student has watched "Generating your quiz questions…", read an error, and
 * been handed a button relabelled "Retry" for a condition no retry can change.
 * The pack screen and the quiz picker both already know better: each hides its
 * own link to this screen when the pack has no cards. This screen, at the end
 * of both of those links, offered the generation anyway.
 *
 * A pack whose cards are blank sends worse than nothing. `coerceStoredCards`
 * turns a malformed row into `{ question: "", answer: "" }` rather than
 * dropping it — deliberately, so a bad row can't renumber a deck — which means
 * a pack of junk has a card count, satisfies every `flashcards.length > 0`
 * guard in the app, and joins to `"Q: \nA: "` repeated. That string is not
 * empty. `checkText` passes it, `enforceRateLimit` writes the usage row, and
 * the model is asked to write ten questions about a page of empty scaffolding.
 * The student pays a generation for a quiz that cannot exist.
 *
 * Both fall out of one rule: ask the prompt, not the count. A card with nothing
 * on either side is not material, so it is not sent and it is not counted, and
 * the string being empty is exactly the state in which there is nothing to
 * offer.
 */

/** A card as it reaches this screen — already through `coerceStoredCards`. */
type Card = { question: string; answer: string };

/**
 * Whether a card carries anything a question could be written from.
 *
 * Either side is enough. A card with an answer and no question is still a fact
 * about the material, and dropping it would be throwing away content over
 * missing chrome; a card with neither is the blank `coerceStoredCards` leaves
 * behind, and it is the whole reason this predicate exists.
 */
function hasContent(card: Card): boolean {
  return card.question.trim() !== "" || card.answer.trim() !== "";
}

/**
 * The longest block /api/quiz accepts: `MAX_PACK_TEXT_CHARS` in
 * lib/input-limits.ts, where `checkText` answers 413 on one character more.
 *
 * Written here rather than imported because that file imports `next/server`
 * and this one is bundled into the quiz page. tests/quiz-source-fits.test.ts
 * fails when the two numbers differ.
 */
export const QUIZ_SOURCE_MAX_CHARS = 40_000;

/** Between two cards. */
const GAP = "\n\n";

/**
 * The fewest cards a deck too long to send whole is still sent as, when it
 * has that many. A card's share of the block is clipped to a part in this
 * many, so one very long card cannot leave the quiz with nothing else to ask
 * about, and a card that is the whole deck gets the whole block.
 */
const SAMPLE_FLOOR = 10;

/** `text` cut to `max` UTF-16 units, without leaving half a surrogate pair. */
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}

/**
 * `take` positions out of `total`, evenly spaced, first and last included,
 * ascending and with no repeats (`take` is never more than `total`).
 */
function spread(total: number, take: number): number[] {
  if (take <= 1) return [0];
  return Array.from({ length: take }, (_, k) => Math.round((k * (total - 1)) / (take - 1)));
}

/**
 * The pack, as the prompt sees it.
 *
 * Blank cards are left out rather than sent empty. They cost tokens on a paid
 * call, they tell the model nothing, and — because the result is what decides
 * whether the quiz is offered at all — including them would make a deck of
 * nothing look like a deck.
 *
 * A deck that joins to more than the route accepts is sampled, not refused.
 * The route answers such a block with 413 and a sentence about splitting an
 * upload, and Try again sent the same block, so a pack of about 180 ordinary
 * cards had no quiz at all. The sample is evenly spaced across the whole deck
 * and in deck order, so the quiz still asks about the start, the middle and
 * the end, and it holds about as many cards as fit. Nothing here is random:
 * the quiz page calls this on every render and offers the button on its
 * result.
 *
 * Each card is still one `Q: ` line and one `A: ` line, which is how
 * `quizFloorForSource` in lib/quiz-answer.ts counts the cards it was sent, so
 * the fewest questions that make a quiz follows the sample.
 */
export function quizSource(cards: readonly Card[] | null | undefined): string {
  const lines = (cards ?? [])
    .filter(hasContent)
    .map((card) => `Q: ${card.question}\nA: ${card.answer}`);
  const whole = lines.join(GAP);
  if (whole.length <= QUIZ_SOURCE_MAX_CHARS) return whole;

  // Sized so that `floor` cards always fit together, which is what ends the
  // loop below.
  const floor = Math.min(lines.length, SAMPLE_FLOOR);
  const share = Math.floor((QUIZ_SOURCE_MAX_CHARS - GAP.length * (floor - 1)) / floor);
  const clipped = lines.map((line) => clip(line, share));
  const joined = (take: number) =>
    spread(clipped.length, take)
      .map((at) => clipped[at])
      .join(GAP);

  // Start from how many cards of the deck's average length would fit, then
  // step down until the ones picked do.
  const length = clipped.reduce((sum, line) => sum + line.length + GAP.length, -GAP.length);
  let take = Math.min(
    clipped.length,
    Math.max(floor, Math.floor((clipped.length * QUIZ_SOURCE_MAX_CHARS) / length)),
  );
  let block = joined(take);
  while (block.length > QUIZ_SOURCE_MAX_CHARS && take > floor) {
    take -= 1;
    block = joined(take);
  }
  return block;
}
