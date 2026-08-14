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

/**
 * What to tell somebody about a throw that reached a catch.
 *
 * A deadline is the one failure here worth naming: "that took too long" tells
 * a student to check their connection and try again, where "something went
 * wrong" sends them looking for something they did. Everything else — a dead
 * network, storage a browser refuses, a row that changed shape — is genuinely
 * indistinguishable from here, and guessing at it would be worse than the
 * honest sentence. Returns the key rather than the string so callers keep
 * translating through their own `t`.
 *
 * `general` is for the screen that has a better sentence for "and otherwise" —
 * "Couldn't delete your account. Please try again or contact support." says
 * more than "Something went wrong", and the offer of support is the point of it
 * on that one. What it is not for is deciding what a *timeout* is: that answer
 * lives here, once. /settings used to work it out for itself, with its own
 * `instanceof RequestTimeoutError` beside this function's, and two spellings of
 * one rule is how a deadline comes to be a different sentence depending on
 * which button hit it.
 */
export function thrownMessageKey<G extends string = "common.error">(
  e: unknown,
  general: G = "common.error" as G,
): "common.timedOut" | G {
  return e instanceof RequestTimeoutError ? "common.timedOut" : general;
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
 * The longest a stream may go quiet before it counts as dead.
 *
 * Between-chunk gaps on a healthy generation are fractions of a second, and
 * Anthropic sends keepalive pings through the silences that aren't. A full
 * minute of nothing is not a slow model; it is a connection that ended without
 * saying so.
 */
export const STREAM_STALL_MS = 60_000;

/**
 * `fetch` that gives up instead of waiting forever.
 *
 * The deadline covers reaching the response, not reading it. That is what a
 * streaming caller needs — `/api/try` and `/api/generate` hand back a body
 * that legitimately takes a minute to arrive, and the student is watching it
 * appear — and it costs the JSON callers nothing, whose bodies are a few KB
 * and arrive with the headers.
 *
 * A caller's own `init.signal` is honoured as well as the clock. `{ ...init,
 * signal: ours }` would quietly drop it — the request would still be sent and
 * would still finish, and the cancel would land nowhere with nothing thrown to
 * say so. Forwarded by hand rather than through `AbortSignal.any`, which Safari
 * only learned in 17.4: these are student phones, and a `TypeError` on every
 * request is a worse bug than the one it fixes.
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

  const caller = init.signal;
  const relay = () => controller.abort();
  if (caller?.aborted) controller.abort();
  else caller?.addEventListener("abort", relay, { once: true });

  try {
    // Awaited inside the try, not returned unawaited: `finally` runs the moment
    // this function's frame does, so handing the promise straight back would
    // clear the timer before the response arrived and turn every deadline in
    // the app into a no-op that still looks like it's working.
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (err) {
    // `aborted` is what separates our own deadline from a refused connection
    // or a dropped wifi association. Both end the request, but only one of
    // them is worth a sentence about waiting, and only one is worth raising a
    // number over.
    //
    // A cancel the caller asked for aborts the same signal and is neither. It
    // keeps the native `AbortError`, which is what code that cancels is
    // written to recognise, and never reaches a student as "that took too
    // long" — nothing took long, they changed their mind.
    if (controller.signal.aborted && !caller?.aborted) {
      throw new RequestTimeoutError(opts.message);
    }
    throw err;
  } finally {
    // Both, on every path. The timer would otherwise abort a response already
    // handed back — mid-stream, on the two routes that write a pack as it
    // arrives — and the listener would otherwise hold this closure, and the
    // response with it, for as long as the caller's signal lives.
    clearTimeout(timer);
    caller?.removeEventListener("abort", relay);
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

/**
 * `reader.read()` with a clock on it, reset by every chunk that arrives.
 *
 * The deadline on the request above deliberately stops at the response, not the
 * body, because for the two routes that stream a pack the body IS the wait and
 * capping it would cut off a generation mid-write. That leaves the gap open
 * exactly where the student spends the most time: once headers are in, nothing
 * bounds `read()` either, so a connection that dies mid-pack leaves the same
 * spinner turning that the request deadline exists to end.
 *
 * A per-chunk deadline is what closes it without reintroducing the problem. A
 * slow but living stream keeps resetting the clock and is never touched; only
 * silence runs it out. Both ends of the pipe need this — the browser reading
 * our route, and our route reading the provider — so it lives here rather than
 * in either one.
 *
 * The reader is cancelled on the way out. Without that, the socket stays open
 * and the read stays pending for as long as the tab or the function lives,
 * which on the server is the thing being prevented.
 */
export async function readWithStallDeadline<T>(
  reader: ReadableStreamDefaultReader<T>,
  ms: number = STREAM_STALL_MS,
  message?: string,
): Promise<ReadableStreamReadResult<T>> {
  try {
    return await raceDeadline(reader.read(), ms, message);
  } catch (err) {
    if (err instanceof RequestTimeoutError) {
      // The abandoned read settles with `done` once this lands, so the promise
      // raceDeadline lost to goes away quietly. A cancel that itself fails has
      // nothing left to tell us: the stream is being thrown away either way.
      void reader.cancel().catch(() => {});
    }
    throw err;
  }
}
