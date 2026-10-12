/**
 * What a browsable study session has actually rated.
 *
 * The daily review is a queue — one way through, and lib/review-session.ts is
 * its state machine. A pack studied from /pack/[id] is a deck instead: the
 * arrow keys walk it in either direction, rating is optional on any card, and
 * a card already rated can be rated again. Position and progress come apart
 * there in a way they never do in a queue, and the screen kept three separate
 * records of one fact — where you are, which cards are done, how the ratings
 * fell — each maintained by hand, and two of them were wrong.
 *
 * The bar was drawn from position: `(current + 1) / total`, the same formula
 * `sessionProgress` was written to retire, still live on the other screen
 * students study from. Arrow to the end of a twenty-card pack without rating
 * anything and the bar was full — sitting directly under the words "rated
 * 0 / 20", which the same header row was already printing correctly, and above
 * a card face down and waiting.
 *
 * The tally counted ratings, not cards. Rating went into a `Set` (which
 * dedupes) and into three counters (which don't), so going back a card and
 * changing your mind counted it twice: once easy, once hard, for one card that
 * is now hard. The summary then read "you reviewed all 20 cards" over three
 * numbers adding up to 23, and offered to focus next session on more cards
 * than the pack contains.
 *
 * So there is one record here, and it is the answer to the only question the
 * screen actually asks: what does each card's rating stand at right now. Every
 * number the session shows is counted off that, which is why they cannot
 * disagree — `easy + medium + hard === done`, and `done + left === total`.
 */

import { EASES, type Ease } from "@/lib/spaced-repetition";

/**
 * Card index → the rating it currently carries, for this session only.
 *
 * A `Map`, not a `Set` and counters: re-rating a card replaces its entry
 * instead of adding one. The card's schedule is written separately and outlives
 * the session — see `saveCardRating`.
 */
export type RatedCards = ReadonlyMap<number, Ease>;

/** A session that has just started, or just been restarted. */
export const NOTHING_RATED: RatedCards = new Map();

/** Record a rating, replacing whatever that card was rated before. */
export function rateInDeck(rated: RatedCards, index: number, ease: Ease): RatedCards {
  const next = new Map(rated);
  next.set(index, ease);
  return next;
}

/** How many cards stand at each rating. Sums to `deckProgress(...).done`. */
export type DeckTally = Record<Ease, number>;

export function deckTally(rated: RatedCards): DeckTally {
  // Built from EASES rather than a literal, so a fourth rating can't be added
  // to the ladder and silently go uncounted here.
  const tally = Object.fromEntries(EASES.map((e) => [e, 0])) as DeckTally;
  for (const ease of rated.values()) tally[ease] += 1;
  return tally;
}

/**
 * How far through the deck the student is: the bar above the card, the count
 * beside it, and the condition that ends the session.
 *
 * Measured in cards rated, never in position. The card on screen counts as
 * still to do until it has been rated, whether it is the first or the last, and
 * whether or not the student has walked past it before.
 */
export function deckProgress(rated: RatedCards, total: number): {
  /** Cards rated at least once this session. */
  done: number;
  /** Cards not yet rated, counting the one on screen. */
  left: number;
  /** 0–100. Full only when nothing is left. */
  percent: number;
} {
  // Clamped for the same reason `sessionProgress` clamps: a deck that lost
  // cards while the session was open would otherwise render a negative "left".
  const done = Math.min(rated.size, total);
  return { done, left: total - done, percent: total > 0 ? (done / total) * 100 : 0 };
}

/**
 * Where a rating sends the student: the next card along that has no rating
 * yet, wrapping round to the start of the deck — or `from` itself when every
 * card carries one, and then the session is over and the summary is drawn.
 *
 * It used to be `current + 1`, and nothing at the end. Next is a skip: it walks
 * past a card without rating it. So a student who skipped one card and rated
 * the rest reached the last card, rated it, and was left on it — "rated 9 / 10"
 * in the header, the card face down again, no summary, and nothing to say the
 * missing one was behind them. The session only ended for somebody who thought
 * to walk back and find it; everyone else pressed Exit on a deck they had
 * finished, as far as they could tell.
 *
 * A student who never skips goes 0, 1, 2 … exactly as before. One who goes back
 * and changes a rating is taken on to the next card still to do, not to a card
 * they have already answered.
 */
export function nextUnrated(rated: RatedCards, from: number, total: number): number {
  for (let step = 1; step <= total; step++) {
    const at = (from + step) % total;
    if (!rated.has(at)) return at;
  }
  return from;
}

/*
 * ── The deal: one pass, then a second look at what the student missed ──
 *
 * The first session on a pack happens here, and for most students it is the
 * only one. It used to walk each card once and stop, so a card rated Hard was
 * never seen again that day: the student left with exactly the cards they did
 * not know un-practised, and the next sight of them was days away in a review
 * they had to come back for.
 *
 * So once every card carries a rating, the deal goes round once more for the
 * cards that stand at Hard — each once, in deck order — before the summary.
 * The pass is the pack; the second look is a lap of it. That is why `rated`
 * still ends the pass on its own, why the bar and "6/6 rated" are unchanged,
 * and why the summary's three numbers are the first ratings: a card missed and
 * then recovered was still a card the student did not know.
 *
 * What each press writes, on purpose:
 *
 * - A second look writes nothing. It is practice, and the deal marks it
 *   (`secondLook`) so the screen can tell. It used to be a real rating, and an
 *   Easy there replaced the row's Hard seconds after the miss: the card left
 *   the mistake journal and the weak spots, and the pack's mastery went up, on
 *   the strength of an answer the student had been shown a minute earlier. The
 *   miss is what the pass found and it is what stays on the row; the scheduler
 *   brings the card back tomorrow either way.
 * - Changing your mind with Prev in the pass is a correction, not a second
 *   rating. It grades from what the card was when this deal first rated it, so
 *   Hard then Easy writes what Easy alone would have written. Graded from the
 *   Hard it replaced, the first press compounded into the interval.
 */

/** A deal in progress. `P` is the screen's progress row for a card. */
export type Deal<P> = {
  /** The pass: each card's rating, a correction replacing it. The tally. */
  readonly rated: RatedCards;
  /** Second looks taken, and how each went. Never counted in the tally. */
  readonly looked: RatedCards;
  /** The card on screen. */
  readonly current: number;
  /**
   * Each card's progress as this deal found it, taken when the pass first
   * rated it — `null` for a card with no row yet. What a correction grades
   * from.
   */
  readonly bases: ReadonlyMap<number, P | null>;
};

export function newDeal<P>(): Deal<P> {
  return { rated: NOTHING_RATED, looked: NOTHING_RATED, current: 0, bases: new Map() };
}

/**
 * The second looks still owed: cards the pass rated Hard, in deck order, not
 * yet looked at again. Empty while the pass is still going — the lap starts
 * only once every card has a first rating, so a correction can still take a
 * card off it.
 */
export function secondLooksLeft(deal: Pick<Deal<unknown>, "rated" | "looked">, total: number): number[] {
  if (deckProgress(deal.rated, total).left > 0) return [];
  const owed: number[] = [];
  for (let i = 0; i < total; i++) {
    if (deal.rated.get(i) === "hard" && !deal.looked.has(i)) owed.push(i);
  }
  return owed;
}

/** Is the card on screen a second look? Then Prev and Next have nowhere to go. */
export function onSecondLook(deal: Pick<Deal<unknown>, "rated" | "looked">, total: number): boolean {
  return secondLooksLeft(deal, total).length > 0;
}

/** Nothing left: every card rated, every second look taken. The summary. */
export function dealOver(deal: Pick<Deal<unknown>, "rated" | "looked">, total: number): boolean {
  return deckProgress(deal.rated, total).left === 0 && secondLooksLeft(deal, total).length === 0;
}

/**
 * Rate the card on screen. `live` is its progress as the screen holds it now.
 *
 * Answers the deal after the rating, and what the rating grades from:
 * `undefined` for the card's live progress (a first rating), or the base this
 * deal recorded for it (a correction) — `null` there meaning the card had no
 * row when the deal found it.
 *
 * `secondLook` says the press was a second look, which is not a rating to
 * save: the caller moves the deal on and writes nothing. See the note above.
 */
export function rateInDeal<P>(
  deal: Deal<P>,
  ease: Ease,
  total: number,
  live: P | undefined,
): { next: Deal<P>; gradeFrom: P | null | undefined; secondLook: boolean } {
  if (onSecondLook(deal, total)) {
    // A Hard here does not queue the card again: `looked` has it now, and
    // `secondLooksLeft` only ever offers a card `looked` does not.
    const looked = rateInDeck(deal.looked, deal.current, ease);
    const owed = secondLooksLeft({ rated: deal.rated, looked }, total);
    return { next: { ...deal, looked, current: owed[0] ?? deal.current }, gradeFrom: undefined, secondLook: true };
  }
  const correction = deal.rated.has(deal.current);
  const bases = correction ? deal.bases : new Map(deal.bases).set(deal.current, live ?? null);
  const rated = rateInDeck(deal.rated, deal.current, ease);
  // On through the pass by the rule it always had; at its end, to the first
  // second look, or nowhere when there is none and the summary takes over.
  const current = deckProgress(rated, total).left > 0
    ? nextUnrated(rated, deal.current, total)
    : secondLooksLeft({ rated, looked: deal.looked }, total)[0] ?? deal.current;
  return {
    next: { rated, looked: deal.looked, current, bases },
    gradeFrom: correction ? deal.bases.get(deal.current) : undefined,
    secondLook: false,
  };
}

/*
 * ── Exit: pause, summary, or leave ──
 *
 * Exit on a session with something rated shows the summary on the way out —
 * the return day is the reason (see the pack screen). Once: a second press
 * always leaves, so Exit is never a button that does not exit.
 *
 * "Once" used to be one flag for two different panels, and that is how a
 * student lost the one that mattered. Rate a card, press Exit, read "Paused",
 * press Keep studying, rate the rest with one Forgot, press Exit on its second
 * look: the flag was already spent on the pause, so the overlay closed on a
 * finished pack with no summary, no next-review day and no price — the three
 * things the screen exists to say, withheld from somebody because they had
 * looked at the clock earlier. The pause of an unfinished pass and the summary
 * of a finished one are each owed once, separately.
 */

/** What a press of Exit (or the platform Back) does. */
export type ExitDecision = "pause" | "summary" | "leave";

export function exitDecision(session: {
  /** Nothing left at all: the finished summary is already what is on screen. */
  allDone: boolean;
  /** Every card rated once; second looks may still be owed. */
  passDone: boolean;
  /** A paused panel is on screen now. */
  paused: boolean;
  /** Cards rated this session. */
  done: number;
  /** The pause of an unfinished pass has been shown already. */
  pausedOnce: boolean;
  /** The summary of the finished pass has been shown already. */
  summaryShown: boolean;
}): ExitDecision {
  // A panel is up: this press is the answer to it.
  if (session.allDone || session.paused) return "leave";
  // Nothing rated is nothing scheduled, and nothing to summarise.
  if (session.done <= 0) return "leave";
  if (session.passDone) return session.summaryShown ? "leave" : "summary";
  return session.pausedOnce ? "leave" : "pause";
}

/**
 * Recall mode's `passDone`: the last card has an answer on screen.
 *
 * Recall has no second looks, so its pass is finished the moment the last card
 * is answered — whether or not Next has been pressed on it. Both halves carry
 * weight. Without the position, Exit after the first answer would draw "Recall
 * complete" over a deck with five cards unseen; without the answer, Exit while
 * the last question is still being typed would too. An empty deck has no last
 * card and is never finished.
 */
export function recallPassDone(at: { current: number; total: number; answered: boolean }): boolean {
  return at.total > 0 && at.answered && at.current >= at.total - 1;
}

/**
 * The "n / total" in the session header: the card on screen — or the whole
 * deck, once the summary of a finished pass is what is on screen.
 *
 * It followed `allDone` alone, so Exit on a second look drew "Session
 * complete" and "6/6 rated" under "2 / 6": the position of the card the lap
 * had stopped on, over a summary with no card under it. A pause in the middle
 * of the pass keeps the position — there the student is on card 3 of 6, and
 * Keep studying goes back to it.
 */
export function headerPosition(at: { summaryShown: boolean; passDone: boolean; current: number; total: number }): number {
  return at.summaryShown && at.passDone ? at.total : at.current + 1;
}

/**
 * The two places in a pass worth saying out loud, read where the header counts
 * "6/12 rated": the rating that puts half the deck behind the student, and the
 * moment exactly one card is left to rate.
 *
 * Counted in cards rated, like everything else in this file, so a card walked
 * past with Next is not progress and a rating corrected with Prev is not a
 * second one. Half is the first rating at or past the middle, `ceil(total / 2)`,
 * and it is said only from six cards up: on a deck of five the middle and the
 * end are a card apart, and two announcements in three presses is noise. A
 * deck of one has neither, since its only card is the first as much as the
 * last, and a finished pass has neither, since nothing is left.
 *
 * Never both. From six cards up the middle is at least three short of the last.
 */
export type DeckMilestone = "halfway" | "last";

export function deckMilestone(at: { done: number; total: number }): DeckMilestone | null {
  const { done, total } = at;
  if (total >= 2 && total - done === 1) return "last";
  if (total >= 6 && done === Math.ceil(total / 2)) return "halfway";
  return null;
}

/**
 * The same two lines on a screen that stays on a card after it is answered.
 *
 * Write mode grades a card and keeps it up, so the student can read the verdict
 * and the model answer before pressing Next. Counting that card as done the
 * moment it had a verdict said "Last card" over the second-to-last one, beside
 * "21 / 22" and above a button reading Next card. So this counts the cards
 * behind the one on screen, graded or not: the last card is the last card from
 * the moment it arrives until it is left, and halfway is said on arriving at
 * the first card past the middle and through its verdict.
 */
export function recallMilestone(current: number, total: number): DeckMilestone | null {
  return deckMilestone({ done: current, total });
}
