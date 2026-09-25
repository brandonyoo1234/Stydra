/**
 * Can production reach the model right now? `{ ok: true }` with a 200, or
 * `{ ok: false }` with a 503, and nothing else.
 *
 * .github/workflows/ai-health.yml calls this every two hours and fails, which
 * sends the owner an email, when it hears a 503 twice. lib/ai-health.ts has
 * the probe and the decision, and says why the body is a single boolean.
 *
 * There is no account behind this, so three things keep it cheap:
 *  - A probe is shared for 60 seconds by every request that reaches this
 *    instance, including requests that arrive while it is still running.
 *  - The answer carries `s-maxage`, so Vercel's CDN answers repeat requests
 *    without calling this function at all.
 *  - Nothing is read from the request. The query string cannot bust either
 *    cache, and there is no input to validate.
 */
import { NextResponse } from "next/server";
import { healthVerdict, probeAi, type HealthVerdict } from "@/lib/ai-health";

/**
 * Answered at request time, on every request.
 *
 * Next 16 already treats a GET handler as dynamic unless it opts in to static
 * generation, so this changes nothing today. It is written down for two
 * reasons. A handler that reads no request looks static, and a prerendered
 * health check would report the build's answer for ever. And this is the
 * documented switch for it: node_modules/next/dist/docs/01-app/02-guides/
 * caching-without-cache-components.md, under "dynamic". The route segment
 * config reference says this option is removed when `cacheComponents` is
 * turned on, so turning that on means coming back to this line.
 */
export const dynamic = "force-dynamic";

/** How long one probe answers for, on this instance. */
const MEMO_MS = 60_000;

/** The probe in flight or last finished, and when it started. */
let memo: { at: number; verdict: Promise<HealthVerdict> } | null = null;

function respond(v: HealthVerdict): NextResponse {
  return NextResponse.json(v.body, {
    status: v.status,
    headers: { "Cache-Control": v.cacheControl },
  });
}

export async function GET() {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    // The same line aiNotConfigured() writes. Not that helper itself, because
    // it answers with a `code` for a student's screen, and this has no screen.
    console.error("[health] ANTHROPIC_API_KEY is not set");
    return respond(healthVerdict([]));
  }

  const now = Date.now();
  if (!memo || now - memo.at >= MEMO_MS) {
    memo = { at: now, verdict: probeAi(key).then(healthVerdict) };
  }
  return respond(await memo.verdict);
}
