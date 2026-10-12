/**
 * What the quiz shows when the reason for a wrong answer could not be had,
 * and whether asking again is worth a button.
 *
 * The failure sentence used to be written into the same state as the model's
 * own text, so the panel drew "Couldn't reach the AI just now. Try again in a
 * moment." under the label "Why", as if that were the reason, with nothing on
 * the screen to try again with. On Next the question was gone and so was any
 * chance of the reason: the results row had none either.
 *
 * So a failure is its own thing: the sentence, and `retry`. No React here, so
 * the rule is tested without a renderer (tests/quiz-explain-panel.test.ts).
 */
export type ExplainFailure = {
  /** The sentence to draw in place of the reason, already translated. */
  text: string;
  /** Whether the same question asked again could get a reason. */
  retry: boolean;
};

/**
 * Refusals that are the student's own, by the route's machine-readable code.
 * The same request sent again gets the same sentence, and a button that cannot
 * work is a worse screen than the sentence alone:
 *
 *   - `quota_*`, `rate_month` and `*_required` are the plan: counted by the
 *     month, or not included at all;
 *   - `text_*`, `payload_too_large` and `bad_request` are about what was sent,
 *     and Try again sends the same question, pick and cards;
 *   - `unauthenticated` is a session that has ended, and the app is already on
 *     its way to the sign-in screen.
 *
 * The tutor draws the same line for its own Try again (`retryableFailure`,
 * lib/tutor-turn.ts). `rate_burst` is deliberately not here: "slow down" is
 * true for a minute, and a minute is how long a student looks at a miss.
 */
const OWN_REFUSAL = /^(?:quota_|rate_month(?:_|$)|text_(?:too_long|missing)$|payload_too_large$|bad_request$|unauthenticated$)|_required$/;

/**
 * Whether asking again could get a different answer.
 *
 * `failure` is null when there was no reply to read at all: the connection
 * dropped, or the deadline passed. Otherwise it is the reply's status and the
 * route's code, when it sent one. A 200 with no explanation in it is passed as
 * it is, status 200, and is worth one more press.
 *
 * With no code the status decides. A 5xx, a 408 and a 429 are the server's
 * moment; any other 4xx is a refusal of this request, which a second copy of
 * it will meet again.
 */
export function explainRetryable(failure: { status: number; code?: string } | null): boolean {
  if (failure === null) return true;
  if (failure.code && OWN_REFUSAL.test(failure.code)) return false;
  const { status } = failure;
  return status < 400 || status === 408 || status === 429 || status >= 500;
}
