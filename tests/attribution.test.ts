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
  APP_LAUNCH_SOURCE,
  ATTRIBUTION_KEY,
  CAMPAIGN_PARAMS,
  MAX_VALUE_CHARS,
  attributionFields,
  attributionFromMetadata,
  attributionPayload,
  clickTimeMs,
  firstTouch,
  mergeAttribution,
  parseAttribution,
  redactedPath,
  STORED_ID_BEARING,
  sanitize,
} from "../lib/attribution";
import { synthesizeFbc, userData } from "../lib/capi";
import { eventBody, ID_BEARING, redactPath } from "../lib/funnel";
import { pixelMaySee } from "../lib/pixel-boot";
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

// ── the click's own time, which is what Meta matches on ────────────────────

/**
 * `_fbc` is `fb.1.<ms>.<fbclid>` and Meta reads the middle field as *when the
 * click happened*. Every rebuild of that value used to stamp it with the clock
 * of whatever was doing the rebuilding — the beacon, minutes later; the
 * purchase webhook, days later — and a click time that disagrees with Meta's
 * own record costs match quality on every conversion attributed through it.
 * The one place that knows the real answer is the first touch, which is written
 * once on the landing that carried the fbclid.
 */
test("the first touch answers when the advert was clicked", () => {
  const iso = "2026-08-01T10:00:00.000Z";
  assert.equal(clickTimeMs({ fbclid: "abc", first_seen: iso }), Date.parse(iso));
});

test("a record with no usable timestamp answers nothing rather than guessing", () => {
  // Each of these is a real store: one written before `first_seen` existed, one
  // whose value did not survive whatever wrote it, and no record at all. A
  // guess here would replace a wrong number with a different wrong number —
  // `synthesizeFbc`'s callers already fall back to now on `null`.
  assert.equal(clickTimeMs({ fbclid: "abc" }), null);
  assert.equal(clickTimeMs({ fbclid: "abc", first_seen: "whenever" }), null);
  assert.equal(clickTimeMs(null), null);
});

test("the click time travels with the click id, not derived at the far end", () => {
  // The far end is a server, and the only time a server knows is when the
  // beacon reached it — which is the number this whole section exists to stop
  // being sent. So it leaves the browser beside the fbclid.
  const iso = "2026-08-01T10:00:00.000Z";
  const payload = attributionPayload({ fbclid: "abc", first_seen: iso });
  assert.equal(payload.fbclid, "abc");
  assert.equal(payload.fbclidSeenAt, Date.parse(iso));
});

test("an fbclid with no first touch carries no time at all", () => {
  // `undefined`, not null: it has to drop out of the body the way every other
  // absent field does, rather than arrive as a null the route has to read past.
  const payload = attributionPayload({ fbclid: "abc" });
  assert.equal(payload.fbclidSeenAt, undefined);
  assert.equal("fbclidSeenAt" in eventBody({ event: "page_view", ...payload }), false);
});

test("the rebuilt fbc is stamped with the click, and only falls back to now", () => {
  // The consumer, in lib/capi.ts: `userData` prefers the stored click time over
  // the `nowMs` it is handed, which is what makes threading the time through
  // worth anything. Without the preference the field is carried and ignored.
  assert.equal(synthesizeFbc("IwAR1", 1_700_000_000_000), "fb.1.1700000000000.IwAR1");
  assert.equal(userData({ fbclid: "IwAR1", fbclidSeenAt: 500 }, 9_000).fbc, "fb.1.500.IwAR1");
  assert.equal(userData({ fbclid: "IwAR1" }, 9_000).fbc, "fb.1.9000.IwAR1");
  // A real cookie beats both: it is Meta's own value, not our reconstruction.
  assert.equal(userData({ fbc: "fb.1.1.real", fbclid: "IwAR1", fbclidSeenAt: 500 }, 9_000).fbc, "fb.1.1.real");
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
  // The metadata object gained a second passenger — the language — so the
  // campaign is now spread into it rather than being the whole of it. Same
  // assertion, one bracket earlier.
  assert.match(auth, /data: \{ \.\.\.attributionFields\(firstTouch\(\)\)/,
    "without this the email-confirm hop loses the campaign on every device switch");
});

test("the language the advert asked for reaches the profile row", () => {
  // profiles.language is the column app/api/cron/reminders/route.ts writes
  // retention mail in, and nothing in this funnel was filling it: `setLocale`
  // in app/language-provider.tsx is the app's only other writer, and a visitor
  // who arrives on `?lang=si` already reading their own language never opens
  // the picker. So an account made from a Sinhala advert was written down as
  // English and every email after it went out in English.
  const auth = withoutComments(src("app/auth/page.tsx"));
  assert.match(auth, /language: locale/,
    "sign-up metadata carries it, which is what survives a browser hop");
  const onboarding = withoutComments(src("app/onboarding/page.tsx"));
  assert.match(onboarding, /\{ username: name, language: signupLanguage\(/,
    "and onboarding writes it in the SAME call as the username, never a second one");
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

/** A route prefix written the ways a person, a keyboard or a link tool might write it. */
function casings(prefix: string): string[] {
  const word = prefix.slice(1, -1);
  const title = word[0].toUpperCase() + word.slice(1);
  const mixed = [...word].map((c, i) => (i % 2 ? c.toUpperCase() : c)).join("");
  return [word, word.toUpperCase(), title, mixed].map((w) => `/${w}/`);
}

/**
 * Every way of writing `<prefix><id>` that names the same route, or carries the
 * same id past a router that would 404 it. Measured against `next start`:
 * the dot-segment and doubled-slash forms are served as the pack (200, or a
 * 308 to it); the escaped-slash forms are 404s with the id in them — except an
 * escaped separator AFTER the id, which the router leaves inside the id:
 * `/pack/<id>%2F..%2F..%2Ftry`, `/pack/..%2F<id>` and `/pack/<id>%5C..%5Ctry`
 * are each served as the pack (200), with that string as the pathname.
 */
function spellings(prefix: string, id: string): string[] {
  const out: string[] = [];
  for (const cased of casings(prefix)) {
    const word = cased.slice(1, -1);
    const first = `%${word.charCodeAt(0).toString(16).toUpperCase()}${word.slice(1)}`;
    out.push(
      `/${word}/${id}`, `/${word}/`, `/${word}/${id}/study`,
      `/${word}%2F${id}`, `/${word}%2f${id}`, `/%2F${word}%2F${id}`, `/%2f${word}%2f${id}`, `%2F${word}%2F${id}`,
      `//${word}/${id}`, `///${word}//${id}`, `/\\${word}/${id}`, `/%5C${word}/${id}`,
      `/x/../${word}/${id}`, `/./${word}/${id}`, `/%2e/${word}/${id}`, `/upload/%2E%2E/${word}/${id}`,
      `/${first}/${id}`,
      // A cut-off escape after the id: read, not thrown on.
      `/${word}%2F${id}%E0%A4%A`, `/${word}/${id}%`,
      // A traversal after the id. Resolved to the end, each of these is some
      // other page, and the id is still in the string. On `next start` the
      // first three and the fifth are the pack itself (200), `//…/..%2F<id>`
      // and `/\…%2F..%2F..` reach it by a 308, the literal-dot forms are
      // served as /try or / with the id still in the address, and the rest
      // are 404s holding the id.
      `/${word}/${id}%2F..%2F..%2Ftry`, `/${word}/..%2F${id}`, `/${word}/${id}%2f%2e%2e%2f%2e%2e`,
      `/${word}/${id}/..%2F..%2F..`, `/${word}/${id}%5C..%5C..%5Ctry`, `/${word}/${id}/../../try`,
      `//${word}/..%2F${id}`, `/${first}/..%2F${id}`, `/\\${word}/${id}%2F..%2F..`,
      `/%2F${word}%2F${id}%2F..%2F..`, `/x/../${word}/${id}/../..`, `/./${word}/${id}/%2e%2e/%2e%2e/try`,
    );
  }
  return out;
}

test("the stored landing path is redacted by the same rule as the funnel's path, in any case and spelling", () => {
  // One rule written twice — lib/funnel.ts imports this file, so the stored
  // copy cannot import the funnel's back. This is what keeps it one rule:
  // every prefix on EITHER list, so one added to a single list fails here;
  // every casing and spelling of each, which both copies must redact to the
  // same lowercase prefix; and the near misses neither may start redacting.
  const prefixes = [...new Set([...ID_BEARING, ...STORED_ID_BEARING])];
  const id = "9d1e4c0a-1111-4111-8111-111111111111";
  let redacted = 0;
  for (const prefix of prefixes) {
    for (const path of [...spellings(prefix, id), ...spellings(prefix, "x")]) {
      assert.equal(redactPath(path), `${prefix}*`, `the funnel kept the id in ${JSON.stringify(path)}`);
      assert.equal(redactedPath(path), `${prefix}*`, `the stored landing path kept the id in ${JSON.stringify(path)}`);
      assert.equal(redactPath(redactPath(path)), redactPath(path), "redacting twice changed the answer");
      redacted++;
    }
  }
  assert.ok(redacted > 500, "the corpus lost its casings or spellings");

  const nearMisses = [
    "", "/", "/try", "/dashboard", "/packs", "/pack", "/PACK", "/packet/1", "/quizzes/1", "/shared/1",
    "/invites", "/upload?draft=try", "/dashboard/pack/1", "/try/Share/x", "/Packs", "/backpack/7",
    // Spelled oddly, and still not a prefix followed by a segment.
    "/%2Fpacks", "/packs%2F1", "/x/%2e%2e/dashboard", "//dashboard", "/try/../pack", "/dashboard/%2E%2E",
    "/%zz/pack/1", "/%E0%A4%A", "/%", "/pack%", "/x/..%2Fpack", "//pack", "/%2Fpack%2F%2E%2E",
    // Decoded once, as the router decodes: `%252F` is the text `%2F`.
    "/%252Fpack%252F123", "/pack%252F123",
  ];
  for (const path of nearMisses) {
    assert.equal(redactPath(path), path, `the funnel redacted ${JSON.stringify(path)}, which names no one`);
    assert.equal(redactedPath(path), path, `the stored path redacted ${JSON.stringify(path)}, which names no one`);
  }
});

test("nothing the plain prefix rule redacted is kept, and no id goes out behind a traversal", () => {
  // Matching the path as written, lowercased, was the whole rule once. It is
  // the floor: resolving `..` first had `/pack/<id>%2F..%2F..%2Ftry` read as
  // `/try` and kept, id and all, when `next start` serves that address as the
  // pack — and the same answer is what `pixelMaySee` gives the browser pixel,
  // so it went to Meta too. These name no id and are redacted anyway, because
  // the old rule did; redacting a path that names no one costs a log line.
  const prefixes = [...new Set([...ID_BEARING, ...STORED_ID_BEARING])];
  for (const prefix of prefixes) {
    for (const cased of casings(prefix)) {
      for (const path of [cased, `${cased}..`, `${cased}../try`, `${cased}%2e%2e/dashboard`, `${cased}./..`]) {
        assert.equal(redactPath(path), `${prefix}*`, `the funnel no longer redacts ${JSON.stringify(path)}`);
        assert.equal(redactedPath(path), `${prefix}*`, `the stored path no longer redacts ${JSON.stringify(path)}`);
      }
    }
  }
  // The addresses the review found going out with their id, each of them
  // served as the page it names by `next start`, or a 404 with the id in it.
  for (const [path, prefix] of [
    ["/pack/123%2F..%2F..%2Ftry", "/pack/"], ["/pack/..%2F123", "/pack/"],
    ["/share/abcdef%2F..%2F..%2Fdashboard", "/share/"], ["/invite/tok%2F..%2F..", "/invite/"],
    ["/pack/123%2f%2e%2e%2f%2e%2e", "/pack/"], ["/quiz/9/..%2F..%2F..", "/quiz/"],
    ["/pack/26026%5C..%5C..%5Ctry", "/pack/"],
  ]) {
    assert.equal(redactPath(path), `${prefix}*`, `the funnel kept the id in ${path}`);
    assert.equal(redactedPath(path), `${prefix}*`, `the stored landing path kept the id in ${path}`);
    assert.equal(pixelMaySee(path), false, `the pixel may fire from ${path}, id and all`);
  }
});

test("an id behind an upper- or mixed-case prefix is never stored as the first touch", () => {
  // The routes are case-sensitive, so these are 404s, not packs — but the id
  // is the id. The stored copy of the rule matched only the exact case, and
  // kept every one of these.
  for (const [url, landing] of [
    ["/PACK/26026?utm_source=ig&utm_medium=paid", "/pack/*"],
    ["/Share/x?utm_source=ig&utm_medium=paid", "/share/*"],
    ["/Quiz/9?utm_source=ig&utm_medium=paid", "/quiz/*"],
    ["/iNvItE/tok_secret?utm_source=ig&utm_medium=paid", "/invite/*"],
  ]) {
    const { touch, written } = inBrowser(url, null);
    assert.equal(touch?.landing_path, landing, url);
    assert.ok(written, `${url} was not stored at all`);
    assert.equal(JSON.parse(written).landing_path, landing, `${url} was stored with its id`);
  }
});

test("the storage key is classified as the browser's", () => {
  assert.match(src("tests/user-scope.test.ts"), new RegExp(`"${ATTRIBUTION_KEY}": "DEVICE"`));
});

// ── the app launching itself is not an advert ─────────────────────────────

/**
 * `firstTouch` run against a browser that is only what this function says.
 *
 * Deliberately not jsdom: the three things that decide the answer are the
 * stored value, the query string and whether `setItem` survives, and a fake
 * that is exactly those three cannot pass by accident.
 */
function inBrowser(url: string, stored: string | null) {
  const g = globalThis as unknown as { window?: unknown };
  const store = new Map<string, string>();
  if (stored !== null) store.set(ATTRIBUTION_KEY, stored);
  const [pathname, search] = url.split("?");
  try {
    g.window = {
      location: { pathname, search: search ? `?${search}` : "" },
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
      },
    };
    return { touch: firstTouch(), written: store.get(ATTRIBUTION_KEY) ?? null };
  } finally {
    delete g.window;
  }
}

test("an installed app launching itself never becomes the first touch", () => {
  // public/manifest.json tags start_url and both shortcuts with
  // `utm_source=pwa`, which is right for the funnel and wrong for attribution
  // on exactly one platform: an iOS home-screen install gets its own storage
  // container, so the first page view inside it finds nothing stored. Without
  // this rule that view would write "pwa" as the container's permanent first
  // touch — and because a first touch is never overwritten, the advert that
  // brought the person who cared enough to install would be lost behind the
  // install. The users this corrupts are the most engaged ones there are.
  for (const url of [
    `/?utm_source=${APP_LAUNCH_SOURCE}&utm_medium=app`,
    `/review?utm_source=${APP_LAUNCH_SOURCE}&utm_medium=shortcut`,
    `/upload?utm_source=${APP_LAUNCH_SOURCE}&utm_medium=shortcut`,
  ]) {
    const { touch, written } = inBrowser(url, null);
    assert.equal(touch, null, `${url} was reported as an acquisition source`);
    assert.equal(written, null, `${url} was stored, and a first touch is forever`);
  }
});

test("the launch tag does not erase a first touch that is already stored", () => {
  // The other half: refusing to record "pwa" must not become refusing to read.
  // This is the ordinary Android/desktop install, where the container is the
  // same one the advert click landed in.
  const ad = JSON.stringify({ utm_source: "facebook", utm_campaign: "aug-demo" });
  const { touch } = inBrowser(`/?utm_source=${APP_LAUNCH_SOURCE}&utm_medium=app`, ad);
  assert.deepEqual(touch, { utm_source: "facebook", utm_campaign: "aug-demo" });
});

test("a real campaign is still captured and still stored", () => {
  // The control: the refusal above is one value, not a new silence.
  const { touch, written } = inBrowser("/try?utm_source=facebook&utm_campaign=aug-demo", null);
  assert.equal(touch?.utm_source, "facebook");
  assert.equal(touch?.landing_path, "/try");
  assert.ok(written && JSON.parse(written).utm_campaign === "aug-demo");
});

test("the manifest still carries the tag this rule is written against", () => {
  // If the manifest stops tagging its launch URLs, the rule above is dead code
  // guarding nothing — and if it starts tagging them with something else, the
  // rule is guarding the wrong word. Either way this is what notices.
  const manifest = src("public/manifest.json");
  assert.match(
    manifest,
    new RegExp(`"start_url":\\s*"[^"]*utm_source=${APP_LAUNCH_SOURCE}`),
    "manifest start_url no longer carries the launch tag firstTouch refuses",
  );
});
