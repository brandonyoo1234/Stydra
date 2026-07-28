import { UserFacingError } from "./user-error";

/**
 * The browser's half of a deadline the server already keeps.
 *
 * `lib/ai-error.ts` wraps every model call in an `AbortController` because a
 * connection that stalls never rejects on its own — Node's fetch has no total
 * request timeout, only per-packet limits — and a hung call holds a serverless
 * function open until the platform kills it. The browser has exactly the same
 * gap and none of the guard. `fetch()` in a page will wait forever: a phone
 * that walks out of wifi mid-request, a café portal that swallows the
 * connection, a proxy that accepts the socket and answers nothing.
 *
 * What that looks like from the student's side is worse than an error. The
 * spinner turns, the button stays disabled, their notes are still in the box,
 * and nothing ever happens. There is no failure to read and no retry to press;
 * the only way out is a reload, which is also the way to lose the lecture they
 * just recorded. Every screen here already knows how to say "that didn't work"
 * — none of them was ever given the chance to.
 *
 * So: one wrapper, the same shape as `anthropicFetch`, and a deadline chosen
 * per call site from what that call is doing. Like the server's, these are
 * sized well above the slowest working request in their tier. They exist to
 * end a hang, not to enforce a latency budget — cutting off a slow but healthy
 * generation would be a worse bug than the one they fix.
 */

/**
 * A request that ran out of time. A `UserFacingError`, so the message reaches
 * the screen through the `userMessage` every catch here already calls; its own
 * name so a caller that wants to say something more specific still can.
 */
export class RequestTimeoutError extends UserFacingError {
  constructor(message = "") {
    super(message);
    this.name = "RequestTimeoutError";
  }
}

/** A read or a small write with no model behind it: /api/leaderboard, an
 *  invite lookup, removing a member. These answer in well under a second. */
export const REQUEST_DEADLINE_MS = 30_000;

/**
 * A route that calls the model. Deliberately not named `AI_DEADLINE_MS`, which
 * is `lib/ai-error.ts`'s 45s server-side tier: these two numbers are measured
 * from different ends of the same request and must not be confused. The
 * server's tiers stop at 120s (`AI_GENERATE_DEADLINE_MS`) and past that it
 * answers 504 on its own, so this only has to outlast the server's answer —
 * not the model's work.
 */
export const AI_REQUEST_DEADLINE_MS = 150_000;

/**
 * A request whose body is a file. The clock covers the upload as well as the
 * answer, and the upload is the slow half: 4.5 MB over a bad phone connection
 * is minutes, and cutting that off would break the exact case it's meant to
 * protect.
 */
export const UPLOAD_DEADLINE_MS = 300_000;

/**
 * `fetch` that gives up instead of waiting forever.
 *
 * The deadline covers reaching the response, not reading it. That is what a
 * streaming caller needs — `/api/try` and `/api/generate` hand back a body
 * that legitimately takes a minute to arrive, and the student is watching it
 * appear — and it costs the JSON callers nothing, whose bodies are a few KB
 * and arrive with the headers.
 *
 * @param opts.message What to put on screen if the deadline passes. A
 *   translated sentence: this is a branch a student meets. Omitted, the throw
 *   still happens and the caller's own fallback wording is what shows.
 */
export async function fetchWithDeadline(
  input: RequestInfo | URL,
  init: RequestInit = {},
  opts: { ms?: number; message?: string } = {},
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.ms ?? REQUEST_DEADLINE_MS);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (err) {
    // `aborted` is what separates our own deadline from a refused connection
    // or a dropped wifi association. Both end the request, but only one of
    // them is worth a sentence about waiting, and only one is worth raising a
    // number over.
    if (controller.signal.aborted) throw new RequestTimeoutError(opts.message);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * A deadline for work that owns its own connection.
 *
 * `fetchWithDeadline` is the better tool wherever it fits, because aborting the
 * request actually stops it. This one only stops *waiting*: the promise it lost
 * to keeps running to whatever end it was going to reach, and its result is
 * dropped. That is a real cost and the reason this isn't the default.
 *
 * It exists for the one case with no signal to hand in — a third-party client
 * that opens its own socket, `youtube-transcript` being the one here. Bounding
 * the wait is still worth it there: what's being protected is a fallback chain
 * where one provider hanging means the next two never get their turn, and a
 * caller who would otherwise wait for a platform kill to find out.
 */
export function raceDeadline<T>(
  work: Promise<T>,
  ms: number,
  message?: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    work,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new RequestTimeoutError(message)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}
