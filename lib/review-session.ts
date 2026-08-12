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
  /** How many were "hard" again — the ones still in the mistake journal. */
  hard: number;
};

export const START: SessionState = {
  current: 0,
  flipped: false,
  finished: false,
  rated: 0,
  easy: 0,
  hard: 0,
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
    hard: s.hard + (ease === "hard" ? 1 : 0),
  };
}

/**
 * Cards this session took out of the mistake journal.
 *
 * The journal is every card whose *latest* rating is "hard" — the query is
 * `.eq("ease", "hard")` on app/weak-spots/page.tsx, narrowed by
 * `ratedCardsByPack(packs, progress, "hard")` — and `saveCardRating` overwrites
 * `ease` with whatever was pressed. So a card leaves the list on any rating but
 * Hard, Medium included.
 *
 * The summary said otherwise. It reported `easy`, the "mastered" counter, as
 * the number retired, so a student who worked through eight weak cards and
 * honestly rated them Medium read "retired 0 from your weak spots" — and then
 * came back to an empty journal, having been told they had fixed nothing. The
 * line above the session said the same thing the other way round ("Rate one
 * Easy to retire it from here"), in all ten languages, which is why the number
 * looked right: both halves of the screen were wrong in the same direction.
 *
 * Counted as "not Hard" rather than "Easy or Medium" on purpose — this has to
 * stay true of the pool it is describing, and the pool is defined by the one
 * rating that keeps a card in it.
 */
export function retired(s: SessionState): number {
  return s.rated - s.hard;
}

/**
 * How far through the session the student is: the two numbers under the card
 * and the width of the bar above it.
 *
 * The card on screen counts as still to do. It used to count as done, which is
 * where this comes from: the footer was handed `total - current - 1` and the
 * bar `(current + 1) / total`, so the last card of a session — face down,
 * unrated, waiting — was drawn as a full bar over the words "0 left".
 *
 * The English string carried a qualifier that made the number true ("{left}
 * left after this"), which is why it survived. Four of the nine translations
 * dropped it and said plain "remaining", so a German student on the last card
 * read "0 übrig" with a card in front of them. Making the sentence true in its
 * shortest reading is the fix; the qualifier is gone from the other five.
 *
 * `done + left === total`, at every point in a session, and `done` is the same
 * number as `rated` — the summary screen's "reviewed" — which is what stops the
 * line under the card and the panel at the end from disagreeing.
 */
export function sessionProgress(s: SessionState, total: number): {
  /** Cards rated and gone. */
  done: number;
  /** Cards still to rate, counting the one on screen. */
  left: number;
  /** 0–100. Full only when there is nothing left. */
  percent: number;
} {
  // `current` stops on the last card rather than stepping past it, so a
  // finished session is the one state where position doesn't say how many are
  // behind you. Clamped to the queue: a pack that lost cards while the session
  // was open would otherwise count past its own end and render "-2 left".
  const done = Math.min(s.finished ? total : s.current, total);
  return { done, left: total - done, percent: total > 0 ? (done / total) * 100 : 0 };
}
