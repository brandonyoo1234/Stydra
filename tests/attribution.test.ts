/**
 * First-touch attribution: the one fact that tells a campaign from a coincidence.
 *
 * `funnel_events` measures the path and cannot measure the money — the purchase
 * arrives from a webhook with no browser attached, so there is nothing in it to
 * join back to a click. The account is the join, which is why the campaign is
 * written onto the profile at sign-up. Everything below is one of the ways that
 * write silently produces a null: a parameter dropped in transit, a first touch
 * overwritten by the visit after it, a value that never crossed the browser
 * switch email confirmation puts in the middle of this funnel, or a second
 * write to `profiles` where there was supposed to be one.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ATTRIBUTION_KEY,
  CAMPAIGN_PARAMS,
  MAX_VALUE_CHARS,
  attributionFields,
  attributionFromMetadata,
  attributionPayload,
  mergeAttribution,
  parseAttribution,
  sanitize,
} from "../lib/attribution";
import { eventBody } from "../lib/funnel";
import { urlWithoutLangParam } from "../lib/i18n/config";
import { saveProfileWithOptional } from "../lib/profile";
import { fakeWriteClient } from "./fake-write-client";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const NOW = "2026-08-25T10:00:00.000Z";

// ── what a click carries ──────────────────────────────────────────────────
test("every campaign parameter is picked up", () => {
  const search = "?utm_source=facebook&utm_medium=paid&utm_campaign=aug-demo" +
    "&utm_content=video-a&utm_term=flashcards&fbclid=IwAR123";
  assert.deepEqual(parseAttribution(search, "/", NOW), {
    utm_source: "facebook",
    utm_medium: "paid",
    utm_campaign: "aug-demo",
    utm_content: "video-a",
    utm_term: "flashcards",
    fbclid: "IwAR123",
    landing_path: "/",
    first_seen: NOW,
  });
});

test("an untagged visit records nothing at all", () => {
  // Not an oversight: a first touch stored for an organic reader is the record
  // that refuses the advert click a week later, because a first touch is never
  // overwritten. Storing nothing keeps the slot open for the visit worth
  // attributing.
  assert.equal(parseAttribution("", "/", NOW), null);
  assert.equal(parseAttribution("?ref=hn&utm_wrong=x", "/", NOW), null);
  assert.equal(parseAttribution("?utm_campaign=", "/", NOW), null);
  assert.equal(parseAttribution("?utm_campaign=%20%20", "/", NOW), null);
});

test("one tagged parameter is enough", () => {
  // An organic-looking link with only an fbclid on it is exactly what Meta
  // appends to an advert click, and it is the whole attribution when the utm_*
  // parameters were left off the ad.
  assert.deepEqual(parseAttribution("?fbclid=abc", "/try", NOW), {
    fbclid: "abc",
    landing_path: "/try",
    first_seen: NOW,
  });
});

test("values are trimmed and bounded", () => {
  const long = "x".repeat(MAX_VALUE_CHARS + 50);
  const parsed = parseAttribution(`?utm_campaign=${long}&utm_source=%20facebook%20`, "/", NOW);
  assert.equal(parsed?.utm_campaign?.length, MAX_VALUE_CHARS);
  assert.equal(parsed?.utm_source, "facebook");
});

test("a repeated parameter takes the one the link was built with", () => {
  assert.equal(parseAttribution("?utm_campaign=first&utm_campaign=second", "/", NOW)?.utm_campaign,
    "first");
});

test("a malformed query is no attribution rather than a thrown page", () => {
  assert.equal(parseAttribution("?%", "/", NOW), null);
});

// ── the locale stripper ───────────────────────────────────────────────────
test("the ?lang= stripper leaves the campaign parameters where they were", () => {
  // This app rewrites `?lang=si` out of the URL after applying it, and every
  // advert aimed at a Sinhala-speaking audience carries that parameter next to
  // its campaign tags. A stripper that took the whole query with it would break
  // attribution for exactly the traffic this funnel was built for, and nothing
  // would say so — the ads would run, the sign-ups would arrive, and every
  // campaign column would be null.
  const stripped = urlWithoutLangParam(
    "https://stydra.xyz/try?lang=si&utm_source=facebook&utm_campaign=aug-demo&fbclid=abc",
  );
  assert.ok(stripped, "the stripper still recognises the parameter");
  assert.doesNotMatch(stripped!, /lang=/);

  const search = stripped!.slice(stripped!.indexOf("?"));
  assert.deepEqual(parseAttribution(search, "/try", NOW), {
    utm_source: "facebook",
    utm_campaign: "aug-demo",
    fbclid: "abc",
    landing_path: "/try",
    first_seen: NOW,
  });
});

// ── what is trusted back in ───────────────────────────────────────────────
test("nothing shaped wrong survives sanitize", () => {
  assert.equal(sanitize(null), null);
  assert.equal(sanitize("utm_campaign=x"), null);
  assert.equal(sanitize({}), null);
  assert.equal(sanitize({ utm_campaign: 42 }), null);
  assert.equal(sanitize({ nonsense: "x" }), null);
  assert.deepEqual(sanitize({ utm_campaign: "x", nonsense: "y" }), { utm_campaign: "x" });
  assert.equal(sanitize({ utm_campaign: "y".repeat(999) })?.utm_campaign?.length, MAX_VALUE_CHARS);
});

// ── across the browser switch ─────────────────────────────────────────────
test("the metadata shape and the column names are the same names", () => {
  // One spelling for both, because the value written into user metadata at
  // sign-up is the value written into the column at onboarding. Two spellings
  // is how one of them ends up never being written.
  const fields = attributionFields({ utm_campaign: "aug-demo", fbclid: "abc", landing_path: "/try" });
  assert.deepEqual(fields, {
    signup_utm_campaign: "aug-demo",
    signup_fbclid: "abc",
    signup_landing_path: "/try",
  });
  const migration = src("db/profile-attribution.sql");
  for (const column of Object.keys(fields)) {
    assert.match(migration, new RegExp(`add column if not exists ${column} `),
      `${column} is written by the app and not added by db/profile-attribution.sql`);
  }
});

test("every campaign parameter has a column to land in", () => {
  const migration = src("db/profile-attribution.sql");
  for (const param of [...CAMPAIGN_PARAMS, "landing_path", "first_seen"]) {
    assert.match(migration, new RegExp(`add column if not exists signup_${param} `));
  }
});

test("an untagged sign-up sends no metadata at all", () => {
  assert.deepEqual(attributionFields(null), {});
});

test("attribution survives the round trip through user metadata", () => {
  const original = { utm_campaign: "aug-demo", fbclid: "abc", first_seen: NOW };
  const metadata = { ...attributionFields(original), full_name: "not ours" };
  assert.deepEqual(attributionFromMetadata(metadata), original);
});

test("metadata that carries nothing of ours is nothing", () => {
  assert.equal(attributionFromMetadata({ full_name: "x" }), null);
  assert.equal(attributionFromMetadata(undefined), null);
  assert.equal(attributionFromMetadata("signup_utm_campaign=x"), null);
});

test("the browser's own record wins, and the metadata is the fallback", () => {
  const local = { utm_campaign: "local" };
  const remote = { utm_campaign: "metadata" };
  assert.deepEqual(mergeAttribution(local, remote), local);
  assert.deepEqual(mergeAttribution(null, remote), remote);
  assert.equal(mergeAttribution(null, null), null);
});

// ── into the funnel log ───────────────────────────────────────────────────
test("attribution reaches the event body under the column names the table has", () => {
  const body = eventBody({
    event: "page_view",
    ...attributionPayload({
      utm_source: "facebook",
      utm_campaign: "aug-demo",
      fbclid: "abc",
    }),
  });
  assert.equal(body.utm_source, "facebook");
  assert.equal(body.utm_campaign, "aug-demo");
  assert.equal(body.fbclid, "abc");
});

test("no attribution adds no keys", () => {
  assert.deepEqual(eventBody({ event: "page_view", ...attributionPayload(null) }), {
    event: "page_view",
  });
});

// ── the one write ─────────────────────────────────────────────────────────
test("the username and the campaign land in a single update", () => {
  const { client, calls } = fakeWriteClient([{ data: [{ user_id: "user-1" }] }]);
  return saveProfileWithOptional(client, "user-1", { username: "ada" },
    { signup_utm_campaign: "aug-demo" }).then(({ error, degraded }) => {
    assert.equal(error, null);
    assert.equal(degraded, false);
    assert.deepEqual(calls.map((c) => c.op), ["update"], "one write, or it races itself");
    assert.deepEqual(calls[0].payload, { username: "ada", signup_utm_campaign: "aug-demo" });
  });
});

test("a database without the columns still saves the username", async () => {
  for (const code of ["42703", "PGRST204"]) {
    const { client, calls } = fakeWriteClient([
      { error: { code, message: "column profiles.signup_utm_campaign does not exist" } },
      { data: [{ user_id: "user-1" }] },
    ]);
    const { error, degraded } = await saveProfileWithOptional(client, "user-1",
      { username: "ada" }, { signup_utm_campaign: "aug-demo" });

    assert.equal(error, null, `${code} is a migration that hasn't run, not a failed sign-up`);
    assert.equal(degraded, true, "and the caller is told, so it can name the file to run");
    assert.deepEqual(calls[1].payload, { username: "ada" }, "the retry drops only the optional half");
  }
});

test("any other failure is the caller's, exactly as before", async () => {
  const { client, calls } = fakeWriteClient([
    { error: { code: "23505", message: "duplicate key value violates unique constraint" } },
  ]);
  const { error, degraded } = await saveProfileWithOptional(client, "user-1",
    { username: "ada" }, { signup_utm_campaign: "aug-demo" });

  assert.equal(error?.code, "23505", "a taken username must still read as a taken username");
  assert.equal(degraded, false);
  assert.deepEqual(calls.map((c) => c.op), ["update"],
    "only a missing column is retried — anything else would be a second write " +
    "aimed at profiles on a path that already failed once");
});

test("nothing optional means nothing changes about the write", () => {
  const { client, calls } = fakeWriteClient([{ data: [{ user_id: "user-1" }] }]);
  return saveProfileWithOptional(client, "user-1", { username: "ada" }, {}).then(({ degraded }) => {
    assert.equal(degraded, false);
    assert.deepEqual(calls[0].payload, { username: "ada" });
  });
});

// ── the wiring ────────────────────────────────────────────────────────────
test("sign-up carries the first touch into user metadata", () => {
  const auth = withoutComments(src("app/auth/page.tsx"));
  assert.match(auth, /data: attributionFields\(firstTouch\(\)\)/,
    "without this the email-confirm hop loses the campaign on every device switch");
});

test("onboarding writes profiles once and never twice", () => {
  const onboarding = withoutComments(src("app/onboarding/page.tsx"));
  assert.match(onboarding, /saveProfileWithOptional\(/);
  assert.doesNotMatch(onboarding, /\bsaveProfile\(/,
    "a second write to profiles is how the duplicate rows that void subscriptions got there");
  assert.match(onboarding, /attributionFields\(attribution\)/);
  assert.match(onboarding, /\.\.\.attributionPayload\(attribution\)/,
    "CompleteRegistration carries the click id, or Meta cannot match the registration");
});

test("a caller's own value still beats the captured one", () => {
  const funnel = withoutComments(src("lib/funnel.ts"));
  const at = funnel.indexOf("...attribution,");
  assert.ok(at > 0, "trackFunnel stopped filling the campaign in");
  assert.ok(funnel.indexOf("...extra,", at) > at,
    "the spread order decides who wins, and the caller has to");
});

test("the landing path is redacted before it is stored", () => {
  const attribution = withoutComments(src("lib/attribution.ts"));
  assert.match(attribution, /redactedPath\(window\.location\.pathname\)/,
    "a pack id in a marketing report is the leak next.config.ts sets a policy against");
});

test("the storage key is classified as the browser's", () => {
  assert.match(src("tests/user-scope.test.ts"), new RegExp(`"${ATTRIBUTION_KEY}": "DEVICE"`));
});
