/**
 * Two decisions the tutor's transcript makes after every turn, kept out of the
 * component so they can be read and tested without a browser.
 *
 * Where the log should rest. /api/chat is not streamed, so a reply arrives
 * whole. Following the end of the transcript, which is right for a chat that
 * grows a word at a time, dropped the student on the last line of an answer
 * they had not read: at 390x844 a thirty-paragraph reply opened on paragraph
 * 24, and the first thing to do with every long answer was scroll back up.
 *
 * What a failed turn offers. The question was cleared from the box before the
 * request went out, so a 500 left a sentence saying "try again" and nothing to
 * try again with but retyping the question on a phone keyboard.
 */

/** The least of a transcript entry these decisions read. */
export type Turn = {
  role: "user" | "assistant";
  content: string;
  /** Our sentence, not the tutor's: see lib/tutor-history.ts. */
  failed?: true;
  /** Set on a failed turn that asking again could fix. */
  retryable?: true;
};

/**
 * What the log scrolls to when the transcript changes.
 *
 * "reply" is the top of the newest bubble, for an answer that has just landed:
 * it is read from its first line. "end" is the bottom of the transcript, for
 * everything else: the student's own message, and the thinking dots drawn under
 * it in the same commit. A reply shorter than the log looks the same either
 * way, because a scroller cannot go past its own end.
 */
export type TutorAnchor = "reply" | "end";

export function tutorAnchor(messages: readonly Pick<Turn, "role">[]): TutorAnchor {
  return messages[messages.length - 1]?.role === "assistant" ? "reply" : "end";
}

/**
 * Whether asking the same question again could get a different answer.
 *
 * `code` is the route's machine-readable code, or undefined when there was
 * none: a thrown fetch, a deadline, an HTML error page from the proxy, or a 200
 * with no reply in it. All of those are worth one more press.
 *
 * A plan wall is not. The quota is counted per month, so the second press gets
 * the first press's sentence, and a button that cannot work beside an offer to
 * upgrade is a worse screen than the offer alone. The same goes for the fair
 * use month and for a feature the plan does not include.
 *
 * Nor is a refusal of the text itself: `text_too_long` and `text_missing` are
 * about what was sent, and the same text sent again is refused again, each
 * press counted by the burst limiter.
 */
export function retryableFailure(code: string | undefined): boolean {
  if (!code) return true;
  return !planWallCode(code) && !/^text_(?:too_long|missing)$/.test(code);
}

/**
 * Whether a refusal was the plan's: the month's quota, the fair use month, or a
 * feature the plan does not include. No code is not a wall.
 *
 * Asked apart from `retryableFailure` because these are the refusals a purchase
 * ends. The same question asked on the paid plan is answered, which is not true
 * of a text the route would not read.
 */
export function planWallCode(code: string | null | undefined): boolean {
  if (!code) return false;
  return /^(?:quota_|rate_month(?:_|$))|_required$/.test(code);
}

/**
 * The longest question the tutor is sent, in UTF-16 units, which is what the
 * route counts: MAX_MESSAGE_CHARS in lib/input-limits.ts. Written again here
 * because that module imports next/server for its responses and this one is
 * read by the tutor on every signed-in screen; tests/tutor-too-long.test.ts
 * fails when the two numbers part.
 */
export const TUTOR_QUESTION_MAX_CHARS = 4_000;

/**
 * The length of a question the route would refuse for its size, or null for
 * one it would read.
 *
 * Asked before anything is sent. The route answers an over-long message with
 * 413 `text_too_long`, by which time the box had been emptied, the sentence
 * drawn was the one about splitting an upload into packs, and Try again sent
 * the same text to the same refusal. A question stopped here is still in the
 * box to be trimmed.
 */
export function questionTooLong(text: string, limit: number = TUTOR_QUESTION_MAX_CHARS): number | null {
  return text.length > limit ? text.length : null;
}

/**
 * The question a Try again would resend, or null when there is nothing to
 * offer: the last turn is not a retryable failure, or it has no question in
 * front of it. Only ever the LAST turn, so an old failure further up a
 * conversation that carried on never grows a button.
 */
export function retryQuestion(messages: readonly Turn[]): string | null {
  const failure = messages[messages.length - 1];
  const question = messages[messages.length - 2];
  if (failure?.role !== "assistant" || !failure.failed || !failure.retryable) return null;
  if (question?.role !== "user" || !question.content.trim()) return null;
  return question.content;
}

/**
 * The transcript with a failed last exchange taken off, which is what a retry
 * appends the question to: one question bubble and one answer, not the
 * question twice with our apology between them.
 */
export function withoutFailedTurn<T extends Turn>(messages: readonly T[]): T[] {
  return retryQuestion(messages) === null ? [...messages] : messages.slice(0, -2);
}

/**
 * The transcript as it is written down for a reload: without any exchange
 * that ended at a wall.
 *
 * A refused turn is our sentence, and for the month's quota that sentence says
 * to upgrade. Kept with the thread, it came back for twelve hours after the
 * student had done exactly that: the reload that follows checkout opened on
 * their question, unanswered, over "upgrade to Pro", with no Try again under
 * it, because a wall is not retryable. An account still on Free loses nothing
 * by its absence: the meter draws the wall from the month's live count.
 *
 * Every one of them, not the last. The box is not closed at the wall, so a
 * student asks again, in the same words or others, and is refused again: with
 * only the last pair taken off, the thread they came back to after paying
 * ended on the first refusal. One further up a thread that carried on is the
 * same sentence to the same student, and goes too.
 *
 * A wall is told from the turn alone, as a failure nothing offers to retry,
 * because the route's code is not kept on a turn. That takes a refused text
 * (`text_too_long`) off the kept thread as well, which is no loss: it was not
 * a question the tutor read.
 *
 * `lifted` is the one wall that is retryable: the turn `withWallLifted` marked
 * when the plan landed, named by the object it is. It is still the upgrade
 * sentence, and it is still left out, wherever the thread has got to since.
 *
 * A failure that asking again could fix is kept, with its Try again.
 */
export function withoutWalls<T extends Turn>(turns: readonly T[], lifted: Turn | null = null): T[] {
  const kept: T[] = [];
  turns.forEach((turn, i) => {
    const wall = turn.role === "assistant" && turn.failed === true && (!turn.retryable || turn === lifted);
    if (!wall) kept.push(turn);
    // With the question it answered, or by itself if nothing asked it. Read
    // off the transcript and not off `kept`, whose last turn after one wall
    // is gone can be a question something else answered.
    else if (i > 0 && turns[i - 1].role !== "assistant") kept.pop();
  });
  return kept;
}

/**
 * The transcript once the plan that refused its last turn has been bought:
 * that turn marked `retryable`, so Try again is drawn under it and the same
 * question goes up on the paid plan. Every other transcript comes back as the
 * array it was handed, which is how the caller knows nothing changed.
 *
 * The caller decides that the turn was a plan wall (`planWallCode`), since the
 * turn does not say what refused it.
 */
export function withWallLifted<T extends Turn>(turns: readonly T[]): readonly T[] {
  const last = turns[turns.length - 1];
  if (last?.role !== "assistant" || !last.failed || last.retryable) return turns;
  if (turns[turns.length - 2]?.role !== "user") return turns;
  return [...turns.slice(0, -1), { ...last, retryable: true as const }];
}

/**
 * What the transcript is once a read has found the account on a paid plan:
 * `withWallLifted` when that read is the purchase, and the array it was handed
 * when it is not.
 *
 * `meterShown` is how the tutor knows which. Only the free plan has a count of
 * replies, so a count on screen is a free account, and a paid plan landing over
 * it is the plan having just been bought. With no count the account was paid
 * already (or the count never came back), and its wall is the fair use month or
 * a feature of the plan above: asked again, the route refuses again. The plan
 * hook reports "pro" to such an account on every stale tab return, so without
 * this each return drew a Try again that could not work under a sentence
 * saying the month is spent, and each press of it set up the next.
 *
 * `code` is what refused the last turn: a text the route would not read is
 * refused on any plan (`planWallCode`).
 */
export function liftsWall<T extends Turn>(
  { meterShown, code, turns }: { meterShown: boolean; code: string | null | undefined; turns: readonly T[] },
): readonly T[] {
  if (!meterShown || !planWallCode(code)) return turns;
  return withWallLifted(turns);
}
