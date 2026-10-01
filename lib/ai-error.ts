import { NextResponse } from "next/server";
import { logAnthropicUsage, readUsage } from "@/lib/ai-usage";

/**
 * Turning a failed Anthropic call into something safe to show a student.
 *
 * Routes used to forward the provider's own error text — sometimes the whole
 * raw body — straight into the browser. That is wrong twice over. Those strings
 * describe *our* account ("your credit balance is too low", "this organization
 * has been disabled", model and quota internals), which is nobody's business
 * but ours; and they arrive in English, so the eight non-English locales get an
 * untranslated sentence about a system the reader has no relationship with.
 *
 * The detail still matters — it's how you find out the key expired at 3am — so
 * it goes to the server log, which is where an operator can actually act on it.
 *
 * The distinction between busy and unavailable is the one students can act on:
 * "come back in a minute" is true for a capacity error and a lie for an expired
 * key, and telling someone to retry into a wall is worse than admitting fault.
 */

/** Upstream statuses that mean "try again shortly" rather than "something is broken". */
function isCapacity(status: number): boolean {
  // 429 rate limit, 503 unavailable, 529 Anthropic's overloaded_error.
  return status === 429 || status === 503 || status === 529;
}

/** Where `anthropicFetch` reports a call that never came back. */
const TIMED_OUT = 504;

/**
 * What `anthropicFetch` answers with when the request never reached the
 * provider at all. A capacity status on purpose: `aiUpstreamFailure` already
 * words a 503 as "busy, try again in a minute", which is the true advice for a
 * DNS or connect blip, and lib/ai-billed.ts already refunds one.
 */
const NEVER_CONNECTED = 503;

/**
 * The failures that happen before a single byte of the request has left: the
 * name did not resolve (`ENOTFOUND`, and `EAI_AGAIN` for a resolver that did
 * not answer), the port refused the connection (`ECONNREFUSED`), or undici gave
 * up waiting for the socket to open (`UND_ERR_CONNECT_TIMEOUT`). The provider
 * cannot have billed for a request it never received.
 *
 * Deliberately short. `ECONNRESET`, `EPIPE`, `UND_ERR_SOCKET`, "socket hang
 * up" and `ETIMEDOUT` can all arrive on a socket that was open and had the
 * request on it, and `EHOSTUNREACH` / `ENETUNREACH` can be delivered to an
 * established connection as well as a new one — none of them says the request
 * was not received, so none of them is here. Add a code only with the reason
 * it cannot follow a sent request.
 */
const NEVER_CONNECTED_CODES = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT",
]);

function codeOf(e: unknown): string | null {
  if (typeof e !== "object" || e === null) return null;
  const code = (e as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
}

/**
 * Whether a thrown `fetch` error is one of the above. undici throws
 * `TypeError: fetch failed` and puts the socket's error on `cause`; node's
 * dual-stack connect puts an AggregateError there, one entry per address
 * tried, and then every one of them has to be a never-connected code — one
 * address that reset is one that may have been reached.
 */
function neverConnected(err: unknown): boolean {
  const cause = typeof err === "object" && err !== null ? (err as { cause?: unknown }).cause : undefined;
  const attempts =
    typeof cause === "object" && cause !== null ? (cause as { errors?: unknown }).errors : undefined;
  if (Array.isArray(attempts) && attempts.length > 0) {
    return attempts.every((e) => NEVER_CONNECTED_CODES.has(codeOf(e) ?? ""));
  }
  const code = codeOf(cause) ?? codeOf(err);
  return code !== null && NEVER_CONNECTED_CODES.has(code);
}

/**
 * Which model, and how long to wait for it. The two facts belong together.
 *
 * They were twelve files apart. The deadlines below have always been written in
 * terms of the model they are sized for — "Haiku on a bounded prompt", "the
 * strong model" — while the names themselves sat as thirteen string literals in
 * the request bodies of ten routes, lib/reminders and lib/vision-extract. A
 * model that is renamed, retired or upgraded then has to be found by grep, and
 * the copy that is missed goes on asking for something that no longer answers:
 * a 404 from the provider, which arrives at a student as `ai_unavailable` on
 * whichever one feature nobody remembered to change.
 */

/**
 * The short-call model: twelve of the thirteen sites, and the one both
 * `AI_DEADLINE_MS` and `AI_VISION_DEADLINE_MS` are sized for.
 */
export const AI_MODEL = "claude-haiku-4-5-20251001";

/**
 * The strong model, for building a whole study pack out of a student's own
 * material — app/api/generate, and the capped six-card public demo of it in
 * app/api/try, and nowhere else.
 *
 * Its own name rather than a second default, deliberately. This is the most
 * expensive call the app makes and the only one that has to be; a route that
 * reaches for it because it was copied from the pack generator spends several
 * times what its own job is worth, on every request, and nothing in the app
 * would say so. tests/ai-model.test.ts names the single route allowed to use
 * it, so a second one has to be declared rather than arrived at.
 */
export const AI_GENERATE_MODEL = "claude-sonnet-4-6";

/**
 * Deadlines, in tiers, sized from what the model is being asked to do.
 *
 * All three sit far above the slowest normal call in their tier. That is the
 * point: they exist to end a hang, not to enforce a latency budget, and cutting
 * off a slow-but-working generation would be a worse bug than the one they fix.
 */

/** Haiku on a bounded prompt — a few thousand output tokens at the very most. */
export const AI_DEADLINE_MS = 45_000;

/**
 * Vision reading whole pages of a scan: the same work several times over, and
 * the scanned-PDF path runs it across every page in one call.
 */
export const AI_VISION_DEADLINE_MS = 90_000;

/**
 * A whole pack from the strong model. Long because it has to be — see
 * app/api/generate for why this one is measured to the first byte.
 */
export const AI_GENERATE_DEADLINE_MS = 120_000;

/**
 * How long to stand still before the one second attempt — see `anthropicFetch`.
 *
 * Long enough for a shed request to find a different moment, short enough that
 * a student watching a spinner does not feel it: the generations it protects
 * take tens of seconds.
 */
export const AI_RETRY_WAIT_MS = 1_000;

/** The longest `retry-after` we take the provider's word for. Past it we wait our own second. */
const AI_RETRY_AFTER_CEILING_MS = 2_000;

/**
 * What to wait after a capacity answer.
 *
 * `retry-after` is the provider saying exactly when, so a short one is better
 * than our guess. A long one is not followed: the student is waiting on this
 * request, and "come back in thirty seconds" is an answer for the screen, not
 * a reason to hold the function open. Only the delay-seconds form is read —
 * the HTTP-date form would be measured against this machine's clock.
 */
function retryWaitAfter(header: string | null, fallbackMs: number): number {
  if (header === null || !/^\s*\d+(\.\d+)?\s*$/.test(header)) return fallbackMs;
  const ms = Math.round(Number(header) * 1000);
  return ms <= AI_RETRY_AFTER_CEILING_MS ? ms : fallbackMs;
}

/**
 * Wait, unless the signal fires first. Answers whether the whole wait passed.
 *
 * The signal is the one both the deadline and the caller abort, so a student
 * who leaves during the pause, or a clock that runs out in it, ends it at once
 * rather than a second later.
 */
function pause(ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const stop = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve(true);
    }, ms);
    signal.addEventListener("abort", stop, { once: true });
  });
}

/**
 * Call the model with a deadline.
 *
 * Every route here used bare `fetch`, and Node's fetch has no total-request
 * timeout — only per-connection header and body limits measured between
 * packets. A connection that stalls therefore holds the function open until
 * the *platform* kills it, and that is the expensive way to fail: the kill is
 * abrupt, so the `refundRateLimit` call on the failure path never runs. The
 * student loses a request from their monthly allowance for a call that
 * produced nothing, which is the one thing the rest of this file exists to
 * prevent.
 *
 * A timeout comes back as a 504 Response rather than an exception, so callers
 * need no new branch: their existing `if (!res.ok)` already refunds and calls
 * `aiUpstreamFailure`, which turns a 504 into `ai_timeout`.
 *
 * A request that never reached the provider is not that timeout. A name that
 * did not resolve or a connection that was refused, on every attempt made,
 * comes back as a 503 instead: the same `if (!res.ok)` handles it, the student
 * is told the AI is busy rather than that their notes took too long, and the
 * attempt is refunded rather than voided — see `NEVER_CONNECTED_CODES`.
 *
 * The caller's own `init.signal` is honoured as well as the clock, and on these
 * routes that signal is `request.signal` — the one Node fires when the student's
 * connection ends. They closed the tab, pressed back, or went into a tunnel
 * halfway through a pack. Until this was relayed, the generation ran to its last
 * token and we were billed for every one of them, several seconds after the only
 * person who was going to read them had gone. On /api/generate that is the
 * strong model with an eight-thousand-token ceiling; it is the most expensive
 * call the app makes and the one students most often walk away from.
 *
 * Nothing is lost by stopping. No route here writes the model's answer anywhere
 * but its own response body — the client is what saves a pack — so an answer
 * nobody is connected to receive is an answer that was going to be discarded.
 *
 * `{ ...init, signal: ours }` on its own is what drops it: the request is still
 * sent and still finishes, and the cancel lands nowhere with nothing thrown to
 * say so. lib/fetch-deadline.ts is the browser's half of this same wrapper and
 * fixed exactly this bug for itself; forwarded by hand here too, so the two read
 * alike.
 *
 * One overloaded answer gets one more attempt. This is a raw `fetch`, not the
 * provider's SDK, so none of the SDK's default retries were ever here: a single
 * 529 — the provider shedding load for a second — went straight to a student
 * as "the AI is at capacity", after they had pasted their notes and waited. A
 * 429, 503 or 529 on the first attempt, or a connection that failed to open,
 * is now tried once more after a short pause. Nothing has been streamed and
 * nothing billed at that point, which is why no caller had to change.
 *
 * What it never retries: our own deadline, a caller who left, a 4xx that is
 * about the request (it will be just as wrong the second time), a 500, and
 * anything once a 2xx has started — a retry there would bill twice. Both
 * attempts and the pause between them share the ONE deadline below, so a call
 * site's worst case is exactly what it was.
 *
 * @param deadlineMs Sized per call site from that call's own workload — see
 *   each caller. Deliberately generous: this is a guard against a hang, not a
 *   latency budget, and cutting off a slow-but-working generation would be a
 *   worse bug than the one it fixes.
 * @param opts.until `"response"` (default) holds the deadline over the body
 *   too, by buffering it here — right for the JSON calls, where the body is a
 *   few KB and arrives with the headers. `"headers"` releases it once the
 *   response starts, which is what a streaming caller needs: the long part is
 *   the stream, and the student is already watching it arrive.
 * @param opts.retryWaitMs The pause before the second attempt. Only tests set
 *   it; every call site takes `AI_RETRY_WAIT_MS`.
 */
export async function anthropicFetch(
  route: string,
  init: RequestInit,
  deadlineMs: number,
  opts: { until?: "response" | "headers"; retryWaitMs?: number } = {}
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deadlineMs);

  const caller = init.signal;
  const relay = () => controller.abort();
  if (caller?.aborted) controller.abort();
  else caller?.addEventListener("abort", relay, { once: true });

  // Set on the one path that hands back a response still attached to the
  // upstream socket, and read in the `finally`.
  let streaming = false;
  // Set when an attempt failed in a way that leaves open whether the provider
  // received it. Read in the `catch`: a second attempt that never connected
  // does not undo a first that may have.
  let mayHaveArrived = false;

  const send = () =>
    fetch("https://api.anthropic.com/v1/messages", { ...init, signal: controller.signal });
  const ownWaitMs = opts.retryWaitMs ?? AI_RETRY_WAIT_MS;

  try {
    // One second attempt per call, whichever of the two ways the first failed.
    // And none at all for a body that can only be read once: every call site
    // sends a JSON string, but a stream would go out empty the second time.
    let retried = !(init.body == null || typeof init.body === "string");
    let res: Response;
    try {
      res = await send();
    } catch (err) {
      if (!neverConnected(err)) mayHaveArrived = true;
      // A connection that never opened: DNS, a refused or reset socket, TLS.
      // No answer was started, so asking again is safe. Whether the request
      // was received is a separate question, kept for the `catch` below.
      // An abort lands here as well and is not that — it is the deadline or the
      // student leaving, and a second attempt answers neither.
      if (controller.signal.aborted || retried) throw err;
      console.error(
        `[${route}] anthropic request failed: ${err instanceof Error ? err.message : String(err)} (first attempt, retrying once in ${ownWaitMs}ms)`
      );
      // Thrown again if the pause is cut short, so the `catch` below words it
      // as the abort it has become.
      if (!(await pause(ownWaitMs, controller.signal))) throw err;
      retried = true;
      res = await send();
    }

    if (!retried && isCapacity(res.status)) {
      const waitMs = retryWaitAfter(res.headers.get("retry-after"), ownWaitMs);
      // Read to the end before anything else, for two reasons: the socket is
      // not left half-drained under a second request, and these bytes are what
      // the caller gets back if the pause is cut short — its failure path logs
      // them, and that log is how an operator learns what the provider said.
      const first = {
        status: res.status,
        type: res.headers.get("content-type") ?? "application/json",
        body: await res.arrayBuffer(),
      };
      console.error(
        `[${route}] anthropic ${first.status} (first attempt, retrying once in ${waitMs}ms)`
      );
      if (!(await pause(waitMs, controller.signal))) {
        return new Response(first.body, {
          status: first.status,
          headers: { "content-type": first.type },
        });
      }
      res = await send();
    }

    if (opts.until === "headers") {
      streaming = true;
      return res;
    }

    // Buffered inside the deadline so a body that stops mid-transfer is caught
    // too. The caller gets a Response it can still read normally.
    //
    // Rebuilt rather than passed through, and only the content type comes with
    // it: `content-length` and `content-encoding` describe the wire, and undici
    // has already undone both by the time these bytes are here. No caller reads
    // any other header off an Anthropic response.
    const buf = await res.arrayBuffer();
    // What the call cost, on the way past. Ten of the twelve Anthropic call
    // sites in this app are buffered and come through here, so this one read
    // covers all of them — see lib/ai-usage.ts for why it is a log line and
    // not a column. Only on a success: a 4xx body is an error object with no
    // `usage`, and `readUsage` answers null for it anyway.
    //
    // Inside the try that already owns this path, and after the bytes are in
    // hand, so a malformed body cannot cost the caller its response — the
    // parse is wrapped rather than trusted because this body is the provider's
    // and `content-type` is only a claim about it.
    if (res.ok) {
      try {
        const parsed: unknown = JSON.parse(new TextDecoder().decode(buf));
        const model =
          typeof parsed === "object" && parsed !== null && typeof (parsed as { model?: unknown }).model === "string"
            ? (parsed as { model: string }).model
            : null;
        logAnthropicUsage(route, model, readUsage(parsed));
      } catch {
        // Not JSON, or not the shape we expected. Nothing to report.
      }
    }
    return new Response(buf, {
      status: res.status,
      headers: { "content-type": res.headers.get("content-type") ?? "application/json" },
    });
  } catch (err) {
    // Four ways to land here and they are four different events. A caller who
    // went away is not a provider that hung, and neither is a connection that
    // broke: all of them end the request, only one is worth raising the
    // deadline over, and the one nobody should chase is the student who simply
    // left. Those three share the 504, which lib/ai-billed.ts reads as "may
    // have been billed" — in each of them the request may have been received.
    //
    // The fourth is the request that never left: DNS did not resolve, or the
    // connection was refused or never opened, on every attempt made. It is not
    // a timeout — "that took too long" is the wrong thing to tell the student,
    // and nothing can have been billed — so it gets the capacity status
    // instead: refunded, and worded as busy. Only when neither abort fired,
    // because the 504 for a deadline or a caller who left has to stay exactly
    // what it was.
    const aborted = caller?.aborted || controller.signal.aborted;
    if (!aborted && !mayHaveArrived && neverConnected(err)) {
      console.error(
        `[${route}] anthropic never connected: ${err instanceof Error ? err.message : String(err)}`
      );
      return new Response("never connected", { status: NEVER_CONNECTED });
    }
    const detail = caller?.aborted
      ? "client disconnected before the answer arrived"
      : controller.signal.aborted
        ? `no response within ${deadlineMs}ms`
        : `request failed: ${err instanceof Error ? err.message : String(err)}`;
    console.error(`[${route}] anthropic ${detail}`);
    return new Response(detail, { status: TIMED_OUT });
  } finally {
    // The timer always goes: on the streaming path it would otherwise abort a
    // response already handed back, mid-pack.
    clearTimeout(timer);
    // The caller's relay does not, on that same path. The stream is where the
    // tokens are still being spent — releasing it there would keep the whole
    // generation running for a student who has already gone, which is the
    // expensive half of the thing this exists to stop. It costs one closure
    // that lives exactly as long as the request it belongs to.
    if (!streaming) caller?.removeEventListener("abort", relay);
  }
}

/**
 * Log an upstream failure and build the client's response.
 *
 * Consumes `res`, so call it only on the failure path — the success path still
 * owns the body. Never throws: a provider that returns a truncated body during
 * an incident must not turn a 502 into an unhandled 500.
 *
 * @param route Short name for the log line, e.g. "solve".
 */
export async function aiUpstreamFailure(route: string, res: Response): Promise<NextResponse> {
  const detail = await res.text().catch(() => "<unreadable body>");
  console.error(`[${route}] anthropic ${res.status}:`, detail.slice(0, 500));

  // Never reached the model, or never came back from it — see anthropicFetch.
  // Worth its own message because "wait and retry" is true here and the fix
  // ("try a smaller file") is something the student can actually act on.
  if (res.status === TIMED_OUT) {
    return NextResponse.json(
      {
        error: "That took too long and timed out. Try again in a moment.",
        code: "ai_timeout",
      },
      { status: TIMED_OUT }
    );
  }

  if (isCapacity(res.status)) {
    return NextResponse.json(
      {
        error: "The AI is at capacity right now. Give it a minute and try again.",
        code: "ai_busy",
      },
      { status: 503 }
    );
  }
  return NextResponse.json(
    {
      error: "Couldn't reach the AI just now. Try again in a moment.",
      code: "ai_unavailable",
    },
    { status: 502 }
  );
}

/**
 * A body we couldn't parse.
 *
 * Every one of these routes did `await req.json()` unguarded, which throws on a
 * truncated or non-JSON body and surfaces as an unhandled 500 — a status the
 * client reads as "our fault, try later" for what is a malformed request. It
 * also ran *after* the usage row was written, so a request we never sent
 * anywhere still cost the caller an attempt.
 */
export function unreadableBody(route: string): NextResponse {
  console.error(`[${route}] request body wasn't valid JSON`);
  return NextResponse.json(
    { error: "That request wasn't readable. Try again.", code: "bad_request" },
    { status: 400 }
  );
}

/**
 * A missing ANTHROPIC_API_KEY.
 *
 * Most of these routes wrote `process.env.ANTHROPIC_API_KEY!`, so a missing key
 * went out as the literal header value and came back as an upstream 401 — which
 * told the student to retry into a wall, and told the log nothing about the
 * actual cause. It's an operator problem, and the response says so without
 * naming the provider.
 */
export function aiNotConfigured(route: string): NextResponse {
  console.error(`[${route}] ANTHROPIC_API_KEY is not set`);
  return NextResponse.json(
    { error: "That feature is not configured. This one's on us.", code: "server_error" },
    { status: 500 }
  );
}

/**
 * A 200 from the provider carrying no usable text.
 *
 * Distinct from the failures above: nothing is broken and retrying genuinely
 * does tend to work, which is the only thing the student needs to know.
 */
export function aiEmptyResponse(route: string): NextResponse {
  console.error(`[${route}] anthropic returned no text`);
  return NextResponse.json(
    {
      error: "The AI came back empty. Try that once more — it usually works on a second go.",
      code: "ai_empty",
    },
    { status: 502 }
  );
}
