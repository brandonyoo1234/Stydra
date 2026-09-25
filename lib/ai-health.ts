/**
 * Whether production can still reach the model, asked as cheaply as it can be.
 *
 * On 2026-09-24 the Anthropic balance ran out and every AI route in the app
 * failed for about five hours. Nothing told anyone. Each route answered
 * `ai_unavailable`, which is the right thing to tell a student and useless to
 * an owner who isn't looking. /api/health/ai asks the question those five hours
 * needed, and .github/workflows/ai-health.yml asks it every two hours and
 * emails the owner when the answer is no.
 *
 * The probe is two one-token calls, one per model the app uses. A balance that
 * has run out fails both, but a retired model id fails only the call that names
 * it, and the pack generator on its own is the product. At 8 tokens in and 1
 * out per call, a probe costs well under a thousandth of a cent.
 *
 * The answer is a boolean and nothing else. The route is public, and what the
 * provider says about our account (the balance, the key, the organisation) is
 * exactly what tests/ai-error.test.ts keeps away from students. So the reason
 * goes to the log and the response only says whether it worked.
 */
import { anthropicFetch, AI_GENERATE_MODEL, AI_MODEL } from "./ai-error";

/** What one model's probe came back with. */
export type ProbeResult = { model: string; ok: boolean };

/** What the route answers: a status, a body with one boolean, and how long a CDN may keep it. */
export type HealthVerdict = {
  status: 200 | 503;
  body: { ok: boolean };
  cacheControl: string;
};

/**
 * The decision, kept apart from the calls so it can be tested without them.
 *
 * Healthy only when every model answered, and never when none was asked. A
 * missing key reaches this with an empty list, and "nothing failed" is not the
 * same as "it works".
 *
 * A healthy answer is cached for five minutes and a failure for one minute. The
 * workflow waits 90 seconds before its retry, which is longer than the failure
 * is cached, so the retry reaches a fresh probe and not a copy of the first
 * failure.
 */
export function healthVerdict(results: readonly ProbeResult[]): HealthVerdict {
  const ok = results.length > 0 && results.every((r) => r.ok);
  return ok
    ? { status: 200, body: { ok: true }, cacheControl: "public, s-maxage=300" }
    : { status: 503, body: { ok: false }, cacheControl: "public, s-maxage=60" };
}

/**
 * How long each call gets. A one-token reply comes back in about a second
 * (883 ms measured on 2026-09-25), so fifteen is generous. It is still short
 * enough that the workflow's 60-second curl hears a 503 from us before it
 * gives up and reads a timeout.
 */
export const PROBE_DEADLINE_MS = 15_000;

/** One word in, so the call costs as little as a call can. */
const PING = [{ role: "user", content: "hi" }];

const HEADERS = (key: string) => ({
  "Content-Type": "application/json",
  "x-api-key": key,
  "anthropic-version": "2023-06-01",
});

/**
 * Log why a probe failed and turn its response into a result.
 *
 * The model, the status and the first 300 characters of the body. The body is
 * the part that says why ("Your credit balance is too low..."), and on
 * 2026-09-24 it was the part nobody had.
 */
async function readProbe(model: string, res: Response): Promise<ProbeResult> {
  if (res.ok) return { model, ok: true };
  const detail = await res.text().catch(() => "<unreadable body>");
  console.error(`[health] anthropic ${model} ${res.status}:`, detail.slice(0, 300));
  return { model, ok: false };
}

/**
 * Ask both models at once.
 *
 * Neither call is given the caller's signal. The route shares one probe
 * between every request that arrives within a minute, so a probe that stopped
 * when its first caller left would put a false "down" in front of all the
 * others. It is one token, and nobody is billed for staying.
 *
 * Never rejects. `anthropicFetch` turns a timeout or a dropped connection into
 * a 504 response, and anything else that throws counts as a failure. A
 * rejected probe would otherwise be kept for a minute and answer every request
 * in that minute with a 500.
 */
export async function probeAi(key: string): Promise<ProbeResult[]> {
  const strong = anthropicFetch("health", {
    method: "POST",
    headers: HEADERS(key),
    body: JSON.stringify({ model: AI_GENERATE_MODEL, max_tokens: 1, messages: PING }),
  }, PROBE_DEADLINE_MS).then((res) => readProbe(AI_GENERATE_MODEL, res));

  const light = anthropicFetch("health", {
    method: "POST",
    headers: HEADERS(key),
    body: JSON.stringify({ model: AI_MODEL, max_tokens: 1, messages: PING }),
  }, PROBE_DEADLINE_MS).then((res) => readProbe(AI_MODEL, res));

  const settled = await Promise.allSettled([strong, light]);
  return settled.map((s, i) => {
    if (s.status === "fulfilled") return s.value;
    const model = i === 0 ? AI_GENERATE_MODEL : AI_MODEL;
    console.error(`[health] probe of ${model} threw:`, s.reason instanceof Error ? s.reason.message : String(s.reason));
    return { model, ok: false };
  });
}
