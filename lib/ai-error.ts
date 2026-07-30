import { NextResponse } from "next/server";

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
 * material — app/api/generate, and nowhere else.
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
 * @param deadlineMs Sized per call site from that call's own workload — see
 *   each caller. Deliberately generous: this is a guard against a hang, not a
 *   latency budget, and cutting off a slow-but-working generation would be a
 *   worse bug than the one it fixes.
 * @param opts.until `"response"` (default) holds the deadline over the body
 *   too, by buffering it here — right for the JSON calls, where the body is a
 *   few KB and arrives with the headers. `"headers"` releases it once the
 *   response starts, which is what a streaming caller needs: the long part is
 *   the stream, and the student is already watching it arrive.
 */
export async function anthropicFetch(
  route: string,
  init: RequestInit,
  deadlineMs: number,
  opts: { until?: "response" | "headers" } = {}
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deadlineMs);
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      ...init,
      signal: controller.signal,
    });
    if (opts.until === "headers") return res;

    // Buffered inside the deadline so a body that stops mid-transfer is caught
    // too. The caller gets a Response it can still read normally.
    //
    // Rebuilt rather than passed through, and only the content type comes with
    // it: `content-length` and `content-encoding` describe the wire, and undici
    // has already undone both by the time these bytes are here. No caller reads
    // any other header off an Anthropic response.
    const buf = await res.arrayBuffer();
    return new Response(buf, {
      status: res.status,
      headers: { "content-type": res.headers.get("content-type") ?? "application/json" },
    });
  } catch (err) {
    // `aborted` distinguishes our own deadline from DNS failures, refused
    // connections and TLS errors. Both are a 504 to the caller — neither is an
    // answer — but only one of them is worth raising the deadline over.
    const detail = controller.signal.aborted
      ? `no response within ${deadlineMs}ms`
      : `request failed: ${err instanceof Error ? err.message : String(err)}`;
    console.error(`[${route}] anthropic ${detail}`);
    return new Response(detail, { status: TIMED_OUT });
  } finally {
    clearTimeout(timer);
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
