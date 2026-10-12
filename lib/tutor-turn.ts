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
  return !/^(?:quota_|rate_month(?:_|$)|text_(?:too_long|missing)$)|_required$/.test(code);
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
