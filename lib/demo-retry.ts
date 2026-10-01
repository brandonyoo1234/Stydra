/**
 * Whether a demo press that failed is worth pressing again.
 *
 * /try told a visitor "Try again in a moment" and then gave them nothing to
 * try again with: the alert it scrolls to the top of a phone carried one
 * control, "Create a free account", and the button that had just failed was
 * 65 to 325 px above the screen (measured at 390x844 and 320x568, w37). The
 * sentence was true — /api/try releases the demo on every failure it answers
 * that way — and the only thing in reach was a signup form.
 *
 * So the alert offers the press back, for the failures a second press can get
 * past, and for no others:
 *
 * - `ours` false is a verdict on what was pasted (a 400, a 413). Sending the
 *   same text again gets the same answer; the way on is the box.
 * - `demo_ip_used` and `demo_day_global` are the caps doing their job. The
 *   first is for life and the second until tomorrow, a retry spends a request
 *   to be told so again, and the sentence shown for both says to create an
 *   account — which is the one button that alert keeps.
 *
 * Everything else — a model that would not answer, an outage, a response that
 * never arrived, a stream that carried no card — is a moment, and has no code
 * or one this list does not name.
 */
const SETTLED: ReadonlySet<string> = new Set(["demo_ip_used", "demo_day_global"]);

/**
 * @param ours    whether the failure was ours rather than a verdict on the notes
 * @param code    the route's `code`, or null when no answer was read at all
 */
export function demoRetryOffered(ours: boolean, code: string | null): boolean {
  return ours && !(code !== null && SETTLED.has(code));
}
