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
 * The pack, as the prompt sees it.
 *
 * Blank cards are left out rather than sent empty. They cost tokens on a paid
 * call, they tell the model nothing, and — because the result is what decides
 * whether the quiz is offered at all — including them would make a deck of
 * nothing look like a deck.
 */
export function quizSource(cards: readonly Card[] | null | undefined): string {
  return (cards ?? [])
    .filter(hasContent)
    .map((card) => `Q: ${card.question}\nA: ${card.answer}`)
    .join("\n\n");
}
