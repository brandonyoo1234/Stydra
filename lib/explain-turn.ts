/**
 * Which question an explanation belongs to.
 *
 * The quiz explains a wrong answer with a second, metered call, and until this
 * file Next was disabled for as long as that call took: up to the AI deadline,
 * two and a half minutes, with the right option already marked on screen. The
 * button could only be let go once a reply had somewhere safe to land, because
 * a student who presses Next at one second and misses the next question has
 * two requests out, and the older one, arriving late, would paint question 3's
 * explanation under question 4, switch off question 4's "loading" line, or
 * write into state behind the results screen.
 *
 * So each request is a turn. `beginExplain` opens one for a question and hands
 * back its id; `endExplain` is Next, Retake and anything else that takes the
 * question off the screen; `replyApplies` is the only thing a reply asks before
 * it touches the page. No React here, so the rule is tested without a renderer
 * (tests/explain-turn.test.ts).
 */
export type ExplainTurns = {
  /** Counts up on every begin and every end, so an id is never reused. */
  id: number;
  /** The question the open turn was asked about, or null when none is open. */
  question: number | null;
};

export function explainTurns(): ExplainTurns {
  return { id: 0, question: null };
}

/**
 * Open a turn for `question` and return its id, or null when that question
 * already has one: the same-frame second tap, which would otherwise buy a
 * second explanation of an answer already given.
 */
export function beginExplain(turns: ExplainTurns, question: number): number | null {
  if (turns.question === question) return null;
  turns.id += 1;
  turns.question = question;
  return turns.id;
}

/**
 * The question left the screen, and a reply that arrives for it from here on
 * is refused by `replyApplies`.
 *
 * The request itself is not cancelled. It was asked for by a wrong answer and
 * is counted the way it always was when the student waited for it; only
 * leaving the page stops it (lib/leave-signal.ts), as before.
 */
export function endExplain(turns: ExplainTurns): void {
  turns.id += 1;
  turns.question = null;
}

/** Whether a reply for turn `id` may still write to the page. */
export function replyApplies(turns: ExplainTurns, id: number): boolean {
  return turns.question !== null && turns.id === id;
}
