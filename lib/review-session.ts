/**
 * Where a review session is: which card, showing which face, how many rated.
 *
 * Pulled out of the component because the bug it exists to stop is a timing
 * bug, and timing bugs are the ones a render test is worst at. The daily
 * review used to await the network write before moving on, so on a slow
 * connection the card a student had just rated stayed on screen with its
 * answer showing — and the second press that invited rated the *same* card
 * again, wrote it twice, counted it twice, and advanced twice, so the card
 * after it was never shown at all. A student on hotel wifi rating quickly
 * could skip half a session without ever seeing what they missed.
 *
 * The fix is that the state moves first and the write follows it, which makes
 * `flipped` itself the guard: a rating is only accepted while an answer is on
 * screen, and rating turns the card back over. That is `rateCard` returning
 * `null` below — not an error, just a press with nothing to apply it to.
 */

import type { Ease } from "@/lib/spaced-repetition";

export type SessionState = {
  /** Index into the queue of the card on screen. */
  current: number;
  /** Is the answer showing? Also the only thing that lets a rating through. */
  flipped: boolean;
  finished: boolean;
  /** Cards rated this session — the "reviewed" number on the summary. */
  rated: number;
  /** How many of those were "easy" — the "mastered" number. */
  easy: number;
};

export const START: SessionState = {
  current: 0,
  flipped: false,
  finished: false,
  rated: 0,
  easy: 0,
};

/** Turn the card over. A finished session has no card to turn. */
export function flipCard(s: SessionState): SessionState {
  if (s.finished) return s;
  return { ...s, flipped: !s.flipped };
}

/**
 * Apply a rating, or return `null` if there is nothing to rate — the answer
 * isn't showing (so this is the second half of a double-press), the session is
 * already over, or the queue is empty.
 */
export function rateCard(s: SessionState, ease: Ease, total: number): SessionState | null {
  if (s.finished || !s.flipped) return null;
  // Covers the empty queue too: card 0 of 0 is already past the end.
  if (s.current >= total) return null;

  const last = s.current === total - 1;
  return {
    current: last ? s.current : s.current + 1,
    flipped: false,
    finished: last,
    rated: s.rated + 1,
    easy: s.easy + (ease === "easy" ? 1 : 0),
  };
}
