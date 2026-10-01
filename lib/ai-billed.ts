/**
 * Whether the provider may have charged us for a call — the fork between the
 * two ways an AI route hands back an attempt that delivered nothing.
 *
 * `refundRateLimit` deletes the api_usage row: the attempt leaves the plan
 * quota, the per-minute burst cap and the month's fair-use ceiling at once.
 * That is honest only while nothing was spent. `voidRateLimit` moves the row to
 * `<route>:void`, off the quota and still on the other two meters, which is
 * what an answer we paid for and could not use actually cost (lib/rate-limit.ts,
 * VOID_SUFFIX).
 *
 * Two kinds of response may have been billed:
 *
 *   - Any 2xx. The provider wrote an answer, and whatever is wrong with it —
 *     cut off at `max_tokens`, empty, not the JSON asked for — is steerable by
 *     the material the caller sent: the same deck is cut in the same place
 *     every time. Refunding those made a truncating deck an unmetered loop over
 *     a full-length answer.
 *   - The 504 `anthropicFetch` reports for a call that never came back
 *     (lib/ai-error.ts). A deadline or a dropped socket says nothing about
 *     whether the provider finished the answer we stopped waiting for.
 *
 * Every other status is the provider refusing or failing before writing
 * anything — an expired key, an overload, a request it would not take — and
 * gets the whole attempt back, as it always did.
 *
 * That includes the 503 `anthropicFetch` reports for a request that never
 * left: the name did not resolve, or the connection was refused or never
 * opened, on every attempt it made. It is kept apart from the 504 for exactly
 * this line — a provider that never received the request cannot have charged
 * for it, so the attempt is refunded. A real 503 from the provider is refunded
 * for the reason above, so the one status is safe whichever of the two it was.
 * What must never be folded into it is anything thrown after the request may
 * have been sent (a reset, a hang-up, the deadline, the caller leaving): those
 * stay 504.
 *
 * The student sees no difference: both handbacks take the attempt off their
 * quota and their meter.
 */

/**
 * The status `anthropicFetch` answers with when its call did not come back.
 * Restated here rather than exported from lib/ai-error, and pinned to the
 * running code by tests/ai-void.test.ts so the two cannot drift.
 */
export const PROVIDER_TIMED_OUT = 504;

export function mayHaveBilled(res: Response): boolean {
  return res.ok || res.status === PROVIDER_TIMED_OUT;
}
