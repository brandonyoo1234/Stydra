/**
 * Was the microphone refused, or did it merely fail?
 *
 * The two look the same to a recogniser's caller: `onerror`, then silence. They
 * are not the same to the student. A microphone that failed (`audio-capture`,
 * `network`, `aborted`) may well open on the next press, so "tap to retry" is
 * advice. A microphone that was refused is not asked for again: a browser that
 * has been told Block answers every later `start()` with the same refusal and
 * no prompt, so "tap to retry" on that one is a loop with the student's thumb
 * in it. The way out is in the browser's own settings, which is what the
 * screen has to say, and the typed tutor, which needs no microphone at all.
 *
 * Kept apart from the screens so the decision can be run by a test instead of
 * read out of a handler. Nothing here touches the DOM.
 */

/** The two codes the speech spec gives a refusal: the user's, and the browser's or the device policy's. */
const REFUSAL_CODES = new Set(["not-allowed", "service-not-allowed"]);

/**
 * A recogniser's `onerror` code, read as a refusal or not.
 *
 * `unknown` because browsers ship codes outside the spec's list and some
 * webviews raise the event with no `error` on it at all; anything that is not
 * one of the two refusals is a failure that a retry may cure.
 */
export function micRefused(code: unknown): boolean {
  return typeof code === "string" && REFUSAL_CODES.has(code);
}

/**
 * What `start()` threw, read as a refusal or not.
 *
 * A synchronous throw carries no `error` field, only the exception. A browser
 * that refuses there says so by name (`NotAllowedError`); every other throw
 * (`InvalidStateError` from a recogniser already running is the usual one) is
 * a failure to start and says nothing about permission.
 */
export function micRefusedThrow(thrown: unknown): boolean {
  if (typeof thrown !== "object" || thrown === null) return false;
  return (thrown as { name?: unknown }).name === "NotAllowedError";
}

/** The part of `navigator` this reads, so a test can hand it one. */
type PermissionsHost = {
  permissions?: { query?: (descriptor: { name: string }) => Promise<{ state?: string }> };
};

/**
 * Has this browser already been told to block the microphone here?
 *
 * Asked before anything is spent on a session that needs one. `true` only for
 * an answer of `denied`. A browser with no Permissions API, one that does not
 * know the name `microphone` (it rejects with a TypeError) and one that answers
 * `prompt` are all "not known to be blocked", and the caller goes on as it
 * would have: the microphone itself still reports a refusal when it is asked.
 */
export async function micAlreadyBlocked(
  host: PermissionsHost | undefined = typeof navigator === "undefined" ? undefined : (navigator as unknown as PermissionsHost),
): Promise<boolean> {
  try {
    const query = host?.permissions?.query;
    if (typeof query !== "function") return false;
    const status = await query.call(host?.permissions, { name: "microphone" });
    return status?.state === "denied";
  } catch {
    return false;
  }
}
