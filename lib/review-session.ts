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
 *
 * The second look lives here too. A card rated Forgot used to leave with the
 * rest: the last rating ended the session, the summary celebrated, and the one
 * card the student had just said they did not know was gone until tomorrow.
 * The pack's study screen deals such a card once more before its summary
 * (lib/study-deck.ts); this is the same lap for the daily review and the
 * mistake journal, which share this state. After the last card of the pass,
 * each card rated Hard comes back once, in queue order, and a Hard on that
 * second look does not bring it back a third time. The tallies below are the
 * first pass and stay that way — a second look is the student checking
 * themselves, and nothing about it is counted, scheduled or written.
 */

import type { Ease } from "@/lib/spaced-repetition";
import { exitDecision, type ExitDecision } from "@/lib/study-deck";
import type { ExitClick } from "@/lib/pending-saves";
import { GUARD_KEY } from "@/lib/session-back-guard";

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
  /**
   * Queue indexes rated Hard on the first pass, in the order they were dealt:
   * the cards the second-look lap shows again.
   */
  again: readonly number[];
  /** Has the first pass ended and the lap begun? Then `current` is one of `again`. */
  lap: boolean;
  /** Second looks taken so far. `again[looks]` is the one on screen during the lap. */
  looks: number;
};

export const START: SessionState = {
  current: 0,
  flipped: false,
  finished: false,
  rated: 0,
  easy: 0,
  hard: 0,
  again: [],
  lap: false,
  looks: 0,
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
 *
 * On the first pass a rating is counted and a Hard is remembered. The rating
 * of the last card either ends the session or, when anything was rated Hard,
 * starts the lap on the first of those. During the lap a rating only moves on:
 * `ease` is not read, which is what stops a second Hard from dealing the card
 * a third time, and what keeps `rated`, `easy` and `hard` — the summary's
 * numbers, and through `retired` the mistake journal's — the first pass's.
 */
export function rateCard(s: SessionState, ease: Ease, total: number): SessionState | null {
  if (s.finished || !s.flipped) return null;
  // Covers the empty queue too: card 0 of 0 is already past the end.
  if (s.current >= total) return null;

  if (s.lap) {
    const looks = s.looks + 1;
    const next = s.again[looks];
    return next === undefined
      ? { ...s, flipped: false, finished: true, looks }
      : { ...s, flipped: false, current: next, looks };
  }

  const again = ease === "hard" ? [...s.again, s.current] : s.again;
  const last = s.current === total - 1;
  const lap = last && again.length > 0;
  return {
    current: lap ? again[0] : last ? s.current : s.current + 1,
    flipped: false,
    finished: last && !lap,
    rated: s.rated + 1,
    easy: s.easy + (ease === "easy" ? 1 : 0),
    hard: s.hard + (ease === "hard" ? 1 : 0),
    again,
    lap,
    looks: 0,
  };
}

/** Is the card on screen a second look? The label above it, and no write under it. */
export function onSecondLook(s: SessionState): boolean {
  return s.lap && !s.finished;
}

/**
 * How many ratings this session has taken, second looks included.
 *
 * The component keeps the step whose rating is already on its way, so two
 * presses inside one batch cannot both be honoured. That used to be the card's
 * index, which was unique while every card was dealt once. A second look deals
 * an index again — in a one-card session the very next card is the same index —
 * and a guard keyed on it would refuse the rating and leave the student on a
 * card that cannot be answered.
 */
export function sessionStep(s: SessionState): number {
  return s.rated + s.looks;
}

/**
 * The "n / m" beside the title: the card's place in the pass, or during the
 * lap its place among the second looks — "1 / 2" beside a Second look label,
 * rather than a number from a pass that has already gone by once.
 */
export function sessionCounter(s: SessionState, total: number): { at: number; of: number } {
  return onSecondLook(s) ? { at: s.looks + 1, of: s.again.length } : { at: s.current + 1, of: total };
}

/**
 * How wide the "n / m" is at its widest in this session, in `ch` of its
 * monospace face: both numbers as long as `total`, and the " / " between.
 *
 * The header row wraps when the title's longest word and the Exit group cannot
 * sit side by side, and the counter is part of that group. Left to its own
 * width it gained a digit at card 10 and at card 100, and on a narrow phone
 * that one character was what sent the group to a line of its own: the card
 * dropped 48 px under the student's thumb between two ratings (German Mistake
 * Journal at 360 px), and came back up when the second look began at "1 / 2".
 * Held at this width from the first card, the row decides once.
 *
 * `total` is the bound for the lap as well: it shows `looks + 1` of
 * `again.length`, and no card is dealt a second look twice.
 */
export function counterRoom(total: number): number {
  return 2 * String(total).length + 3;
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
 * `done` is the same number as `rated` — the summary screen's "reviewed" —
 * which is what stops the line under the card and the panel at the end from
 * disagreeing. `left` is every card still to be put in front of the student:
 * the rest of the pass and the second looks owed so far. So a Forgot does not
 * bring `left` down — the card is coming back — and the bar counts those extra
 * steps on both sides, `(rated + looks) / (total + again)`. It only ever moves
 * forward (a Hard adds one to each half of a fraction below one) and it is
 * full exactly when nothing is left, lap included.
 */
export function sessionProgress(s: SessionState, total: number): {
  /** Cards rated and gone. */
  done: number;
  /** Cards still to answer: the one on screen, the rest of the pass, the second looks owed. */
  left: number;
  /** 0–100. Full only when there is nothing left. */
  percent: number;
} {
  // `current` stops on the last card rather than stepping past it, and during
  // the lap it points back into the pass, so those are the two states where
  // position doesn't say how many are behind you. Clamped to the queue: a pack
  // that lost cards while the session was open would otherwise count past its
  // own end and render "-2 left".
  const done = Math.min(s.finished || s.lap ? total : s.current, total);
  const owed = s.finished ? 0 : Math.max(s.again.length - s.looks, 0);
  const left = total - done + owed;
  // Every step the session has dealt or knows it will: the pass, and one more
  // for each Hard so far.
  const steps = total + s.again.length;
  return { done, left, percent: steps > 0 ? ((steps - left) / steps) * 100 : 0 };
}

/**
 * What Exit — or the phone's Back — does to a daily review or a /weak-spots
 * session.
 *
 * Those two screens had no Exit at all, and their only summary was the one at
 * the end. A student who stopped after six cards left by the platform Back or
 * the page's own link, and never saw what the finished panel exists to say:
 * the day the cards come back, a calendar link for it, and the app's one
 * notification ask. The ratings were saved; the reasons to return were not
 * shown. The pack overlay had already learnt to stop on a paused summary at the
 * first Exit (lib/study-deck.ts, `exitDecision`), and this is the same rule fed
 * from this session's state, so the two can't drift apart:
 *
 * - nothing rated leaves at once — there is nothing to summarise;
 * - the first press pauses on the summary, with a way back to the card;
 * - every first-pass card rated (second looks still owed) is the summary of a
 *   finished pass rather than a pause, owed once on its own;
 * - a panel on screen, a finished session, or a pause already shown: leave.
 */
export type ExitShown = { paused: boolean; pausedOnce: boolean; summaryShown: boolean };

export function reviewExit(s: SessionState, shown: ExitShown): ExitDecision {
  return exitDecision({
    allDone: s.finished,
    passDone: s.lap,
    paused: shown.paused,
    done: s.rated,
    pausedOnce: shown.pausedOnce,
    summaryShown: shown.summaryShown,
  });
}

/**
 * Does this rating push the Back guard (lib/session-back-guard.ts)? The first
 * one of the session, and only that one: before it there is nothing for a
 * pause to say, so Back may leave as it always did. Read off the state the
 * rating was made in, not the one it produced.
 */
export function armsBackGuard(before: SessionState): boolean {
  return before.rated === 0 && !before.lap && !before.finished;
}

/**
 * One press of Exit, or one Back off the guard: the decision, and what the
 * screen has shown once it is acted on. The component keeps `pausedOnce` and
 * `summaryShown` in refs and `paused` in state; this is the whole of how they
 * move, so the second press can't be a pause again (a button that never
 * exits) and the finished pass's summary is still owed after an early pause.
 */
export function pressExit(s: SessionState, shown: ExitShown): { decision: ExitDecision; shown: ExitShown } {
  const decision = reviewExit(s, shown);
  if (decision === "leave") return { decision, shown };
  return {
    decision,
    shown: {
      paused: true,
      pausedOnce: shown.pausedOnce || decision === "pause",
      summaryShown: shown.summaryShown || decision === "summary",
    },
  };
}

/**
 * How a button leaves the review for the dashboard, given the history entry
 * the student is standing on.
 *
 * On the Back guard — a pause taken by Exit leaves them there — a plain link
 * would push the dashboard on top of it, and Back from the dashboard would
 * land on the guard: the same page, the same address, a press that changes
 * nothing (lib/session-back-guard.ts). The pack overlay steps back off its
 * guard before it closes, but this leaves the document: a `back()` racing the
 * navigation is a coin toss over where the student ends up. Replacing the
 * guard's entry with the dashboard takes it out of history in the same step,
 * so Back goes dashboard, review, wherever they came from — as it did before
 * there was a guard. Anything else (no guard pushed, or a Back that paused
 * already stepped off it) is an ordinary navigation that keeps the review
 * entry under the dashboard.
 *
 * A stale guard from an earlier page load counts too: replacing it is one
 * dead Back fewer.
 */
export function leaveBy(state: unknown): "replace" | "assign" {
  return state !== null && typeof state === "object" && GUARD_KEY in state ? "replace" : "assign";
}

/**
 * A click the link would follow itself in this tab: the left button, no
 * modifier, nobody else's preventDefault. The rest — a new tab, a new window —
 * stay the browser's, guard or no guard.
 */
export function followsInTab(click: ExitClick): boolean {
  return !click.defaultPrevented && click.button === 0
    && !(click.metaKey || click.ctrlKey || click.shiftKey || click.altKey);
}

/**
 * Whether a nav link on the review's page — the logo, "← Dashboard" — takes
 * the Back guard's place in history instead of going on top of it.
 *
 * `leave`'s rule (components/ReviewSession.tsx), for the links the session
 * doesn't own. They were plain pushes, so a student who rated a card and left
 * by the top nav had the dashboard over the guard: Back went to a fresh
 * review, and the next Back was a same-address step onto the guard's entry
 * that nothing listened for any more — a press that changed nothing, and three
 * to leave. Replacing the guard keeps Back at dashboard, review, wherever they
 * came from.
 *
 * Only a click the link would follow in this tab; a new tab or window, or
 * someone else's preventDefault, stays the browser's. Off the guard — nothing
 * rated, or a Back that paused already stepped off it — the link pushes as it
 * always did.
 */
export function replacesGuard(click: ExitClick, state: unknown): boolean {
  return followsInTab(click) && leaveBy(state) === "replace";
}

/**
 * Whether focus was lost to the page, so the next card may take it.
 *
 * A rating destroys the button that was pressed: the three ratings give way
 * to Show answer, and the card is remounted for the next question. Focus
 * falls to <body>, and a keyboard or switch student is back at the top of the
 * document after every card. The session puts it on the new card, but only
 * when nothing holds it. A student typing to the tutor, or standing on Exit,
 * keeps their place.
 *
 * Three ways of holding nothing: no element or the body itself, an element
 * that has left the document, and one that is disabled.
 */
export function focusIsLost(
  active: { isConnected: boolean; matches(selector: string): boolean } | null,
  body: unknown,
): boolean {
  if (active === null || active === body) return true;
  return !active.isConnected || active.matches(":disabled");
}
