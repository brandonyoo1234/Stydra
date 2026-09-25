export const dynamic = "force-dynamic";
// Five pages at 8s each plus the gaps between them is 42.4s; a platform
// default shorter than that would turn a slow Resend into a 504 instead of a
// logged "unknown".
export const maxDuration = 60;

/**
 * Is the reminder mail reaching inboxes? One public boolean, for
 * .github/workflows/email-health.yml to curl once a day.
 *
 * `{ ok: true }` — every sender with at least 5 emails in the last week had 20%
 * or fewer bounce, fail or be suppressed (a week with no mail is true too).
 * `{ ok: false }` — one of them had more. `{ ok: null }` — nobody knows: no
 * key, a key Resend won't list mail for, a timeout, a body that isn't the
 * documented one. Always 200, and the body is only ever `ok`; the counts
 * behind it are in the server log under `[health/email]`, and lib/email-health.ts
 * has what they mean.
 *
 * Public because there is nothing in it to guard: no input is read — the query
 * string included — and what goes out is one boolean. What it costs is the
 * reason for the two caches: the CDN keeps an answer for an hour, and this
 * instance keeps its last one for ten minutes, so no amount of traffic becomes
 * more than a few paged reads against the rate limit the cron sends under.
 *
 * `force-dynamic` is already where a GET handler lands by default — "The
 * default caching for `GET` handlers was changed from static to dynamic" in
 * v15 (node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/route.md,
 * and 02-guides/caching-without-cache-components.md for the option). It is
 * declared anyway because that default has flipped once, and this is the one
 * handler where the other side of it is silent: a prerendered health check
 * answers with the day it was deployed, forever, and passes. It also puts the
 * Resend reads under `fetchCache = 'force-no-store'`, which is the point.
 */

import { checkEmailHealth } from "@/lib/email-health";

const MEMO_MS = 10 * 60 * 1000;

/** The last check, as a promise so two requests in the same second share one. */
let memo: { at: number; ok: Promise<boolean | null> } | null = null;

export async function GET() {
  const now = Date.now();
  if (!memo || now - memo.at >= MEMO_MS) {
    memo = { at: now, ok: checkEmailHealth({ key: process.env.RESEND_API_KEY, nowMs: now }) };
  }
  let ok: boolean | null;
  try {
    ok = await memo.ok;
  } catch {
    ok = null;
  }
  return Response.json({ ok }, { headers: { "Cache-Control": "public, s-maxage=3600" } });
}
