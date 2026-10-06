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
 *
 * A turn also owns the request it stands for. Ending it hangs up: a student who
 * misses ten questions and presses through them in ten seconds used to leave
 * ten model calls running to their end for replies this file then refused, each
 * one paid for and counted on that student's fair-use meter. The route already
 * knows what to do with a caller who has gone (it voids or refunds the
 * attempt); `explainSignal` is how the page tells it.
 */
export type ExplainTurns = {
  /** Counts up on every begin and every end, so an id is never reused. */
  id: number;
  /** The question the open turn was asked about, or null when none is open. */
  question: number | null;
  /** What cancels the open turn's request, or null when none is open. */
  hangUp: AbortController | null;
};

export function explainTurns(): ExplainTurns {
  return { id: 0, question: null, hangUp: null };
}

/**
 * Open a turn for `question` and return its id, or null when that question
 * already has one: the same-frame second tap, which would otherwise buy a
 * second explanation of an answer already given.
 */
export function beginExplain(turns: ExplainTurns, question: number): number | null {
  if (turns.question === question) return null;
  // A turn replaced without being ended is as gone as one that was ended.
  turns.hangUp?.abort();
  turns.hangUp = new AbortController();
  turns.id += 1;
  turns.question = question;
  return turns.id;
}

/**
 * The signal turn `id`'s request is sent with.
 *
 * It fires when the turn ends, and when `leave` does: the page passes its
 * leave-the-screen signal, which is what stopped this request before turns
 * could. Forwarded by hand rather than through `AbortSignal.any`, for the
 * reason lib/fetch-deadline.ts gives: Safari only learned it in 17.4.
 *
 * A turn that is no longer the open one gets a signal that has already fired,
 * so a request that is only now being built for a question the student has
 * left is never sent.
 */
export function explainSignal(turns: ExplainTurns, id: number, leave?: AbortSignal): AbortSignal {
  const hangUp = replyApplies(turns, id) ? turns.hangUp : null;
  if (!hangUp) {
    const gone = new AbortController();
    gone.abort();
    return gone.signal;
  }
  if (leave?.aborted) hangUp.abort();
  else leave?.addEventListener("abort", () => hangUp.abort(), { once: true });
  return hangUp.signal;
}

/**
 * The question left the screen. A reply that arrives for it from here on is
 * refused by `replyApplies`, and its request is cancelled so that, where it
 * can be, no reply is written at all.
 *
 * The cancel throws inside the page's `explain`, and what it throws is caught
 * behind `replyApplies` like any other reply: the turn is closed before the
 * signal fires, so a hang-up never paints "couldn't explain that one".
 */
export function endExplain(turns: ExplainTurns): void {
  const hangUp = turns.hangUp;
  turns.id += 1;
  turns.question = null;
  turns.hangUp = null;
  hangUp?.abort();
}

/** Whether a reply for turn `id` may still write to the page. */
export function replyApplies(turns: ExplainTurns, id: number): boolean {
  return turns.question !== null && turns.id === id;
}
