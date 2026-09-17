/**
 * The cap cookie: who the free demo's one-per-visitor limit is counted on.
 *
 * The limit used to be counted on a hash of the IP, which is the right identity
 * right up until the traffic is paid mobile traffic. A carrier NAT puts
 * thousands of phones behind one address, so the second person to tap an ad
 * that day was told "You've already used the free demo" about a demo they had
 * never seen — the most expensive sentence in the funnel, shown to someone
 * whose click we paid for.
 *
 * So there are two anonymous ids now, and they are deliberately different
 * things. `stydra_anon` is JS-readable, lives in lib/funnel.ts, and stitches a
 * visitor's events together in our own readout. `stydra_try` — this file — is
 * HttpOnly and signed, and is the only one a limit is ever decided on. A page
 * cannot read it, cannot forge one, and cannot clear it from script.
 *
 * **Inert without `ANON_COOKIE_SECRET`.** With the secret unset nothing is
 * minted, nothing is read, no `Set-Cookie` is written, and /api/try counts on
 * the IP exactly as it did before this file existed. That branch is the one
 * production is in today, so it is the one asserted hardest — here and in the
 * query-shape matrix in tests/anon-quota.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ANON_TRY_COOKIE,
  anonCookieEnabled,
  anonCookieValue,
  anonIdentity,
  capIdForLog,
  cookieSecret,
  existingAnonId,
  readAnonId,
  readCookieHeader,
  signAnonId,
} from "../lib/anon-cookie";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const SECRET = "a-test-secret";

/** A request carrying whatever cookie header the case needs. */
function req(cookie?: string): Request {
  return new Request("https://stydra.xyz/api/try", {
    method: "POST",
    headers: cookie === undefined ? {} : { cookie },
  });
}

/** Run something with ANON_COOKIE_SECRET set to a value, or unset. */
function withSecret<T>(value: string | undefined, fn: () => T): T {
  const had = process.env.ANON_COOKIE_SECRET;
  if (value === undefined) delete process.env.ANON_COOKIE_SECRET;
  else process.env.ANON_COOKIE_SECRET = value;
  try {
    return fn();
  } finally {
    if (had === undefined) delete process.env.ANON_COOKIE_SECRET;
    else process.env.ANON_COOKIE_SECRET = had;
  }
}

// ── signing ───────────────────────────────────────────────────────────────
test("a signed id reads back as itself", () => {
  const signed = signAnonId("visitor-a", SECRET);
  assert.equal(readAnonId(signed, SECRET), "visitor-a");
});

test("an id whose signature does not match is not an id", () => {
  const signed = signAnonId("visitor-a", SECRET);
  // The forgery that matters: a page — or anyone who saw one cookie — putting
  // someone else's id in the box to be counted as them, or putting a fresh id
  // in the box every request to have the demo over and over.
  assert.equal(readAnonId("visitor-b" + signed.slice(signed.lastIndexOf(".")), SECRET), null);
  assert.equal(readAnonId("visitor-b.anything", SECRET), null);
  assert.equal(readAnonId(signed, "a-different-secret"), null);
  assert.equal(readAnonId(signed.slice(0, -1), SECRET), null);
  assert.equal(readAnonId("no-dot-at-all", SECRET), null);
  assert.equal(readAnonId("", SECRET), null);
  assert.equal(readAnonId(null, SECRET), null);
  assert.equal(readAnonId(undefined, SECRET), null);
});

test("an id may contain a dot without breaking its own signature", () => {
  // The split is on the LAST dot, so an id that has one of its own still
  // verifies — otherwise the day someone changes the id format, every cookie
  // in the wild silently becomes unreadable and every visitor gets a fresh
  // lifetime allowance.
  const signed = signAnonId("v.1.abc", SECRET);
  assert.equal(readAnonId(signed, SECRET), "v.1.abc");
});

test("a cookie from an old secret reads as absent, not as an error", () => {
  // Rotating the secret costs at most one extra demo per visitor. Treating it
  // as a refusal would cost the whole funnel until every cookie expired, which
  // is four hundred days.
  const stale = signAnonId("visitor-a", "the-old-secret");
  assert.equal(readAnonId(stale, SECRET), null);
});

// ── the header ────────────────────────────────────────────────────────────
test("the cookie is found among its neighbours", () => {
  assert.equal(readCookieHeader(req("a=1; stydra_try=xyz; b=2"), ANON_TRY_COOKIE), "xyz");
  assert.equal(readCookieHeader(req("stydra_try=xyz"), ANON_TRY_COOKIE), "xyz");
  assert.equal(readCookieHeader(req("stydra_anon=xyz"), ANON_TRY_COOKIE), null);
  assert.equal(readCookieHeader(req(), ANON_TRY_COOKIE), null);
  // A name this one is a prefix of must not answer for it.
  assert.equal(readCookieHeader(req("stydra_try_other=xyz"), ANON_TRY_COOKIE), null);
});

test("the cookie says HttpOnly, Lax, and Secure", () => {
  const value = anonCookieValue(signAnonId("visitor-a", SECRET));
  assert.match(value, /^stydra_try=/);
  assert.match(value, /HttpOnly/, "a page that could read this could copy it");
  assert.match(value, /SameSite=Lax/, "an ad click is a top-level navigation");
  assert.match(value, /Secure/);
  assert.match(value, /Max-Age=\d+/);
  assert.match(value, /Path=\//);
  // Plain http is the local-development case, where Secure would mean the
  // cookie is never stored at all and the cap silently reverts to per-request.
  assert.doesNotMatch(anonCookieValue("x", false), /Secure/);
});

// ── the switch ────────────────────────────────────────────────────────────
test("with no secret nothing is minted and nothing is set", () => {
  withSecret(undefined, () => {
    assert.equal(anonCookieEnabled(), false);
    assert.equal(cookieSecret(), undefined);
    assert.deepEqual(anonIdentity(req()), { id: null, setCookie: null });
    // Even from a visitor who already holds one, from before the secret was
    // removed: no secret means no way to trust it, and the honest answer is
    // the IP-only path rather than a value taken on faith.
    assert.deepEqual(
      anonIdentity(req(`stydra_try=${signAnonId("visitor-a", SECRET)}`)),
      { id: null, setCookie: null },
    );
    assert.equal(existingAnonId(req(`stydra_try=${signAnonId("visitor-a", SECRET)}`)), null);
  });
});

test("an empty secret is an unset secret", () => {
  withSecret("", () => assert.equal(anonCookieEnabled(), false));
  withSecret("   ", () => assert.equal(anonCookieEnabled(), false));
});

test("with a secret, a visitor without a cookie gets one", () => {
  withSecret(SECRET, () => {
    const identity = anonIdentity(req());
    assert.ok(identity.id, "there is an id to count on");
    assert.ok(identity.setCookie, "and it is sent back");
    assert.equal(readAnonId(identity.setCookie!.split(";")[0].split("=")[1], SECRET), identity.id);
  });
});

test("a visitor who already has one keeps it, and is not re-stamped", () => {
  withSecret(SECRET, () => {
    const signed = signAnonId("visitor-a", SECRET);
    assert.deepEqual(anonIdentity(req(`stydra_try=${signed}`)), {
      id: "visitor-a",
      setCookie: null,
    });
  });
});

test("a tampered cookie mints a fresh one rather than refusing", () => {
  withSecret(SECRET, () => {
    const identity = anonIdentity(req("stydra_try=visitor-b.forged"));
    assert.notEqual(identity.id, "visitor-b");
    assert.ok(identity.id);
    assert.ok(identity.setCookie, "the visitor leaves with a real one");
  });
});

test("two visitors get two ids", () => {
  withSecret(SECRET, () => {
    assert.notEqual(anonIdentity(req()).id, anonIdentity(req()).id);
  });
});

test("existingAnonId reads but never mints", () => {
  withSecret(SECRET, () => {
    assert.equal(existingAnonId(req()), null);
    assert.equal(existingAnonId(req(`stydra_try=${signAnonId("visitor-a", SECRET)}`)), "visitor-a");
  });
});

// ── what reaches the log ──────────────────────────────────────────────────
test("the log gets a hash of the cap id, never the id", () => {
  const logged = capIdForLog("visitor-a");
  assert.ok(logged);
  assert.doesNotMatch(logged!, /visitor-a/);
  assert.match(logged!, /^cap:[0-9a-f]{32}$/);
  assert.equal(capIdForLog("visitor-a"), logged, "the same visitor is the same row");
  assert.notEqual(capIdForLog("visitor-b"), logged);
  assert.equal(capIdForLog(null), null);
});

// ── the route ─────────────────────────────────────────────────────────────
const ROUTE = withoutComments(src("app/api/try/route.ts"));

test("every response after the claim carries the cookie", () => {
  const after = ROUTE.slice(ROUTE.indexOf("const claim = await claimDemo("));
  assert.ok(after.length > 0, "the claim is still where this scan expects it");
  // A `Set-Cookie` on the refusal but not on the success would mint a fresh id
  // for every successful demo, which is a cap that counts to one forever.
  assert.doesNotMatch(
    after,
    /return (Response\.json|new Response)\(/,
    "a response after the claim that does not go through withCookie() is a " +
      "visitor who leaves without the id their next demo would be counted on",
  );
});

test("the refusal is logged with the cap identity, not the funnel one", () => {
  assert.match(ROUTE, /anon_id: capIdForLog\(/);
  assert.match(ROUTE, /event: "demo_refused"/);
  // The true reason lives in our own table; the sentence the visitor reads is
  // the existing global one, so no new error code and no ten locales.
  assert.match(ROUTE, /demo_ip_velocity/);
  const refuse = ROUTE.slice(ROUTE.indexOf("function refuse("));
  assert.match(
    refuse.slice(0, refuse.indexOf("}\n")),
    /claim\.status === "global_limit" \|\| claim\.status === "ip_velocity" \|\| claim\.status === "ip_daily"/,
    "the hourly and daily ceilings wear the global sentence",
  );
  assert.match(ROUTE, /ip_daily: "demo_ip_daily"/, "the daily ceiling is logged as itself");
});

test("the refusal log cannot fail the refusal", () => {
  const fn = ROUTE.slice(ROUTE.indexOf("async function logRefusal("));
  const body = fn.slice(0, fn.indexOf("\n}\n"));
  assert.match(body, /try \{/, "everything in here is inside a try");
  assert.doesNotMatch(body, /throw/);
  assert.doesNotMatch(body, /return Response/);
});

test("the generate route links the demo by cookie alone", () => {
  const generate = withoutComments(src("app/api/generate/route.ts"));
  // No IP: behind a campus or carrier NAT the oldest unclaimed row on an
  // address is usually a stranger's. See claimAnonPack.
  assert.match(generate, /claimAnonPack\(user\.id, existingAnonId\(request\)\)/);
  assert.doesNotMatch(generate, /hashIp\(|clientIp\(/, "the generate route asks the IP about the demo again");
  assert.doesNotMatch(generate, /anonIdentity\(/, "a signed-in generation never mints a demo cap");
});
