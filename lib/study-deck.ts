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
