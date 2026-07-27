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
