/**
 * Every API handler names the credential it runs on.
 *
 * Nineteen of this app's thirty routes are `requireAuth` and nothing else: a
 * verified Supabase JWT, or a 401. The other eleven are reachable without one
 * on purpose — a cron secret, a webhook signature, a signed unsubscribe link,
 * two opaque URL tokens, the free demo's two routes, the funnel log, the quiz
 * result card and the two health checks — and each of those is a different,
 * hand-rolled credential, or in the log's, the card's and the health checks'
 * case an argument for why it needs none.
 *
 * That asymmetry is the risk. The authenticated routes look identical to each
 * other, so a new one written by copying a neighbour inherits the check for
 * free; a new one written from a blank file inherits nothing, and there is no
 * error, no failing type, and no visible difference at all. It answers 200. The
 * ones that would hurt most are the ones easiest to write from scratch — the
 * next `extract-*` route spends Anthropic tokens on whatever arrives, and the
 * next `/api/pack/*` route reads whatever id it is handed.
 *
 * So the rule is per-handler rather than per-file: `app/api/**\/route.ts` may
 * export `GET`, `POST`, `PUT`, `PATCH` or `DELETE`, and each of those bodies
 * has to call `requireAuth` and return its `errorResponse` — unless the file is
 * listed below with the credential it uses instead, and the file still contains
 * that credential.
 *
 * Naming the alternative in a table rather than skipping the file is the whole
 * point. `app/api/pack/[id]/members/route.ts` exports two verbs and both need
 * checking; a per-file allow-list would excuse a third one added later, and an
 * entry that merely says "public" would still pass after somebody deleted the
 * signature check it was describing.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { apiRoutes, blockEnd, closeParen, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/**
 * Routes a stranger can reach, and what stands in for the JWT.
 *
 * `proof` is the thing that makes this a check rather than a list: an entry
 * survives only as long as the credential it describes is still in the file.
 */
const PUBLIC: Record<string, { credential: string; proof: RegExp }> = {
  "app/api/cron/reminders/route.ts": {
    // Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. Unset, the route
    // runs nothing, so a misconfigured deploy is dormant rather than open —
    // and says so with the same 401 a wrong guess gets (see below).
    credential: "the CRON_SECRET bearer",
    proof: /process\.env\.CRON_SECRET/,
  },
  "app/api/webhooks/lemonsqueezy/route.ts": {
    // Lemon Squeezy signs the raw body; the comparison is constant-time
    // because a length-varying one leaks the digest a byte at a time.
    credential: "the HMAC signature on the raw body",
    proof: /createHmac\([^)]*\)[\s\S]{0,400}timingSafeEqual\(/,
  },
  "app/api/reminders/unsubscribe/route.ts": {
    // The one-click unsubscribe link in a reminder email. The token is signed,
    // so it proves which account without a session — the recipient is reading
    // mail, not signed in, and RFC 8058 clients POST without a browser at all.
    credential: "the signed unsubscribe token",
    proof: /verifyUnsubToken\(/,
  },
  "app/api/invite/[token]/route.ts": {
    // The invite token IS the credential, and it is deliberately handled only
    // here — the anon key ships in the client bundle, so a browser-side read of
    // the table would hand over every token in the project.
    credential: "the opaque invite token",
    proof: /loadInvite\(/,
  },
  "app/api/share/[share_id]/route.ts": {
    // A shared pack is a link somebody chose to publish. Anyone holding it gets
    // the cards; a verified reader also gets the guide and concepts to copy.
    credential: "the opaque share id",
    proof: /readSharedPack\(/,
  },
  "app/api/events/route.ts": {
    // The funnel log, and the one entry here that names no credential, because
    // it has none and should not: the first event it records happens before
    // the visitor has an account and often before they want one, so a check
    // would only mean logging nothing about the part of the funnel we are
    // trying to measure. What replaces the credential is that the route is
    // write-only into a service-role-only table and answers 204 to everything,
    // so a stranger's reward for forging events is wrong numbers in our own
    // readout. The two conversions an ad account learns from are the exception
    // and are verified inside (`signedInAccount`), still answering 204, which is
    // why the handler has no `if (errorResponse) return` for the scan above to
    // find. The proof is that it is still write-only: the moment this file
    // learns to `select`, this entry stops being true and this test says so.
    credential: "no credential — an insert-only sink for a table nobody reads back",
    proof: /^(?![\s\S]*\.select\()[\s\S]*\.from\(\"funnel_events\"\)\.insert\(/,
  },
  "app/api/try/route.ts": {
    // The free demo: one of the two routes in the app that spend Anthropic
    // tokens with no account behind it, which is why it is metered per browser
    // before the model is ever called.
    credential: "the per-visitor demo quota",
    proof: /anon-quota|reserveAnonAttempt|checkAnonQuota/,
  },
  "app/api/try/photo/route.ts": {
    // The other one, added 2026-09-07: the demo reads a photograph of a page
    // before there is an account to charge it to. Metered on the same table
    // and the same two spend ceilings — see `claimDemoRead`, which is
    // deliberately not `claimDemo`: reading the photo must not spend the pack
    // the photo is for.
    credential: "the per-visitor demo quota",
    proof: /claimDemoRead\(/,
  },
  "app/api/og/result/route.tsx": {
    // The quiz result card, fetched by the results screen with no header and
    // posted to a Story by the student. It needs no credential because it has
    // nothing to guard: two integers in, clamped, and a picture out — no read,
    // no write, no model, no secret. The proof is that it stays that way: the
    // moment this file reaches a database, the network, a provider or the
    // environment, it is a different route and this entry stops being true.
    credential: "no credential — draws two clamped integers, and reads and writes nothing",
    proof: /^(?![\s\S]*(supabase|\bfetch\s*\(|anthropic|process\.env))[\s\S]*resultCardScore\(/,
  },
  "app/api/calendar/route.ts": {
    // The next review as a calendar file (added 2026-10-01), opened by a link
    // on the session summary in Safari on an iPhone. It needs no credential
    // because there is nothing of anybody's in it: five query parameters in —
    // a day, an hour, the NAME of one of our own titles, a path on this site
    // and a language — and a text/calendar file out. No free text, so the link
    // cannot be made to print a stranger's sentence; no read, no write, no
    // model, no secret. The proof is that it stays that way.
    // tests/calendar-ics.test.ts holds what the five parameters may be.
    credential: "no credential — prints one of our own titles for a checked day, hour, path and language, and reads and writes nothing",
    proof: /^(?![\s\S]*(supabase|\bfetch\s*\(|anthropic|process\.env|cookies|request\.headers))[\s\S]*calendarFile\(new URL\(request\.url\)\.searchParams\)/,
  },
  "app/api/health/ai/route.ts": {
    // The AI health check (added 2026-09-25), called every two hours by a
    // GitHub Actions schedule that has no account to sign in with. It needs no
    // credential because a caller can't choose anything: the input is fixed,
    // and the answer is one boolean. The cost is bounded too. One probe is two
    // one-token calls, shared for 60 seconds and cached by the CDN. The proof
    // is that it stays that way. The handler takes no arguments, the file never
    // names the request, and the 60-second memo is still there.
    credential: "no credential — a fixed one-token probe that reads nothing from the request, shared for 60 s",
    proof: /^(?![\s\S]*\b(req|request|cookies|searchParams)\b)[\s\S]*export async function GET\(\)[\s\S]*MEMO_MS/,
  },
  "app/api/health/email/route.ts": {
    // Whether reminder mail is bouncing, curled once a day by
    // .github/workflows/email-health.yml. Nothing to guard: the handler takes no
    // request, so nothing a caller sends reaches it, and one boolean comes out —
    // the counts behind it go to the server log, never the body. What a stranger
    // can spend is a paged read of Resend's list, and the route memoises that for
    // ten minutes behind an hour of CDN cache. The proof is that it stays that
    // way: the moment the handler takes the request or reaches the database, this
    // entry stops being true.
    credential: "no credential — reads no request and answers one boolean",
    proof: /^(?![\s\S]*(supabase|\breq(uest)?\b|searchParams|cookies\s*\())[\s\S]*export async function GET\(\)[\s\S]*checkEmailHealth\(/,
  },
};

const VERBS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

type Handler = { rel: string; verb: string; body: string };

/**
 * The body of every exported HTTP handler.
 *
 * Brace-matched rather than read to the next `export`, because these bodies
 * contain both — object literals full of braces and, in the streaming routes,
 * nested functions that return their own responses.
 */
function handlers(): Handler[] {
  const out: Handler[] = [];
  for (const [rel, raw] of apiRoutes()) {
    const s = withoutComments(raw);
    for (const verb of VERBS) {
      const re = new RegExp(`export\\s+async\\s+function\\s+${verb}\\s*\\(`, "g");
      for (const m of s.matchAll(re)) {
        const open = m.index! + m[0].length - 1;
        const brace = s.indexOf("{", closeParen(s, open));
        assert.ok(brace > 0, `${rel}: could not find the body of ${verb}`);
        out.push({ rel, verb, body: s.slice(brace, blockEnd(s, brace) + 1) });
      }
    }
  }
  return out;
}

const all = handlers();

test("the scan is reading the routes it thinks it is", () => {
  // Every guard that walks source can pass by finding nothing. Two things say
  // this one is still working: it found handlers in every route file, and it
  // found the ones we know are there.
  const files = apiRoutes().map(([rel]) => rel);
  assert.ok(files.length >= 24, `only ${files.length} route files found`);
  const seen = new Set(all.map((h) => h.rel));
  assert.deepEqual(
    files.filter((f) => !seen.has(f)),
    [],
    "route files with no handler the scan could find",
  );
  assert.ok(
    all.some((h) => h.rel === "app/api/pack/[id]/members/route.ts" && h.verb === "DELETE"),
    "the two-verb route is still being read verb by verb",
  );
});

test("every handler either verifies a JWT or is listed as public", () => {
  const open = all
    .filter((h) => !PUBLIC[h.rel] && !/\brequireAuth\s*\(/.test(h.body))
    .map((h) => `${h.verb} ${h.rel}`);
  assert.deepEqual(
    open,
    [],
    "no requireAuth and no entry in PUBLIC — add the check, or the credential it uses instead",
  );
});

test("a route that checks the token also stops when the token is bad", () => {
  // `requireAuth` reports failure in its return value; it does not throw. A
  // handler that destructures `errorResponse` and carries on has a call to
  // requireAuth, a passing grep, and no authentication whatsoever.
  const ignored = all
    .filter((h) => /\brequireAuth\s*\(/.test(h.body))
    .filter((h) => !/if\s*\(\s*errorResponse\s*\)\s*return\s+errorResponse\s*;/.test(h.body))
    .map((h) => `${h.verb} ${h.rel}`);
  assert.deepEqual(ignored, []);
});

test("the user id comes from the verified token, not from the request", () => {
  // The id `requireAuth` returns is the only one that has been proved. A body
  // field named user_id is whatever the sender typed.
  const claimed = all
    .filter((h) => /\brequireAuth\s*\(/.test(h.body))
    .filter((h) => /\b(body|json|payload|data)\s*(\.|\[")\s*user_?[iI]d/.test(h.body))
    .map((h) => `${h.verb} ${h.rel}`);
  assert.deepEqual(claimed, []);
});

test("a dormant cron is indistinguishable from a wrongly-guessed one", () => {
  // The failure this replaces: `if (!secret) return 503 "CRON_SECRET not set"`.
  // It is a correct guard and a disclosure at once — it tells an unauthenticated
  // caller that the endpoint exists and that nothing is currently guarding it,
  // at the one moment that is worth knowing. Unset and wrong now share a branch,
  // so the answer carries no information either way.
  const body = all.find(
    (h) => h.rel === "app/api/cron/reminders/route.ts" && h.verb === "GET",
  )?.body;
  assert.ok(body, "the reminder cron's GET handler was not found");
  assert.match(
    body,
    /if\s*\(\s*!secret\s*\|\|\s*!sameSecret\(/,
    "the missing-secret case must share the constant-time check's 401",
  );
  assert.doesNotMatch(
    body,
    /\b503\b/,
    "a 503 from this handler is an unauthenticated caller learning about the guard",
  );
});

test("each public route still carries the credential it was excused for", () => {
  // An entry here is a claim about the file. If the signature check, the cron
  // secret or the quota is refactored away, this is what notices — the route
  // stays reachable either way.
  for (const [rel, { credential, proof }] of Object.entries(PUBLIC)) {
    const s = withoutComments(src(rel));
    assert.match(s, proof, `${rel} is excused from requireAuth for ${credential}, which is gone`);
  }
});

test("the public list has no entries for routes that no longer exist", () => {
  // A stale entry is a hole waiting for someone to recreate the path.
  const files = new Set(apiRoutes().map(([rel]) => rel));
  assert.deepEqual(
    Object.keys(PUBLIC).filter((rel) => !files.has(rel)),
    [],
  );
});

test("only the demo spends model tokens without an account", () => {
  // The expensive half of the rule. Anything calling an AI provider on an
  // unauthenticated request is somebody else's bill, and /try is the one place
  // that was designed for it — metered per browser, capped, and small.
  //
  // The provider's name is not enough on its own and never was: a route that
  // calls `transcribeImage` spends exactly as much and mentions nobody. That
  // is the blind spot tests/metering-order.test.ts was written about, and it
  // is why the vision helpers are named here too — without them /try/photo
  // would have been an unauthenticated vision endpoint that this test read as
  // a clean bill of health.
  const spending = all
    .filter((h) => /anthropic|openai|api\.deepgram|generateContent|transcribe(Image|ScannedPdf)/i.test(h.body))
    .filter((h) => PUBLIC[h.rel])
    .map((h) => h.rel);
  assert.deepEqual([...new Set(spending)].sort(), [
    // Not the demo, and allowed anyway. It reads the Anthropic key to make two
    // one-token calls with a fixed input, and that probe is shared for 60
    // seconds and cached by the CDN. A stranger can't make it spend more than
    // about one probe a minute on each instance, at under a thousandth of a
    // cent a probe.
    "app/api/health/ai/route.ts",
    "app/api/try/photo/route.ts",
    "app/api/try/route.ts",
  ]);
});
