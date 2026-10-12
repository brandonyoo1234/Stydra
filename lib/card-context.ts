/**
 * Which of a student's cards go in front of the model, when something was asked.
 *
 * Three prompts in this app are built from a deck plus a question, and all
 * three chose the cards the same way: the first N of the array.
 *
 *  - The AI tutor, which is the feature Pro is sold on. The browser sent the
 *    first 15 cards of every pack on every turn, and the route sliced 15 again
 *    at the far end. Ask about something taught on card 40 and none of the
 *    cards that could answer it ever left the phone — the tutor replied from
 *    general knowledge, fluently, with fifteen cards about a different chapter
 *    in front of it. That is the exact failure the tutor was fixed for once
 *    already, reached from the other side: not "no material" this time, but
 *    the wrong material, which looks identical from the student's chair.
 *  - The quiz explanation. The whole pack is uploaded on every wrong answer
 *    and the route explains it against cards 1–10, while its system prompt
 *    tells the model to "reference the actual content from their notes". On a
 *    60-card pack, question 8, about card 45, the notes it references are ten
 *    cards the question isn't about.
 *  - The study plan, which is the third and does not have a question. Its
 *    prompt ends "Prioritise the 23 hard cards and 40 unstudied cards", and
 *    the topics it is shown to plan those days around are cards 1–10 of the
 *    deck — chosen with no reference to which cards are hard or unstudied,
 *    which is the one thing the whole prompt is about. See `studyPlanCards`.
 *
 * Two more are built from a deck and nothing else — the voice tutor's lecture
 * and the deep dive both open by naming the first eight questions of the pack
 * — and there the bug is not which cards were chosen but that a slot was read
 * as a card. `coerceStoredCards` keeps a card it could not parse in its place
 * in the deck, as two empty strings, so that `card_progress` still lines up by
 * index; taking `.slice(0, 8).map(c => c.question)` off the front of that turns
 * into "Cover these, in order: , , , , , , , ". See `topicsFrom`.
 *
 * So: score the cards against what was asked, keep the best `limit`, and hand
 * them back **in deck order** rather than in score order — the context reads as
 * an excerpt of their notes, which is what the prompts call it.
 *
 * The scoring is term overlap weighted by how rare the term is across this
 * deck: `log(cards / cards containing it)`. A word in every card scores zero,
 * which is how "the", "は" and "이란" are dropped without a stopword list in
 * ten languages — the one this app would otherwise have to maintain. A word in
 * one card is worth the most, which is the card that question is about.
 *
 * Two properties are deliberate and both are tested. Nothing to rank on — an
 * empty query, or a question sharing no term with any card — returns exactly
 * the first `limit`, so the worst case is what shipped before rather than
 * something new. And ties break by position, so the ranking never reorders
 * cards it has no opinion about.
 *
 * The same question is asked one size up. The tutor is given a library, not a
 * deck, and it was given all of it: every pack, on every turn, which is both
 * what a turn costs and what the tutor has to read past to answer. `packsFor`
 * is `cardsFor` with a pack for a card — see `rank` — and `TUTOR_PACKS` is the
 * number that had been missing on one side of a request the other side was
 * refusing.
 */
import type { Flashcard } from "@/lib/pack-shape";
import { arrayItems, displayText, objectFields } from "@/lib/model-json";
import { isStudyable } from "@/lib/review-queue";
import { cutAtBoundary } from "@/lib/notes-limits";

/**
 * How many cards of each pack the AI tutor is given.
 *
 * One copy. This was declared twice at the same value — once in the browser so
 * the bytes are never uploaded, once in `app/api/chat/route.ts` because the
 * route is reachable without our client — and two constants that must agree
 * are one edit away from not agreeing.
 */
export const TUTOR_CARDS_PER_PACK = 15;

/**
 * How many of the student's own cards a wrong-answer explanation is grounded in.
 *
 * Ten was always the number; which ten was the first bug, and who narrows to
 * them was the second. The quiz screen posted `pack.flashcards` — the whole
 * deck, on every wrong answer — for the route to keep ten of. A ten-question
 * quiz half wrong uploaded the pack five times to use a quarter of it once,
 * over whatever connection the student is revising on.
 *
 * It is narrowed on both sides for the reason the tutor's count is: the ranking
 * query is the question and both answers, all three of which the screen has in
 * its hand before it asks, so the ten it picks are the ten the route would have
 * picked. The route ranks again because it is reachable without our client.
 */
export const EXPLAIN_CARDS = 10;

/**
 * Scripts written without spaces between words, where splitting on whitespace
 * yields one term per sentence and matches nothing. Hangul is here with the
 * kana and han ranges because Korean glues its particles on — 광합성이 and
 * 광합성을 are the same word to a student and two terms to a tokeniser.
 */
const UNSPACED = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/u;

/**
 * The terms a piece of text contributes.
 *
 * Latin-script runs are kept whole, and only from three characters up: shorter
 * ones are almost all grammar, and the rare real word lost that way ("pH") is
 * one term out of a card that has others. Runs holding an unspaced script are
 * cut into overlapping two-character shingles instead, which is the cheap
 * standard answer and the only one that matches a Japanese question against a
 * Japanese card at all.
 */
function terms(text: string): Set<string> {
  const found = new Set<string>();
  for (const run of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (UNSPACED.test(run)) {
      if (run.length < 2) found.add(run);
      for (let i = 0; i + 2 <= run.length; i++) found.add(run.slice(i, i + 2));
    } else if (run.length >= 3) {
      found.add(run);
    }
  }
  return found;
}

/**
 * The `limit` of `items` most likely to answer `query`, in their original order.
 *
 * A card and a pack are the same problem asked at two sizes — which of these
 * does the question want — so they are the same function, given a different
 * answer to "what is the text of one of these". Everything the card ranker is
 * tested for holds for packs by construction: the no-signal fallback, the
 * original ordering on the way out, ties broken by position, and the shingles
 * that are the only reason any of it works in four of the ten locales.
 *
 * @param text how to read one item as a document. Not applied until there is
 *   ranking to do, so the short-circuit below stays free.
 */
function rank<T>(
  query: string,
  items: T[],
  text: (item: T) => string,
  limit: number,
): T[] {
  if (items.length <= limit) return items;

  const asked = terms(query);
  if (asked.size === 0) return items.slice(0, limit);

  // Per-item terms, computed once: the loop below reads each item's set twice
  // over — once to count the collection, once to score it.
  const perItem = items.map((item) => terms(text(item)));

  const frequency = new Map<string, number>();
  for (const item of perItem) {
    for (const term of item) {
      if (asked.has(term)) frequency.set(term, (frequency.get(term) ?? 0) + 1);
    }
  }

  const ranked = items.map((_, at) => {
    let score = 0;
    for (const term of perItem[at]) {
      const seen = asked.has(term) ? frequency.get(term) : undefined;
      // A term in every item gives log(1) = 0: it says nothing about which one.
      if (seen) score += Math.log(items.length / seen);
    }
    return { at, score };
  });

  return ranked
    .sort((a, b) => b.score - a.score || a.at - b.at)
    .slice(0, limit)
    .sort((a, b) => a.at - b.at)
    .map((r) => items[r.at]);
}

/**
 * The `limit` cards of `cards` most likely to answer `query`, in deck order.
 *
 * @param query what the student asked — their tutor message, or the quiz
 *   question they got wrong together with both answers. Empty means there is
 *   nothing to be relevant to and the first `limit` are a sample.
 */
export function cardsFor<T extends Flashcard>(
  query: string,
  cards: T[],
  limit: number,
): T[] {
  return rank(query, cards, (c) => `${c.question} ${c.answer}`, limit);
}

/**
 * How much of one card a prompt reads, once the card has been chosen.
 *
 * `cardsFor` settles how many cards go in front of the model and says nothing
 * about how long each one is. The routes cap a card's text at the door
 * (`MAX_CARD_TEXT_CHARS`, 4,000 a side) and that cap is a refusal: it is sized
 * for the largest thing worth reading at all, not for what an explanation of
 * one wrong answer needs. Ten cards at the door's cap are 52,000 characters
 * sent for a 200-token reply, and the quiz explanation is free six hundred
 * times a month.
 *
 * A real card is a question of a line and an answer of two or three: a few
 * hundred characters. So the prompt takes the opening 400 of a question and
 * 800 of an answer, twice what a long card runs to and where its point is, and
 * a card inside those sizes is printed exactly as it was. The answer gets the
 * larger share because it is the half that carries the material.
 *
 * Clipped, never refused: a student whose card really is that long still gets
 * their explanation, read from the start of the card. And clipped after the
 * ranking, which reads the whole text: what a card is about may be said in
 * its last line.
 */
export const CONTEXT_CARD_QUESTION_CHARS = 400;
export const CONTEXT_CARD_ANSWER_CHARS = 800;

/**
 * The quiz question and each of the two options, as the explanation quotes
 * them. A written question with a short passage in it fits; these are the
 * subject of the reply rather than background to it, so they get more room
 * than a context card does.
 */
export const EXPLAIN_FIELD_CHARS = 1_000;

/**
 * The card's question and its model answer, as the free-recall grade reads
 * them. More again, because the model answer is the whole of what the
 * student's own is marked against: there is one card in that prompt, not ten.
 * The student's answer is not clipped at all. It is what is being graded.
 */
export const GRADE_FIELD_CHARS = 1_500;

/**
 * `text` as a prompt prints it: whole when it fits in `max`, and otherwise cut
 * where a reader would stop (a paragraph, a sentence, a word) and never through
 * the middle of a character. See `cutAtBoundary`.
 */
export function clipText(text: string, max: number): string {
  return cutAtBoundary(text, max);
}

/** A chosen card at the size a prompt reads it. The card passed in is not changed. */
export function clipCard<T extends Flashcard>(
  card: T,
  limits: { question: number; answer: number } = {
    question: CONTEXT_CARD_QUESTION_CHARS,
    answer: CONTEXT_CARD_ANSWER_CHARS,
  },
): T {
  const question = clipText(card.question, limits.question);
  const answer = clipText(card.answer, limits.answer);
  if (question === card.question && answer === card.answer) return card;
  return { ...card, question, answer };
}

/**
 * How many packs of a student's library one tutor turn carries.
 *
 * There was no such number, and that is the whole bug. The browser read every
 * pack the student owns and sent all of them on every turn; `/api/chat` refused
 * any request carrying more than thirty. So at the thirty-first pack the AI
 * tutor — the feature Pro is sold on — began answering every turn, forever,
 * with "That's too big to send in one go. Split it into smaller files — a
 * chapter or a lecture each." The student had sent no file. Nothing on the
 * screen connects that sentence to owning too many packs, and the only way out
 * was deleting their own work. It arrives at ten generated packs a month in the
 * fourth month of paying, so it was aimed squarely at the students who use the
 * app most and had the most subscription left to cancel.
 *
 * One number now, imported by both sides: the browser sends at most this many,
 * the route accepts at most this many. A cap our own client cannot reach is a
 * cap on a caller that isn't us, which is what it was always for.
 *
 * Twelve rather than thirty because these are ranked now, not arbitrary. Twelve
 * packs at fifteen cards is a hundred and eighty cards of context — already
 * more than a tutor turn can use — and the twelve are the twelve the question
 * is about, where the thirty were whatever order the database happened to
 * return. Every turn is paid for in tokens at the size of this number.
 */
export const TUTOR_PACKS = 12;

/**
 * The `limit` packs of `packs` most likely to answer `query`, in library order.
 *
 * A pack reads as its title and everything in it, so the pack holding the one
 * card that answers the question outranks a pack that mentions the word in
 * passing — and a question about nothing in the library still returns the
 * first `limit`, unchanged, the way `cardsFor` does.
 */
export function packsFor<T extends { title: string; flashcards: Flashcard[] }>(
  query: string,
  packs: T[],
  limit: number,
): T[] {
  return rank(
    query,
    packs,
    (p) => `${p.title} ${p.flashcards.map((c) => `${c.question} ${c.answer}`).join(" ")}`,
    limit,
  );
}

/**
 * How many of a student's cards a study plan is written from.
 *
 * One copy, for the reason the two above are: the browser sends this many so
 * the rest is never uploaded, and the route caps at this many because it is
 * reachable without our browser. It had been two numbers — fifteen sent, ten
 * used — so a third of every upload was read past.
 *
 * Twelve is a week of study at a couple of topics a day, which is what the
 * plan around them is asked for.
 *
 * Spelled in full rather than `PLAN_CARDS`, which is taken: in lib/plan.ts it
 * is how many cards a *subscription* plan generates a month. Two features in
 * this app are called "plan" and only one of them is about studying.
 */
export const STUDY_PLAN_CARDS = 12;

/**
 * The `limit` cards a study plan should be built around, most in need of work
 * first.
 *
 * The other two prompts here rank on words because a question is words. This
 * one has no question: what the plan is about is which cards the student is
 * getting wrong and which they have never seen, and that lives in
 * `card_progress` rather than in anything they typed. So the selector is the
 * priority order itself — hard, then unstudied, then the rest of the deck to
 * fill — and unlike `cardsFor` the order is kept, because here the order is
 * the message. The first card in the list is the first thing to work on.
 *
 * The fallback is the same one as above and for the same reason: a deck with
 * nothing rated and nothing new to show — every card studied and none of them
 * hard — returns the first `limit`, which is exactly what shipped before.
 *
 * All three lists are dealt through `isStudyable`, which is the line every
 * screen that offers a card to be studied stands on. Two of them arrive that
 * way already — `hard` and `unseen` are built by lib/review-queue.ts, which
 * drops a card edited to nothing — and the deck behind them did not, so such a
 * card was refused a place as an unstudied card and then let straight back in
 * as filler. `coerceStoredCards` keeps its slot on purpose, because
 * `card_progress` addresses a card by index; what it becomes here is a numbered
 * line with nothing after the number, under the heading "most in need of work
 * first". The run stops at `limit` either way, so the line it took is a real
 * topic that did not get planned.
 *
 * @param hard the cards a progress row calls hard, and `unseen` the cards with
 *   no progress row at all. Both come from lib/review-queue.ts, so both are
 *   already one entry per card.
 */
export function studyPlanCards(
  hard: readonly Flashcard[],
  unseen: readonly Flashcard[],
  deck: readonly Flashcard[],
  limit: number,
): Flashcard[] {
  const picked: Flashcard[] = [];
  const seen = new Set<string>();
  for (const card of [...hard, ...unseen, ...deck]) {
    if (picked.length >= limit) break;
    // Nothing to plan around. Asked of every list rather than trusted to the
    // two that arrive filtered, because the third is the raw stored deck and
    // `coerceStoredCards` keeps a blank card in its slot on purpose — so a card
    // refused a place as an unstudied card came straight back in here as
    // filler, and took a line the plan owed a real topic.
    if (!isStudyable(card)) continue;
    // A card is in `hard` and in `deck` both, so the run below has to collapse
    // them or a hard card is listed twice and crowds out an unstudied one.
    // Keyed on the text rather than on identity because these arrive as three
    // separate arrays of separate objects describing the same cards.
    const key = `${card.question}\u0000${card.answer}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // Rebuilt rather than passed through: `hard` and `unseen` carry a pack id,
    // a pack title and a card index that the prompt has no use for and the
    // upload should not be paying for.
    picked.push({ question: card.question, answer: card.answer });
  }
  return picked;
}

/**
 * How many of a deck's questions a generated lecture or article is built around.
 *
 * One copy, for the reason the counts above are one copy: the voice tutor and
 * the deep dive ask the same thing of a pack and had written the number down
 * separately.
 */
export const PROMPT_TOPICS = 8;

/**
 * The first `limit` things this deck actually names, in deck order.
 *
 * The other selectors here decide *which* cards; this one decides which of
 * them name anything at all. A stored deck is not a list of cards, it is a
 * list of slots: `coerceStoredCards` deliberately keeps a card it could not
 * read as `{ question: "", answer: "" }` rather than dropping it, because the
 * ratings in `card_progress` are keyed by position and a shorter array
 * silently re-points every one of them at the wrong card. Every study surface
 * in the app already skips those blanks — `studyableCards`, `unseenCards`,
 * `dueCards`, `buildReviewQueue`, `quizSource` — and the two prompts that
 * introduce a pack out loud did not.
 *
 * So the count is of topics, not of slots: eight blanks at the front of a
 * forty-card deck used to be the whole lecture, and the thirty-two cards that
 * could have been taught were never looked at.
 *
 * Deck order, and no ranking, because there is no question here to rank
 * against: a lecture teaches a pack in the order it was written.
 *
 * An empty result is the answer to "there is nothing in this pack to teach",
 * and it is the caller's job to say so rather than to ask for a lecture about
 * a list of commas.
 */
export function topicsFrom(cards: readonly Flashcard[], limit: number): string[] {
  const topics: string[] = [];
  for (const card of cards) {
    if (topics.length >= limit) break;
    const topic = card.question.trim();
    if (topic) topics.push(topic);
  }
  return topics;
}

/**
 * How many turns before this one are ranked along with it.
 *
 * Two is the exchange the student is in the middle of: their last question and
 * the answer to it. Not the whole thread — a conversation that has moved on
 * shouldn't keep being ranked against where it started — and not one, because
 * one is whichever of the pair happens to be last.
 */
export const TURNS_AS_CONTEXT = 2;

/**
 * What a turn of a conversation is about, which is rarely only its own words.
 *
 * `cardsFor(message)` is right for the first thing a student types and wrong
 * for the second. The tutor's system prompt is the Feynman loop: every answer
 * ends by asking them to explain the idea back. So the turns are "explain that
 * more simply", "why?", "so it's like a battery?", "yeah but what about the
 * light bit" — and not one of them names the thing it is about. Ranked on
 * their own words they share no term with any card, which is the no-signal
 * case, which is the first fifteen. That is the behaviour this module exists
 * to remove, and it would have survived on the majority of turns.
 *
 * The exchange before it is simply where the topic is still written down. The
 * assistant's own answer is in there deliberately: it was written with the
 * cards in front of it, so it names them, which is exactly what a follow-up
 * needs to be matched against. Terms are a set, so the topic being said three
 * times doesn't weigh three times.
 *
 * @param history untrusted: on the server this is a request body, and both
 *   tutors are reachable without our client.
 */
export function turnQuery(message: string, history: unknown): string {
  const before = arrayItems(history)
    .slice(-TURNS_AS_CONTEXT)
    .map((turn) => displayText(objectFields(turn)?.content))
    .filter((content): content is string => content !== null);
  return [...before, message].join(" ");
}
